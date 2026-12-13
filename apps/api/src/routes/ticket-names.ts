// The names of what a ticket names (QA of the Pilot's demo): the words a
// ticket's reader is shown for the rows its ids point at.
//
// A ticket is read under `operate.tickets` and names rows of a dozen other
// modules — the person it is assigned to, the people its history recorded,
// its team, its route and stop, its container, its place, its customer and
// agreement, its driver, its product, its parent. A role that works tickets
// need not read any of those modules: Customer Service reads no users and no
// containers, so its list said `user-…` and `asset-…` where an administrator
// read names, and its Assign picker offered nobody. Widening the role would
// hand it the whole Users & Roles surface for a name; instead every ticket the
// office's routes answer carries `names`, the way the audit log carries its
// actor's `fullName` and a route message its sender's.
//
// One statement per kind of row, each over the ids the answer holds and held
// to the caller's company — a page of two hundred tickets is ten statements,
// never two thousand — and only what the answer itself names. A Service
// Provider's account is told the names of its own provider's people alone:
// the office's staff are not its to read.
import type { Ticket, TicketEvent, TicketNames } from "@waste/contracts/tickets"
import type { Tx } from "@waste/db/client"
import { userAccount } from "@waste/db/schema/access"
import { agreement } from "@waste/db/schema/agreements"
import { product } from "@waste/db/schema/catalogue"
import { container } from "@waste/db/schema/containers"
import { customer, property, sharedCollectionPoint } from "@waste/db/schema/customers"
import { pickup, route } from "@waste/db/schema/execution"
import { driver } from "@waste/db/schema/fleet"
import { team, ticket, ticketType } from "@waste/db/schema/resolution"
import { routeLabel, ticketLabel } from "@waste/domain/numbering"
import { and, eq, inArray } from "drizzle-orm"

import type { Principal } from "../auth/principal"
import { providerIdOf } from "../auth/provider"

/** The ids among these that name something, once each. */
const named = (ids: ReadonlyArray<string | null>): string[] => [...new Set(ids.filter((id): id is string => id !== null))]

/** A stop as a person reads it: its place on its route, and its container where it has one (`Stop 3 · BIN-82014`). */
export const stopName = (position: number, containerLabel: string | null): string => (containerLabel === null ? `Stop ${position}` : `Stop ${position} · ${containerLabel}`)

/** The ids an edit's row names under one field (#767), before and after: those of the rows it moved the ticket from and to. */
const editedIds = (events: readonly TicketEvent[], field: string): Array<string | null> =>
  events.flatMap((event) => (event.changes?.[field] ?? []).map((value) => (typeof value === "string" ? value : null)))

/** The ids a page of tickets and their history name, kind by kind: an edit's row naming the team, the type and the links it moved the ticket from and to. */
export function idsNamedBy(tickets: readonly Ticket[], events: readonly TicketEvent[] = []) {
  const edited = (field: string) => editedIds(events, field)
  return {
    people: named([...tickets.flatMap((row) => [row.assigneeUserAccountId, row.createdBy]), ...events.flatMap((event) => [event.recordedBy, event.assigneeUserAccountId])]),
    teams: named([...tickets.map((row) => row.teamId), ...edited("teamId")]),
    types: named(edited("ticketTypeId")),
    routes: named([...tickets.flatMap((row) => [row.links.routeId, row.recollectionRouteId, row.bookedRouteId]), ...edited("routeId")]),
    pickups: named([...tickets.flatMap((row) => [row.links.pickupId, row.recollectionPickupId, row.bookedPickupId]), ...edited("pickupId")]),
    containers: named([...tickets.map((row) => row.links.containerId), ...edited("containerId")]),
    properties: named([...tickets.map((row) => row.links.propertyId), ...edited("propertyId")]),
    points: named([...tickets.map((row) => row.links.sharedCollectionPointId), ...edited("sharedCollectionPointId")]),
    customers: named([...tickets.map((row) => row.links.customerId), ...edited("customerId")]),
    agreements: named([...tickets.map((row) => row.links.agreementId), ...edited("agreementId")]),
    drivers: named([...tickets.map((row) => row.links.driverId), ...edited("driverId")]),
    products: named(tickets.map((row) => row.chargeProductId)),
    parents: named([...tickets.map((row) => row.links.parentTicketId), ...edited("parentTicketId")]),
  }
}

/** The names of everything the tickets and their history name, by id; an id no row of the company answers is left out. */
export async function ticketNames(tx: Tx, principal: Principal, tickets: readonly Ticket[], events: readonly TicketEvent[] = []): Promise<TicketNames> {
  const ids = idsNamedBy(tickets, events)
  const { companyId } = principal
  const provider = providerIdOf(principal)
  const names: TicketNames = {}
  const put = (rows: ReadonlyArray<{ id: string; name: string }>) => {
    for (const row of rows) names[row.id] = row.name
  }
  if (ids.people.length > 0) {
    put(
      await tx
        .select({ id: userAccount.id, name: userAccount.fullName })
        .from(userAccount)
        .where(and(eq(userAccount.companyId, companyId), inArray(userAccount.id, ids.people), provider === null ? undefined : eq(userAccount.serviceProviderId, provider))),
    )
  }
  if (ids.teams.length > 0) put(await tx.select({ id: team.id, name: team.name }).from(team).where(and(eq(team.companyId, companyId), inArray(team.id, ids.teams))))
  if (ids.types.length > 0) put(await tx.select({ id: ticketType.id, name: ticketType.name }).from(ticketType).where(and(eq(ticketType.companyId, companyId), inArray(ticketType.id, ids.types))))
  if (ids.routes.length > 0) {
    const rows = await tx.select({ id: route.id, number: route.number }).from(route).where(and(eq(route.companyId, companyId), inArray(route.id, ids.routes)))
    put(rows.map((row) => ({ id: row.id, name: routeLabel(row.number) })))
  }
  if (ids.pickups.length > 0) {
    const rows = await tx
      .select({ id: pickup.id, position: pickup.position, label: container.label })
      .from(pickup)
      .leftJoin(container, and(eq(container.companyId, pickup.companyId), eq(container.id, pickup.containerId)))
      .where(and(eq(pickup.companyId, companyId), inArray(pickup.id, ids.pickups)))
    put(rows.map((row) => ({ id: row.id, name: stopName(row.position, row.label) })))
  }
  if (ids.containers.length > 0) put(await tx.select({ id: container.id, name: container.label }).from(container).where(and(eq(container.companyId, companyId), inArray(container.id, ids.containers))))
  if (ids.properties.length > 0) put(await tx.select({ id: property.id, name: property.name }).from(property).where(and(eq(property.companyId, companyId), inArray(property.id, ids.properties))))
  if (ids.points.length > 0) put(await tx.select({ id: sharedCollectionPoint.id, name: sharedCollectionPoint.name }).from(sharedCollectionPoint).where(and(eq(sharedCollectionPoint.companyId, companyId), inArray(sharedCollectionPoint.id, ids.points))))
  if (ids.customers.length > 0) put(await tx.select({ id: customer.id, name: customer.name }).from(customer).where(and(eq(customer.companyId, companyId), inArray(customer.id, ids.customers))))
  if (ids.agreements.length > 0) put(await tx.select({ id: agreement.id, name: agreement.number }).from(agreement).where(and(eq(agreement.companyId, companyId), inArray(agreement.id, ids.agreements))))
  if (ids.drivers.length > 0) put(await tx.select({ id: driver.id, name: driver.name }).from(driver).where(and(eq(driver.companyId, companyId), inArray(driver.id, ids.drivers))))
  if (ids.products.length > 0) put(await tx.select({ id: product.id, name: product.name }).from(product).where(and(eq(product.companyId, companyId), inArray(product.id, ids.products))))
  if (ids.parents.length > 0) {
    const rows = await tx.select({ id: ticket.id, number: ticket.number }).from(ticket).where(and(eq(ticket.companyId, companyId), inArray(ticket.id, ids.parents)))
    put(rows.map((row) => ({ id: row.id, name: ticketLabel(row.number) })))
  }
  return names
}

/** A ticket as the office's routes answer it: the row and the names of what it names. */
export async function namedTicket(tx: Tx, principal: Principal, answered: Ticket): Promise<Ticket & { names: TicketNames }> {
  return { ...answered, names: await ticketNames(tx, principal, [answered]) }
}

/** The names one ticket of a page names, out of the page's: each row carries its own, never the page's whole map. */
export function namesFor(answered: Ticket, page: TicketNames): TicketNames {
  const own: TicketNames = {}
  for (const id of Object.values(idsNamedBy([answered])).flat()) if (page[id] !== undefined) own[id] = page[id]
  return own
}
