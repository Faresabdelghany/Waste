// The caller's own company: `GET /company` and `PATCH /company`. There is no
// `/companies` and no id in the path, because a request is one company's by
// construction — the token's claim names it and the transaction is set to it
// (auth/principal.ts) — so "the company" is never ambiguous and a caller
// cannot even spell another one's.
//
// A Company is created by the seed, the owner or a Platform Operator
// (platform.ts, ADR-0015), never through a tenant's request, so there is no
// POST here. What is left is what a Company Administrator maintains about
// their own organisation: its names, its registration, its country and its
// `status`, onboarding or active, which no rule moves on its own.
//
// The grant is `configure.organization`, which is Settings → Company &
// Projects: `view` to read, `edit` to change.
import { Company, CompanyPatch } from "@waste/contracts/organisation"
import { company } from "@waste/db/schema/organisation"
import { eq } from "drizzle-orm"
import { refuseDuplicate } from "@waste/db/commands/shared"
import { stampsOf } from "@waste/db/shapes/times"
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

export function companyRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/company",
      {
        operationId: "getCompany",
        summary: "The caller's company",
        description: "The company the request's token names. There is no other company to ask for: a request is one company's, and this is it.",
        module: MODULE,
        action: "view",
        responses: {
          200: describeJson("The company.", Company),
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
          "Changes the names, the registration number, the country, the language, the status, onboarding or active, or the postal address, the one a transfer note prints (null clears it), of the caller's own company. Every field is optional and at least one must be given.",
        module: MODULE,
        action: "edit",
        body: CompanyPatch,
        invalid: ["the patch is empty, names a field the caller does not own, or holds a value of the wrong shape"],
        responses: {
          200: describeJson("The company as it now stands.", Company),
          404: describeProblem("The company was removed between the token being resolved and this statement."),
          409: describeProblem("Another company is already registered with that registration number in that country."),
        },
      },
      async (c) => {
        const patch = c.req.valid("json")
        const companyId = c.get("principal").companyId
        const tx = c.get("tx")
        const taken =
          patch.registrationNumber === undefined
            ? "Another company already has that registration number in that country"
            : `Another company already has the registration number ${patch.registrationNumber}${patch.country === undefined ? "" : ` in ${patch.country}`}`
        const [row] = await refuseDuplicate({ [REGISTRATION_TAKEN]: taken }, () =>
          tx.update(company).set(patch).where(eq(company.id, companyId)).returning(columns),
        )
        if (row === undefined) throw problem(404, { detail: GONE })
        return c.json(companyOf(row))
      },
    )
}
