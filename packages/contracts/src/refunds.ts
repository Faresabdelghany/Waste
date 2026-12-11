// Refunds of a payer's credit on the wire (#429, the follow-up of #291 C6). A
// refund is money the office paid back, recorded with its reason, drawn on
// exactly one source of credit: a payment's remainder, or what a credit note
// leaves owing to the payer once its invoice is paid (@waste/domain/finance/
// refunds). It reads recorded, paid out once a bank statement's outgoing line
// names it, or reversed, its reversal riding on it rather than listed beside
// it. A payer's sources of credit are read with what each holds to refund.
import { REFUND_REASONS } from "@waste/domain/finance/vocabulary"
import { PAYEE_ACCOUNT_PATTERN, PAYEE_ACCOUNT_SHAPE, PAYEE_NAME_MAX, REFUND_SOURCES, REFUND_STATUSES } from "@waste/domain/finance/refunds"
import * as z from "zod"

import { Currency } from "./codes"
import { IsoDate, IsoDateTime } from "./dates"
import { Id } from "./ids"
import { PositiveTotal } from "./payments"
import { dayWindow, ProjectScopedListQuery } from "./queries"
import { QueryFlag } from "./query-strings"
import { NonNegativeTotal, PositiveInt, recorded } from "./resource"
import { Paragraph } from "./text"

export const RefundReason = z.enum(REFUND_REASONS)
export type RefundReason = z.infer<typeof RefundReason>

export const RefundStatus = z.enum(REFUND_STATUSES)
export type RefundStatus = z.infer<typeof RefundStatus>

export const RefundSource = z.enum(REFUND_SOURCES)
export type RefundSource = z.infer<typeof RefundSource>

const PayeeName = z.string().trim().min(1).max(PAYEE_NAME_MAX)
const PayeeAccount = z.string().regex(new RegExp(PAYEE_ACCOUNT_PATTERN), PAYEE_ACCOUNT_SHAPE)

/** What a refund's reversal adds to it: when, the day it counts on, and who. */
export const RefundReversal = z.object({ id: Id, recordedAt: IsoDateTime, refundedOn: IsoDate, recordedBy: Id.nullable() })
export type RefundReversal = z.infer<typeof RefundReversal>

export const Refund = z.object({
  ...recorded,
  projectId: Id,
  number: PositiveInt,
  /** `RF-7`: what the transfer paying it out quotes, so its bank line finds it. */
  label: z.string(),
  /** The payer it is paid back to: its source's; null for a payment nobody's. */
  customerId: Id.nullable(),
  amountMinor: PositiveTotal,
  currency: Currency,
  /** The day the office paid it out. */
  refundedOn: IsoDate,
  source: RefundSource,
  /** The payment it draws on, or null where it draws on a credit note. */
  paymentId: Id.nullable(),
  /** The credit note it draws on, or null where it draws on a payment. */
  creditNoteId: Id.nullable(),
  reason: RefundReason,
  note: Paragraph.nullable(),
  /** Who the money went to, and the account: personal data the GDPR slice keeps and erases with the customer's (#381). */
  payeeName: z.string().nullable(),
  payeeAccount: z.string().nullable(),
  recordedBy: Id.nullable(),
  status: RefundStatus,
  /** The booking day of the bank line that paid it out; null until one has. */
  paidOutOn: IsoDate.nullable(),
  reversal: RefundReversal.nullable(),
})
export type Refund = z.infer<typeof Refund>

/** What a body naming no source, or both, is told. */
export const ONE_SOURCE = "Name the one source the refund draws on: a payment or a credit note"

/**
 * A refund the office records: one source — `paymentId` or `creditNoteId` —
 * the amount, the day it was paid out and why. The server mints its id and its
 * number, stamps it and takes its payer, project and currency from the source.
 */
export const RefundCreate = z
  .strictObject({
    paymentId: Id.optional(),
    creditNoteId: Id.optional(),
    amountMinor: PositiveInt,
    refundedOn: IsoDate,
    reason: RefundReason,
    note: Paragraph.optional(),
    payeeName: PayeeName.optional(),
    payeeAccount: PayeeAccount.optional(),
  })
  .superRefine((body, context) => {
    if ((body.paymentId === undefined) === (body.creditNoteId === undefined)) context.addIssue({ code: "custom", message: ONE_SOURCE, path: [body.paymentId === undefined ? "paymentId" : "creditNoteId"] })
  })
export type RefundCreate = z.infer<typeof RefundCreate>

export const RefundListQuery = dayWindow(
  ProjectScopedListQuery.extend({
    customerId: Id.optional(),
    paymentId: Id.optional(),
    creditNoteId: Id.optional(),
    /** Only the refunds no bank line has paid out and no reversal has undone. */
    outstanding: QueryFlag.optional(),
  }),
)
export type RefundListQuery = z.infer<typeof RefundListQuery>

/** One source of a payer's credit and what it holds to refund. */
export const RefundableSource = z.object({
  source: RefundSource,
  /** The payment's or the credit note's id. */
  id: Id,
  projectId: Id,
  /** The credit note's label, or the payment's reference where it has one. */
  label: z.string().nullable(),
  /** The payment's day, or the credit note's issue day: a refund is paid out on it or after. */
  on: IsoDate,
  currency: Currency,
  refundableMinor: NonNegativeTotal,
})
export type RefundableSource = z.infer<typeof RefundableSource>

/** A payer's sources of credit with something to refund, in the projects the caller works in, oldest first. */
export const CustomerRefundable = z.object({ customerId: Id, sources: z.array(RefundableSource) })
export type CustomerRefundable = z.infer<typeof CustomerRefundable>
