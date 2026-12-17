// A payer's credit as payments and refunds both read it (#429): what refunds
// drew on a payment, and what an invoice's credit notes leave owing to the
// payer once it is paid, less what refunds drew on them. Payments read the
// first into what a payment has left to allocate and guard a match's reversal
// with the second; refunds hold a new refund to either. The rules are the
// domain's (@waste/domain/finance/refunds); these are the sums they take.
import type { Tx } from "@waste/db/client"
import { invoice, payment, paymentAllocation, refund } from "@waste/db/schema/finance"
import { minorDigitsOf } from "@waste/domain/finance/payments"
import { and, eq, inArray, isNotNull, sql, sum } from "drizzle-orm"

/** An amount as a sentence spells it: `300.00 DKK`, the currency's minor digits after the point. */
export function amountText(minor: number, currency: string): string {
  const digits = minorDigitsOf(currency)
  return `${(minor / 10 ** digits).toFixed(digits)} ${currency}`
}

/**
 * What the refunds drawn on a payment pay back, reversals taken off (a
 * reversal names the source of the refund it undoes), summed LATERAL beside
 * the payment's row.
 */
export function refundedOfPayment(tx: Tx, companyId: string) {
  return tx
    .select({ refundedMinor: sql<string>`coalesce(sum(${refund.amountMinor}), 0)`.as("refunded_minor") })
    .from(refund)
    .where(and(eq(refund.companyId, companyId), eq(refund.paymentId, payment.id)))
    .as("refunded")
}

/** What an invoice's credit owes the payer turns on: its gross, its credit notes' (negative) gross, what its payments allocate, and what refunds drew on its credit notes, in all and by credit note. */
export type InvoiceCredit = {
  grossMinor: number
  creditedMinor: number
  allocatedMinor: number
  refundedMinor: number
  refundedByCreditNote: ReadonlyMap<string, number>
}

/** Each invoice's credit, read in four sums, keyed by the invoice's id; an id that is no invoice of the company is absent. */
export async function creditOfInvoices(tx: Tx, companyId: string, invoiceIds: readonly string[]): Promise<Map<string, InvoiceCredit>> {
  const ids = [...new Set(invoiceIds)]
  const credits = new Map<string, InvoiceCredit>()
  if (ids.length === 0) return credits
  const [invoices, credited, allocated, refunded] = await Promise.all([
    tx
      .select({ id: invoice.id, grossMinor: invoice.grossMinor })
      .from(invoice)
      .where(and(eq(invoice.companyId, companyId), inArray(invoice.id, ids))),
    tx
      .select({ invoiceId: invoice.creditsInvoiceId, grossMinor: sum(invoice.grossMinor).mapWith(Number) })
      .from(invoice)
      .where(and(eq(invoice.companyId, companyId), inArray(invoice.creditsInvoiceId, ids)))
      .groupBy(invoice.creditsInvoiceId),
    tx
      .select({ invoiceId: paymentAllocation.invoiceId, amountMinor: sum(paymentAllocation.amountMinor).mapWith(Number) })
      .from(paymentAllocation)
      .where(and(eq(paymentAllocation.companyId, companyId), inArray(paymentAllocation.invoiceId, ids)))
      .groupBy(paymentAllocation.invoiceId),
    tx
      .select({ invoiceId: invoice.creditsInvoiceId, creditNoteId: refund.creditNoteId, amountMinor: sum(refund.amountMinor).mapWith(Number) })
      .from(refund)
      .innerJoin(invoice, and(eq(invoice.companyId, refund.companyId), eq(invoice.id, refund.creditNoteId)))
      .where(and(eq(refund.companyId, companyId), isNotNull(refund.creditNoteId), inArray(invoice.creditsInvoiceId, ids)))
      .groupBy(invoice.creditsInvoiceId, refund.creditNoteId),
  ])
  const creditedBy = new Map(credited.map((row) => [row.invoiceId, row.grossMinor]))
  const allocatedBy = new Map(allocated.map((row) => [row.invoiceId, row.amountMinor]))
  for (const row of invoices) {
    const byCreditNote = new Map<string, number>()
    for (const drawn of refunded) if (drawn.invoiceId === row.id && drawn.creditNoteId !== null) byCreditNote.set(drawn.creditNoteId, drawn.amountMinor)
    credits.set(row.id, {
      grossMinor: row.grossMinor,
      creditedMinor: creditedBy.get(row.id) ?? 0,
      allocatedMinor: allocatedBy.get(row.id) ?? 0,
      refundedMinor: [...byCreditNote.values()].reduce((total, amount) => total + amount, 0),
      refundedByCreditNote: byCreditNote,
    })
  }
  return credits
}
