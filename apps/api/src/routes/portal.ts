// The citizen portal's own routes (#291 C20, #382), behind the portal's door
// (auth/portal.ts): a portal token and no other, no grant, every statement
// carrying the company and the Customer's fence. The Properties are the fence
// made readable, and what stands at one — its containers and its collection
// days (#383) — is reached through `reachesProperty`. A Ticket and an Invoice
// are fenced by the Customer they name instead: a Property may have several
// parties, and a neighbour's case or the last occupant's bill at the same
// address is not theirs to read, while a bill of a home they have left still
// is. The requests (#384) are judged against the same two fences.
//
// A Ticket is told as a customer reads it: its subject, where it stands and
// what the office wrote to them (`visibility = customer`), never its
// description, its history or who works it. The office's own kinds of case
// (`CUSTOMER_TICKET_KINDS` leaves them out) show only once the office has
// written to the customer on one.
//
// A Property outside the fence is the 404 of a Property that does not exist,
// in the same words whether it is another Customer's, another company's or
// none at all, so the door says nothing about the rows it does not open.
import { Page, PageRequest } from "@waste/contracts/pagination"
import { PortalCollectionDays, PortalContainers, PortalInvoice, PortalMe, PortalProperty, PortalTicket, PortalTicketDetail } from "@waste/contracts/portal"
import { CollectionDaysQuery } from "@waste/contracts/public"
import type { Tx } from "@waste/db/client"
import { readCollectionDayInputs } from "@waste/db/query/collection-days"
import { projectToday } from "@waste/db/query/project-clock"
import { validOn } from "@waste/db/query/valid-on"
import { subscription } from "@waste/db/schema/agreements"
import { containerType, wasteFraction } from "@waste/db/schema/catalogue"
import { container, containerServicePlacement } from "@waste/db/schema/containers"
import { property, propertyParty } from "@waste/db/schema/customers"
import { invoice } from "@waste/db/schema/finance"
import { ticket, ticketEvent } from "@waste/db/schema/resolution"
import { invoiceColumns, invoiceOf, standingsOf, type InvoiceRow, type InvoiceStanding } from "@waste/db/shapes/invoices"
import { addDays } from "@waste/domain/days"
import { ticketLabel } from "@waste/domain/numbering"
import { collectionDaysOf } from "@waste/domain/planning/collection-days"
import { PROPERTY_PARTY_ROLES, type PropertyPartyRole } from "@waste/domain/registry/vocabulary"
import { CUSTOMER_TICKET_KINDS } from "@waste/domain/resolution/vocabulary"
import { and, asc, desc, eq, exists, gt, inArray, lt, or, type SQL } from "drizzle-orm"

import { reachesProperty, type PortalPrincipal } from "../auth/portal"
import type { RouteDeps } from "../deps"
import { describeJson, IdParam, routes } from "../operation"
import { fetchLimit, mapPage, pageAt, pageOf } from "../pagination"
import { describeProblem, problem } from "../problem"
import { answerInvoiceFile, INVOICE_FILE_RESPONSES } from "./invoice-file"
import { partyInForce } from "./property-writes"

const PortalPropertyPage = Page(PortalProperty)
const PortalTicketPage = Page(PortalTicket)
const PortalInvoicePage = Page(PortalInvoice)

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

/** One Property inside the fence, or the 404. */
async function reachedProperty(tx: Tx, portal: PortalPrincipal, id: string, now: Date): Promise<Row> {
  const [row] = await tx
    .select(columns)
    .from(property)
    .where(and(reachesProperty(tx, portal, now), eq(property.id, id)))
    .limit(1)
  if (row === undefined) throw noSuchProperty(id)
  return row
}

const ticketColumns = {
  id: ticket.id,
  number: ticket.number,
  kind: ticket.kind,
  status: ticket.status,
  subject: ticket.subject,
  occurredAt: ticket.occurredAt,
  resolution: ticket.resolution,
  closedAt: ticket.closedAt,
  propertyId: ticket.propertyId,
}
type PortalTicketRow = Pick<typeof ticket.$inferSelect, keyof typeof ticketColumns>

/** What the office wrote to the customer on a ticket. */
const writtenToCustomer = (companyId: string): SQL => and(eq(ticketEvent.companyId, companyId), eq(ticketEvent.kind, "comment"), eq(ticketEvent.visibility, "customer")) as SQL

/** The fence over a statement on `ticket`: the cases naming the Customer, the office's own work left out until it wrote to them. */
const reachesTicket = (tx: Tx, portal: PortalPrincipal): SQL =>
  and(
    eq(ticket.companyId, portal.companyId),
    eq(ticket.customerId, portal.customer.id),
    or(
      inArray(ticket.kind, [...CUSTOMER_TICKET_KINDS]),
      exists(
        tx
          .select({ id: ticketEvent.id })
          .from(ticketEvent)
          .where(and(writtenToCustomer(portal.companyId), eq(ticketEvent.ticketId, ticket.id))),
      ),
    ),
  ) as SQL

/** The tickets as the customer is told of them, each naming its Property only where they see it today. */
async function portalTicketsOf(tx: Tx, portal: PortalPrincipal, rows: readonly PortalTicketRow[], now: Date): Promise<PortalTicket[]> {
  const named = [...new Set(rows.flatMap((row) => row.propertyId ?? []))]
  const seen =
    named.length === 0
      ? []
      : await tx
          .select({ id: property.id })
          .from(property)
          .where(and(reachesProperty(tx, portal, now), inArray(property.id, named)))
  const seenIds = new Set(seen.map((row) => row.id))
  return rows.map(({ number, occurredAt, closedAt, propertyId, ...row }) => ({
    ...row,
    label: ticketLabel(number),
    occurredAt: occurredAt.toISOString(),
    closedAt: closedAt?.toISOString() ?? null,
    propertyId: propertyId !== null && seenIds.has(propertyId) ? propertyId : null,
  }))
}

/** The fence over a statement on `invoice`: the documents the Customer is the payer of. */
const reachesInvoice = (portal: PortalPrincipal): SQL => and(eq(invoice.companyId, portal.companyId), eq(invoice.customerId, portal.customer.id)) as SQL

function portalInvoiceOf(row: InvoiceRow, standing: InvoiceStanding | undefined): PortalInvoice {
  const { id, label, kind, currency, issuedOn, dueOn, creditsInvoiceId, grossMinor, outstandingMinor, paymentStatus } = invoiceOf(row, standing)
  return { id, label, kind, currency, issuedOn, dueOn, creditsInvoiceId, grossMinor, outstandingMinor, paymentStatus }
}

const NO_SUCH_PROPERTY = "No property with that id is the signed-in Customer's to see."
const NO_SUCH_TICKET = "No ticket with that id is the signed-in Customer's to see."
const NO_SUCH_INVOICE = "No invoice with that id is the signed-in Customer's to see."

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
          404: describeProblem(NO_SUCH_PROPERTY),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const portal = c.get("portal")
        const today = now()
        const row = await reachedProperty(tx, portal, id, today)
        const roles = await rolesAt(tx, portal, [row.id], today)
        return c.json(portalPropertyOf(row, roles.get(row.id) ?? []))
      },
    )
    .get(
      "/portal/properties/:id/containers",
      {
        operationId: "listPortalContainers",
        summary: "The containers at one of my properties",
        description:
          "Every container standing at the Property on its project's today for a subscription there, by label: the container's label, its type and its waste fraction by name, and the day it was placed. Whichever party's subscription it serves, since it stands at their address. A shared collection point's containers are not among them. A Property outside the fence is the 404 of one that does not exist.",
        portal: true,
        params: IdParam,
        responses: {
          200: describeJson("The property's containers.", PortalContainers),
          404: describeProblem(NO_SUCH_PROPERTY),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const portal = c.get("portal")
        const { companyId } = portal
        const { projectId } = await reachedProperty(tx, portal, id, now())
        const today = await projectToday(tx, { companyId, projectId }, now)()
        const items = await tx
          .select({ id: container.id, label: container.label, type: containerType.name, fraction: wasteFraction.name, placedOn: containerServicePlacement.validFrom })
          .from(containerServicePlacement)
          .innerJoin(subscription, and(eq(subscription.companyId, companyId), eq(subscription.id, containerServicePlacement.subscriptionId)))
          .innerJoin(container, and(eq(container.companyId, companyId), eq(container.id, containerServicePlacement.containerId)))
          .innerJoin(containerType, and(eq(containerType.companyId, companyId), eq(containerType.id, container.containerTypeId)))
          .innerJoin(wasteFraction, and(eq(wasteFraction.companyId, companyId), eq(wasteFraction.id, containerServicePlacement.wasteFractionId)))
          .where(and(eq(containerServicePlacement.companyId, companyId), eq(containerServicePlacement.projectId, projectId), eq(subscription.propertyId, id), validOn(containerServicePlacement, today)))
          .orderBy(asc(container.label), asc(container.id))
        return c.json({ items } satisfies PortalContainers)
      },
    )
    .get(
      "/portal/properties/:id/collection-days",
      {
        operationId: "getPortalCollectionDays",
        summary: "The collection days of one of my properties",
        description:
          "The days the Property's containers are collected, from today on the project's clock for `weeks` weeks (1..26, 8 when absent), as generation plans them and as the public calendar says them, whether or not the project publishes one: the routes standing keep the day they run on, the rest follow the schemes. A day a holiday moved says so in `note` and keeps its usual day as `serviceDate`; a day the policy skips is `skipped`. None where nothing is collected there. A Property outside the fence is the 404 of one that does not exist.",
        portal: true,
        params: IdParam,
        query: CollectionDaysQuery,
        invalid: ["`weeks` is outside 1..26"],
        responses: {
          200: describeJson("The property's days in the window, by date.", PortalCollectionDays),
          404: describeProblem(NO_SUCH_PROPERTY),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { weeks } = c.req.valid("query")
        const tx = c.get("tx")
        const portal = c.get("portal")
        const { projectId } = await reachedProperty(tx, portal, id, now())
        const scope = { companyId: portal.companyId, projectId }
        const from = await projectToday(tx, scope, now)()
        const window = { from, to: addDays(from, weeks * 7 - 1) }
        const days = collectionDaysOf({ window, ...(await readCollectionDayInputs(tx, scope, id, window)) })
        return c.json({ ...window, days: days.map(({ date, serviceDate, fractions, status, note }) => ({ date, serviceDate, fractions, status, note })) } satisfies PortalCollectionDays)
      },
    )
    .get(
      "/portal/tickets",
      {
        operationId: "listPortalTickets",
        summary: "My tickets",
        description:
          "One page of the Tickets naming the signed-in Customer, newest first: the label they quote, the kind, the subject, when it happened, where it stands and what it ended in, and the Property it is about where they see that Property today. Another Customer's ticket at the same Property is not among them, nor is the office's own work (a proof followed up, a problem or a command from the driver's phone, an internal task) until the office has written to them on it. Never the description, who works it or its history. Hand `nextCursor` back as `cursor` for the next page.",
        portal: true,
        query: PageRequest,
        responses: {
          200: describeJson("One page of the Customer's tickets.", PortalTicketPage),
        },
      },
      async (c) => {
        const at = pageAt(c.req.valid("query"))
        const tx = c.get("tx")
        const portal = c.get("portal")
        const rows = await tx
          .select(ticketColumns)
          .from(ticket)
          .where(and(reachesTicket(tx, portal), at.after === undefined ? undefined : lt(ticket.id, at.after)))
          .orderBy(desc(ticket.id))
          .limit(fetchLimit(at.limit))
        const page = pageOf(rows, at.limit)
        return c.json({ items: await portalTicketsOf(tx, portal, page.items, now()), nextCursor: page.nextCursor })
      },
    )
    .get(
      "/portal/tickets/:id",
      {
        operationId: "getPortalTicket",
        summary: "One of my tickets, with what the office wrote to me",
        description:
          "One Ticket naming the signed-in Customer, with its thread: the comments the office wrote for the customer to read, oldest first, each its words and when. The office's notes to itself and to a Service Provider are never among them. A ticket outside the fence is the 404 of one that does not exist.",
        portal: true,
        params: IdParam,
        responses: {
          200: describeJson("The ticket and its thread.", PortalTicketDetail),
          404: describeProblem(NO_SUCH_TICKET),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const portal = c.get("portal")
        const rows = await tx
          .select(ticketColumns)
          .from(ticket)
          .where(and(reachesTicket(tx, portal), eq(ticket.id, id)))
          .limit(1)
        const [told] = await portalTicketsOf(tx, portal, rows, now())
        if (told === undefined) throw problem(404, { detail: `No ticket ${id} is yours to see` })
        const written = await tx
          .select({ id: ticketEvent.id, body: ticketEvent.body, sentAt: ticketEvent.recordedAt })
          .from(ticketEvent)
          .where(and(writtenToCustomer(portal.companyId), eq(ticketEvent.ticketId, id)))
          .orderBy(asc(ticketEvent.id))
        const messages = written.flatMap(({ body, sentAt, ...row }) => (body === null ? [] : [{ ...row, body, sentAt: sentAt.toISOString() }]))
        return c.json({ ...told, messages } satisfies PortalTicketDetail)
      },
    )
    .get(
      "/portal/invoices",
      {
        operationId: "listPortalInvoices",
        summary: "My invoices",
        description:
          "One page of the invoices and credit notes the signed-in Customer is the payer of, newest first, whichever Property they charge for and whether or not the Customer still lives there: the label, the day of issue and the due day, the total, what is still owed and whether it is paid. Another payer's documents for the same Property are not among them. Hand `nextCursor` back as `cursor` for the next page.",
        portal: true,
        query: PageRequest,
        responses: {
          200: describeJson("One page of the Customer's documents.", PortalInvoicePage),
        },
      },
      async (c) => {
        const at = pageAt(c.req.valid("query"))
        const tx = c.get("tx")
        const portal = c.get("portal")
        const { companyId } = portal
        const rows = await tx
          .select(invoiceColumns)
          .from(invoice)
          .where(and(reachesInvoice(portal), at.after === undefined ? undefined : lt(invoice.id, at.after)))
          .orderBy(desc(invoice.id))
          .limit(fetchLimit(at.limit))
        const page = pageOf(rows, at.limit)
        const instant = now()
        const standings = await standingsOf(tx, companyId, page.items, (projectId) => projectToday(tx, { companyId, projectId }, () => instant)())
        return c.json(mapPage(page, (row) => portalInvoiceOf(row, standings.get(row.id))))
      },
    )
    .get(
      "/portal/invoices/:id/document",
      {
        operationId: "getPortalInvoiceDocument",
        summary: "One of my invoices as its PDF",
        description:
          "The invoice or credit note as the office sends it: the same file as `GET /invoices/{id}/document`, with its lines, the VAT and how to pay it. The same document answers the same bytes, whose sha256 is the ETag; `If-None-Match` with it answers 304. A document the signed-in Customer is not the payer of is the 404 of one that does not exist.",
        portal: true,
        params: IdParam,
        responses: {
          ...INVOICE_FILE_RESPONSES,
          404: describeProblem(NO_SUCH_INVOICE),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const portal = c.get("portal")
        const [row] = await tx
          .select(invoiceColumns)
          .from(invoice)
          .where(and(reachesInvoice(portal), eq(invoice.id, id)))
          .limit(1)
        if (row === undefined) throw problem(404, { detail: `No invoice ${id} is yours to see` })
        return await answerInvoiceFile(c, tx, portal.companyId, row)
      },
    )
}
