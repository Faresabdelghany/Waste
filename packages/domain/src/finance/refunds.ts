// Refunds of a payer's credit (#429, the follow-up of #291 C6). A refund is
// money the office paid back to a payer, recorded as its own ledger row with
// its reason; the system records that it was paid and never moves money.
//
// It draws on exactly one source of credit, named by the office, never chosen
// by the system:
//
// - a payment, what it has not allocated and no refund has paid back yet —
//   its amount less its allocations less its refunds;
// - a credit note, what it leaves owing to the payer once its invoice is
//   paid: the invoice's allocations past what it owes after all its credit
//   notes, less what its credit notes have refunded already, and never more
//   than the note's own gross less its own refunds, so two credit notes on one
//   invoice share the money it was overpaid.
//
// A refund is undone by its reversal, a negative row naming it, once, and only
// while no bank line has paid it out. A bank statement's outgoing line pays a
// refund out when it names the refund's label (`RF-7`) as its one refund, in
// its reference or its text, in the refund's currency and for exactly its
// amount; anything else is the company's own money going out, skipped.
import { NUMBER_PREFIXES } from "../numbering"
import type { BankLine } from "./payments"

/** Where a refund's money comes from: a payment's remainder, or what a credit note leaves owing to the payer. A reading of which column the row fills, never a column. */
export const REFUND_SOURCES = ["payment", "credit-note"] as const
export type RefundSource = (typeof REFUND_SOURCES)[number]

/** How a refund stands, a reading, never a column: recorded by the office, paid out as a bank line shows, or undone by its reversal. */
export const REFUND_STATUSES = ["recorded", "paid-out", "reversed"] as const
export type RefundStatus = (typeof REFUND_STATUSES)[number]

/** What a refund of nothing is told: a refund moves money, and one is undone by its reversal. */
export const REFUND_MOVES_MONEY = "a refund moves money: undo one by its reversal"

/** What a refund naming no source, or both, is told. */
export const ONE_SOURCE = "Name the one source the refund draws on: a payment or a credit note"

/** The longest name and account a refund's payee carries: a statement line's name, an IBAN's 34 characters with room for a Danish account. */
export const PAYEE_NAME_MAX = 140

/**
 * Where the money goes: an IBAN without spaces, or a Danish account as its
 * four-digit registration number, a dash and its account number of up to ten
 * digits. Anchored, so Postgres's `~` and JavaScript read it alike.
 */
export const PAYEE_ACCOUNT_PATTERN = "^([A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}|[0-9]{4}-[0-9]{1,10})$"
export const PAYEE_ACCOUNT_SHAPE = "an IBAN without spaces, such as DK5000400440116243, or a registration number and an account, such as 5470-0001234567"

export const refundStatus = (refund: { reversed: boolean; paidOutOn: string | null }): RefundStatus => (refund.reversed ? "reversed" : refund.paidOutOn !== null ? "paid-out" : "recorded")

/** What a payment holds to refund: its amount less what its allocations apply and what its refunds paid back, reversals taken off each. */
export const paymentRefundable = (payment: { amountMinor: number; allocatedMinor: number; refundedMinor: number }): number => Math.max(0, payment.amountMinor - payment.allocatedMinor - payment.refundedMinor)

/** What an invoice's payments put on it past what it owes after its credit notes (their gross, zero or less): the money its credit notes leave owing to the payer. */
export const overpaidOf = (invoice: { grossMinor: number; creditedMinor: number; allocatedMinor: number }): number => Math.max(0, invoice.allocatedMinor - (invoice.grossMinor + invoice.creditedMinor))

/**
 * What a credit note holds to refund: what its invoice was overpaid less what
 * every credit note on it refunded, and at most its own gross (negative) less
 * its own refunds.
 */
export function creditNoteRefundable(input: {
  invoice: { grossMinor: number; creditedMinor: number; allocatedMinor: number }
  /** What the refunds drawn on the invoice's credit notes pay back, reversals taken off. */
  refundedOnInvoiceMinor: number
  creditNoteGrossMinor: number
  /** What the refunds drawn on this credit note pay back, reversals taken off. */
  refundedOnCreditNoteMinor: number
}): number {
  const shared = overpaidOf(input.invoice) - input.refundedOnInvoiceMinor
  const own = -input.creditNoteGrossMinor - input.refundedOnCreditNoteMinor
  return Math.max(0, Math.min(shared, own))
}

/**
 * Whether an invoice still covers the refunds its credit notes paid back once
 * `amountMinor` of its allocations is undone: a match reversal may not take
 * back money a refund already paid out of it.
 */
export const coversRefunds = (invoice: { grossMinor: number; creditedMinor: number; allocatedMinor: number }, refundedOnInvoiceMinor: number, undoneMinor: number): boolean =>
  overpaidOf({ ...invoice, allocatedMinor: invoice.allocatedMinor - undoneMinor }) >= refundedOnInvoiceMinor

/** A refund's label anywhere in a text, a word of its own. */
const REFUND_LABELS = new RegExp(`\\b${NUMBER_PREFIXES.refund}\\d+\\b`, "g")

/** The refund labels a bank line names in its reference and its text, each once: `RF-7`. */
export const refundLabels = (line: Pick<BankLine, "reference" | "text">): string[] => [...new Set([...(line.reference.match(REFUND_LABELS) ?? []), ...(line.text.match(REFUND_LABELS) ?? [])])]

/** A refund an outgoing line may pay out: its label, currency and amount, and whether it is still to be paid out — neither reversed nor paid out by another line. */
export type OpenRefund = { id: string; label: string; currency: string; amountMinor: number; open: boolean }

/** The refund an outgoing line pays out, or null where none is certain: the one label it names, an open refund of that label in its currency for exactly its amount. */
export function matchRefundLine(line: Pick<BankLine, "amountMinor" | "currency" | "reference" | "text">, refunds: readonly OpenRefund[]): string | null {
  if (line.amountMinor >= 0) return null
  const labels = refundLabels(line)
  if (labels.length !== 1) return null
  const refund = refunds.find((candidate) => candidate.label === labels[0])
  if (refund === undefined || !refund.open || refund.currency !== line.currency || refund.amountMinor !== -line.amountMinor) return null
  return refund.id
}
