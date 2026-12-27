// The caller's own company: `GET /company` and `PATCH /company`. There is no
// `/companies` and no id in the path, because a request is one company's by
// construction — the token's claim names it and the transaction is set to it
// (auth/principal.ts) — so "the company" is never ambiguous and a caller
// cannot even spell another one's.
//
// A Company is created by the seed, the owner or a Platform Operator
// (platform.ts, ADR-0015), never through a tenant's request, so there is no
// POST here; and its
// `status` is not in the patch, because onboarding to active is the
// operator's act, not the tenant's. What is left is what a Company
// Administrator maintains about their own organisation: its names, its
// registration and its country.
//
// The grant is `configure.organization`, which is Settings → Company &
// Projects: `view` to read, `edit` to change. A role with `configure.finance`
// and not it reads the company and changes its invoice identity alone
// (auth/finance.ts), which is Settings › Finance & invoicing.
//
// A patch that gives the company its postal address releases, in the same
// transaction, the holds a billing run wrote for want of it, each judged
// again (`releaseAddressHolds`, the run's own release): a payer without its
// own billing address stays held. Nothing is invoiced here.
import { Company, CompanyPatch } from "@waste/contracts/organisation"
import { company, project } from "@waste/db/schema/organisation"
import { and, asc, eq, ne } from "drizzle-orm"
import { lockRow, refuseDuplicate, strengthFor } from "@waste/db/commands/shared"
import { releaseAddressHolds } from "@waste/db/commands/billing-runs"
import { hasAddress } from "@waste/domain/finance/invoice-addresses"
import { stampsOf } from "@waste/db/shapes/times"
import { COMPANY_FINANCE_FIELDS, forbiddenOrFinance, orFinance, requireFinanceFields } from "../auth/finance"
import type { RouteDeps } from "../deps"
import { describeJson, routes } from "../operation"
import { describeProblem, problem } from "../problem"

const MODULE = "configure.organization"

/** Every column of the resource and none the wire has no business with; no `select *` reaches a client. */
const columns = {
  id: company.id,
  name: company.name,
  legalName: company.legalName,
  registrationNumber: company.registrationNumber,
  country: company.country,
  language: company.language,
  status: company.status,
  vatNumber: company.vatNumber,
  bankIban: company.bankIban,
  bankBic: company.bankBic,
  fikCreditorNumber: company.fikCreditorNumber,
  postalAddress: company.postalAddress,
  createdAt: company.createdAt,
  updatedAt: company.updatedAt,
}

type Row = Pick<typeof company.$inferSelect, keyof typeof columns>

/** The row on the wire. `status` is text with a CHECK in the database and this enum here; @waste/domain/access/vocabulary holds the two lists in lockstep. */
function companyOf(row: Row): Company {
  return {
    id: row.id,
    name: row.name,
    legalName: row.legalName,
    registrationNumber: row.registrationNumber,
    country: row.country,
    language: row.language,
    status: row.status,
    vatNumber: row.vatNumber,
    bankIban: row.bankIban,
    bankBic: row.bankBic,
    fikCreditorNumber: row.fikCreditorNumber,
    postalAddress: row.postalAddress,
    ...stampsOf(row),
  }
}

/** The registration is unique per country across every company, so the collision may be with a company the caller cannot see. */
const REGISTRATION_TAKEN = "company_country_registration_number_key"

// The principal was resolved by joining this very row (auth/principal.ts), so
// both routes below find it; a company deleted between that join and the
// statement is the only way past, and it answers as a company that is gone.
const GONE = "This company no longer exists"

/** What clearing the creditor number is told while a project references its invoices by a FI card, which names it (#291 C4). */
export const fikStillReferenced = (project: string): string => `Project ${project} references its invoices by a FI card, which names the creditor number; set its scheme to none first`

export function companyRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/company",
      {
        operationId: "getCompany",
        summary: "The caller's company",
        description: "The company the request's token names. There is no other company to ask for: a request is one company's, and this is it. Read under `configure.organization`, or under `configure.finance` by a role without it.",
        module: orFinance(MODULE, "view"),
        action: "view",
        responses: {
          200: describeJson("The company.", Company),
          403: describeProblem(`${forbiddenOrFinance(MODULE, "view")}.`),
          404: describeProblem("The company was removed between the token being resolved and this statement."),
        },
      },
      async (c) => {
        const [row] = await c.get("tx").select(columns).from(company).where(eq(company.id, c.get("principal").companyId)).limit(1)
        if (row === undefined) throw problem(404, { detail: GONE })
        return c.json(companyOf(row))
      },
    )
    .patch(
      "/company",
      {
        operationId: "patchCompany",
        summary: "Change the caller's company",
        description:
          "Changes the names, the registration number or the country of the caller's own company, or its invoice identity (#291 C4): the VAT registration, the IBAN and the BIC, and the FIK creditor number a FI card names — each by its shape, null clearing it — and its postal address, the seller's address an invoice prints (#291 C5); a postal address given releases, in the same transaction, the holds a billing run wrote for want of an address, each judged again: the events read `ready` and go to the next run, a payer still without its own billing address stays held, and nothing is invoiced. Every field is optional and at least one must be given. The creditor number is not cleared while a project references its invoices by a FI card (409, `Project Copenhagen Central references its invoices by a FI card, which names the creditor number; set its scheme to none first`), under the company's row lock, which a project's patch to a FI card's scheme takes too. The status is not here: onboarding to active is an operator's act. A role with `configure.finance` and not `configure.organization` changes the invoice identity and the postal address alone (403 for any other field).",
        module: orFinance(MODULE, "edit"),
        action: "edit",
        body: CompanyPatch,
        invalid: ["the patch is empty, names a field the caller does not own, or holds a value of the wrong shape"],
        responses: {
          200: describeJson("The company as it now stands.", Company),
          404: describeProblem("The company was removed between the token being resolved and this statement."),
          403: describeProblem(`${forbiddenOrFinance(MODULE, "edit")}, or the patch names a field other than the invoice identity under \`configure.finance\`.`),
          409: describeProblem("Another company is already registered with that registration number in that country, or the creditor number is cleared while a project references its invoices by a FI card."),
        },
      },
      async (c) => {
        const patch = c.req.valid("json")
        requireFinanceFields(c.get("principal"), MODULE, patch, COMPANY_FINANCE_FIELDS)
        const companyId = c.get("principal").companyId
        const tx = c.get("tx")
        if (patch.fikCreditorNumber === null) {
          // The company's row lock first, which a project's move to a FI card's scheme takes too: the two take turns.
          await lockRow(tx, company, { companyId, id: companyId }, strengthFor(company, patch))
          const [referencing] = await tx.select({ name: project.name }).from(project).where(and(eq(project.companyId, companyId), ne(project.paymentReferenceScheme, "none"))).orderBy(asc(project.name)).limit(1)
          if (referencing !== undefined) throw problem(409, { detail: fikStillReferenced(referencing.name) })
        }
        const taken =
          patch.registrationNumber === undefined
            ? "Another company already has that registration number in that country"
            : `Another company already has the registration number ${patch.registrationNumber}${patch.country === undefined ? "" : ` in ${patch.country}`}`
        const [row] = await refuseDuplicate({ [REGISTRATION_TAKEN]: taken }, () =>
          tx.update(company).set(patch).where(eq(company.id, companyId)).returning(columns),
        )
        if (row === undefined) throw problem(404, { detail: GONE })
        // The postal address given: every hold a billing run wrote for want of an address is judged again and released where the payer has its own too (idempotent).
        if (patch.postalAddress !== undefined && hasAddress(row.postalAddress)) await releaseAddressHolds(tx, { companyId })
        return c.json(companyOf(row))
      },
    )
}
