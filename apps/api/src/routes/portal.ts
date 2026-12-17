// The citizen portal's own routes (#291 C20, #382), behind the portal's door
// (auth/portal.ts): a portal token and no other, no grant, every statement
// carrying the company and the Customer's fence. This slice gives the portal
// who it is signed in as and the Properties it sees, which is the fence made
// readable; the portal's reads (#383) — containers, the collection calendar,
// Tickets, Invoices — hang off a Property here through `reachesProperty`, and
// its requests (#384) are judged against the same predicate.
//
// A Property outside the fence is the 404 of a Property that does not exist,
// in the same words whether it is another Customer's, another company's or
// none at all, so the door says nothing about the rows it does not open.
import { Page, PageRequest } from "@waste/contracts/pagination"
import { PortalMe, PortalProperty } from "@waste/contracts/portal"
import type { Tx } from "@waste/db/client"
import { property, propertyParty } from "@waste/db/schema/customers"
import { PROPERTY_PARTY_ROLES, type PropertyPartyRole } from "@waste/domain/registry/vocabulary"
import { and, asc, eq, gt, inArray } from "drizzle-orm"

import { reachesProperty, type PortalPrincipal } from "../auth/portal"
import type { RouteDeps } from "../deps"
import { describeJson, IdParam, routes } from "../operation"
import { fetchLimit, pageAt, pageOf } from "../pagination"
import { describeProblem, problem } from "../problem"
import { partyInForce } from "./property-writes"

const PortalPropertyPage = Page(PortalProperty)

const columns = { id: property.id, projectId: property.projectId, name: property.name, address: property.address }
type Row = { id: string; projectId: string; name: string; address: string }

/** The 404 of a Property the portal does not open: the same sentence for another Customer's, another company's and none. */
const noSuchProperty = (id: string) => problem(404, { detail: `No property ${id} is yours to see` })

/** The roles the Customer holds today at each of a page's Properties, in the vocabulary's order. */
async function rolesAt(tx: Tx, portal: PortalPrincipal, propertyIds: readonly string[], now: Date): Promise<Map<string, PropertyPartyRole[]>> {
  const held = new Map<string, PropertyPartyRole[]>()
  if (propertyIds.length === 0) return held
  const rows = await tx
    .select({ propertyId: propertyParty.propertyId, role: propertyParty.role })
    .from(propertyParty)
    .where(
      and(
        eq(propertyParty.companyId, portal.companyId),
        eq(propertyParty.customerId, portal.customer.id),
        inArray(propertyParty.propertyId, [...propertyIds]),
        partyInForce(now),
      ),
    )
  for (const { propertyId, role } of rows) held.set(propertyId, [...(held.get(propertyId) ?? []), role])
  for (const roles of held.values()) roles.sort((a, b) => PROPERTY_PARTY_ROLES.indexOf(a) - PROPERTY_PARTY_ROLES.indexOf(b))
  return held
}

const portalPropertyOf = (row: Row, roles: PropertyPartyRole[]): PortalProperty => ({ ...row, roles })

export function portalRoutes(deps: RouteDeps) {
  const { now } = deps
  return routes(deps)
    .get(
      "/portal/me",
      {
        operationId: "getPortalMe",
        summary: "Who am I in the portal?",
        description:
          "The signed-in Customer as the portal's door resolved them: the Portal Account the token's Login is bound to, its Customer and its company. A portal token alone opens it, as it opens every `/portal` route, and an office token is refused (403); the office's own routes refuse a portal token the same way. Nothing is cached: a deactivated Portal Account is refused on its next call.",
        portal: true,
        responses: {
          200: describeJson("The Portal Account, its Customer and its company.", PortalMe),
        },
      },
      (c) => {
        const { account, customer, company } = c.get("portal")
        return c.json({ account, customer, company } satisfies PortalMe)
      },
    )
    .get(
      "/portal/properties",
      {
        operationId: "listPortalProperties",
        summary: "The properties I am a party to",
        description:
          "One page of the Properties the signed-in Customer is a party to on each project's today, in any role, oldest first (ids are time-ordered), each with the roles they hold there. This is the portal's fence made readable: every portal read of a Property's rows is held to the same predicate. A role ended, or not yet begun, is not held. Hand `nextCursor` back as `cursor` for the next page.",
        portal: true,
        query: PageRequest,
        responses: {
          200: describeJson("One page of the Customer's properties.", PortalPropertyPage),
        },
      },
      async (c) => {
        const { cursor, limit } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const portal = c.get("portal")
        const today = now()
        const rows = await tx
          .select(columns)
          .from(property)
          .where(and(reachesProperty(tx, portal, today), at.after === undefined ? undefined : gt(property.id, at.after)))
          .orderBy(asc(property.id))
          .limit(fetchLimit(at.limit))
        const page = pageOf(rows, at.limit)
        const roles = await rolesAt(tx, portal, page.items.map((row) => row.id), today)
        return c.json({ items: page.items.map((row) => portalPropertyOf(row, roles.get(row.id) ?? [])), nextCursor: page.nextCursor })
      },
    )
    .get(
      "/portal/properties/:id",
      {
        operationId: "getPortalProperty",
        summary: "One property I am a party to",
        description:
          "One Property the signed-in Customer is a party to today, with the roles they hold there. Another Customer's Property, another company's, one whose party role has ended and one that does not exist are the same 404, so the portal learns nothing of the rows it does not open.",
        portal: true,
        params: IdParam,
        responses: {
          200: describeJson("The property.", PortalProperty),
          404: describeProblem("No property with that id is the signed-in Customer's to see."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const portal = c.get("portal")
        const today = now()
        const [row] = await tx
          .select(columns)
          .from(property)
          .where(and(reachesProperty(tx, portal, today), eq(property.id, id)))
          .limit(1)
        if (row === undefined) throw noSuchProperty(id)
        const roles = await rolesAt(tx, portal, [row.id], today)
        return c.json(portalPropertyOf(row, roles.get(row.id) ?? []))
      },
    )
}
