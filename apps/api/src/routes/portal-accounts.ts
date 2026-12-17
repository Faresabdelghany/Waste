// A Customer's Portal Accounts, as the office sees them (#291 C20, #382):
// `GET /customers/:id/portal-accounts` lists a customer's, every one, `POST`
// there invites one by address, `GET /portal-accounts/:id` reads one, and
// `POST /portal-accounts/:id/deactivate` and `/reactivate` switch it off and
// on. No delete, as a User Account has none: a deactivated account keeps its
// Login bound, so the address cannot be handed to someone else by accident.
//
// The invitation is the row, as an office invitation is a User Account with
// no Login bound: no e-mail is sent, and no Login is made here. The person's
// Login is made with the same address, wherever Logins are made, and the
// access token hook binds it to this account on its first sign-in — by a
// magic link, which Auth's own mailer sends only to a Login that exists
// (`create_user: false`). Where the Pilot's Logins and its magic-link mail
// come from is the owner's decision, and nothing here assumes it.
//
// The rules: a Customer no longer served (`inactive`) is not given a way in
// (409 under the customer's lock); an address the company's office already
// signs in with, or has invited, is refused (409), since a Login is one kind
// (the hook and the trigger `login_is_one_kind` hold the same rule across
// companies); and an address is one portal account's within the company
// (`portal_account_email_key`, 409). The e-mail is stored lowercase.
//
// The grant is `customers.citizen-portal`, the office's own surface for the
// portal: `view` to read, `edit` for every write.
import { PortalAccount, PortalAccountInvite, PortalAccounts } from "@waste/contracts/portal"
import type { Tx } from "@waste/db/client"
import { lockRow, refuseDuplicate } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { userAccount } from "@waste/db/schema/access"
import { customer } from "@waste/db/schema/customers"
import { portalAccount } from "@waste/db/schema/portal"
import { stampsOf } from "@waste/db/shapes/times"
import { ADDRESS_IS_AN_OFFICE_LOGIN, CUSTOMER_NOT_ACTIVE_FOR_PORTAL } from "@waste/domain/access/portal"
import { ACTIVE_CUSTOMER_STATUSES } from "@waste/domain/registry/vocabulary"
import { refuseUnless } from "@waste/domain/status-gates"
import { and, asc, eq, sql } from "drizzle-orm"

import { userStatus } from "../access-shape"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { describeProblem, problem } from "../problem"
import { noSuchCustomer } from "./customer-writes"

const MODULE = "customers.citizen-portal"

/** What an address already invited into this company's portal is told. */
const ADDRESS_TAKEN = "This address is already a portal account's in this company"

const columns = {
  id: portalAccount.id,
  customerId: portalAccount.customerId,
  email: portalAccount.email,
  // Not on the wire: with `deactivated_at` it is the status, and who the Login is stays between us and Supabase.
  authUserId: portalAccount.authUserId,
  deactivatedAt: portalAccount.deactivatedAt,
  createdAt: portalAccount.createdAt,
  updatedAt: portalAccount.updatedAt,
}

type Row = { [K in keyof typeof columns]: (typeof portalAccount.$inferSelect)[K] }

export const portalAccountOf = (row: Row): PortalAccount => ({
  id: row.id,
  customerId: row.customerId,
  email: row.email,
  status: userStatus(row),
  deactivatedAt: row.deactivatedAt === null ? null : row.deactivatedAt.toISOString(),
  ...stampsOf(row),
})

const noSuchPortalAccount = (id: string) => problem(404, { detail: `No portal account ${id} in this company` })

async function getPortalAccount(tx: Tx, companyId: string, id: string): Promise<Row> {
  const [row] = await tx
    .select(columns)
    .from(portalAccount)
    .where(and(eq(portalAccount.companyId, companyId), eq(portalAccount.id, id)))
    .limit(1)
  if (row === undefined) throw noSuchPortalAccount(id)
  return row
}

/** Switches the account off (`now()`) or on (null), answering it unchanged when it already stands so. */
async function switched(tx: Tx, companyId: string, id: string, off: boolean): Promise<PortalAccount> {
  await lockRow(tx, portalAccount, { companyId, id })
  const current = await getPortalAccount(tx, companyId, id)
  if ((current.deactivatedAt !== null) === off) return portalAccountOf(current)
  const [row] = await tx
    .update(portalAccount)
    .set({ deactivatedAt: off ? sql`now()` : null })
    .where(and(eq(portalAccount.companyId, companyId), eq(portalAccount.id, id)))
    .returning(columns)
  if (row === undefined) throw noSuchPortalAccount(id)
  return portalAccountOf(row)
}

export function portalAccountRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/customers/:id/portal-accounts",
      {
        operationId: "listCustomerPortalAccounts",
        summary: "A customer's portal accounts",
        description:
          "Every Portal Account of one customer, invited, active and deactivated alike, oldest first: a household has a few, never a page's worth. Each status is derived: `invited` until the person first signs in, `deactivated` while switched off, else `active`.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The customer's portal accounts.", PortalAccounts),
          404: describeProblem("No customer with that id in this company."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const { companyId } = c.get("principal")
        const [found] = await tx.select({ id: customer.id }).from(customer).where(and(eq(customer.companyId, companyId), eq(customer.id, id))).limit(1)
        if (found === undefined) throw noSuchCustomer(id)
        const rows = await tx
          .select(columns)
          .from(portalAccount)
          .where(and(eq(portalAccount.companyId, companyId), eq(portalAccount.customerId, id)))
          .orderBy(asc(portalAccount.id))
        return c.json({ items: rows.map(portalAccountOf) })
      },
    )
    .post(
      "/customers/:id/portal-accounts",
      {
        operationId: "inviteCustomerPortalAccount",
        summary: "Invite a customer into the citizen portal",
        description:
          "Writes a Portal Account for the address under the customer, with no Login bound, so its status is `invited` until the person first signs in. No e-mail is sent and no Login is made here: the Login is made with the same address, and the access token hook binds it to this account on its first sign-in and names the customer in its token. The customer must be active. The address may not be one this company's office signs in with or has invited (a Login is a User Account's or a Portal Account's, never both), nor one another portal account of the company holds. The e-mail is stored lowercase. The server mints the id.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: PortalAccountInvite,
        invalid: ["the body is missing the address, holds one that is not an e-mail address, or names a member the server owns"],
        responses: {
          201: describeCreated("The portal account, invited.", PortalAccount),
          404: describeProblem("No customer with that id in this company."),
          409: describeProblem("The customer is inactive, the address is a User Account's here, or another portal account of the company already holds it."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const { companyId } = c.get("principal")
        const email = c.req.valid("json").email.toLowerCase()
        await lockRow(tx, customer, { companyId, id })
        const [holder] = await tx.select({ status: customer.status }).from(customer).where(and(eq(customer.companyId, companyId), eq(customer.id, id))).limit(1)
        if (holder === undefined) throw noSuchCustomer(id)
        refuseUnless(holder.status, ACTIVE_CUSTOMER_STATUSES, CUSTOMER_NOT_ACTIVE_FOR_PORTAL)
        const [office] = await tx.select({ id: userAccount.id }).from(userAccount).where(and(eq(userAccount.companyId, companyId), eq(userAccount.email, email))).limit(1)
        if (office !== undefined) throw problem(409, { detail: ADDRESS_IS_AN_OFFICE_LOGIN })
        const [row] = await refuseDuplicate({ portal_account_email_key: ADDRESS_TAKEN }, () =>
          tx.insert(portalAccount).values({ id: newId(), companyId, customerId: id, email }).returning(columns),
        )
        return created(c, "/portal-accounts", portalAccountOf(row))
      },
    )
    .get(
      "/portal-accounts/:id",
      {
        operationId: "getPortalAccount",
        summary: "One portal account",
        description: "One Portal Account of a customer of the caller's company, with its derived status.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The portal account.", PortalAccount),
          404: describeProblem("No portal account with that id in this company."),
        },
      },
      async (c) => c.json(portalAccountOf(await getPortalAccount(c.get("tx"), c.get("principal").companyId, c.req.valid("param").id))),
    )
    .post(
      "/portal-accounts/:id/deactivate",
      {
        operationId: "deactivatePortalAccount",
        summary: "Switch a portal account off",
        description:
          "Stamps `deactivatedAt`, so the account's status is `deactivated`: the portal's door looks the account up on every request, so its next request is refused, and the access token hook refuses its next token. Its Login stays bound, so the address cannot be handed to another customer by accident. An account already deactivated answers 200 unchanged.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: {
          200: describeJson("The portal account, deactivated.", PortalAccount),
          404: describeProblem("No portal account with that id in this company."),
        },
      },
      async (c) => c.json(await switched(c.get("tx"), c.get("principal").companyId, c.req.valid("param").id, true)),
    )
    .post(
      "/portal-accounts/:id/reactivate",
      {
        operationId: "reactivatePortalAccount",
        summary: "Switch a portal account on again",
        description: "Clears `deactivatedAt`. The account is `active` again, or `invited` if nobody ever signed in as it. An account already switched on answers 200 unchanged.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: {
          200: describeJson("The portal account, switched on again.", PortalAccount),
          404: describeProblem("No portal account with that id in this company."),
        },
      },
      async (c) => c.json(await switched(c.get("tx"), c.get("principal").companyId, c.req.valid("param").id, false)),
    )
}
