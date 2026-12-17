// Payments and reconciliation on the wire (#291 slice 6, #292 C6). A payment
// is money as it arrived — registered by the office or a bank statement's
// line — with what it has allocated to invoices and what it has not, a credit
// on its payer's balance; its allocations each apply part of it to one
// invoice of its project, a wrong one undone by a reversal. A bank statement
// travels as the lines the browser read from our own CSV
// (@waste/domain/finance/payments, `bankFileOf`), a batch at a time, each
// with how many identical lines came before it, from which the server
// computes the key that keeps a statement imported twice to one payment per
// line. ISO 20022's CAMT.053 is the standard a bank's export maps onto later.
// A customer's statement runs its invoices, credit notes, payments and
// refunds in a currency over a window of days, from an opening balance to a
// closing one. A statement's outgoing line pays a refund out (#429,
// ./refunds.ts): it travels negative, beside the incoming ones.
import { ALLOCATION_MOVES_MONEY, BANK_LINE_OUTCOMES, BANK_MATCH_BYS, BANK_REFERENCE_MAX, BANK_TEXT_MAX, INVOICE_PAYMENT_STATUSES, LINE_MOVES_MONEY, STATEMENT_LINE_KINDS } from "@waste/domain/finance/payments"
import { PAYMENT_SOURCES } from "@waste/domain/finance/vocabulary"
import { IMPORT_BATCH_MAX } from "@waste/domain/imports/vocabulary"
import * as z from "zod"

import { Currency } from "./codes"
import { IsoDate } from "./dates"
import { Id } from "./ids"
import { dayWindow, ProjectScopedListQuery, requiredDayWindow } from "./queries"
import { QueryFlag } from "./query-strings"
import { Int4, Minor, NonNegativeInt, NonNegativeTotal, PositiveInt, recorded } from "./resource"
import { Paragraph } from "./text"

export const PaymentSource = z.enum(PAYMENT_SOURCES)
export type PaymentSource = z.infer<typeof PaymentSource>

/** What an invoice reads as from its payments (@waste/domain/finance/payments, `invoicePayment`). */
export const InvoicePaymentStatus = z.enum(INVOICE_PAYMENT_STATUSES)
export type InvoicePaymentStatus = z.infer<typeof InvoicePaymentStatus>

/** Money in minor units that is more than nothing, as a `bigint` total holds it. */
export const PositiveTotal = z.int().positive().max(Number.MAX_SAFE_INTEGER)

export const PaymentAllocation = z.object({
  ...recorded,
  paymentId: Id,
  invoiceId: Id,
  /** Positive applies, negative undoes the allocation it reverses. */
  amountMinor: Minor.refine((value) => value !== 0, ALLOCATION_MOVES_MONEY),
  reversesAllocationId: Id.nullable(),
  recordedBy: Id.nullable(),
})
export type PaymentAllocation = z.infer<typeof PaymentAllocation>

export const Payment = z.object({
  ...recorded,
  projectId: Id,
  /** The payer, where known; null for a bank line nobody's yet. */
  customerId: Id.nullable(),
  amountMinor: PositiveTotal,
  currency: Currency,
  paidOn: IsoDate,
  reference: z.string().max(BANK_REFERENCE_MAX).nullable(),
  payerText: z.string().max(BANK_TEXT_MAX).nullable(),
  source: PaymentSource,
  note: Paragraph.nullable(),
  recordedBy: Id.nullable(),
  /** What its allocations apply, reversals taken off. */
  allocatedMinor: NonNegativeTotal,
  /** What the refunds drawn on it paid back, reversals taken off (#429). */
  refundedMinor: NonNegativeTotal,
  /** What remains, neither allocated nor refunded: a credit on the payer's balance. */
  unallocatedMinor: NonNegativeTotal,
})
export type Payment = z.infer<typeof Payment>

/** A payment with its allocations, in recording order. */
export const PaymentDetail = Payment.extend({ allocations: z.array(PaymentAllocation) })
export type PaymentDetail = z.infer<typeof PaymentDetail>

/** A payment the office registers: the server mints its id, stamps it, says its source and allocates it to the invoice named, what that invoice owes at most. A body's amount is held to the integer's bound (int4.test.ts), a single payment's ceiling. */
export const PaymentCreate = z.strictObject({
  projectId: Id,
  /** The payer; the invoice's payer where an invoice is named and this is not. */
  customerId: Id.optional(),
  amountMinor: PositiveInt,
  currency: Currency,
  paidOn: IsoDate,
  reference: z.string().min(1).max(BANK_REFERENCE_MAX).optional(),
  note: Paragraph.optional(),
  /** The invoice it pays, of the same project and currency. */
  invoiceId: Id.optional(),
})
export type PaymentCreate = z.infer<typeof PaymentCreate>

/** Part of a payment applied to one invoice by the office. */
export const AllocationCreate = z.strictObject({ invoiceId: Id, amountMinor: PositiveInt })
export type AllocationCreate = z.infer<typeof AllocationCreate>

export const PaymentListQuery = dayWindow(
  ProjectScopedListQuery.extend({
    customerId: Id.optional(),
    invoiceId: Id.optional(),
    /** Only what is not allocated in full. */
    unmatched: QueryFlag.optional(),
  }),
)
export type PaymentListQuery = z.infer<typeof PaymentListQuery>

/** One line of a statement as the browser read it: its row, what it says — money in positive, money out negative — and how many identical lines the file held before it. */
export const BankLine = z.strictObject({
  row: PositiveInt,
  bookedOn: IsoDate,
  amountMinor: Int4.refine((value) => value !== 0, LINE_MOVES_MONEY),
  currency: Currency,
  reference: z.string().max(BANK_REFERENCE_MAX),
  text: z.string().max(BANK_TEXT_MAX),
  occurrence: NonNegativeInt,
})
export type BankLine = z.infer<typeof BankLine>

/** A batch of a statement's lines, the incoming matched against the company's open invoices, what matches nothing landing in the project named, and the outgoing against its refunds, what names none skipped. A dry run writes nothing. */
export const BankLines = z.strictObject({
  projectId: Id,
  dryRun: z.boolean().optional(),
  lines: z.array(BankLine).min(1).max(IMPORT_BATCH_MAX),
})
export type BankLines = z.infer<typeof BankLines>

export const BankLineOutcome = z.enum(BANK_LINE_OUTCOMES)
export type BankLineOutcome = z.infer<typeof BankLineOutcome>

/** A line's answer: an incoming line matched to an invoice and how much of it, unmatched, or a line a statement already brought, with the payment it is or would be; an outgoing one matched to the refund it pays out, a duplicate naming that refund, or skipped. */
export const BankLineResult = z.object({
  row: PositiveInt,
  outcome: BankLineOutcome,
  /** The payment an incoming line wrote, or the one already written for a duplicate; null on a dry run's new line and on an outgoing line. */
  paymentId: Id.nullable(),
  invoiceId: Id.nullable(),
  allocatedMinor: NonNegativeTotal,
  by: z.enum(BANK_MATCH_BYS).nullable(),
  /** The refund an outgoing line pays out, or paid out already for a duplicate; null otherwise. */
  refundId: Id.nullable(),
})
export type BankLineResult = z.infer<typeof BankLineResult>

export const BankLinesResult = z.object({
  dryRun: z.boolean(),
  lines: z.array(BankLineResult),
  counts: z.object({ matched: NonNegativeInt, unmatched: NonNegativeInt, duplicate: NonNegativeInt, skipped: NonNegativeInt }),
})
export type BankLinesResult = z.infer<typeof BankLinesResult>

export const StatementLineKind = z.enum(STATEMENT_LINE_KINDS)

/** One dated line of a statement: what it is, the document, payment or refund it is, its amount on the balance — an invoice and a refund raise it, a credit note, a payment and a refund's reversal lower it — and the balance after it. */
export const StatementLine = z.object({
  on: IsoDate,
  kind: StatementLineKind,
  documentId: Id,
  /** The document's label, the payment's reference where it has one, or the refund's label (a reversal's is the refund's it undoes). */
  label: z.string().nullable(),
  amountMinor: Minor,
  balanceMinor: Minor,
})

export const CustomerStatement = z.object({
  customerId: Id,
  currency: Currency,
  from: IsoDate,
  to: IsoDate,
  /** What the customer owed before \`from\`: invoiced less credited less paid, plus refunded. */
  openingBalanceMinor: Minor,
  lines: z.array(StatementLine),
  closingBalanceMinor: Minor,
})
export type CustomerStatement = z.infer<typeof CustomerStatement>

export const CustomerStatementQuery = requiredDayWindow(z.object({ currency: Currency }))
export type CustomerStatementQuery = z.infer<typeof CustomerStatementQuery>
