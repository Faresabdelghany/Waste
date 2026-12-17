// Who is signed in to the citizen portal, and what they reach (#291 C20,
// #382). A fourth kind of caller beside the office's account, the driver's
// door and the public door: a Customer, signed in with a Login bound to a
// Portal Account. The office's guard (principal.ts) refuses its token by the
// portal's claim; this door asks for that claim and nothing an office token
// carries, so neither kind of token reaches the other's routes.
//
// The door verifies the token through the same function as the office's
// guards (`verifiedClaims`), reads the hook's two claims — the company,
// `app_metadata.company_id`, and the Customer, `app_metadata.customer_id` —
// and inside `withCompany` for that company looks the Portal Account up by
// the Login, the company and the Customer together, active. A token whose
// claims and rows disagree in any way is the same refusal as one with no
// claim at all: 403, the account's refusal (`NO_ACTIVE_ACCOUNT`), on which
// the portal's web ends the session as the office's does. The lookup runs on
// every request, so a deactivated Portal Account is refused on its next call.
//
// The fence (ADR-0001: the API is the authority, the tenant fence the
// backstop) is the Property's parties: a portal statement carries the
// company and `reachesProperty`, which holds a Property to those the
// Customer is a party to on its project's today, in any role. That is the
// read model `GET /properties?customerId=` has been for the office (#78,
// #374), made the portal's boundary. A row that hangs off a Property — a
// container, a pickup, an invoice line — is reached through it, and the
// portal's reads (#383) and requests (#384) add their statements on this
// predicate rather than spell a fence of their own. A Property outside it
// is a Property that is not there: the family's 404, never a 403 that would
// say it exists.
//
// No grant is asked: a Portal Account has no role, and what it reaches is
// exactly its Customer's Properties. Nothing in this slice writes through the
// door, so its transaction names no audit writer; the first portal write
// (#384) decides who the trail records for it.
import type { Database, Tx } from "@waste/db/client"
import { customer, property, propertyParty } from "@waste/db/schema/customers"
import { company } from "@waste/db/schema/organisation"
import { portalAccount } from "@waste/db/schema/portal"
import { withCompany } from "@waste/db/tenant"
import { NO_ACTIVE_ACCOUNT } from "@waste/domain/access/accounts"
import { NO_PORTAL_ACCOUNT } from "@waste/domain/access/portal"
import type { CustomerKind } from "@waste/domain/registry/vocabulary"
import { and, eq, exists, isNull, type SQL } from "drizzle-orm"
import type { MiddlewareHandler } from "hono"

import { problem } from "../problem"
import { partyInForce } from "../routes/property-writes"
import { companyIdOf, customerIdOf, verifiedClaims } from "./principal"
import type { Verifier } from "./verify"

/** The signed-in Customer, as the portal's door resolved them for this request. */
export type PortalPrincipal = {
  /** The auth user id: the token's `sub`, what `portal_account.auth_user_id` is bound to. */
  userId: string
  /** The company from the token, and the company the request's transaction is set to. */
  companyId: string
  account: { id: string; email: string }
  customer: { id: string; kind: CustomerKind; name: string }
  company: { id: string; name: string }
}

/** The context variables a portal route reads: `c.get("portal")` and `c.get("tx")`. */
export type PortalEnv = { Variables: { portal: PortalPrincipal; tx: Tx } }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type PortalLogin = { userId: string; companyId: string; customerId: string }

/**
 * The Portal Account bound to the Login for the claim's Customer, active, in
 * the claim's company; null otherwise. Inside a transaction `withCompany`
 * opened for that company. Every column is bound to the claims at once, so a
 * token naming another Customer than its account's resolves to nothing.
 */
export async function resolvePortalPrincipal(tx: Tx, { userId, companyId, customerId }: PortalLogin): Promise<PortalPrincipal | null> {
  // A `sub` that is not a UUID is bound to nothing; Postgres would answer 22P02.
  if (!UUID.test(userId)) return null
  const [found] = await tx
    .select({
      accountId: portalAccount.id,
      email: portalAccount.email,
      customerId: customer.id,
      customerKind: customer.kind,
      customerName: customer.name,
      companyId: company.id,
      companyName: company.name,
    })
    .from(portalAccount)
    .innerJoin(customer, and(eq(customer.companyId, portalAccount.companyId), eq(customer.id, portalAccount.customerId)))
    .innerJoin(company, eq(company.id, portalAccount.companyId))
    .where(
      and(
        eq(portalAccount.companyId, companyId),
        eq(portalAccount.authUserId, userId),
        eq(portalAccount.customerId, customerId),
        isNull(portalAccount.deactivatedAt),
      ),
    )
    .limit(1)
  if (found === undefined) return null
  return {
    userId,
    companyId: found.companyId,
    account: { id: found.accountId, email: found.email },
    customer: { id: found.customerId, kind: found.customerKind, name: found.customerName },
    company: { id: found.companyId, name: found.companyName },
  }
}

/** The refusal of a token the door has no account for: the account's, on which the portal's web ends its session. */
const noPortalAccount = () => problem(403, { kind: NO_ACTIVE_ACCOUNT, detail: NO_PORTAL_ACCOUNT })

export type PortalDoorOptions = {
  /** The request pool, as the API role. */
  pool: Database
  verifier: Verifier
}

/** Thrown out of the transaction to roll it back when the response is already decided, as the office's guard does. */
class Discard {}

/**
 * The guard a portal route puts before its handler: a usable token (401),
 * both claims and an active Portal Account bound to them (403), and then the
 * handler runs inside the request's fenced transaction with `portal` and
 * `tx` set, rolled back on an error or any status of 400 or above.
 */
export function portalDoor({ pool, verifier }: PortalDoorOptions): MiddlewareHandler<PortalEnv> {
  return async (c, next) => {
    const claims = await verifiedClaims(c.req.header("authorization"), verifier)
    const companyId = companyIdOf(claims)
    const customerId = customerIdOf(claims)
    if (companyId === undefined || customerId === undefined) throw noPortalAccount()
    try {
      await withCompany(pool.db, companyId, async (tx) => {
        const portal = await resolvePortalPrincipal(tx, { userId: claims.sub, companyId, customerId })
        if (portal === null) throw noPortalAccount()
        c.set("portal", portal)
        c.set("tx", tx)
        await next()
        if (c.error !== undefined || c.res.status >= 400) throw new Discard()
      })
    } catch (error) {
      if (!(error instanceof Discard)) throw error
    }
  }
}

/**
 * The portal's fence over a statement on `property`: a Property of the
 * signed-in Customer's company that they are a party to on its project's
 * today, in any role. `now` is the app's clock; the day is each project's.
 * One `exists` over the party rows, so a Property held in two roles is one
 * row of the outer statement and not two.
 */
export function reachesProperty(tx: Tx, portal: Pick<PortalPrincipal, "companyId" | "customer">, now: Date): SQL {
  return and(
    eq(property.companyId, portal.companyId),
    exists(
      tx
        .select({ party: propertyParty.id })
        .from(propertyParty)
        .where(
          and(
            eq(propertyParty.companyId, portal.companyId),
            eq(propertyParty.customerId, portal.customer.id),
            eq(propertyParty.propertyId, property.id),
            partyInForce(now),
          ),
        ),
    ),
  ) as SQL
}
