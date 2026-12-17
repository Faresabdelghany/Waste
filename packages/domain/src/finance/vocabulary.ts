// Finance & Contracting's closed lists (Issue #112): what a Billable Event
// was made of and why it cannot be invoiced, why a ready one was cancelled,
// where a Billing Run stands and why a payer got no invoice from it, what an
// Invoice is and why a credit note corrects one, where a Settlement stands and
// what a row of its history is, what a review says of an Unload's weight and
// what an indexation multiplied. Like Execution's and Resolution's before it
// (execution/vocabulary.ts, resolution/vocabulary.ts), the database reads each
// list into its `CHECK` (`oneOf` in packages/db/src/schema/checks.ts) and the
// contracts read the same list into a `z.enum`, so the check at the API
// boundary and the check in the column cannot drift.
//
// Two lists are readings and never columns, spelled here as Planning's
// `OCCURRENCE_STATUSES` is: `BILLABLE_EVENT_STATUSES` is what
// finance/readings.ts folds an event's stamps and its invoice line onto —
// `blocked` is a block reason, `cancelled` a cancellation stamp, `invoiced` a
// line naming it, `reversed` a reversal naming it, `held` a hold for the
// office's review (M14 of #293), `ready` none of those; the
// prototype's "In progress" is the deferred recurring event's — and
// `WEIGHT_REVIEW_STATUSES` is the latest review's decision, or `captured`
// when there is none (the prototype's "Needs review"). `BLOCK_REASONS` are
// each actionable: the pickup's container had no placement valid on the day,
// the agreement is not signed, neither the agreement nor the project names a
// list, the list has no row for the product under the event's conditions on
// the day, a ticket's event awaits the office's product, the product has no
// VAT rate, the amount does not fit the integer it is stored in (#291 C2: a
// price times a quantity past 2³¹ − 1 øre, blocked rather than failing the
// run); the prototype's "Missing payer" is impossible, a payer being
// `NOT NULL` on the agreement. A `subscription` event is a recurring charge
// (finance/recurring.ts): a month-sold product's charge period, minted by the
// billing run. `CANCEL_REASONS` puts the consumer's reason first — a
// corrected pickup cancels its uninvoiced event with no person —
// and the office's three after it. `BILLING_RUN_STATUSES` is written
// `completed` alone by part A, in the request's transaction; `requested` and
// `failed` are the worker's when a run is scheduled (§7). `CREDIT_REASONS` is
// the prototype's five verbatim as tokens. `SETTLEMENT_STATUSES` is the
// prototype's five less "Under review" (a reading of disputes, deferred) and
// "Reopened" (an open settlement whose history has a `reopened` row);
// `SETTLEMENT_EVENT_KINDS` is what a history row is. `INDEX_BASES` is what an
// indexation multiplied: the locked bid, or the fee it replaced, which
// compounds earlier changes.
//
// Two values beside the lists, the way Resolution's `OPEN_TICKET_STATUSES` is
// a value of its list: `OPEN_SETTLEMENT_STATUSES`, the statuses a settlement
// is recalculated in (finance/transitions.ts), and `OFFICE_CANCEL_REASONS`,
// the reasons the office cancels an event with, every one but a consumer's.
//
// A value is a kebab-case token: it goes into a migration as a SQL literal
// and onto the wire as an enum member, and those are the same string. A list
// is a `readonly` tuple with a type read off it; `FINANCE_VOCABULARIES` names
// them all for the test that walks them.
import { without } from "../lists"

/** What the occurrence was: a completed pickup, a resolved ticket, a person's entry, the reversal of an invoiced event a correction undid, a subscription's charge period a billing run charged, since M14 of #293 a job (a completed bulky collection, O11 of #290, and the work orders charged before their charges were removed) and a hired container's month on site, a Pickup Exception its project's rules charge (#293 M5), a recycling-centre visit its Visit Rule charges (#393), and a stop's share of a reviewed Unload's weight under a product sold by the tonne (O28 of #290), and the fee a payment reminder charges an overdue invoice's payer (#291 C17). */
export const BILLABLE_EVENT_KINDS = ["pickup", "ticket", "manual", "reversal", "subscription", "job", "hire", "pickup-exception", "visit", "weight", "scale-ticket", "reminder-fee"] as const
/** Why an event cannot be invoiced, each actionable; cleared by `reprice`. */
export const BLOCK_REASONS = ["no-subscription", "agreement-draft", "no-price-list", "no-price-row", "no-product", "no-vat-rate", "amount-too-large"] as const
/** Why a ready event was cancelled: the consumer's four reasons first — a corrected pickup, a voided Site Visit (#393), an Unload's weight no longer approved (O28 of #290), a voided Scale Ticket (M16b of #293) — the office's three after them. */
export const CANCEL_REASONS = ["pickup-corrected", "visit-voided", "weight-revised", "scale-ticket-voided", "duplicate", "not-delivered", "other"] as const
/** Where a Billable Event stands: a reading over its stamps and its invoice line, never a column. */
export const BILLABLE_EVENT_STATUSES = ["blocked", "ready", "held", "invoiced", "cancelled", "reversed"] as const
/** Where a Billing Run stands; part A writes `completed` alone. */
export const BILLING_RUN_STATUSES = ["requested", "completed", "failed"] as const
/** Why a payer with events in the period got no invoice: every one of them is blocked, or held for review (M14 of #293), or each one or the other — or, since a run goes payer by payer in batches (#329), the payer alone has more ready events than one batch takes, and is refused rather than split across invoices. */
export const EXCLUSION_REASONS = ["all-events-blocked", "all-events-held", "all-events-blocked-or-held", "too-many-events"] as const
/** An issued customer financial document: an invoice, or the credit note that corrects one. */
export const INVOICE_KINDS = ["invoice", "credit-note"] as const
/** Why a credit note was issued: the prototype's five, verbatim as tokens. */
export const CREDIT_REASONS = ["service-not-delivered", "quantity-correction", "price-correction", "duplicate", "other"] as const
/** Where a Settlement stands; "under review" and "reopened" are readings. */
export const SETTLEMENT_STATUSES = ["open", "calculated", "closed"] as const
/** What a row of a Settlement's history is. */
export const SETTLEMENT_EVENT_KINDS = ["calculated", "closed", "reopened"] as const
/** What a review row says of an Unload's weight. */
export const WEIGHT_REVIEW_DECISIONS = ["approved", "rejected", "corrected"] as const
/** An Unload's review status: the latest decision, or `captured` when none; a reading, never a column. */
export const WEIGHT_REVIEW_STATUSES = ["captured", "approved", "rejected", "corrected"] as const
/** What an indexation multiplied: the locked bid, or the fee it replaced. */
export const INDEX_BASES = ["bid", "current-fee"] as const
/** Why an Apply index over many prices leaves a row as it is (#291 C8): it already starts on the index day, it starts later, or its successor would be a new reference to a product no longer active. A reading on the answer, never a column. */
export const INDEX_SKIP_REASONS = ["starts-on-index-day", "scheduled", "product-not-active"] as const
/** How a project's invoices are referenced for payment (#291 C4): none, or a Danish FI card — 71 the reference alone, 75 the reference and a text line. A Norwegian KID or a Swedish OCR is a later value here. */
export const PAYMENT_REFERENCE_SCHEMES = ["none", "fik-71", "fik-75"] as const
/** Where a payment came from (#291 C6): registered by the office, or a line of an imported bank statement. A card provider (#293 M15) is a later value here. */
export const PAYMENT_SOURCES = ["manual", "bank-file"] as const
/** Why a document was delivered (#291 C16): e-mailed on its issue by the worker, or sent again by the office. */
export const INVOICE_DELIVERY_TRIGGERS = ["issued", "resend"] as const
/** How a delivery stands (#291 C16): its message waiting for the send, sent, or failed — past its attempts, or never queued since the payer had no address. A reading of the delivery's message, never a column. */
export const INVOICE_DELIVERY_STATUSES = ["sending", "sent", "failed"] as const
/** Why the office paid a payer's credit back (#429): paid more than was owed, credited after paying, paid the same twice, no longer a customer, or another reason its note says. */
export const REFUND_REASONS = ["overpaid", "credited", "paid-twice", "account-closed", "other"] as const

export type BillableEventKind = (typeof BILLABLE_EVENT_KINDS)[number]
export type BlockReason = (typeof BLOCK_REASONS)[number]
export type CancelReason = (typeof CANCEL_REASONS)[number]
export type BillableEventStatus = (typeof BILLABLE_EVENT_STATUSES)[number]
export type BillingRunStatus = (typeof BILLING_RUN_STATUSES)[number]
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number]
export type InvoiceKind = (typeof INVOICE_KINDS)[number]
export type CreditReason = (typeof CREDIT_REASONS)[number]
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number]
export type SettlementEventKind = (typeof SETTLEMENT_EVENT_KINDS)[number]
export type WeightReviewDecision = (typeof WEIGHT_REVIEW_DECISIONS)[number]
export type WeightReviewStatus = (typeof WEIGHT_REVIEW_STATUSES)[number]
export type IndexBase = (typeof INDEX_BASES)[number]
export type IndexSkipReason = (typeof INDEX_SKIP_REASONS)[number]
export type PaymentReferenceScheme = (typeof PAYMENT_REFERENCE_SCHEMES)[number]
export type PaymentSource = (typeof PAYMENT_SOURCES)[number]
export type InvoiceDeliveryTrigger = (typeof INVOICE_DELIVERY_TRIGGERS)[number]
export type InvoiceDeliveryStatus = (typeof INVOICE_DELIVERY_STATUSES)[number]
export type RefundReason = (typeof REFUND_REASONS)[number]

/** The statuses a Settlement is recalculated in: open, or calculated and not yet closed. A value of `SETTLEMENT_STATUSES`, not a vocabulary. */
export const OPEN_SETTLEMENT_STATUSES = ["open", "calculated"] as const satisfies readonly SettlementStatus[]
export type OpenSettlementStatus = (typeof OPEN_SETTLEMENT_STATUSES)[number]

/** The reasons only a consumer cancels a ready event with: a corrected pickup, a voided visit, a revised weight, a voided scale ticket. */
const CONSUMER_CANCEL_REASONS = ["pickup-corrected", "visit-voided", "weight-revised", "scale-ticket-voided"] as const satisfies readonly CancelReason[]

/** The reasons the office cancels a ready event with: every one but a consumer's. A value of `CANCEL_REASONS`, not a vocabulary. */
export const OFFICE_CANCEL_REASONS = without(CANCEL_REASONS, ...CONSUMER_CANCEL_REASONS)

/** Whether a Settlement in this status may be recalculated: it is not closed. */
export const isOpenSettlementStatus = (status: SettlementStatus): status is OpenSettlementStatus => (OPEN_SETTLEMENT_STATUSES as readonly SettlementStatus[]).includes(status)

/** Every list of this module by its name, for a test that walks them and for a reader looking for the whole vocabulary at once. */
export const FINANCE_VOCABULARIES = {
  BILLABLE_EVENT_KINDS,
  BLOCK_REASONS,
  CANCEL_REASONS,
  BILLABLE_EVENT_STATUSES,
  BILLING_RUN_STATUSES,
  EXCLUSION_REASONS,
  INVOICE_KINDS,
  CREDIT_REASONS,
  SETTLEMENT_STATUSES,
  SETTLEMENT_EVENT_KINDS,
  WEIGHT_REVIEW_DECISIONS,
  WEIGHT_REVIEW_STATUSES,
  INDEX_BASES,
  INDEX_SKIP_REASONS,
  PAYMENT_REFERENCE_SCHEMES,
  PAYMENT_SOURCES,
  INVOICE_DELIVERY_TRIGGERS,
  INVOICE_DELIVERY_STATUSES,
  REFUND_REASONS,
} as const satisfies Record<string, readonly [string, ...string[]]>
