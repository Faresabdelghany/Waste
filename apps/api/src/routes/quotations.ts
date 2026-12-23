// Quotations (M9 of #293, @waste/domain/sales/quotations), under
// `customers.sales`: an offer to a Lead, its lines priced by the Price Engine
// (routes/quotation-pricing.ts), with a validity. `GET`/`POST /quotations`
// list and draft them for an open or qualified lead; `GET`/`PATCH
// /quotations/:id` read one and change a draft's list, cadence, start day,
// validity and notes; `PUT /quotations/:id/lines` replaces a draft's lines
// whole, each priced as it is written. Four commands move it through
// QUOTATION_MOVES: `send` re-prices and freezes the draft, stamps the offer's
// first day (`validFrom`, the project's today) and, where it names a template
// and the lead a Customer, queues it on the delivery log (`queueMessage`, the
// log-only sender); `decline` and `withdraw` close it with a reason; and
// `accept` records who accepted it, when and how, and converts it.
//
// Conversion is one transaction through the registry's own writers, so an
// accepted quotation is held to every rule a form's agreement is: the
// Customer (`createCustomer`, from the lead's details, where the lead names
// none — which asks `customers.contacts` create of the caller beside the
// route's two grants), the Agreement (`createAgreement`, active from the day
// service starts, under the quotation's list, cadence and currency) and one
// Subscription per line (`createSubscription`, from the same day, at the
// line's place). The lead is won and names the customer; the quotation names
// the customer and the agreement. An acceptance outside the offer's validity
// is refused, and so is one whose lines the engine would price otherwise on
// the start day than they were sent at: the office withdraws it and quotes
// again rather than bill a price the prospect never saw. Nothing goes to the
// outbox: the agreement and its subscriptions are written as a form writes
// them, and generation picks them up as it picks up those.
import { AgreementCreate, SubscriptionCreate } from "@waste/contracts/agreements"
import { CustomerCreate } from "@waste/contracts/customers"
import { Page } from "@waste/contracts/pagination"
import { Quotation, QuotationAccept, QuotationAccepted, QuotationCreate, QuotationDecline, QuotationLines, QuotationListQuery, QuotationPatch, QuotationSend, QuotationWithdraw } from "@waste/contracts/sales"
import type { Tx } from "@waste/db/client"
import { queueMessage } from "@waste/db/commands/messaging"
import { nextNumberOf } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { projectCurrency, projectToday } from "@waste/db/query/project-clock"
import { messageTemplate } from "@waste/db/schema/messaging"
import { lead, quotation, quotationLine } from "@waste/db/schema/sales"
import { leadColumns, leadOf, linesOf, quotationColumns, quotationOf, type LeadRow, type QuotationRow } from "@waste/db/shapes/sales"
import { quotationLabel } from "@waste/domain/numbering"
import { refuseUnofferedProduct } from "@waste/domain/registry/catalogue"
import { placeOf, refuseUnservedPlace } from "@waste/domain/registry/served-places"
import { Refused } from "@waste/domain/refusal"
import { acceptanceRefusal, leadMoveOf, leadMoveRefusal, leadNotQuotable, notADraft, priceDrift, quotationMoveOf, quotationMoveRefusal, sendRefusal, type QuotationCommand } from "@waste/domain/sales/quotations"
import { QUOTABLE_LEAD_STATUSES } from "@waste/domain/sales/vocabulary"
import { isOneOf } from "@waste/domain/lists"
import { and, eq } from "drizzle-orm"

import type { Principal } from "../auth/principal"
import { inProjects, requireProject } from "../auth/projects"
import { requireAllowed } from "../auth/require"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { pageAt } from "../pagination"
import { describeProblem, invalidRequest, problem } from "../problem"
import { scoped } from "../scoped"
import { createAgreement, createSubscription, listCurrencyDiffers } from "./agreements"
import { createCustomer, customerOf, getCustomer } from "./customer-writes"
import { labelOfLead, lockedLead } from "./leads"
import { linePriceOf, priceLine, type LineInput, type QuoteContext } from "./quotation-pricing"
import { requireCustomer, requirePriceList, requireProduct, requireProperty, requireSharedCollectionPoint, type Scope } from "./references"

const MODULE = "customers.sales"
const QuotationPage = Page(Quotation)

const { get: getQuotation, locked: lockedQuotation, list: listQuotations } = scoped(quotation, { noun: "quotation", reach: "projects", columns: quotationColumns })
const { find: findLead } = scoped(lead, { noun: "lead", reach: "projects", columns: leadColumns })

export const NOT_A_LEAD = "Not a lead of the projects this account works in"
export const NOT_A_TEMPLATE = "Pick a message template of a project you work in"
export const PROSPECT_NOT_ON_THE_LOG = "The lead names no customer yet, and the delivery log writes to customers: send it without a template, and record how it went as an activity"
export const ACCEPTED_AHEAD = "An acceptance is recorded on or before today on the project's clock"

const labelOf = (row: Pick<QuotationRow, "number">): string => quotationLabel(row.number)

async function answer(tx: Tx, companyId: string, row: QuotationRow): Promise<Quotation> {
  return quotationOf(row, (await linesOf(tx, companyId, [row.id])).get(row.id) ?? [])
}

/** The list a quotation names: the project's, in the project's currency, the agreement's rule (null the project's default, which is). */
async function requireQuoteList(tx: Tx, scope: Scope, priceListId: string | null | undefined, currency: string): Promise<void> {
  const list = await requirePriceList(tx, scope, priceListId)
  if (list !== undefined && list.currency !== currency) throw invalidRequest("body", [{ path: "priceListId", message: listCurrencyDiffers(list.currency, currency) }])
}

/** Who the prospect is to the Price Engine: the customer the lead names, as that customer stands, or the lead itself. */
async function contextOf(tx: Tx, principal: Principal, row: Pick<QuotationRow, "projectId" | "priceListId" | "serviceStartsOn">, prospect: Pick<LeadRow, "kind" | "customerId">, today: string): Promise<QuoteContext> {
  const kind = prospect.customerId === null ? prospect.kind : (await getCustomer(tx, principal, prospect.customerId)).kind
  return { priceListId: row.priceListId, on: row.serviceStartsOn ?? today, customerKind: kind, customerId: prospect.customerId }
}

async function leadOfQuotation(tx: Tx, principal: Principal, row: Pick<QuotationRow, "leadId">): Promise<LeadRow> {
  const found = await findLead(tx, principal, row.leadId)
  if (found === undefined) throw new Error(`quotation's lead ${row.leadId} is not readable beside it; a quotation and its lead share a project`)
  return found
}

/** Every line of a quotation priced again under its context, as it now stands. */
async function reprice(tx: Tx, principal: Principal, row: QuotationRow, context: QuoteContext): Promise<void> {
  const scope = { companyId: principal.companyId, projectId: row.projectId }
  const lines = (await linesOf(tx, principal.companyId, [row.id])).get(row.id) ?? []
  for (const line of lines) {
    const priced = await priceLine(tx, scope, context, line)
    await tx
      .update(quotationLine)
      .set(priced)
      .where(and(eq(quotationLine.companyId, principal.companyId), eq(quotationLine.id, line.id)))
  }
}

async function moved(tx: Tx, principal: Principal, id: string, command: QuotationCommand): Promise<QuotationRow> {
  const current = await lockedQuotation(tx, principal, id)
  if (quotationMoveOf(current.status, command) === null) throw problem(409, { detail: quotationMoveRefusal(labelOf(current), current.status, command) })
  return current
}

async function closed(tx: Tx, principal: Principal, id: string, command: "decline" | "withdraw", reason: string | null): Promise<QuotationRow> {
  const current = await moved(tx, principal, id, command)
  const [row] = await tx
    .update(quotation)
    .set({ status: quotationMoveOf(current.status, command) ?? current.status, closedReason: reason })
    .where(and(eq(quotation.companyId, principal.companyId), eq(quotation.id, id)))
    .returning(quotationColumns)
  return row
}

const placeOfLine = (line: { propertyId?: string | null; sharedCollectionPointId?: string | null }) => ({ propertyId: line.propertyId ?? null, sharedCollectionPointId: line.sharedCollectionPointId ?? null })

export function quotationRoutes(deps: RouteDeps) {
  const { now, jobs } = deps
  const quotationAnswers = (description: string, conflict: string) => ({
    200: describeJson(description, Quotation),
    404: describeProblem("No quotation with that id in the projects this account works in."),
    409: describeProblem(conflict),
  })

  return routes(deps)
    .get(
      "/quotations",
      {
        operationId: "listQuotations",
        summary: "The quotations",
        description: "One page of the Quotations of the projects the caller works in, oldest first (ids are time-ordered), each with its lines and totals. `projectId` narrows it to one of those projects, naming another is refused; `leadId` and `status` narrow it further; expired is a reading of a sent quotation's `validTo`, never a status. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: QuotationListQuery,
        invalid: ["a filter is not of the vocabulary or not an id", "`projectId` is not a project this account works in"],
        responses: { 200: describeJson("One page of quotations.", QuotationPage) },
      },
      async (c) => {
        const { limit, cursor, projectId, leadId, status } = c.req.valid("query")
        const tx = c.get("tx")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const { items, nextCursor } = await listQuotations(
          tx,
          principal,
          pageAt({ cursor, limit }),
          projectId === undefined ? undefined : eq(quotation.projectId, projectId),
          leadId === undefined ? undefined : eq(quotation.leadId, leadId),
          status === undefined ? undefined : eq(quotation.status, status),
        )
        const lines = await linesOf(tx, principal.companyId, items.map((row) => row.id))
        return c.json({ items: items.map((row) => quotationOf(row, lines.get(row.id) ?? [])), nextCursor })
      },
    )
    .post(
      "/quotations",
      {
        operationId: "createQuotation",
        summary: "Draft a quotation",
        description:
          "Drafts a Quotation for an `open` or `qualified` Lead of the projects the caller works in (400 at `leadId` for one it does not reach; 409 for a lead won or lost), in the lead's project and that project's currency, with no lines yet: the list it is priced under (a list of the project in its currency, 400 at `priceListId` otherwise; absent or null the project's default list), the cadence the agreement would bill at (monthly when absent), the day service would start, the first day the offer would no longer stand, and notes. The server numbers it, the company's next, and mints the id.",
        module: MODULE,
        action: "create",
        body: QuotationCreate,
        invalid: ["the body is missing its lead, names a member the server owns (the number, the status, the send, the acceptance), a value outside the vocabulary, a lead this account does not reach, or a price list not the project's or in another currency"],
        responses: {
          201: describeCreated("The quotation as it was drafted.", Quotation),
          409: describeProblem("The lead is won or lost: reopen a lost one first."),
        },
      },
      async (c) => {
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const prospect = await findLead(tx, principal, body.leadId)
        if (prospect === undefined) throw invalidRequest("body", [{ path: "leadId", message: NOT_A_LEAD }])
        const scope = { companyId: principal.companyId, projectId: prospect.projectId }
        const currency = await projectCurrency(tx, principal.companyId, prospect.projectId)
        await requireQuoteList(tx, scope, body.priceListId, currency)
        // The lead is locked so it is not lost or won while a quotation is drafted for it.
        const held = await lockedLead(tx, principal, prospect.id)
        if (!isOneOf(held.status, QUOTABLE_LEAD_STATUSES)) throw problem(409, { detail: leadNotQuotable(labelOfLead(held), held.status) })
        const number = await nextNumberOf(tx, quotation, principal.companyId)
        const [row] = await tx
          .insert(quotation)
          .values({
            id: newId(),
            companyId: principal.companyId,
            projectId: prospect.projectId,
            number,
            leadId: prospect.id,
            currency,
            priceListId: body.priceListId ?? null,
            billingCadence: body.billingCadence,
            serviceStartsOn: body.serviceStartsOn ?? null,
            offeredTo: body.validTo ?? null,
            notes: body.notes ?? null,
          })
          .returning(quotationColumns)
        return created(c, "/quotations", quotationOf(row, []))
      },
    )
    .get(
      "/quotations/:id",
      {
        operationId: "getQuotation",
        summary: "One quotation",
        description: "One Quotation of the projects the caller works in, with its lines — each with its frozen price, or the block reason where the engine gave none, the question it was priced on (which `GET /price-lists/{id}/resolve` answers in full) and the row that won — and its totals.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The quotation.", Quotation),
          404: describeProblem("No quotation with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const tx = c.get("tx")
        const principal = c.get("principal")
        return c.json(await answer(tx, principal.companyId, await getQuotation(tx, principal, c.req.valid("param").id)))
      },
    )
    .patch(
      "/quotations/:id",
      {
        operationId: "patchQuotation",
        summary: "Change a draft quotation",
        description:
          "Changes a draft Quotation's list, cadence, start day, validity or notes; at least one must be given. The lead is its own. A changed list or start day prices every line again. A quotation sent, or closed, is not changed (409): a changed offer is a new quotation.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: QuotationPatch,
        invalid: ["the patch is empty, names a member the caller does not own, a value outside the vocabulary, or a price list not the project's or in another currency"],
        responses: quotationAnswers("The quotation as it now stands, its lines priced again where the list or the start day moved.", "The quotation is not a draft."),
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await lockedQuotation(tx, principal, id)
        if (current.status !== "draft") throw problem(409, { detail: notADraft(labelOf(current), current.status) })
        const scope = { companyId: principal.companyId, projectId: current.projectId }
        if (patch.priceListId !== undefined) await requireQuoteList(tx, scope, patch.priceListId, current.currency)
        const { validTo, ...rest } = patch
        const [row] = await tx
          .update(quotation)
          .set({ ...rest, ...(validTo === undefined ? {} : { offeredTo: validTo }) })
          .where(and(eq(quotation.companyId, principal.companyId), eq(quotation.id, id)))
          .returning(quotationColumns)
        if (patch.priceListId !== undefined || patch.serviceStartsOn !== undefined) {
          const today = await projectToday(tx, scope, now)()
          await reprice(tx, principal, row, await contextOf(tx, principal, row, await leadOfQuotation(tx, principal, row), today))
        }
        return c.json(await answer(tx, principal.companyId, row))
      },
    )
    .put(
      "/quotations/:id/lines",
      {
        operationId: "putQuotationLines",
        summary: "Replace a draft quotation's lines",
        description:
          "Replaces a draft Quotation's lines whole, in the order given, at most fifty: each a product of the project, how many, exactly one place — a property or a shared collection point of the project — and a note. Each is priced as it is written, on the day service would start (today where none is set yet), under the quotation's list in force that day: the customer's kind and id are the customer the lead names, or the lead's own kind; the container type, waste fraction and rate are the product's; the planning area is route planning's that holds the place on the day. A line the engine gives no price carries the block reason, and a quotation with one is not sent. A product no longer offered, or a place no longer served, is refused (409), as a subscription to it would be. An empty set clears the lines.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: QuotationLines,
        invalid: ["a line names no place or two, a product, property or shared collection point not the project's, a product at a place twice, a quantity that is not a positive whole number, or more than fifty lines"],
        responses: quotationAnswers("The quotation as it now stands, with its lines priced.", "The quotation is not a draft, or a line's product is not offered or its place not served."),
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { lines } = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await lockedQuotation(tx, principal, id)
        if (current.status !== "draft") throw problem(409, { detail: notADraft(labelOf(current), current.status) })
        const scope = { companyId: principal.companyId, projectId: current.projectId }
        const statuses = []
        for (const [index, line] of lines.entries()) {
          const product = await requireProduct(tx, scope, line.productId, `lines.${index}.productId`)
          const propertyStatus = await requireProperty(tx, scope, line.propertyId, `lines.${index}.propertyId`)
          const pointStatus = await requireSharedCollectionPoint(tx, scope, line.sharedCollectionPointId, `lines.${index}.sharedCollectionPointId`)
          statuses.push({ product, propertyStatus, pointStatus })
        }
        // Every 400 above, every 409 below (@waste/domain/status-gates).
        for (const { product, propertyStatus, pointStatus } of statuses) {
          refuseUnofferedProduct(product)
          refuseUnservedPlace(placeOf(propertyStatus, pointStatus), "subscription")
        }
        const today = await projectToday(tx, scope, now)()
        const context = await contextOf(tx, principal, current, await leadOfQuotation(tx, principal, current), today)
        await tx.delete(quotationLine).where(and(eq(quotationLine.companyId, principal.companyId), eq(quotationLine.quotationId, id)))
        for (const [index, line] of lines.entries()) {
          const input: LineInput = { productId: line.productId, quantity: line.quantity, ...placeOfLine(line) }
          const priced = await priceLine(tx, scope, context, input)
          await tx.insert(quotationLine).values({ id: newId(), ...scope, quotationId: id, position: index + 1, ...input, note: line.note ?? null, ...priced })
        }
        // The quotation's own row is touched, so its `updatedAt` says when its offer last changed.
        const [row] = await tx
          .update(quotation)
          .set({ notes: current.notes })
          .where(and(eq(quotation.companyId, principal.companyId), eq(quotation.id, id)))
          .returning(quotationColumns)
        return c.json(await answer(tx, principal.companyId, row))
      },
    )
    .post(
      "/quotations/:id/send",
      {
        operationId: "sendQuotation",
        summary: "Send a quotation",
        description:
          "Sends a draft Quotation (409 from anywhere else): its lines are priced again on the start day and frozen, and it is refused (409, in the domain's sentence) without a line, with a line the engine gives no price, without the first day its offer no longer stands or with one not after today, or without the day service would start. Its offer's first day is the project's today, and the caller is who sent it. With `templateId`, a message template of a project the caller works in, it is queued on the delivery log to the Customer the lead names (or `contactId`, one of that customer's contact persons), on the log-only sender; a lead that names no customer yet is not on the log (409), and is sent without a template, its sending recorded as an activity. `sentTo` is the address the message went to, or the lead's e-mail.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: QuotationSend,
        invalid: ["the body names a member it does not take, or a template outside the caller's projects"],
        responses: {
          ...quotationAnswers("The quotation as it was sent.", "The quotation is not a draft, has no line or a line without a price, lacks its validity or start day, the lead names no customer for a template, or the message cannot be queued (its template or contact inactive, or no address)."),
          503: describeProblem("No worker has started on this database yet, so the send queue is not there; nothing was written."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await moved(tx, principal, id, "send")
        if (body.templateId !== undefined) {
          const [template] = await tx
            .select({ id: messageTemplate.id })
            .from(messageTemplate)
            .where(and(eq(messageTemplate.companyId, principal.companyId), inProjects(messageTemplate.projectId, principal), eq(messageTemplate.id, body.templateId)))
            .limit(1)
          if (template === undefined) throw invalidRequest("body", [{ path: "templateId", message: NOT_A_TEMPLATE }])
        }
        const scope = { companyId: principal.companyId, projectId: current.projectId }
        const today = await projectToday(tx, scope, now)()
        const prospect = await leadOfQuotation(tx, principal, current)
        await reprice(tx, principal, current, await contextOf(tx, principal, current, prospect, today))
        const lines = (await linesOf(tx, principal.companyId, [id])).get(id) ?? []
        const refusal = sendRefusal({ lines: lines.map((line) => ({ position: line.position, blocked: line.blockReason !== null })), validTo: current.offeredTo, serviceStartsOn: current.serviceStartsOn, today })
        if (refusal !== null) throw problem(409, { detail: refusal.message })
        let message: { id: string; recipient: string } | null = null
        if (body.templateId !== undefined) {
          if (prospect.customerId === null) throw problem(409, { detail: PROSPECT_NOT_ON_THE_LOG })
          const queued = await queueMessage(tx, jobs.send, { id: newId(), companyId: principal.companyId, templateId: body.templateId, customerId: prospect.customerId, contactId: body.contactId ?? null })
          if (queued.kind === "refused") throw new Refused(queued.refusal)
          message = queued.message
        }
        const [row] = await tx
          .update(quotation)
          .set({ status: "sent", offeredFrom: today, sentAt: now(), sentBy: principal.user.id, sentTo: message?.recipient ?? prospect.email, messageId: message?.id ?? null })
          .where(and(eq(quotation.companyId, principal.companyId), eq(quotation.id, id)))
          .returning(quotationColumns)
        return c.json(await answer(tx, principal.companyId, row))
      },
    )
    .post(
      "/quotations/:id/decline",
      {
        operationId: "declineQuotation",
        summary: "Record a quotation declined",
        description: "Records the prospect's no to a sent Quotation, with their reason (409 from anywhere else). The lead stays where it is: another quotation may follow, or the office loses the lead.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: QuotationDecline,
        invalid: ["the reason is missing or empty"],
        responses: quotationAnswers("The quotation as it now stands.", "The quotation is not sent."),
      },
      async (c) => {
        const tx = c.get("tx")
        const principal = c.get("principal")
        return c.json(await answer(tx, principal.companyId, await closed(tx, principal, c.req.valid("param").id, "decline", c.req.valid("json").reason)))
      },
    )
    .post(
      "/quotations/:id/withdraw",
      {
        operationId: "withdrawQuotation",
        summary: "Withdraw a quotation",
        description: "Withdraws a draft or sent Quotation at the office's word, with a reason where one is given (409 from anywhere else): a changed offer, a price that moved, a mistake. It moves no more.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: QuotationWithdraw,
        invalid: ["the body names a member it does not take, or an empty reason"],
        responses: quotationAnswers("The quotation as it now stands.", "The quotation is accepted, declined or withdrawn already."),
      },
      async (c) => {
        const tx = c.get("tx")
        const principal = c.get("principal")
        return c.json(await answer(tx, principal.companyId, await closed(tx, principal, c.req.valid("param").id, "withdraw", c.req.valid("json").reason ?? null)))
      },
    )
    .post(
      "/quotations/:id/accept",
      {
        operationId: "acceptQuotation",
        summary: "Record a quotation accepted, and convert it",
        description:
          "Records the prospect's acceptance of a sent Quotation — who accepted it, as they signed or said it (`acceptedBy`), the day (`acceptedOn`, no later than today on the project's clock, 400 otherwise) and how it reached the office (`channel`) — and converts it in the same transaction. Refused (409, nothing written) for a quotation not sent, a lead won or lost, an acceptance outside the offer's validity — on or after the day it was sent and before its first day out — and a line the engine now prices otherwise on the start day than it was sent at: withdraw it and quote again. Conversion writes, through the registry's own writes and held to their rules: the Customer from the lead's details where the lead names none (which needs `customers.contacts` create of the caller as well, 403 otherwise; a registration number the company has already is 409); an Agreement numbered `agreementNumber`, active from the start day, under the quotation's list, cadence and currency, paid by `payerCustomerId` or the customer; and one Subscription per line from the same day at its place. The lead is won and names the customer; the quotation is accepted and names the customer and the agreement.",
        module: MODULE,
        action: "edit",
        also: ["customers.agreements", "create"],
        params: IdParam,
        body: QuotationAccept,
        invalid: ["the body is missing a field, names a member it does not take, a value outside the vocabulary, a day after today, or a payer the company does not have"],
        responses: {
          200: describeJson("What the acceptance made: the quotation, the lead, the customer, the agreement and its subscriptions.", QuotationAccepted),
          404: describeProblem("No quotation with that id in the projects this account works in."),
          409: describeProblem("The quotation is not sent, its lead is won or lost, the day is outside the offer's validity, a line's price has moved, or a registry rule refuses the conversion (an agreement number running, a registration number taken, a party inactive, a place no longer served)."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await moved(tx, principal, id, "accept")
        const prospect = await lockedLead(tx, principal, current.leadId)
        if (leadMoveOf(prospect.status, "win") === null) throw problem(409, { detail: leadMoveRefusal(labelOfLead(prospect), prospect.status, "win") })
        const scope = { companyId: principal.companyId, projectId: current.projectId }
        const today = await projectToday(tx, scope, now)()
        if (body.acceptedOn > today) throw invalidRequest("body", [{ path: "acceptedOn", message: ACCEPTED_AHEAD }])
        await requireCustomer(tx, principal.companyId, body.payerCustomerId, "payerCustomerId")
        if (prospect.customerId === null) requireAllowed(principal.grants, "customers.contacts", "create")
        // A sent quotation carries its validity and start day (quotation_sent_shape).
        const validity = { validFrom: current.offeredFrom ?? today, validTo: current.offeredTo ?? today }
        const startsOn = current.serviceStartsOn ?? today
        const outside = acceptanceRefusal(validity, body.acceptedOn)
        if (outside !== null) throw problem(409, { detail: outside })
        const context = await contextOf(tx, principal, current, prospect, today)
        const lines = (await linesOf(tx, principal.companyId, [id])).get(id) ?? []
        for (const line of lines) {
          const fresh = await priceLine(tx, scope, context, line)
          const drift = priceDrift(line.position, linePriceOf(line, current.currency), linePriceOf(fresh, current.currency), startsOn)
          if (drift !== null) throw problem(409, { detail: drift })
        }
        const customerCreated = prospect.customerId === null
        const made = customerCreated
          ? await createCustomer(tx, principal, CustomerCreate.parse({ kind: prospect.kind, name: prospect.name, registrationNumber: prospect.registrationNumber, email: prospect.email, phone: prospect.phone, billingAddress: prospect.billingAddress }))
          : customerOf(await getCustomer(tx, principal, prospect.customerId ?? ""))
        const agreement = await createAgreement(
          tx,
          principal,
          AgreementCreate.parse({ projectId: current.projectId, number: body.agreementNumber, customerId: made.id, payerCustomerId: body.payerCustomerId ?? made.id, status: "active", billingCadence: current.billingCadence, currency: current.currency, priceListId: current.priceListId, validFrom: startsOn }),
        )
        const subscriptions = []
        for (const line of lines) {
          subscriptions.push(await createSubscription(tx, principal, agreement.id, SubscriptionCreate.parse({ productId: line.productId, quantity: line.quantity, ...placeOfLine(line), validFrom: startsOn })))
        }
        const [won] = await tx
          .update(lead)
          .set({ status: "won", customerId: made.id })
          .where(and(eq(lead.companyId, principal.companyId), eq(lead.id, prospect.id)))
          .returning(leadColumns)
        const [row] = await tx
          .update(quotation)
          .set({ status: "accepted", acceptedBy: body.acceptedBy, acceptedOn: body.acceptedOn, acceptanceChannel: body.channel, acceptanceRecordedBy: principal.user.id, customerId: made.id, agreementId: agreement.id })
          .where(and(eq(quotation.companyId, principal.companyId), eq(quotation.id, id)))
          .returning(quotationColumns)
        return c.json({ quotation: await answer(tx, principal.companyId, row), lead: leadOf(won), customer: made, customerCreated, agreement, subscriptions })
      },
    )
}
