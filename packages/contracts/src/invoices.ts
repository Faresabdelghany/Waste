// The Invoice on the wire (Issue #112): "an issued customer financial
// document" (CONTEXT.md). Every invoice exists issued, so it is a ledger row
// — `recorded`, never `updatedAt`, no patch — carrying what an external
// ledger needs to book it without reading another table: its `number` from
// the company's unbroken series under the `label` a person reads (`INV-26007188`,
// `CN-26007189`; the two held together at `label` as a route's and a ticket's
// are), its kind, the payer, the currency, when it was issued and is due, the
// period it bills (an invoice's; null on a credit note), the run that issued
// it (an invoice's) or the invoice it credits and why (a credit note's), and
// its totals as issued, `grossMinor` the net and the VAT (`totalsAgree`). A
// credit note is an Invoice of `kind = credit-note`: the prototype's
// "Corrections use cancellation or full or partial credit notes" makes it an
// issued customer financial document too, and one series with two prefixes
// is how a company numbers them (§7.13). How its e-mail to the payer stands
// (#291 C16) is `delivery`, a reading of its latest delivery's message like
// `paymentStatus` of its allocations, never a column; the deliveries
// themselves are `InvoiceDelivery`, one row per time it was sent, read at
// `GET /invoices/:id/deliveries`, and `POST` there sends it again.
//
// A line charges for one Billable Event or credits one line, never both and
// never neither (`oneSource`), with the product's invoice name and the service
// date frozen as text in `description`, the quantity — on a credit line, the
// quantity credited — and its amounts in minor units. `InvoiceDetail` is the
// invoice with its lines by position and the credit notes naming it.
//
// `POST /invoices/:id/credit-notes` is the one write: full — `lines: "all"`,
// crediting every line by what remains of it — or partial, the named lines by
// the named quantities, each once (`EACH_LINE_ONCE`) and at most
// `CREDIT_LINES_MAX`; the route holds each to the line's remaining quantity.
// A credit is by quantity, never by amount (§7.25): the amount follows from
// the line's unit price.
import { INVOICE_DELIVERY_STATUSES, INVOICE_DELIVERY_TRIGGERS } from "@waste/domain/finance/vocabulary"
import { CREDIT_LINES_MAX, EACH_LINE_ONCE, GROSS_IS_NET_PLUS_VAT, LABEL_IS_THE_NUMBER, ONE_SOURCE, oneSource, totalsAgree } from "@waste/domain/finance/invoices"
import { invoiceLabel } from "@waste/domain/numbering"
import { eachOnce } from "@waste/domain/requests"
import * as z from "zod"

import { Currency } from "./codes"
import { IsoDate, IsoDateTime } from "./dates"
import { CreditReason, InvoiceKind, PaymentReference } from "./finance"
import { Id } from "./ids"
import { dayWindow, ProjectScopedListQuery } from "./queries"
import { InvoicePaymentStatus } from "./payments"
import { Minor, NonNegativeMinor, NonNegativeTotal, PositiveInt, recorded } from "./resource"
import { Paragraph } from "./text"

/** How a document's e-mail stands (#291 C16): sending, sent, or failed. */
export const InvoiceDeliveryStatus = z.enum(INVOICE_DELIVERY_STATUSES)
export type InvoiceDeliveryStatus = z.infer<typeof InvoiceDeliveryStatus>
/** Why a document was delivered: on its issue, or sent again by the office. */
export const InvoiceDeliveryTrigger = z.enum(INVOICE_DELIVERY_TRIGGERS)
export type InvoiceDeliveryTrigger = z.infer<typeof InvoiceDeliveryTrigger>

const labelIsTheNumber = { message: LABEL_IS_THE_NUMBER, path: ["label"] }

/** The label is the number's, under the kind's prefix. */
export const labelMatches = (value: { kind: InvoiceKind; number: number; label: string }): boolean => value.label === invoiceLabel(value.kind, value.number)

const grossIsNetPlusVat = { message: GROSS_IS_NET_PLUS_VAT, path: ["grossMinor"] }

/** An invoice's fields, spelled once for the two resources that carry them; each refines the two rules again, since spreading takes the fields and not them. */
const invoiceFields = {
  ...recorded,
  projectId: Id,
  /** The document number from the company's series; `label` is it under the kind's prefix. */
  number: PositiveInt,
  label: z.string().min(1),
  kind: InvoiceKind,
  /** The payer. */
  customerId: Id,
  /** One per document; a payer with agreements in two currencies gets two invoices. */
  currency: Currency,
  issuedOn: IsoDate,
  /** The payer's terms on for an invoice — its own, else the project's (#291 C4); the day of issue for a credit note. */
  dueOn: IsoDate,
  /** The run's period on an invoice; null on a credit note. */
  periodFrom: IsoDate.nullable(),
  periodTo: IsoDate.nullable(),
  /** The run that issued an invoice; null on a credit note. */
  billingRunId: Id.nullable(),
  /** What a credit note corrects, why, and the note; null on an invoice. */
  creditsInvoiceId: Id.nullable(),
  creditReason: CreditReason.nullable(),
  creditNote: Paragraph.nullable(),
  /** The totals as issued; a credit note's zero or negative. */
  netMinor: Minor,
  vatMinor: Minor,
  grossMinor: Minor,
  /** The caller; null for the worker's run. */
  issuedBy: Id.nullable(),
  /** The payment reference the payer quotes (#291 C4), frozen at issue under the project's scheme; null under none, and on a credit note. */
  paymentReference: PaymentReference.nullable(),
  /** What its payments apply to it and what it still owes (#291 C6): a reading of its allocations, its credit notes and its due day on the project's day, never a column. */
  paidMinor: NonNegativeTotal,
  outstandingMinor: NonNegativeTotal,
  /** Open, partially paid, paid, overdue or credited; null on a credit note, which nobody pays. */
  paymentStatus: InvoicePaymentStatus.nullable(),
  /** How its latest e-mail to the payer stands (#291 C16): a reading of the delivery's message, never a column; null where it was never delivered — its project e-mails no such document, or it was issued before it did. */
  delivery: InvoiceDeliveryStatus.nullable(),
}

export const Invoice = z.object(invoiceFields).refine(labelMatches, labelIsTheNumber).refine(totalsAgree, grossIsNetPlusVat)
export type Invoice = z.infer<typeof Invoice>

const oneSourceAt = { message: ONE_SOURCE, path: ["billableEventId"] }

export const InvoiceLine = z
  .object({
    ...recorded,
    invoiceId: Id,
    position: PositiveInt,
    /** On an invoice's line: the event it charges for. */
    billableEventId: Id.nullable(),
    /** On a credit note's line: the invoice line credited. */
    creditsLineId: Id.nullable(),
    /** Frozen text: the product's invoice name and the service date as they stood when issued — a `Paragraph`, since a `Label`-long invoice name with the day beside it overflows a `Label`. */
    description: Paragraph,
    productId: Id.nullable(),
    serviceDate: IsoDate.nullable(),
    /** On a credit line, the quantity credited. */
    quantity: PositiveInt,
    unitPriceMinor: NonNegativeMinor,
    /** Negative on a credit line and on a reversal's. */
    netMinor: Minor,
    vatPercent: z.int(),
    vatMinor: Minor,
  })
  .refine(oneSource, oneSourceAt)
export type InvoiceLine = z.infer<typeof InvoiceLine>

/** An invoice with its lines by position and the credit notes naming it. */
export const InvoiceDetail = z
  .object({
    ...invoiceFields,
    /** By position. */
    lines: z.array(InvoiceLine),
    /** The credit notes that credit this invoice; empty on a credit note. */
    creditNotes: z.array(Invoice),
  })
  .refine(labelMatches, labelIsTheNumber)
  .refine(totalsAgree, grossIsNetPlusVat)
export type InvoiceDetail = z.infer<typeof InvoiceDetail>

const eachLineOnce = { message: EACH_LINE_ONCE, path: ["lines"] }

/** One line credited by a quantity, held by the route to what remains of it. */
const CreditedLine = z.strictObject({
  lineId: Id,
  quantity: PositiveInt,
})

/** `POST /invoices/:id/credit-notes`: full (`"all"`) or partial (the lines by quantity), with the reason and a note. The number, the totals and the issuer are the server's. */
export const CreditNoteCreate = z
  .strictObject({
    reason: CreditReason,
    note: Paragraph.optional(),
    /** `"all"` credits every line by what remains of it; a list credits the named lines by the named quantities. */
    lines: z.union([z.literal("all"), z.array(CreditedLine).min(1).max(CREDIT_LINES_MAX)]),
  })
  .refine((body) => body.lines === "all" || eachOnce(body.lines, (line) => line.lineId), eachLineOnce)
export type CreditNoteCreate = z.infer<typeof CreditNoteCreate>

/** A page of documents: one project's, of one kind, one payer's, one run's, crediting one invoice, over a window of `issuedOn`. */
export const InvoiceListQuery = dayWindow(
  ProjectScopedListQuery.extend({
    kind: InvoiceKind.optional(),
    customerId: Id.optional(),
    billingRunId: Id.optional(),
    /** The credit notes naming this invoice. */
    creditsInvoiceId: Id.optional(),
  }),
)
export type InvoiceListQuery = z.infer<typeof InvoiceListQuery>

/**
 * One delivery of a document to its payer (#291 C16), a ledger row: why it
 * was sent, by whom where the office sent it again, the message of the
 * delivery log it was queued as and the address it went to, and how it
 * stands — read from the message, so `sending` becomes `sent` or `failed` as
 * the worker sends it. A delivery the worker could not queue — the payer had
 * no e-mail address, the template was inactive — names no message and is
 * `failed` with the reason.
 */
export const InvoiceDelivery = z.object({
  ...recorded,
  projectId: Id,
  invoiceId: Id,
  trigger: InvoiceDeliveryTrigger,
  /** The user who sent it again; null on the worker's delivery on issue. */
  requestedBy: Id.nullable(),
  /** The message of the delivery log; null where none could be queued. */
  messageId: Id.nullable(),
  /** The contact person it went to; null for the customer's own address. */
  contactId: Id.nullable(),
  /** The address it went to, as the message copied it; null where none could be queued. */
  recipient: z.string().nullable(),
  status: InvoiceDeliveryStatus,
  /** Why it failed: the message's last attempt, or why none could be queued. */
  reason: z.string().nullable(),
  sentAt: IsoDateTime.nullable(),
})
export type InvoiceDelivery = z.infer<typeof InvoiceDelivery>

/** A document's deliveries, oldest first. */
export const InvoiceDeliveryHistory = z.object({ items: z.array(InvoiceDelivery) })
export type InvoiceDeliveryHistory = z.infer<typeof InvoiceDeliveryHistory>

/** `POST /invoices/:id/deliveries`: send the document again, to the payer's billing address or to one of its contact persons. */
export const InvoiceDeliveryCreate = z.strictObject({
  contactId: Id.nullable().optional().describe("A contact person of the payer to send it to; null or absent sends it where it goes on issue: the payer's billing contact, else the payer's own address."),
})
export type InvoiceDeliveryCreate = z.infer<typeof InvoiceDeliveryCreate>
