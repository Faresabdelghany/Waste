// Finance & Contracting (Issue #112, ADR-0001, ADR-0003, ADR-0005): what the
// work is worth and to whom. The Price List a customer is priced under and
// its rows; the Service Area a provider is awarded, with its two sets and the
// Assignment that says who holds it when, and the provider's prices under an
// assignment; the Billable Event a completed pickup or a resolved ticket
// becomes; the Billing Run that turns the ready ones into Invoices, the
// payers it excluded, the invoices and their lines; the Settlement that says
// what the company owes a provider for a period, its lines and its history;
// and the weight review, the judgement of an Unload's weight that Execution
// deferred here. Sixteen tables, every one a Project's (a Company prices,
// awards and invoices inside a Project, whose currency and timezone the rows
// read), every one fenced; eleven spread `timestamps` and carry the trigger,
// five — the exclusions, the invoice, its lines, the settlement's history and
// the weight review — spread `recorded` and are ledgers whose file revokes
// UPDATE and DELETE from the API role (sql/append-only.ts). Every enum column
// is text under `oneOf` over a tuple of @waste/domain/finance/vocabulary, or,
// where the value is the Registry's — a customer kind — over its tuple.
//
// Six tables are effective-dated, with `validity`, `validPeriod` and one
// `excludeOverlapping` each in the migration: one list of a code in force at
// a time (`price_list_no_overlap` over the project and the code), one row of
// a list, a product and a condition set (`price_list_row_no_overlap`, keyed
// on `condition_key`, the generated column that makes the five nullable
// conditions one NOT NULL value the constraint can hold — `subscription.
// location_id`'s device — so a scheduled price change is the next row and a
// default row and a zone row of one product coexist), one area of a code
// (`service_area_no_overlap`), one provider holding an area
// (`service_area_assignment_no_overlap`), one price of an assignment and a
// product (`service_provider_price_no_overlap`, an indexation being a new row
// the fee on a day is a `validOn` read of, the chain through
// `indexed_from_id`), and one settlement of an assignment over a period
// (`settlement_no_overlap`: a settlement's period is the `validity` set, its
// end required by `settlement_period_closed`, since a settlement without an
// end is not a period). Containment — a row inside its list, an assignment
// inside its area, a price inside its assignment — is the API's, under the
// parent's row lock (routes/periods.ts), since Postgres cannot say it across
// rows without a trigger; a settlement's period is not held inside its
// assignment's (§7.16).
//
// `billable_event` is current state and deliberately not a ledger: a blocked
// event is repriced in place once the office has mended the list, and a
// ready one is cancelled by stamping it. Its status is a reading and never a
// column (@waste/domain/finance/readings): blocked is a block reason,
// cancelled a stamp, invoiced an `invoice_line` naming it, reversed a
// `reversal` event naming it, ready none of those. Ten shape checks hold the
// columns to what the row is — the price frozen as resolved on `service_date`
// and its five columns null together or none (`_priced_shape`), the net the
// unit price times the quantity with a reversal's sign (`_amounts_shape`),
// the VAT the domain's `vatOf` as SQL (`_vat_shape`, `round(net * pct /
// 100.0)`, held to the domain by a test) — both cast before they multiply
// since 0028, the amounts to bigint and the VAT's net to numeric, so a row
// whose amounts fit their columns never overflows an `integer` product in
// its own check (#314) — the winning row traceable unless blocked or a
// manual or a reversal (`_row_shape`), a manual event with a person's price
// carrying the reason (`_override_shape`), a pickup naming its
// route (`_pickup_shape`, since Postgres leaves a composite key with a null
// member unchecked), what each kind names (`_kind_shape`, one CASE), a
// person's or an event's (`_origin_shape`), a cancellation's stamps together
// (`_cancel_shape`) — and `billable_event_source_event_id_idx` is the
// consumer's idempotency key, one row per outbox event, a soft uuid on the
// ticket's precedent.
//
// `invoice` is a ledger because "invoice number and original issued content
// are immutable": the row is written once by the run or the credit command
// and nothing updates it, a credit note being an invoice of `kind =
// credit-note` naming the invoice it credits, and "sent" the export's own
// row. Its `number` comes from the company's third counter
// (`organisation.ts`, `next_invoice_number`), one number per document under
// the company's row lock, so the series is unbroken; `INV-26007188` is the
// contracts' presentation. `invoice_line_billable_event_id_idx` is the
// database's word behind the run's selection: an event is on one line of one
// invoice. A credit line names the line it credits (`invoice_line_source_
// exactly_one`), copies its product, unit price and rate, and is never
// positive; an event's line may be negative, since a reversal is one.
//
// `settlement` is the row the database holds and `settlement_event` the
// ledger nobody rewrites — the Vehicle Allocation's pattern — with
// `settlement_stamps_shape` holding the instants to the status and
// `settlement_event_reason_shape` giving a reopening its reason.
// `settlement_line` is the calculation, replaced whole on every `calculate`,
// an unpriced line (no provider price covering the product on the day)
// blocking `close`. `weight_review` is one row per decision on an Unload's
// weight through `unload_project_key`, which this migration adds; a
// correction names the new Unload row it wrote and never the reviewed one.
//
// `ticket_kind_product` (#291 C3, migration 0033) is a project's charge for
// a ticket kind's work: the product a completed ticket of the kind is charged
// at when its completion names none, one per kind, replaced whole as the
// project's set (`PUT /ticket-charges`). Not effective-dated: the consumer
// reads it when the ticket's completion arrives, and an event recorded keeps
// the product it was priced at.
import type { InvoiceParties } from "@waste/domain/finance/invoice-document"
import { PAYMENT_REFERENCE_PATTERN } from "@waste/domain/finance/payment"
import { PAYEE_ACCOUNT_PATTERN } from "@waste/domain/finance/refunds"
import type { SettlementStatementLine, SettlementStatementParties } from "@waste/domain/finance/settlement-statement"
import { BILLABLE_EVENT_KINDS, BILLING_RUN_STATUSES, BLOCK_REASONS, CANCEL_REASONS, CREDIT_REASONS, EXCLUSION_REASONS, INDEX_BASES, INVOICE_KINDS, PAYMENT_SOURCES, REFUND_REASONS, SETTLEMENT_EVENT_KINDS, SETTLEMENT_STATUSES, WEIGHT_REVIEW_DECISIONS } from "@waste/domain/finance/vocabulary"
import { CUSTOMER_KINDS } from "@waste/domain/registry/vocabulary"
import { TICKET_KINDS } from "@waste/domain/resolution/vocabulary"
import { sql } from "drizzle-orm"
import { bigint, boolean, check, date, index, integer, jsonb, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { userAccount } from "./access"
import { agreement, subscription } from "./agreements"
import { containerType, product, wasteFraction } from "./catalogue"
import { containerServicePlacement } from "./containers"
import { exactlyOne, oneOf, positive } from "./checks"
import { id, projectScoped, recorded, timestamps, validity, validPeriod } from "./columns"
import { customer } from "./customers"
import { pickup, route, unload } from "./execution"
import { message } from "./messaging"
import { company, project, serviceProvider } from "./organisation"
import { planningArea } from "./planning-areas"
import { policies } from "./policies"
import { companyReference, projectKey, projectReference, tenantIndex, tenantReference, tenantUnique, type ProjectTable } from "./references"
import { ticket, ticketType } from "./resolution"
import { scaleTicketLine } from "./scale-house"
import { siteVisit } from "./site-visits"
import { wms } from "./wms"

const instant = () => timestamp({ withTimezone: true })
/** A document's or a settlement's total: a `bigint` read as a number, since twenty-one million kroner a line is enough for a line and not for a year's invoices. */
const total = () => bigint({ mode: "number" })

export const priceList = wms.table(
  "price_list",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    /** The stable code a person quotes: `PL-CPH-2026`. Set once; one list of a code in force at a time. */
    code: text().notNull(),
    name: text().notNull(),
    /** ISO 4217; every row's amount is in it. A default list is in its project's currency and an agreement's list in the agreement's. */
    currency: text().notNull(),
    /** The list an agreement without one is priced under: one per project, whatever its period. */
    isDefault: boolean().notNull().default(false),
    notes: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectKey(t),
    validPeriod(t),
    // One default list per project, whatever its period: a new tariff year is new rows in it, not a second default list.
    uniqueIndex(tableObjectName(t.companyId.table, "default_idx", "priceList")).on(t.companyId, t.projectId).where(sql`${t.isDefault}`),
    // A name may return with a later period, so it is indexed and not unique.
    tenantIndex(t, t.projectId, t.name),
  ],
)

export const priceListPolicies = policies(priceList, { audited: {} })

export const priceListRow = wms.table(
  "price_list_row",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    priceListId: uuid().notNull(),
    productId: uuid().notNull(),
    /** Per the product's unit, in the list's currency; a free service is a price of zero, not a missing row. */
    unitPriceMinor: integer().notNull(),
    /** The prototype's Zone: a price that holds inside one operational area, matched against the route's scheme's planning area. */
    planningAreaId: uuid(),
    /** The prototype's Customer type, as the Registry spells it; matched against the agreement's customer. */
    customerKind: text({ enum: CUSTOMER_KINDS }),
    containerTypeId: uuid(),
    wasteFractionId: uuid(),
    /** The negotiated row: it matches its customer alone and always wins for them. */
    customerId: uuid(),
    note: text(),
    /** The row this one was indexed from (#291 C8); null on a row written by hand. */
    indexedFromId: uuid(),
    /** What the indexation was: `CPI 2027`. */
    indexLabel: text(),
    /** 320 for +3.2 %; a negative figure is a deflator. */
    indexBasisPoints: integer(),
    /** A quantity tier (M16b of #293): the row applies from this many of its product's unit; null for a row of any quantity, judged as every row was before tiers. Part of the row's key beside its conditions, so a list may hold one row per tier. */
    fromQuantity: integer(),
    /** The condition set as one NOT NULL value the exclusion constraint can key on, since a nullable column may not be in its key. Never on the wire. */
    conditionKey: text()
      .notNull()
      .generatedAlwaysAs(sql`coalesce("planning_area_id"::text, '') || '/' || coalesce("customer_kind", '') || '/' || coalesce("container_type_id"::text, '') || '/' || coalesce("waste_fraction_id"::text, '') || '/' || coalesce("customer_id"::text, '')`),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.priceListId], priceList),
    projectReference(t, [t.productId], product),
    projectReference(t, [t.planningAreaId], planningArea),
    tenantReference(t, [t.containerTypeId], containerType),
    tenantReference(t, [t.wasteFractionId], wasteFraction),
    tenantReference(t, [t.customerId], customer),
    projectReference(t, [t.indexedFromId], t as ProjectTable),
    projectKey(t),
    validPeriod(t),
    oneOf(t.customerKind),
    check(tableObjectName(t.id.table, "unit_price_not_negative", "priceListRow"), sql`${t.unitPriceMinor} >= 0`),
    positive(t.fromQuantity),
    // The three index columns are null together or none of them, and a row is not indexed from itself; a null passes the last, as the provider price's shape.
    check(
      tableObjectName(t.id.table, "index_shape", "priceListRow"),
      sql`(${t.indexedFromId} is null) = (${t.indexLabel} is null) and (${t.indexedFromId} is null) = (${t.indexBasisPoints} is null) and ${t.indexedFromId} <> ${t.id}`,
    ),
    // The resolver's read: the rows of a list for a product.
    tenantIndex(t, t.priceListId, t.productId),
    tenantIndex(t, t.productId),
    tenantIndex(t, t.planningAreaId),
    tenantIndex(t, t.containerTypeId),
    tenantIndex(t, t.wasteFractionId),
    tenantIndex(t, t.customerId),
    tenantIndex(t, t.indexedFromId),
  ],
)

export const priceListRowPolicies = policies(priceListRow, { audited: { parent: priceListRow.priceListId } })

export const serviceArea = wms.table(
  "service_area",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    /** The award's code as the contract spells it: `CA-Ø-2`. Set once; one area of a code in force at a time. */
    code: text().notNull(),
    name: text().notNull(),
    /** The contract's own boundary text: the authoritative legal boundary, where the planning areas are the operational geography. */
    boundaryText: text().notNull(),
    notes: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectKey(t),
    validPeriod(t),
    tenantIndex(t, t.projectId, t.name),
  ],
)

export const serviceAreaPolicies = policies(serviceArea, { audited: {} })

export const serviceAreaPlanningArea = wms.table(
  "service_area_planning_area",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    serviceAreaId: uuid().notNull(),
    planningAreaId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaId], serviceArea),
    projectReference(t, [t.planningAreaId], planningArea),
    // One membership per planning area in an area; named for what it holds, like the other sets.
    unique(tableObjectName(t.companyId.table, "membership_key", "serviceAreaPlanningArea")).on(t.companyId, t.serviceAreaId, t.planningAreaId),
    tenantIndex(t, t.projectId),
    // The provider predicate's probe: which areas name this planning area.
    tenantIndex(t, t.planningAreaId),
  ],
)

export const serviceAreaPlanningAreaPolicies = policies(serviceAreaPlanningArea, { audited: { parent: serviceAreaPlanningArea.serviceAreaId } })

export const serviceAreaWasteFraction = wms.table(
  "service_area_waste_fraction",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    serviceAreaId: uuid().notNull(),
    wasteFractionId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaId], serviceArea),
    tenantReference(t, [t.wasteFractionId], wasteFraction),
    unique(tableObjectName(t.companyId.table, "membership_key", "serviceAreaWasteFraction")).on(t.companyId, t.serviceAreaId, t.wasteFractionId),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.wasteFractionId),
  ],
)

export const serviceAreaWasteFractionPolicies = policies(serviceAreaWasteFraction, { audited: { parent: serviceAreaWasteFraction.serviceAreaId } })

export const serviceAreaAssignment = wms.table(
  "service_area_assignment",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    serviceAreaId: uuid().notNull(),
    /** The company's provider that holds the area over the period; a transfer is a new row. */
    serviceProviderId: uuid().notNull(),
    notes: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaId], serviceArea),
    tenantReference(t, [t.serviceProviderId], serviceProvider),
    projectKey(t),
    validPeriod(t),
    // The provider's own read, and the predicate's probe.
    tenantIndex(t, t.serviceProviderId),
  ],
)

export const serviceAreaAssignmentPolicies = policies(serviceAreaAssignment, { audited: { parent: serviceAreaAssignment.serviceAreaId } })

export const serviceProviderPrice = wms.table(
  "service_provider_price",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    /** The award priced: provider and area at once. */
    serviceAreaAssignmentId: uuid().notNull(),
    productId: uuid().notNull(),
    /** The contractually locked bid: set on the first row of a chain, copied onto every indexed row, never patched. */
    bidMinor: integer().notNull(),
    /** The current fee, per the product's unit, in the project's currency. */
    unitPriceMinor: integer().notNull(),
    /** ISO 4217, the project's; set once on the first row of a chain and copied onto every indexed row. */
    currency: text().notNull(),
    /** The row this one was indexed from; null on the first row of a chain. */
    indexedFromId: uuid(),
    /** What the indexation was: `CPI`. */
    indexLabel: text(),
    /** 500 for +5 %; a negative figure is a deflator. */
    indexBasisPoints: integer(),
    /** What was multiplied: the bid, or the fee it replaced. */
    indexBase: text({ enum: INDEX_BASES }),
    notes: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaAssignmentId], serviceAreaAssignment),
    projectReference(t, [t.productId], product),
    projectReference(t, [t.indexedFromId], t as ProjectTable),
    projectKey(t),
    validPeriod(t),
    oneOf(t.indexBase),
    check(tableObjectName(t.id.table, "bid_not_negative", "serviceProviderPrice"), sql`${t.bidMinor} >= 0`),
    check(tableObjectName(t.id.table, "unit_price_not_negative", "serviceProviderPrice"), sql`${t.unitPriceMinor} >= 0`),
    // The four index columns are null together or none of them, and a row is not indexed from itself; a null passes the last, like a ticket's parent.
    check(
      tableObjectName(t.id.table, "index_shape", "serviceProviderPrice"),
      sql`(${t.indexedFromId} is null) = (${t.indexLabel} is null) and (${t.indexedFromId} is null) = (${t.indexBasisPoints} is null) and (${t.indexedFromId} is null) = (${t.indexBase} is null) and ${t.indexedFromId} <> ${t.id}`,
    ),
    // The settlement's read: the prices of an assignment for a product. `tenantIndex` would derive a name of 64 bytes, which names.ts refuses, so it is named for what it holds.
    index(tableObjectName(t.companyId.table, "assignment_product_idx", "serviceProviderPrice")).on(t.companyId, t.serviceAreaAssignmentId, t.productId),
    tenantIndex(t, t.productId),
    tenantIndex(t, t.indexedFromId),
  ],
)

export const serviceProviderPricePolicies = policies(serviceProviderPrice, { audited: { parent: serviceProviderPrice.serviceAreaAssignmentId } })

export const billableEvent = wms.table(
  "billable_event",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    kind: text({ enum: BILLABLE_EVENT_KINDS }).notNull(),
    /** The day the occurrence is priced and billed on: the pickup's route's service date, the ticket's closing day on the project's clock, the person's word on a manual event. */
    serviceDate: date().notNull(),
    /** What the occurrence was under; null where the block reason says why. The customer and the payer are reached through the agreement, never copied. */
    agreementId: uuid(),
    subscriptionId: uuid(),
    productId: uuid(),
    /** In the product's unit; 1 for a pickup and a ticket. */
    quantity: integer().notNull(),
    /** The price as resolved on the service date, frozen: a row repriced later does not move an event already priced. */
    unitPriceMinor: integer(),
    netMinor: integer(),
    vatPercent: integer(),
    vatMinor: integer(),
    currency: text(),
    /** The row that won, so the selected price stays traceable; none on a manual event with a person's price, and none on a reversal. */
    priceListRowId: uuid(),
    /** Why the event is not ready; cleared by `reprice`. */
    blockReason: text({ enum: BLOCK_REASONS }),
    /** The pickup of the route, for a `pickup` event. */
    routeId: uuid(),
    pickupId: uuid(),
    /** The resolved ticket a `ticket` event charges for. */
    ticketId: uuid(),
    /** On a `reversal`: the invoiced event it undoes. */
    reversesEventId: uuid(),
    /** On a `pickup-exception` (#293 M5): the proof that recorded the exception — the driver's failure, skip or completion, or the office's correction — the charge's evidence. A soft uuid, as `source_event_id` is: `proof_of_service` keys a row by its id alone, with no tenant key to reference, and both are ledger rows never deleted. */
    evidenceProofId: uuid(),
    /** On a `visit` (#393): the Site Visit its Visit Rule charges. */
    visitId: uuid(),
    /** On a `weight` event (O28 of #290): the Unload whose reviewed net it charges a share of, and that share in whole kilograms; the event's quantity stays one, its unit price the weighed load's amount. */
    unloadId: uuid(),
    weightKg: integer(),
    /** On a `scale-ticket` event (M16b of #293): the Scale Ticket line it charges, priced per tonne or per cubic metre; `weight_kg` is the line's net. */
    scaleTicketLineId: uuid(),
    /** On a `subscription` event, a recurring charge (#291 C2): the charge period, half-open, and how many of its days were charged of the days it has — what the unit price was prorated by. On a `hire` event (M14 of #293) the calendar month, its charged days (the quantity) and the month's days. */
    chargePeriodFrom: date(),
    chargePeriodTo: date(),
    chargedDays: integer(),
    periodDays: integer(),
    /** On a `hire` event (M14 of #293): the container and the placement whose days on site the month charges. */
    containerId: uuid(),
    placementId: uuid(),
    /** On a `reminder-fee` event (#291 C17): the payment reminder whose fee it charges, the sweep's idempotency key. */
    reminderId: uuid(),
    /** The outbox event the consumer made it from: a soft uuid, and the idempotency key. */
    sourceEventId: uuid(),
    /** The person on a manual event; null on the consumer's. */
    createdBy: uuid(),
    /** Required with a person's price and no row. */
    overrideReason: text(),
    note: text(),
    /** The cancellation: the instant, the person (none for the consumer's), the reason. */
    cancelledAt: instant(),
    cancelledBy: uuid(),
    cancelReason: text({ enum: CANCEL_REASONS }),
    /** A hold for the office's review (M14 of #293): the instant, the person (none for the project's own auto-hold), the reason. A held event is not ready, and a run passes over it until it is released. */
    heldAt: instant(),
    heldBy: uuid(),
    holdReason: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.agreementId], agreement),
    projectReference(t, [t.subscriptionId], subscription),
    projectReference(t, [t.productId], product),
    projectReference(t, [t.priceListRowId], priceListRow),
    projectReference(t, [t.routeId], route),
    projectReference(t, [t.routeId, t.pickupId], pickup, [pickup.routeId, pickup.id]),
    projectReference(t, [t.ticketId], ticket),
    projectReference(t, [t.visitId], siteVisit),
    projectReference(t, [t.unloadId], unload),
    projectReference(t, [t.scaleTicketLineId], scaleTicketLine),
    projectReference(t, [t.containerId, t.placementId], containerServicePlacement, [containerServicePlacement.containerId, containerServicePlacement.id]),
    projectReference(t, [t.reversesEventId], t as ProjectTable),
    projectReference(t, [t.reminderId], invoiceReminder),
    tenantReference(t, [t.createdBy], userAccount),
    tenantReference(t, [t.cancelledBy], userAccount),
    tenantReference(t, [t.heldBy], userAccount),
    projectKey(t),
    oneOf(t.kind),
    oneOf(t.blockReason),
    oneOf(t.cancelReason),
    positive(t.quantity),
    positive(t.weightKg),
    check(tableObjectName(t.id.table, "priced_references", "billableEvent"), sql`${t.blockReason} is not null or (${t.agreementId} is not null and ${t.productId} is not null)`),
    check(
      tableObjectName(t.id.table, "priced_shape", "billableEvent"),
      sql`(${t.blockReason} is null) = (${t.netMinor} is not null) and (${t.netMinor} is null) = (${t.unitPriceMinor} is null) and (${t.netMinor} is null) = (${t.vatPercent} is null) and (${t.netMinor} is null) = (${t.vatMinor} is null) and (${t.netMinor} is null) = (${t.currency} is null)`,
    ),
    // The net is the unit price times the quantity, negated on a reversal; the product is a bigint, so a net at the column's bound is held to it rather than overflowing (#314).
    check(tableObjectName(t.id.table, "amounts_shape", "billableEvent"), sql`${t.netMinor} is null or ${t.netMinor} = (case ${t.kind} when 'reversal' then -1 else 1 end) * ${t.unitPriceMinor}::bigint * ${t.quantity}`),
    // The VAT is the domain's vatOf as SQL: half away from zero, per line. The net is cast first, so the product is numeric and never an `integer` that overflows (#314).
    check(tableObjectName(t.id.table, "vat_shape", "billableEvent"), sql`${t.vatMinor} is null or ${t.vatMinor} = round(${t.netMinor}::numeric * ${t.vatPercent} / 100.0)`),
    check(tableObjectName(t.id.table, "row_shape", "billableEvent"), sql`${t.priceListRowId} is not null or ${t.blockReason} is not null or ${t.kind} in ('manual', 'reversal', 'reminder-fee')`),
    check(tableObjectName(t.id.table, "override_shape", "billableEvent"), sql`(${t.kind} = 'manual' and ${t.priceListRowId} is null and ${t.blockReason} is null) = (${t.overrideReason} is not null)`),
    // A pickup names its route: Postgres leaves a composite key with a null member unchecked.
    check(tableObjectName(t.id.table, "pickup_shape", "billableEvent"), sql`${t.pickupId} is null or ${t.routeId} is not null`),
    // What each kind names: a pickup its pickup, a ticket its ticket, a manual event neither and its person, a reversal the event it undoes and nothing of its own, with a net that is there and zero or less — a reversal is never blocked, and `null <= 0` is not false, so the null is refused by name — a recurring charge its subscription alone, a job its stop (M14 of #293), a hire its subscription and its placement, a Pickup Exception's charge its pickup (#293 M5), a recycling-centre visit's its visit (#393), and a weight charge its Unload and its stop (O28 of #290).
    check(
      tableObjectName(t.id.table, "kind_shape", "billableEvent"),
      sql`case ${t.kind} when 'pickup' then ${t.pickupId} is not null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'ticket' then ${t.ticketId} is not null and ${t.pickupId} is null and ${t.reversesEventId} is null when 'manual' then ${t.pickupId} is null and ${t.ticketId} is null and ${t.reversesEventId} is null and ${t.createdBy} is not null when 'reversal' then ${t.reversesEventId} is not null and ${t.pickupId} is null and ${t.ticketId} is null and ${t.netMinor} is not null and ${t.netMinor} <= 0 when 'subscription' then ${t.subscriptionId} is not null and ${t.pickupId} is null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'job' then ${t.pickupId} is not null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'hire' then ${t.subscriptionId} is not null and ${t.placementId} is not null and ${t.pickupId} is null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'pickup-exception' then ${t.pickupId} is not null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'visit' then ${t.visitId} is not null and ${t.pickupId} is null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'weight' then ${t.unloadId} is not null and ${t.pickupId} is not null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'scale-ticket' then ${t.scaleTicketLineId} is not null and ${t.pickupId} is null and ${t.ticketId} is null and ${t.reversesEventId} is null when 'reminder-fee' then ${t.reminderId} is not null and ${t.pickupId} is null and ${t.ticketId} is null and ${t.reversesEventId} is null else false end`,
    ),
    // Only a Pickup Exception's charge names its evidence (#293 M5).
    check(tableObjectName(t.id.table, "evidence_shape", "billableEvent"), sql`${t.evidenceProofId} is null or ${t.kind} = 'pickup-exception'`),
    // Only a recycling-centre visit's charge names its visit (#393).
    check(tableObjectName(t.id.table, "visit_shape", "billableEvent"), sql`${t.visitId} is null or ${t.kind} = 'visit'`),
    // Only a weight charge names its Unload, and it carries its share of the weight with it (O28 of #290).
    check(tableObjectName(t.id.table, "weight_shape", "billableEvent"), sql`(${t.kind} = 'weight') = (${t.unloadId} is not null) and (${t.kind} in ('weight', 'scale-ticket')) = (${t.weightKg} is not null)`),
    // A reminder fee (#291 C17) names its reminder, and only it does.
    check(tableObjectName(t.id.table, "reminder_shape", "billableEvent"), sql`(${t.kind} = 'reminder-fee') = (${t.reminderId} is not null)`),
    // A window line's charge (M16b of #293) names its line, and only it does.
    check(tableObjectName(t.id.table, "scale_ticket_shape", "billableEvent"), sql`(${t.kind} = 'scale-ticket') = (${t.scaleTicketLineId} is not null)`),
    // An event is a person's or the consumer's, never both and never neither; a recurring charge and a hire are the billing run's, and a reminder fee the dunning sweep's, neither (#291 C2, M14 of #293, #291 C17).
    check(
      tableObjectName(t.id.table, "origin_shape", "billableEvent"),
      sql`case when ${t.kind} in ('subscription', 'hire', 'reminder-fee') then ${t.createdBy} is null and ${t.sourceEventId} is null else (${t.createdBy} is null) = (${t.sourceEventId} is not null) end`,
    ),
    // A recurring charge and a hire carry their period, its charged days and the period's, and nothing else does; at least a day charged, at most the period's; and a hire alone its placement, with its container, since a key with a null member goes unchecked.
    check(
      tableObjectName(t.id.table, "charge_shape", "billableEvent"),
      sql`(${t.kind} in ('subscription', 'hire')) = (${t.chargePeriodFrom} is not null) and (${t.kind} = 'hire') = (${t.placementId} is not null) and (${t.placementId} is null) = (${t.containerId} is null) and (${t.chargePeriodFrom} is null) = (${t.chargePeriodTo} is null) and (${t.chargePeriodFrom} is null) = (${t.chargedDays} is null) and (${t.chargePeriodFrom} is null) = (${t.periodDays} is null) and (${t.chargePeriodTo} is null or ${t.chargePeriodTo} > ${t.chargePeriodFrom}) and (${t.chargedDays} is null or (${t.chargedDays} > 0 and ${t.chargedDays} <= ${t.periodDays}))`,
    ),
    // A cancellation's instant and reason come together, and a person only with them: the consumer cancels with no person.
    check(tableObjectName(t.id.table, "cancel_shape", "billableEvent"), sql`(${t.cancelledAt} is null) = (${t.cancelReason} is null) and (${t.cancelledBy} is null or ${t.cancelledAt} is not null)`),
    // A hold's instant and reason come together, and a person only with them: the project's auto-hold holds with no person; only a priced event is held, since a blocked one is not ready to hold back.
    check(tableObjectName(t.id.table, "hold_shape", "billableEvent"), sql`(${t.heldAt} is null) = (${t.holdReason} is null) and (${t.heldBy} is null or ${t.heldAt} is not null) and (${t.heldAt} is null or ${t.blockReason} is null)`),
    // The consumer's idempotency key: one row of a kind per outbox event — a tagged collection's charge and its exception's are two of one (#293 M5) — a reversal keyed by the event it undoes, and a weight charge by its stop, below.
    uniqueIndex(tableObjectName(t.companyId.table, "source_event_id_idx", "billableEvent")).on(t.companyId, t.sourceEventId, t.kind).where(sql`${t.sourceEventId} is not null and ${t.kind} not in ('reversal', 'weight', 'scale-ticket')`),
    // A weight review charges each stop its Unload carried once (O28 of #290): one weight row per outbox event and stop.
    uniqueIndex(tableObjectName(t.companyId.table, "weight_charge_idx", "billableEvent")).on(t.companyId, t.sourceEventId, t.pickupId).where(sql`${t.kind} = 'weight'`),
    tenantIndex(t, t.unloadId),
    // One charge per window line (M16b of #293): the line's ticket is charged once, and the index is the reference's.
    uniqueIndex(tableObjectName(t.companyId.table, "scale_ticket_charge_idx", "billableEvent")).on(t.companyId, t.scaleTicketLineId).where(sql`${t.kind} = 'scale-ticket'`),
    // The billing run's idempotency key for a recurring charge (#291 C2): one per subscription and charge period, so a run again charges nothing twice.
    uniqueIndex(tableObjectName(t.companyId.table, "subscription_charge_idx", "billableEvent")).on(t.companyId, t.subscriptionId, t.chargePeriodFrom).where(sql`${t.kind} = 'subscription'`),
    // The run's key for a hire (M14 of #293): one per placement and month, so a run again charges no day twice. A cancelled charge keeps its key, as a recurring charge's does (#291 C2): the office's cancel is never undone by the next run, and a month cancelled by mistake is entered again by hand.
    uniqueIndex(tableObjectName(t.companyId.table, "hire_charge_idx", "billableEvent")).on(t.companyId, t.placementId, t.chargePeriodFrom).where(sql`${t.kind} = 'hire'`),
    // The sweep's key for a reminder fee (#291 C17): one per reminder, so a sweep again charges nothing twice; the index the reference reads too.
    uniqueIndex(tableObjectName(t.companyId.table, "reminder_fee_idx", "billableEvent")).on(t.companyId, t.reminderId).where(sql`${t.reminderId} is not null`),
    // The run's selection: a project's events by service date.
    tenantIndex(t, t.projectId, t.serviceDate),
    tenantIndex(t, t.agreementId),
    tenantIndex(t, t.subscriptionId),
    tenantIndex(t, t.productId),
    tenantIndex(t, t.routeId),
    tenantIndex(t, t.pickupId),
    tenantIndex(t, t.ticketId),
    tenantIndex(t, t.visitId),
    tenantIndex(t, t.placementId),
    tenantIndex(t, t.priceListRowId),
    // An event is reversed once: a reversal's idempotency key, since one correction may reverse a pickup's two charges (#293 M5).
    uniqueIndex(tableObjectName(t.companyId.table, "reverses_event_id_idx", "billableEvent")).on(t.companyId, t.reversesEventId).where(sql`${t.reversesEventId} is not null`),
    tenantIndex(t, t.evidenceProofId),
    tenantIndex(t, t.createdBy),
    tenantIndex(t, t.cancelledBy),
    tenantIndex(t, t.heldBy),
  ],
)

export const billableEventPolicies = policies(billableEvent, {
  exempt: "the money the work makes: recorded by the worker per pickup and by the billing run per subscription and charge period, its stamps saying who repriced or cancelled it",
})

export const billingRun = wms.table(
  "billing_run",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The service dates selected, both inclusive. */
    periodFrom: date().notNull(),
    periodTo: date().notNull(),
    /** Part A writes the row `completed` in the transaction that made its invoices; `requested` and `failed` are the worker's. */
    status: text({ enum: BILLING_RUN_STATUSES }).notNull().default("requested"),
    /** The caller; null for the worker's scheduled run. */
    requestedBy: uuid(),
    completedAt: instant(),
    /** The counts as completed. */
    eventCount: integer().notNull().default(0),
    invoiceCount: integer().notNull().default(0),
    excludedCustomerCount: integer().notNull().default(0),
    /** The totals as completed, over every currency the run touched summed as integers; a report reads the invoices for a per-currency figure. */
    netMinor: total().notNull().default(0),
    vatMinor: total().notNull().default(0),
    note: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.requestedBy], userAccount),
    projectKey(t),
    oneOf(t.status),
    check(tableObjectName(t.id.table, "period_shape", "billingRun"), sql`${t.periodTo} >= ${t.periodFrom}`),
    check(tableObjectName(t.id.table, "stamps_shape", "billingRun"), sql`(${t.status} = 'completed') = (${t.completedAt} is not null)`),
    tenantIndex(t, t.projectId, t.periodFrom),
    tenantIndex(t, t.requestedBy),
  ],
)

export const billingRunPolicies = policies(billingRun, { exempt: "a run's row is the record of the run, written once" })

export const billingRunExclusion = wms.table(
  "billing_run_exclusion",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    billingRunId: uuid().notNull(),
    /** The payer the run found events for and invoiced nothing. */
    customerId: uuid().notNull(),
    reason: text({ enum: EXCLUSION_REASONS }).notNull(),
    /** How many of its events the run found. */
    eventCount: integer().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.billingRunId], billingRun),
    tenantReference(t, [t.customerId], customer),
    tenantUnique(t, t.billingRunId, t.customerId),
    oneOf(t.reason),
    positive(t.eventCount),
    tenantIndex(t, t.customerId),
    tenantIndex(t, t.projectId),
  ],
)

export const invoice = wms.table(
  "invoice",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    /** The document number from the company's counter, `INV-26007188` on the wire; the company's series, unbroken. */
    number: integer().notNull(),
    kind: text({ enum: INVOICE_KINDS }).notNull(),
    /** The payer: `agreement.payer_customer_id` of every line's event. */
    customerId: uuid().notNull(),
    /** One per document; a payer with agreements in two currencies gets two invoices. */
    currency: text().notNull(),
    /** The run's day in the project's timezone, and its terms on — the customer's, else the project's (#291 C4); a credit note is due on issue. */
    issuedOn: date().notNull(),
    dueOn: date().notNull(),
    /** The run's period on an invoice; null on a credit note. */
    periodFrom: date(),
    periodTo: date(),
    /** The run that issued an invoice; null on a credit note. */
    billingRunId: uuid(),
    /** What a credit note corrects and why; null on an invoice. */
    creditsInvoiceId: uuid(),
    creditReason: text({ enum: CREDIT_REASONS }),
    creditNote: text(),
    /** The totals as issued; a credit note's zero or negative, an invoice's of either sign, since the reversals of a period may outweigh its lines. */
    netMinor: total().notNull(),
    vatMinor: total().notNull(),
    grossMinor: total().notNull(),
    /** The caller; null for the worker's run. */
    issuedBy: uuid(),
    /** The payment reference the payer quotes (#291 C4), frozen at issue from the number under the project's scheme; null under none, and on a credit note. */
    paymentReference: text(),
    /** The seller and the payer as they stood at issue (#291 C5), the parties its document prints whatever either is called later; an invoice issued before C5 took them as they stood when its migration ran. */
    parties: jsonb().$type<InvoiceParties>().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.customerId], customer),
    projectReference(t, [t.billingRunId], billingRun),
    projectReference(t, [t.creditsInvoiceId], t as ProjectTable),
    tenantReference(t, [t.issuedBy], userAccount),
    tenantUnique(t, t.number),
    projectKey(t),
    oneOf(t.kind),
    oneOf(t.creditReason),
    check(tableObjectName(t.id.table, "due_shape", "invoice"), sql`${t.dueOn} >= ${t.issuedOn}`),
    check(tableObjectName(t.id.table, "period_shape", "invoice"), sql`(${t.periodFrom} is null) = (${t.periodTo} is null) and (${t.kind} = 'invoice') = (${t.periodFrom} is not null)`),
    check(
      tableObjectName(t.id.table, "kind_shape", "invoice"),
      sql`(${t.kind} = 'invoice') = (${t.billingRunId} is not null) and (${t.kind} = 'credit-note') = (${t.creditsInvoiceId} is not null) and (${t.kind} = 'credit-note') = (${t.creditReason} is not null)`,
    ),
    // A credit note does not credit itself; a null passes.
    check(tableObjectName(t.id.table, "credits_shape", "invoice"), sql`${t.creditsInvoiceId} <> ${t.id}`),
    // A reference is FIK 71's fifteen digits or FIK 75's sixteen, and an invoice's alone: a credit note is paid by nobody.
    check(tableObjectName(t.id.table, "payment_reference_shape", "invoice"), sql`${t.paymentReference} is null or (${t.kind} = 'invoice' and ${t.paymentReference} ~ ${sql.raw(`'${PAYMENT_REFERENCE_PATTERN}'`)})`),
    // The parties are a seller and a buyer, each an object: `is not distinct from`, since a party missing types as null and a null check passes.
    check(tableObjectName(t.id.table, "parties_shape", "invoice"), sql`jsonb_typeof(${t.parties} -> 'seller') is not distinct from 'object' and jsonb_typeof(${t.parties} -> 'buyer') is not distinct from 'object'`),
    // The gross is the net and the VAT, and a credit note's net is zero or less. An invoice's net is not held to a sign: a payer whose period holds reversals alone, or more reversals than lines, is invoiced a negative net rather than failing the run.
    check(tableObjectName(t.id.table, "totals_shape", "invoice"), sql`${t.grossMinor} = ${t.netMinor} + ${t.vatMinor} and (${t.kind} <> 'credit-note' or ${t.netMinor} <= 0)`),
    tenantIndex(t, t.customerId),
    tenantIndex(t, t.billingRunId),
    tenantIndex(t, t.creditsInvoiceId),
    tenantIndex(t, t.projectId, t.issuedOn),
    tenantIndex(t, t.issuedBy),
  ],
)

export const invoiceLine = wms.table(
  "invoice_line",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    invoiceId: uuid().notNull(),
    position: integer().notNull(),
    /** On an invoice's line: the event it charges for, on one line of one invoice. */
    billableEventId: uuid(),
    /** On a credit note's line: the invoice line credited. */
    creditsLineId: uuid(),
    /** Frozen text: the product's invoice name and the service date as they stood when issued. */
    description: text().notNull(),
    productId: uuid(),
    serviceDate: date(),
    /** On a credit line, the quantity credited. */
    quantity: integer().notNull(),
    unitPriceMinor: integer().notNull(),
    netMinor: integer().notNull(),
    vatPercent: integer().notNull(),
    vatMinor: integer().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.invoiceId], invoice),
    projectReference(t, [t.billableEventId], billableEvent),
    projectReference(t, [t.creditsLineId], t as ProjectTable),
    projectReference(t, [t.productId], product),
    tenantUnique(t, t.invoiceId, t.position),
    projectKey(t),
    positive(t.position),
    positive(t.quantity),
    exactlyOne(t, "source", [t.billableEventId, t.creditsLineId]),
    // The net's magnitude is the unit price times the quantity, both sides a bigint so neither overflows at the column's bound (#314); a credit line is never positive, and an event's line may be negative, since a reversal is one.
    check(tableObjectName(t.id.table, "amounts_shape", "invoiceLine"), sql`abs(${t.netMinor}::bigint) = ${t.unitPriceMinor}::bigint * ${t.quantity} and (${t.creditsLineId} is null or ${t.netMinor} <= 0)`),
    // The VAT is the domain's vatOf as SQL, per line, over the net cast first (#314).
    check(tableObjectName(t.id.table, "vat_shape", "invoiceLine"), sql`${t.vatMinor} = round(${t.netMinor}::numeric * ${t.vatPercent} / 100.0)`),
    // An event is on one line of one invoice: the database's word behind the run's selection.
    uniqueIndex(tableObjectName(t.companyId.table, "billable_event_id_idx", "invoiceLine")).on(t.companyId, t.billableEventId).where(sql`${t.billableEventId} is not null`),
    tenantIndex(t, t.creditsLineId),
    tenantIndex(t, t.productId),
  ],
)

export const settlement = wms.table(
  "settlement",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    /** Whose period it settles; the provider and the area through it. */
    serviceAreaAssignmentId: uuid().notNull(),
    status: text({ enum: SETTLEMENT_STATUSES }).notNull().default("open"),
    /** ISO 4217, the project's. */
    currency: text().notNull(),
    /** The stamps the status carries: calculated once, closed with the person who closed it. */
    calculatedAt: instant(),
    closedAt: instant(),
    closedBy: uuid(),
    /** The calculation's totals; frozen at close by the lines standing still. */
    lineCount: integer().notNull().default(0),
    netMinor: total().notNull().default(0),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaAssignmentId], serviceAreaAssignment),
    tenantReference(t, [t.closedBy], userAccount),
    projectKey(t),
    validPeriod(t),
    oneOf(t.status),
    check(
      tableObjectName(t.id.table, "stamps_shape", "settlement"),
      sql`case ${t.status} when 'open' then ${t.calculatedAt} is null and ${t.closedAt} is null and ${t.closedBy} is null when 'calculated' then ${t.calculatedAt} is not null and ${t.closedAt} is null and ${t.closedBy} is null when 'closed' then ${t.calculatedAt} is not null and ${t.closedAt} is not null and ${t.closedBy} is not null else false end`,
    ),
    // A settlement without an end is not a period.
    check(tableObjectName(t.id.table, "period_closed", "settlement"), sql`${t.validTo} is not null`),
    // An assignment's settlements: the read beside the exclusion constraint's own index.
    tenantIndex(t, t.serviceAreaAssignmentId),
    tenantIndex(t, t.projectId, t.status),
    tenantIndex(t, t.closedBy),
  ],
)

export const settlementPolicies = policies(settlement, { audited: {} })

export const settlementLine = wms.table(
  "settlement_line",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    settlementId: uuid().notNull(),
    billableEventId: uuid().notNull(),
    /** The provider price valid on the event's service date; null when none covers the product on the day, which blocks `close`. */
    serviceProviderPriceId: uuid(),
    quantity: integer().notNull(),
    unitPriceMinor: integer(),
    netMinor: integer(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.settlementId], settlement),
    projectReference(t, [t.billableEventId], billableEvent),
    projectReference(t, [t.serviceProviderPriceId], serviceProviderPrice),
    tenantUnique(t, t.settlementId, t.billableEventId),
    positive(t.quantity),
    check(tableObjectName(t.id.table, "priced_shape", "settlementLine"), sql`(${t.serviceProviderPriceId} is null) = (${t.netMinor} is null) and (${t.netMinor} is null) = (${t.unitPriceMinor} is null)`),
    tenantIndex(t, t.billableEventId),
    tenantIndex(t, t.serviceProviderPriceId),
    tenantIndex(t, t.projectId),
  ],
)

export const settlementLinePolicies = policies(settlementLine, {
  exempt: "a settlement's calculation, replaced whole on every calculate; the settlement's ledger says who",
})

export const settlementEvent = wms.table(
  "settlement_event",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    settlementId: uuid().notNull(),
    kind: text({ enum: SETTLEMENT_EVENT_KINDS }).notNull(),
    /** The settlement's status after the event: a snapshot, so the history reads without the row. */
    status: text({ enum: SETTLEMENT_STATUSES }).notNull(),
    lineCount: integer().notNull(),
    netMinor: total().notNull(),
    /** On a reopening: why. */
    reason: text(),
    recordedBy: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.settlementId], settlement),
    tenantReference(t, [t.recordedBy], userAccount),
    oneOf(t.kind),
    oneOf(t.status),
    check(tableObjectName(t.id.table, "reason_shape", "settlementEvent"), sql`(${t.kind} = 'reopened') = (${t.reason} is not null)`),
    // A settlement's history in recording order: leads with the settlement, so it is the reference's index too.
    index(tableObjectName(t.companyId.table, "settlement_id_idx", "settlementEvent")).on(t.companyId, t.settlementId, t.id),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.recordedBy),
  ],
)

/**
 * A closed settlement's statement (#291 C25): the document its provider is
 * told, issued by the worker's consumer of `settlement-closed` once per close
 * — `source_event_id`, the event it was issued from, once per company — and
 * numbered in the company's self-billing series (`SB-<n>`), which the rows
 * keep (`nextNumberOf`) rather than a counter on the company. A ledger, so
 * what the settlement's lines and both parties were at the close is frozen
 * here: a reopening and a recalculation replace the lines, and the provider or
 * the company may be renamed, while a statement issued stays as it was. A
 * reopened settlement's statement is superseded by the next close's, a
 * reading over the rows rather than a column.
 */
export const settlementStatement = wms.table(
  "settlement_statement",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    settlementId: uuid().notNull(),
    /** The `settlement-closed` outbox event it was issued from: a soft id, as a ticket's `source_event_id` is, since the outbox row joins nothing. */
    sourceEventId: uuid().notNull(),
    /** The company's self-billing series, `SB-<n>` on the wire; unbroken, numbered under the company's row lock. */
    number: integer().notNull(),
    /** The day of the close on the project's clock. */
    issuedOn: date().notNull(),
    /** The period's first and last day, both inside it: the settlement's `valid_from`, and the day before its `valid_to`. */
    periodFrom: date().notNull(),
    periodTo: date().notNull(),
    currency: text().notNull(),
    lineCount: integer().notNull(),
    netMinor: total().notNull(),
    /** Who closed the settlement. */
    closedBy: uuid().notNull(),
    /** The provider, the company and the award as they stood at issue. */
    parties: jsonb().$type<SettlementStatementParties>().notNull(),
    /** The settlement's lines as they stood at the close, each with its product's invoice name and its day, in event order. */
    lines: jsonb().$type<SettlementStatementLine[]>().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.settlementId], settlement),
    tenantReference(t, [t.closedBy], userAccount),
    tenantUnique(t, t.number),
    positive(t.number),
    check(tableObjectName(t.id.table, "period_shape", "settlementStatement"), sql`${t.periodTo} >= ${t.periodFrom}`),
    // The parties are three objects, the lines an array of as many as the count says.
    check(
      tableObjectName(t.id.table, "parties_shape", "settlementStatement"),
      sql`jsonb_typeof(${t.parties} -> 'provider') is not distinct from 'object' and jsonb_typeof(${t.parties} -> 'company') is not distinct from 'object' and jsonb_typeof(${t.parties} -> 'serviceArea') is not distinct from 'object'`,
    ),
    check(tableObjectName(t.id.table, "lines_shape", "settlementStatement"), sql`jsonb_typeof(${t.lines}) = 'array' and jsonb_array_length(${t.lines}) = ${t.lineCount}`),
    // One statement per close: the consumer's idempotency key, a redelivery's insert meeting it.
    uniqueIndex(tableObjectName(t.companyId.table, "source_event_id_idx", "settlementStatement")).on(t.companyId, t.sourceEventId),
    // A settlement's statements in issue order: leads with the settlement, so it is the reference's index too.
    index(tableObjectName(t.companyId.table, "settlement_id_idx", "settlementStatement")).on(t.companyId, t.settlementId, t.id),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.closedBy),
  ],
)

export const weightReview = wms.table(
  "weight_review",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    unloadId: uuid().notNull(),
    decision: text({ enum: WEIGHT_REVIEW_DECISIONS }).notNull(),
    /** A rejection says why. */
    note: text(),
    /** On a correction: the new Unload row it wrote, never the reviewed one. */
    correctionUnloadId: uuid(),
    reviewedBy: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.unloadId], unload),
    projectReference(t, [t.correctionUnloadId], unload),
    tenantReference(t, [t.reviewedBy], userAccount),
    oneOf(t.decision),
    check(tableObjectName(t.id.table, "note_shape", "weightReview"), sql`${t.decision} <> 'rejected' or ${t.note} is not null`),
    check(tableObjectName(t.id.table, "correction_shape", "weightReview"), sql`(${t.decision} = 'corrected') = (${t.correctionUnloadId} is not null) and (${t.correctionUnloadId} is null or ${t.correctionUnloadId} <> ${t.unloadId})`),
    // The fold's one backward probe per unload, leading with the unload so it is the reference's index too.
    index(tableObjectName(t.companyId.table, "unload_id_idx", "weightReview")).on(t.companyId, t.unloadId, t.id),
    tenantIndex(t, t.correctionUnloadId),
    tenantIndex(t, t.reviewedBy),
    tenantIndex(t, t.projectId),
  ],
)

// The product a project charges a completed ticket's work at when its
// completion names none (#291 C3): one per kind, and since #548 of #544 one
// per Ticket Type, the type's own winning over its kind's; each row names
// exactly one of the two.
export const ticketKindProduct = wms.table(
  "ticket_kind_product",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The kind charged; null where a type is named. */
    ticketKind: text({ enum: TICKET_KINDS }),
    /** The Ticket Type charged (#548 of #544), its own winning over its kind's; null where a kind is named. */
    ticketTypeId: uuid(),
    productId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.productId], product),
    tenantReference(t, [t.ticketTypeId], ticketType),
    oneOf(t.ticketKind),
    tenantUnique(t, t.projectId, t.ticketKind, t.ticketTypeId).nullsNotDistinct(),
    exactlyOne(t, "kind_or_type", [t.ticketKind, t.ticketTypeId]),
    tenantIndex(t, t.productId),
    tenantIndex(t, t.ticketTypeId),
  ],
)

export const ticketKindProductPolicies = policies(ticketKindProduct, { audited: { parent: ticketKindProduct.projectId } })

/**
 * A payment (#291 C6): money as it arrived, registered by the office or read
 * from a bank statement's line. A ledger: a payment is never rewritten, and
 * what it pays is its allocations'. The payer may be unknown — a bank line
 * nobody's — and a line's key holds a statement imported twice to one row.
 * `payer_text` and `reference` are what the bank said, personal data the
 * GDPR slice (#381) keeps and erases with the customer's.
 */
export const payment = wms.table(
  "payment",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    /** The payer, where known; null for a bank line nobody's yet. */
    customerId: uuid(),
    amountMinor: total().notNull(),
    currency: text().notNull(),
    paidOn: date().notNull(),
    /** The reference the payer gave, as the bank gave it. */
    reference: text(),
    /** The bank's text about the payer. */
    payerText: text(),
    source: text({ enum: PAYMENT_SOURCES }).notNull(),
    /** A bank line's key (@waste/domain/finance/payments, `bankLineKey`): what it said and how many identical lines came before it. */
    bankLineKey: text(),
    note: text(),
    /** The person who registered or imported it. */
    recordedBy: uuid(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.customerId], customer),
    tenantReference(t, [t.recordedBy], userAccount),
    projectKey(t),
    oneOf(t.source),
    check(tableObjectName(t.id.table, "amount_positive", "payment"), sql`${t.amountMinor} > 0`),
    check(tableObjectName(t.id.table, "bank_line_shape", "payment"), sql`(${t.source} = 'bank-file') = (${t.bankLineKey} is not null)`),
    // A statement imported again adds nothing: one payment per line of the company's statements.
    uniqueIndex(tableObjectName(t.companyId.table, "bank_line_key_idx", "payment")).on(t.companyId, t.bankLineKey).where(sql`${t.bankLineKey} is not null`),
    tenantIndex(t, t.customerId),
    tenantIndex(t, t.projectId, t.paidOn),
    tenantIndex(t, t.recordedBy),
  ],
)

/**
 * A part of a payment applied to one invoice of the same project (#291 C6).
 * A ledger too: a wrong match is undone by a negative row naming the one it
 * reverses, once, never by an edit. What a payment allocates is within its
 * amount and what an invoice is allocated within what it owes: the API holds
 * both under the payment's and the invoice's parents' locks.
 */
export const paymentAllocation = wms.table(
  "payment_allocation",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    paymentId: uuid().notNull(),
    invoiceId: uuid().notNull(),
    /** Positive applies, negative undoes the allocation it reverses. */
    amountMinor: total().notNull(),
    reversesAllocationId: uuid(),
    recordedBy: uuid(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.paymentId], payment),
    projectReference(t, [t.invoiceId], invoice),
    projectReference(t, [t.reversesAllocationId], t as ProjectTable),
    tenantReference(t, [t.recordedBy], userAccount),
    projectKey(t),
    check(tableObjectName(t.id.table, "amount_shape", "paymentAllocation"), sql`${t.amountMinor} <> 0 and (${t.amountMinor} < 0) = (${t.reversesAllocationId} is not null) and ${t.reversesAllocationId} <> ${t.id}`),
    uniqueIndex(tableObjectName(t.companyId.table, "reverses_allocation_id_idx", "paymentAllocation")).on(t.companyId, t.reversesAllocationId).where(sql`${t.reversesAllocationId} is not null`),
    tenantIndex(t, t.paymentId),
    tenantIndex(t, t.invoiceId),
    tenantIndex(t, t.recordedBy),
  ],
)

/**
 * A payment reminder sent (#291 C17): the overdue invoice, its policy step,
 * the day on the project's clock it was sent, what the invoice still owed
 * then, the fee it charged and the message that carried it. A ledger: a
 * reminder sent is never unsent, and its fee is a `reminder-fee` Billable
 * Event naming it, which the office cancels like any other. One row per
 * invoice and step is the sweep's idempotency key: a sweep that overlaps
 * another, or runs again, reminds no invoice of a step twice. The fee's
 * currency is the invoice's.
 */
export const invoiceReminder = wms.table(
  "invoice_reminder",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    invoiceId: uuid().notNull(),
    /** The policy's step it was sent as, from 1. */
    position: integer().notNull(),
    remindedOn: date().notNull(),
    outstandingMinor: total().notNull(),
    currency: text().notNull(),
    feeMinor: integer().notNull(),
    messageId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.invoiceId], invoice),
    projectReference(t, [t.messageId], message),
    projectKey(t),
    unique(tableObjectName(t.companyId.table, "invoice_position_key", "invoiceReminder")).on(t.companyId, t.invoiceId, t.position),
    positive(t.position),
    check(tableObjectName(t.id.table, "outstanding_positive", "invoiceReminder"), sql`${t.outstandingMinor} > 0`),
    check(tableObjectName(t.id.table, "fee_not_negative", "invoiceReminder"), sql`${t.feeMinor} >= 0`),
    tenantIndex(t, t.messageId),
  ],
)

/**
 * Money paid back to a payer out of its credit (#429): an outgoing payment,
 * its own ledger row and never an edit of the payment it refunds. It draws on
 * exactly one source, a payment's remainder or what a credit note leaves
 * owing to the payer, and takes its project, payer and currency from it; the
 * API holds it to at most what the source holds under the project's row lock,
 * then the issuing run's, then the company's for its number (`RF-<n>`, one
 * past the company's highest). A refund recorded by mistake is undone by a
 * negative row naming it, once, numbered by nothing. `payee_name`,
 * `payee_account` and `note` are personal data the GDPR slice (#381) keeps
 * and erases with the customer's.
 */
export const refund = wms.table(
  "refund",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    /** The company's refund series; null on a reversal, which is named by the refund it undoes. */
    number: integer(),
    /** The payer, its source's; null where the source is a payment nobody's. */
    customerId: uuid(),
    /** Positive pays out, negative undoes the refund it reverses. */
    amountMinor: total().notNull(),
    currency: text().notNull(),
    /** The day it was paid out; a reversal's, the day it was undone. */
    refundedOn: date().notNull(),
    paymentId: uuid(),
    creditNoteId: uuid(),
    reason: text({ enum: REFUND_REASONS }).notNull(),
    note: text(),
    payeeName: text(),
    payeeAccount: text(),
    reversesRefundId: uuid(),
    recordedBy: uuid(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.customerId], customer),
    projectReference(t, [t.paymentId], payment),
    projectReference(t, [t.creditNoteId], invoice),
    projectReference(t, [t.reversesRefundId], t as ProjectTable),
    tenantReference(t, [t.recordedBy], userAccount),
    projectKey(t),
    tenantUnique(t, t.number),
    oneOf(t.reason),
    exactlyOne(t, "source", [t.paymentId, t.creditNoteId]),
    check(tableObjectName(t.id.table, "amount_shape", "refund"), sql`${t.amountMinor} <> 0 and (${t.amountMinor} < 0) = (${t.reversesRefundId} is not null) and ${t.reversesRefundId} <> ${t.id}`),
    check(tableObjectName(t.id.table, "number_shape", "refund"), sql`(${t.number} is null) = (${t.reversesRefundId} is not null) and (${t.number} is null or ${t.number} > 0)`),
    check(tableObjectName(t.id.table, "payee_account_shape", "refund"), sql`${t.payeeAccount} is null or ${t.payeeAccount} ~ ${sql.raw(`'${PAYEE_ACCOUNT_PATTERN}'`)}`),
    // A refund is reversed once.
    uniqueIndex(tableObjectName(t.companyId.table, "reverses_refund_id_idx", "refund")).on(t.companyId, t.reversesRefundId).where(sql`${t.reversesRefundId} is not null`),
    tenantIndex(t, t.customerId),
    tenantIndex(t, t.paymentId),
    tenantIndex(t, t.creditNoteId),
    tenantIndex(t, t.projectId, t.refundedOn),
    tenantIndex(t, t.recordedBy),
  ],
)

/**
 * The bank statement's outgoing line that paid a refund out (#429), as the
 * bank gave it: the way an incoming line becomes a payment, matched by the
 * refund's label. One line per refund and one row per line of the company's
 * statements, so a statement imported twice adds nothing. A ledger: the
 * refund reads paid out from it. `reference` and `line_text` are what the
 * bank said about the payee, personal data for the GDPR slice (#381).
 */
export const refundBankLine = wms.table(
  "refund_bank_line",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    refundId: uuid().notNull(),
    bookedOn: date().notNull(),
    /** Negative: money out. */
    amountMinor: total().notNull(),
    currency: text().notNull(),
    reference: text(),
    lineText: text(),
    /** The line's key (@waste/domain/finance/payments, `bankLineKey`). */
    bankLineKey: text().notNull(),
    recordedBy: uuid(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.refundId], refund),
    tenantReference(t, [t.recordedBy], userAccount),
    check(tableObjectName(t.id.table, "amount_outgoing", "refundBankLine"), sql`${t.amountMinor} < 0`),
    uniqueIndex(tableObjectName(t.companyId.table, "bank_line_key_idx", "refundBankLine")).on(t.companyId, t.bankLineKey),
    // A refund is paid out by one line.
    uniqueIndex(tableObjectName(t.companyId.table, "refund_id_idx", "refundBankLine")).on(t.companyId, t.refundId),
    tenantIndex(t, t.recordedBy),
  ],
)
