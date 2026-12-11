// The billable-event statements, once (Issue #112 §3; #109 §7.24's question
// answered: `packages/db/src/commands/` is where the shared write statements
// live): the one function that writes a `billable_event` row, the reads that
// gather what the resolver needs and run it, and the consumer's correction
// over a pickup's live event.
//
// `recordBillableEvent` is what `POST /billable-events` runs with the
// caller's account, and what the worker's consumer runs with `null` and the
// outbox event's id: the row, in the caller's transaction, and nothing else —
// no history row (the audit log is a reprice's history, ADR-0005) and no
// outbox event (nothing acts on a recording; what Finance publishes is the
// invoice, invoice-writes.ts). It takes `tx`, a company and a project, the
// domain's draft (@waste/domain/finance/from-event's `BillableEventDraft`:
// the kind, the links, what the occurrence was under, the quantity, the
// service date, the resolved price or the block), the manual event's two
// texts, `createdBy`, `sourceEventId` and an id minter, and never a Principal
// or a Context, so a worker with no request in hand can call it. No clock:
// the stamps are the database's and nothing here is published.
//
// `priceDraft` is the whole pricing of one occurrence as statements, in the
// order `reprice` mends the blocks (@waste/domain/finance/pricing's
// `priceOccurrence`): the agreement with its customer's kind — a draft is
// `agreement-draft` and nothing more is read — then the list it is priced
// under in force on the service date, the agreement's own when it names one
// and the project's default otherwise, none being `no-price-list`; then the
// list's rows for the product valid on the day, and the product's VAT rate,
// handed to the domain, which answers the price frozen on the event or
// `no-price-row` or `no-vat-rate`. The manual
// create, `reprice` and the consumer all price through it, so an event is
// priced one way whichever door recorded it.
//
// `liveEventOf` and `cancelLiveEvent` are the consumer's second door (§3,
// "the correction"): the pickup's live `pickup` event — one not cancelled and
// not reversed, read through `eventsFrom` under its row lock — and the
// cancellation with the consumer's reason and no person, which the office's
// `cancel` writes with a person and its own reasons through the same columns.
//
// The row's shape is checked before the insert (`billableEventShapeIssue`):
// the server composes every row itself, so a row that disagrees with its
// kind, its origin or its price is a bug in a route or a job and thrown as
// one, never left for the table's shape checks to answer as a 500 naming a
// constraint. The checks here spell the same rules as the table's, named for
// them.
import type { BillableEvent } from "@waste/contracts/billable-events"
import type { BillableEventDraft } from "@waste/domain/finance/from-event"
import { vatOf } from "@waste/domain/finance/money"
import { weighedLoad } from "@waste/domain/finance/tonnage"
import { priceOccurrence, type PriceLabels, type PriceRow, type PricingOutcome } from "@waste/domain/finance/pricing"
import type { BillableEventKind, BlockReason, CancelReason } from "@waste/domain/finance/vocabulary"
import type { AgreementStatus, CustomerKind } from "@waste/domain/registry/vocabulary"
import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm"

import type { Tx } from "../client"
import type { IdMinter } from "../ids"
import { validOn } from "../query/valid-on"
import { agreement } from "../schema/agreements"
import { product } from "../schema/catalogue"
import { customer } from "../schema/customers"
import { billableEvent, priceList, priceListRow } from "../schema/finance"
import { project } from "../schema/organisation"
import type { Scope } from "../query/project-clock"
import { lockRow } from "./shared"
import { eventColumns, eventOf, eventsFrom, UNNAMED, type EventReading, type EventRow } from "../shapes/billable-events"

/** The agreement as pricing reads it: its standing, its parties, its currency, the list it names, and its customer's kind — the prototype's Customer type, a price row's condition. */
export type AgreementFacts = {
  id: string
  status: AgreementStatus
  customerId: string
  payerCustomerId: string
  currency: string
  priceListId: string | null
  customerKind: CustomerKind
}

/** One agreement of the project with its customer's kind, or undefined when there is none: the first read of every pricing, and what the manual create's override reads its currency from. */
export async function agreementFacts(tx: Tx, scope: Scope, agreementId: string): Promise<AgreementFacts | undefined> {
  const [row] = await tx
    .select({
      id: agreement.id,
      status: agreement.status,
      customerId: agreement.customerId,
      payerCustomerId: agreement.payerCustomerId,
      currency: agreement.currency,
      priceListId: agreement.priceListId,
      customerKind: customer.kind,
    })
    .from(agreement)
    .innerJoin(customer, and(eq(customer.companyId, agreement.companyId), eq(customer.id, agreement.customerId)))
    .where(and(eq(agreement.companyId, scope.companyId), eq(agreement.projectId, scope.projectId), eq(agreement.id, agreementId)))
    .limit(1)
  if (row === undefined) return undefined
  return { ...row, status: row.status, customerKind: row.customerKind }
}

/** The product's VAT rate, or undefined when the product is not the project's: the last read of a pricing, and what the override reads its rate from. */
export async function productFacts(tx: Tx, scope: Scope, productId: string): Promise<{ vatPercent: number | null } | undefined> {
  const [row] = await tx
    .select({ vatPercent: product.vatPercent })
    .from(product)
    .where(and(eq(product.companyId, scope.companyId), eq(product.projectId, scope.projectId), eq(product.id, productId)))
    .limit(1)
  return row
}

/** The list an agreement is priced under, in force on the day: its own when it names one, the project's default otherwise; undefined when neither is in force. */
export async function listInForce(tx: Tx, scope: Scope, agreementsList: string | null, day: string): Promise<{ id: string; currency: string } | undefined> {
  const [row] = await tx
    .select({ id: priceList.id, currency: priceList.currency })
    .from(priceList)
    .where(
      and(
        eq(priceList.companyId, scope.companyId),
        eq(priceList.projectId, scope.projectId),
        agreementsList === null ? eq(priceList.isDefault, true) : eq(priceList.id, agreementsList),
        validOn(priceList, day),
      ),
    )
    .limit(1)
  return row
}

/** The rows of one list for one product valid on the day, in the order they were made: what the resolver judges. */
export async function rowsOn(tx: Tx, companyId: string, listId: string, productId: string, day: string): Promise<PriceRow[]> {
  const rows = await tx
    .select({
      id: priceListRow.id,
      unitPriceMinor: priceListRow.unitPriceMinor,
      planningAreaId: priceListRow.planningAreaId,
      customerKind: priceListRow.customerKind,
      containerTypeId: priceListRow.containerTypeId,
      wasteFractionId: priceListRow.wasteFractionId,
      customerId: priceListRow.customerId,
      validFrom: priceListRow.validFrom,
      validTo: priceListRow.validTo,
      fromQuantity: priceListRow.fromQuantity,
    })
    .from(priceListRow)
    .where(and(eq(priceListRow.companyId, companyId), eq(priceListRow.priceListId, listId), eq(priceListRow.productId, productId), validOn(priceListRow, day)))
    .orderBy(asc(priceListRow.id))
  return rows.map((row) => ({ ...row, customerKind: row.customerKind }))
}

/** What one occurrence is priced with: the agreement and the product it was under, how many, the day, and the conditions a pickup carries — null or absent on a manual or a ticket event. */
export type PricingInput = {
  agreementId: string
  productId: string
  quantity: number
  serviceDate: string
  /** The route's scheme's planning area, the price row's zone. */
  planningAreaId?: string | null
  /** The pickup's container's type. */
  containerTypeId?: string | null
  /** The pickup's fraction on the day. */
  wasteFractionId?: string | null
  /** The quantity a row's tier is judged against (M16b of #293): a window line's measure in its product's unit; absent where the occurrence names none. */
  tierQuantity?: number | null
}

const blocked = (blockReason: BlockReason): PricingOutcome => ({ blockReason, price: null, resolution: null })

/**
 * The whole pricing of one occurrence, as statements: the agreement (a draft
 * is `agreement-draft`, and nothing more is read), the list in force on the
 * service date (none is `no-price-list`), the rows for the product on the
 * day, the product's rate — then the domain's `priceOccurrence`, which
 * answers the price or `no-price-row` or `no-vat-rate`. The agreement and the
 * product are held to the project before this is called (the route's 400s,
 * or the placement the consumer read), so their absence here is a row that
 * went between statements and is thrown.
 */
export async function priceDraft(tx: Tx, scope: Scope, input: PricingInput, labels: PriceLabels = {}): Promise<PricingOutcome> {
  const facts = await agreementFacts(tx, scope, input.agreementId)
  if (facts === undefined) throw new Error(`priceDraft: agreement ${input.agreementId} is not in project ${scope.projectId}; a route holds the agreement it prices under before pricing`)
  if (facts.status === "draft") return blocked("agreement-draft")
  const list = await listInForce(tx, scope, facts.priceListId, input.serviceDate)
  if (list === undefined) return blocked("no-price-list")
  const rows = await rowsOn(tx, scope.companyId, list.id, input.productId, input.serviceDate)
  const priced = await productFacts(tx, scope, input.productId)
  if (priced === undefined) throw new Error(`priceDraft: product ${input.productId} is not in project ${scope.projectId}; a route holds the product it prices before pricing`)
  return priceOccurrence(
    {
      agreement: { status: facts.status },
      priceList: { id: list.id, currency: list.currency, rows },
      product: priced,
      quantity: input.quantity,
      input: {
        on: input.serviceDate,
        planningAreaId: input.planningAreaId ?? null,
        customerKind: facts.customerKind,
        containerTypeId: input.containerTypeId ?? null,
        wasteFractionId: input.wasteFractionId ?? null,
        customerId: facts.customerId,
        quantity: input.tierQuantity ?? null,
      },
    },
    labels,
  )
}

/** The columns of a row as a write composes them, less the ids and the stamps: what the shape rules below judge. */
export type ComposedEvent = {
  kind: BillableEventKind
  agreementId: string | null
  productId: string | null
  quantity: number
  unitPriceMinor: number | null
  netMinor: number | null
  vatPercent: number | null
  vatMinor: number | null
  currency: string | null
  priceListRowId: string | null
  blockReason: BlockReason | null
  routeId: string | null
  pickupId: string | null
  ticketId: string | null
  reversesEventId: string | null
  evidenceProofId: string | null
  visitId: string | null
  unloadId: string | null
  weightKg: number | null
  scaleTicketLineId: string | null
  reminderId: string | null
  subscriptionId: string | null
  sourceEventId: string | null
  createdBy: string | null
  overrideReason: string | null
}

/**
 * The table's shape rules over a composed row, each named for the check it
 * spells, or undefined where the row holds: blocked is unpriced and priced is
 * unblocked with the five price columns null together or none; a priced event
 * names its agreement and its product; the net is the unit price times the
 * quantity, negated on a reversal, and the VAT the domain's `vatOf`; the
 * winning row is traceable unless blocked, a person's or a reversal; a manual
 * event with a person's price and no row carries the reason and nothing else
 * does; a pickup names its route; what each kind names; and a row is a
 * person's or an event's, never both and never neither — a recurring charge,
 * the billing run's, is neither (#291 C2).
 */
export function billableEventShapeIssue(row: ComposedEvent): string | undefined {
  const priced = row.netMinor !== null
  if ((row.blockReason === null) !== priced) return "a blocked event carries no price and a priced one no block reason (billable_event_priced_shape)"
  if ([row.unitPriceMinor, row.vatPercent, row.vatMinor, row.currency].some((value) => (value === null) === priced)) return "the five price columns are null together or none (billable_event_priced_shape)"
  if (row.blockReason === null && (row.agreementId === null || row.productId === null)) return "a priced event names its agreement and its product (billable_event_priced_references)"
  if (priced && row.netMinor !== (row.kind === "reversal" ? -1 : 1) * (row.unitPriceMinor ?? 0) * row.quantity) return "the net is the unit price times the quantity, negated on a reversal (billable_event_amounts_shape)"
  if (priced && row.vatMinor !== vatOf(row.netMinor ?? 0, row.vatPercent ?? 0)) return "the VAT is round(net × rate / 100), half away from zero (billable_event_vat_shape)"
  if (row.priceListRowId === null && row.blockReason === null && row.kind !== "manual" && row.kind !== "reversal" && row.kind !== "reminder-fee") return `a priced ${row.kind} event names the row that won (billable_event_row_shape)`
  if ((row.kind === "manual" && row.priceListRowId === null && row.blockReason === null) !== (row.overrideReason !== null)) return "a manual event priced by hand carries the reason, and nothing else does (billable_event_override_shape)"
  if (row.pickupId !== null && row.routeId === null) return "a pickup is named with its route (billable_event_pickup_shape)"
  if (row.evidenceProofId !== null && row.kind !== "pickup-exception") return "only a Pickup Exception's charge names its evidence (billable_event_evidence_shape)"
  if (row.visitId !== null && row.kind !== "visit") return "only a recycling-centre visit's charge names its visit (billable_event_visit_shape)"
  if ((row.kind === "weight") !== (row.unloadId !== null) || (row.kind === "weight" || row.kind === "scale-ticket") !== (row.weightKg !== null)) return "only a weight charge names its Unload, and it and a window line's charge carry their kilograms (billable_event_weight_shape)"
  if ((row.kind === "scale-ticket") !== (row.scaleTicketLineId !== null)) return "only a window line's charge names its line, and it always does (billable_event_scale_ticket_shape)"
  if ((row.kind === "reminder-fee") !== (row.reminderId !== null)) return "only a reminder fee names its reminder, and it always does (billable_event_reminder_shape)"
  switch (row.kind) {
    case "pickup":
      if (row.pickupId === null || row.ticketId !== null || row.reversesEventId !== null) return "a pickup event names its pickup and no ticket and no reversal (billable_event_kind_shape)"
      break
    case "ticket":
      if (row.ticketId === null || row.pickupId !== null || row.reversesEventId !== null) return "a ticket event names its ticket and no pickup and no reversal (billable_event_kind_shape)"
      break
    case "manual":
      if (row.pickupId !== null || row.ticketId !== null || row.reversesEventId !== null || row.createdBy === null) return "a manual event names neither a pickup nor a ticket nor a reversal, and has its person (billable_event_kind_shape)"
      break
    case "reversal":
      if (row.reversesEventId === null || row.pickupId !== null || row.ticketId !== null || !priced || (row.netMinor ?? 0) > 0) return "a reversal names the event it undoes, nothing of its own, and carries the negated price (billable_event_kind_shape)"
      break
    case "pickup-exception":
      if (row.pickupId === null || row.ticketId !== null || row.reversesEventId !== null) return "a Pickup Exception's charge names its pickup and no ticket and no reversal (billable_event_kind_shape)"
      break
    case "weight":
      if (row.unloadId === null || row.pickupId === null || row.ticketId !== null || row.reversesEventId !== null) return "a weight charge names its Unload and its stop, and no ticket and no reversal (billable_event_kind_shape)"
      break
    case "scale-ticket":
      if (row.scaleTicketLineId === null || row.pickupId !== null || row.ticketId !== null || row.reversesEventId !== null) return "a window line's charge names its line and no pickup, no ticket and no reversal (billable_event_kind_shape)"
      break
    case "visit":
      if (row.visitId === null || row.pickupId !== null || row.ticketId !== null || row.reversesEventId !== null) return "a recycling-centre visit's charge names its visit and no pickup, no ticket and no reversal (billable_event_kind_shape)"
      break
    case "subscription":
      if (row.subscriptionId === null || row.pickupId !== null || row.ticketId !== null || row.reversesEventId !== null) return "a recurring charge names its subscription and no pickup, no ticket and no reversal (billable_event_kind_shape)"
      if (row.createdBy !== null || row.sourceEventId !== null) return "a recurring charge is the billing run's: no person and no outbox event (billable_event_origin_shape)"
      return undefined
    case "job":
      if (row.pickupId === null || row.ticketId !== null || row.reversesEventId !== null) return "a job names its stop and no ticket and no reversal (billable_event_kind_shape)"
      break
    case "reminder-fee":
      if (row.pickupId !== null || row.ticketId !== null || row.reversesEventId !== null) return "a reminder fee names its reminder and no pickup, no ticket and no reversal (billable_event_kind_shape)"
      if (row.createdBy !== null || row.sourceEventId !== null) return "a reminder fee is the dunning sweep's: no person and no outbox event (billable_event_origin_shape)"
      return undefined
    case "hire":
      // Its placement and container are the table's to hold (billable_event_kind_shape, billable_event_charge_shape), written beside the composed row.
      if (row.subscriptionId === null || row.pickupId !== null || row.ticketId !== null || row.reversesEventId !== null) return "a hire names its subscription and no pickup, no ticket and no reversal (billable_event_kind_shape)"
      if (row.createdBy !== null || row.sourceEventId !== null) return "a hire is the billing run's: no person and no outbox event (billable_event_origin_shape)"
      return undefined
  }
  if ((row.createdBy === null) !== (row.sourceEventId !== null)) return "an event is a person's or the consumer's, never both and never neither (billable_event_origin_shape)"
  return undefined
}

export type RecordBillableEventInput = {
  companyId: string
  projectId: string
  /** The occurrence as the domain drafted it, or as the office's body spells a manual one. */
  draft: BillableEventDraft
  /** A manual event's two texts — the person's reason for a price of their own, and the note; null on the consumer's. */
  overrideReason: string | null
  note: string | null
  /** The caller's account, or null for the consumer's event. */
  createdBy: string | null
  /** The outbox event the consumer made it from, or null for a person's. */
  sourceEventId: string | null
  /** Mints the row's id: the API's process minter, or the worker's. */
  newId: IdMinter
}

/** The reason a project's own hold for review writes (M14 of #293), with no person. */
export const HELD_FOR_REVIEW = "Held for review: the project holds its hires and jobs"

/** Whether a project holds its hires and jobs for the office's review as they are charged (M14 of #293). */
export async function holdsForReview(tx: Tx, scope: Scope): Promise<boolean> {
  const [row] = await tx
    .select({ holds: project.holdForReview })
    .from(project)
    .where(and(eq(project.companyId, scope.companyId), eq(project.id, scope.projectId)))
    .limit(1)
  return row?.holds ?? false
}

/** Whether an event is held as it is charged (M14 of #293): a priced job or hire of a project that holds for review; never a blocked one, which is not ready to hold back. The one rule the consumer, the run's mint, its preview and a reprice share. */
export const heldWhenCharged = (holds: boolean, kind: BillableEventKind, blockReason: string | null): boolean => holds && (kind === "job" || kind === "hire") && blockReason === null

/** The hold such an event is written with: the database's clock, no person, the project's reason; none for any other. */
export const autoHold = (holds: boolean, kind: BillableEventKind, blockReason: BlockReason | null): { heldAt: SQL; holdReason: string } | Record<string, never> =>
  heldWhenCharged(holds, kind, blockReason) ? { heldAt: sql`now()`, holdReason: HELD_FOR_REVIEW } : {}

/** `autoHold` with the project's choice read here, and read only where the kind and the price could be held. */
export async function autoHoldOf(tx: Tx, scope: Scope, kind: BillableEventKind, blockReason: BlockReason | null): Promise<{ heldAt: SQL; holdReason: string } | Record<string, never>> {
  return heldWhenCharged(true, kind, blockReason) ? autoHold(await holdsForReview(tx, scope), kind, blockReason) : {}
}

/**
 * Records one billable event: the row, in the caller's transaction, its
 * shape checked before the insert. A job of a project that holds
 * for review (M14 of #293) is written held, with no person. Answers the row and the `BillableEvent`
 * as the route answers it — `blocked` or `ready`, since no line and no
 * reversal can name a row just written.
 */
export async function recordBillableEvent(tx: Tx, input: RecordBillableEventInput): Promise<{ row: EventRow; answered: BillableEvent }> {
  const { draft } = input
  const { price } = draft
  const { proofId, ...links } = draft.links
  const composed: ComposedEvent = {
    kind: draft.kind,
    agreementId: draft.agreementId,
    productId: draft.productId,
    quantity: draft.quantity,
    unitPriceMinor: price?.unitPriceMinor ?? null,
    netMinor: price?.netMinor ?? null,
    vatPercent: price?.vatPercent ?? null,
    vatMinor: price?.vatMinor ?? null,
    currency: price?.currency ?? null,
    priceListRowId: price?.priceListRowId ?? null,
    blockReason: draft.blockReason,
    ...links,
    evidenceProofId: proofId,
    weightKg: draft.weightKg ?? null,
    subscriptionId: draft.subscriptionId,
    sourceEventId: input.sourceEventId,
    createdBy: input.createdBy,
    overrideReason: input.overrideReason,
  }
  const issue = billableEventShapeIssue(composed)
  if (issue !== undefined) throw new Error(`billable event: ${issue}`)
  const [row] = await tx
    .insert(billableEvent)
    .values({
      id: input.newId(),
      companyId: input.companyId,
      projectId: input.projectId,
      ...composed,
      serviceDate: draft.serviceDate,
      note: input.note,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
      ...(await autoHoldOf(tx, { companyId: input.companyId, projectId: input.projectId }, draft.kind, draft.blockReason)),
    })
    .returning(eventColumns)
  return { row, answered: eventOf({ ...row, ...UNNAMED }) }
}

/** `billable_event_source_event_id_idx`: one row of a kind per outbox event, reversals aside, the consumer's idempotency key for a record (#293 M5). */
export const ONE_ROW_PER_SOURCE_EVENT = "billable_event_source_event_id_idx"

/** `billable_event_reverses_event_id_idx`: an event is reversed once, the consumer's idempotency key for a reversal (#293 M5). */
export const ONE_REVERSAL_PER_EVENT = "billable_event_reverses_event_id_idx"

/** The consumer's event of a kind already recorded from an outbox event, with its reading; undefined when the event has made no such row yet. */
export async function eventBySource(tx: Tx, companyId: string, sourceEventId: string, kind: BillableEventKind): Promise<EventReading | undefined> {
  const [row] = await eventsFrom(tx, companyId)
    .query.where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.sourceEventId, sourceEventId), eq(billableEvent.kind, kind)))
    .limit(1)
  return row
}

/** The reversal of an event already recorded, with its reading; undefined while the event stands unreversed. */
export async function reversalOfEvent(tx: Tx, companyId: string, reversesEventId: string): Promise<EventReading | undefined> {
  const [row] = await eventsFrom(tx, companyId)
    .query.where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.reversesEventId, reversesEventId)))
    .limit(1)
  return row
}

/** The kinds a stop's completion records: a pickup's charge, or a job. */
export const STOP_EVENT_KINDS: readonly BillableEventKind[] = ["pickup", "job"]

/** The kind a stop's Pickup Exception records (#293 M5), read apart from the stop's own. */
export const EXCEPTION_EVENT_KINDS: readonly BillableEventKind[] = ["pickup-exception"]

/**
 * A pickup's live event of the kinds asked — by default the stop's own, its
 * `pickup` charge or a `job` (M14 of #293), whichever its
 * completion recorded — not cancelled and not reversed: `ready`,
 * `blocked` or `invoiced` in the reading's words, since an invoiced event is
 * the one a correction reverses — under its row lock, so the consumer that
 * judges it and then stamps or reverses it does so against what it read: two
 * workers on one pickup's correction take turns here, and the second finds
 * the cancellation or the reversal already there. Undefined when the pickup
 * has none (never charged for, or its event already cancelled or reversed).
 * One at most of each kind: a pickup's completion records one event, and a
 * correction to `completed` records one only where none is live; its
 * Pickup Exception's charge (#293 M5, `EXCEPTION_EVENT_KINDS`) is read the
 * same way, apart, so neither is ever taken for the other.
 */
export async function liveEventOf(tx: Tx, companyId: string, pickup: { routeId: string; pickupId: string }, kinds: readonly BillableEventKind[] = STOP_EVENT_KINDS): Promise<EventReading | undefined> {
  const { query, reversing } = eventsFrom(tx, companyId)
  const rows = await query
    .where(and(eq(billableEvent.companyId, companyId), inArray(billableEvent.kind, kinds), eq(billableEvent.routeId, pickup.routeId), eq(billableEvent.pickupId, pickup.pickupId), isNull(billableEvent.cancelledAt), isNull(reversing.id)))
    .orderBy(asc(billableEvent.id))
  const [live] = rows
  if (live === undefined) return undefined
  await lockRow(tx, billableEvent, { companyId, id: live.id })
  // What the lock let through: the row as it stands now, its reading re-read after the wait.
  const [current] = await eventsFrom(tx, companyId).query.where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.id, live.id))).limit(1)
  if (current === undefined || current.cancelledAt !== null || current.reversalId !== null) return undefined
  return current
}

/**
 * A Site Visit's live `visit` event (#393), not cancelled and not reversed,
 * under its row lock as a pickup's is (`liveEventOf`); undefined where the
 * visit has none — never charged, or its charge already cancelled or
 * reversed. A visit is charged once, so there is one at most.
 */
export async function liveVisitEventOf(tx: Tx, companyId: string, visitId: string): Promise<EventReading | undefined> {
  const { query, reversing } = eventsFrom(tx, companyId)
  const [live] = await query
    .where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.kind, "visit"), eq(billableEvent.visitId, visitId), isNull(billableEvent.cancelledAt), isNull(reversing.id)))
    .orderBy(asc(billableEvent.id))
    .limit(1)
  if (live === undefined) return undefined
  await lockRow(tx, billableEvent, { companyId, id: live.id })
  const [current] = await eventsFrom(tx, companyId).query.where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.id, live.id))).limit(1)
  if (current === undefined || current.cancelledAt !== null || current.reversalId !== null) return undefined
  return current
}

/**
 * An Unload's live `weight` events (O28 of #290), not cancelled and not
 * reversed, each under its row lock as a pickup's is, in id order; empty
 * where the Unload has none — never charged, or every charge already
 * cancelled or reversed. One approval charges each stop it carried once.
 */
export async function liveWeightEventsOf(tx: Tx, companyId: string, unloadId: string): Promise<EventReading[]> {
  const { query, reversing } = eventsFrom(tx, companyId)
  const rows = await query
    .where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.kind, "weight"), eq(billableEvent.unloadId, unloadId), isNull(billableEvent.cancelledAt), isNull(reversing.id)))
    .orderBy(asc(billableEvent.id))
  const live: EventReading[] = []
  for (const row of rows) {
    await lockRow(tx, billableEvent, { companyId, id: row.id })
    const [current] = await eventsFrom(tx, companyId).query.where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.id, row.id))).limit(1)
    if (current !== undefined && current.cancelledAt === null && current.reversalId === null) live.push(current)
  }
  return live
}

/** `billable_event_weight_charge_idx`: one weight charge per outbox event and stop (O28 of #290), the consumer's idempotency key for a weight record. */
export const ONE_WEIGHT_CHARGE_PER_STOP = "billable_event_weight_charge_idx"

/** The consumer's weight charge of a stop already recorded from an outbox event, with its reading; undefined when the event has made none for the stop yet. */
export async function weightChargeBySource(tx: Tx, companyId: string, sourceEventId: string, pickupId: string): Promise<EventReading | undefined> {
  const [row] = await eventsFrom(tx, companyId)
    .query.where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.sourceEventId, sourceEventId), eq(billableEvent.kind, "weight"), eq(billableEvent.pickupId, pickupId)))
    .limit(1)
  return row
}

/**
 * A weight charge priced again (O28 of #290): its share's kilograms at the
 * day's price per tonne, under the conditions its stop carries — the
 * resolver through `priceDraft` for one tonne's rate, then the weighed load's
 * amount; `amount-too-large` where that does not fit the event's columns.
 */
export async function priceWeightCharge(tx: Tx, scope: Scope, input: Omit<PricingInput, "quantity"> & { weightKg: number }, labels: PriceLabels = {}): Promise<PricingOutcome> {
  const { weightKg, ...pricing } = input
  const outcome = await priceDraft(tx, scope, { ...pricing, quantity: 1 }, labels)
  if (outcome.price === null) return outcome
  const load = weighedLoad(outcome.price, weightKg)
  return load === null ? { blockReason: "amount-too-large", price: null, resolution: outcome.resolution } : { ...outcome, price: load }
}

/**
 * The consumer's cancellation (§3): the live event stamped with the
 * database's clock, no person, and the reason the domain gave — the
 * `pickup-corrected` the office's `cancel` refuses to take. Answers the row
 * as stamped, with the reading it had: a cancelled event may be invoiced,
 * which is what the office's `cancel` refuses and the domain never asks for,
 * so the caller has judged that before coming here. Idempotent by the
 * reading: a row already cancelled is answered as it stands.
 */
export async function cancelLiveEvent(tx: Tx, companyId: string, live: EventReading, reason: CancelReason): Promise<BillableEvent> {
  if (live.cancelledAt !== null) return eventOf(live)
  const [row] = await tx
    .update(billableEvent)
    .set({ cancelledAt: sql`now()`, cancelledBy: null, cancelReason: reason })
    .where(and(eq(billableEvent.companyId, companyId), eq(billableEvent.id, live.id)))
    .returning(eventColumns)
  if (row === undefined) throw new Error(`cancelLiveEvent: billable event ${live.id} went between statements`)
  return eventOf({ ...row, invoiceLineId: live.invoiceLineId, reversalId: live.reversalId })
}
