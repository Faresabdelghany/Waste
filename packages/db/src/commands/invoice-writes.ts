// The invoice-issuing statements, once (Issue #112 §3): the one function that
// writes an `invoice` row with its lines and publishes it. The billing run
// (billing-runs.ts) issues one per payer and currency — from the office's
// request or the worker's schedule — and the
// credit note command (`apps/api/src/routes/invoices.ts`) one per correction,
// and both go through `issueInvoice`, so a document is numbered, written and
// published one way whichever door made it — the `appendEvent` rule (#101):
// every invoice written is followed by its `invoice-issued` in the same
// transaction, so the outbox is complete by construction.
//
// The number is `nextNumber` (shared.ts), the ticket's statement over the
// company's other counter: one `update … returning` under the company's row
// lock, one document at a time — a run of a thousand invoices numbers them in
// one transaction, the lock held for the rest of it, and a run that fails
// rolls its numbers back with its rows, so the company's series is unbroken.
// A credit note takes its number from the same series (§7.13): one series,
// two prefixes, the domain's `invoiceLabel`.
//
// Every line's shape is checked before the insert (`invoiceLineShapeIssue`):
// the server composes every line itself — from an event, or from the line it
// credits — so a line that disagrees with its source or its amounts is a bug
// in a route or a job and thrown as one, never left for the table's checks to
// answer as a 500. The one constraint a door foresees is the partial unique
// index behind the run's selection, an event on one line of one invoice: two
// runs racing over one event is what the project's lock prevents, and the
// refusal here is its backstop — a `Refused` conflict the API's error handler
// answers as such.
import type { InvoiceDetail } from "@waste/contracts/invoices"
import { creditNoteParties, invoiceAddressIssue } from "@waste/domain/finance/invoice-addresses"
import type { InvoiceParties } from "@waste/domain/finance/invoice-document"
import { vatOf } from "@waste/domain/finance/money"
import { paymentReference } from "@waste/domain/finance/payment"
import type { CreditReason, InvoiceKind, PaymentReferenceScheme } from "@waste/domain/finance/vocabulary"
import { Refused } from "@waste/domain/refusal"
import { and, eq } from "drizzle-orm"

import type { Tx } from "../client"
import type { IdMinter } from "../ids"
import { customer } from "../schema/customers"
import { invoice, invoiceLine } from "../schema/finance"
import { company } from "../schema/organisation"
import { emit } from "./outbox"
import { nextNumber, refuseDuplicate } from "./shared"
import { invoiceColumns, invoiceOf, lineColumns, lineOf } from "../shapes/invoices"

/** `invoice_line_billable_event_id_idx`: an event is on one line of one invoice, the database's word behind the run's selection. */
export const EVENT_ON_ONE_LINE = "invoice_line_billable_event_id_idx"

/** The lines one statement writes: fifteen parameters a line, under the 65 534 one statement binds, so a run's invoice at the run's ceiling of lines goes in several. */
const LINES_PER_INSERT = 1000

/** What a run whose selection another run invoiced under it is told: the backstop behind the project's lock. */
export const INVOICED_BY_ANOTHER_RUN = "An event in the selection was invoiced by another run; run again"

/** The document as a door composes it: everything but the number, the totals, the id and the stamp, which are the write's. */
export type InvoiceDraft = {
  projectId: string
  kind: InvoiceKind
  /** The payer. */
  customerId: string
  currency: string
  issuedOn: string
  dueOn: string
  /** The run's period on an invoice; null on a credit note. */
  periodFrom: string | null
  periodTo: string | null
  billingRunId: string | null
  creditsInvoiceId: string | null
  creditReason: CreditReason | null
  creditNote: string | null
  /** The caller; null for the worker's run. */
  issuedBy: string | null
  /** How the number is referenced for payment (#291 C4): the project's scheme on an invoice, none on a credit note, which nobody pays. */
  paymentReferenceScheme: PaymentReferenceScheme
}

/** One line as a door composes it: its source, its frozen text, and its amounts; the position is its place in the list. */
export type LineDraft = {
  billableEventId: string | null
  creditsLineId: string | null
  description: string
  productId: string | null
  serviceDate: string | null
  quantity: number
  unitPriceMinor: number
  netMinor: number
  vatPercent: number
  vatMinor: number
}

/**
 * The table's shape rules over a composed line, each named for the check it
 * spells, or undefined where the line holds: one source and not two or none;
 * the net's magnitude the unit price times the quantity, a credit line never
 * positive; the VAT the domain's `vatOf`; a quantity of one or more.
 */
export function invoiceLineShapeIssue(line: LineDraft): string | undefined {
  if ((line.billableEventId !== null) === (line.creditsLineId !== null)) return "a line charges for one billable event or credits one line (invoice_line_source_exactly_one)"
  if (!Number.isInteger(line.quantity) || line.quantity < 1) return "a line's quantity is a whole number of one or more (invoice_line_quantity_positive)"
  if (Math.abs(line.netMinor) !== line.unitPriceMinor * line.quantity) return "the net's magnitude is the unit price times the quantity (invoice_line_amounts_shape)"
  if (line.creditsLineId !== null && line.netMinor > 0) return "a credit line is never positive (invoice_line_amounts_shape)"
  if (line.vatMinor !== vatOf(line.netMinor, line.vatPercent)) return "the VAT is round(net × rate / 100), half away from zero (invoice_line_vat_shape)"
  return undefined
}

export type IssueInvoiceInput = {
  companyId: string
  draft: InvoiceDraft
  /** In position order, one or more. */
  lines: readonly LineDraft[]
  /** Mints the document's and the lines' ids: the API's process minter, or the worker's. */
  newId: IdMinter
  /** The instant the document is issued: the `invoice-issued` event's `occurredAt`. */
  now: () => Date
}

/**
 * Issues one document: the lines' shapes checked, the number taken, the row
 * written with its totals summed from the lines and its payment reference
 * frozen from the number under the draft's scheme (#291 C4) — the number is the
 * company's one series, so the reference is too — and its parties frozen as
 * they stand (#291 C5, `partiesAt`), the lines written 1..n in
 * the order given, the `invoice-issued` event emitted with the detail as the
 * read answers it — in the caller's transaction, so a refusal anywhere leaves
 * nothing behind, the counter's step included. Answers that detail, which is
 * what the route answers too.
 *
 * An invoice is not issued without the seller's postal address and the
 * buyer's billing address (`invoiceAddressIssue`, the domain's): refused, a
 * `Refused` conflict in the domain's sentence, before its number is taken. A
 * billing run holds such a payer's events rather than reach this
 * (billing-runs.ts), so the refusal is the backstop for every other door. A
 * credit note is never refused for it: the invoice it credits was issued with
 * both, and an address cleared since is printed as that invoice printed it
 * (`creditNoteParties`).
 */
export async function issueInvoice(tx: Tx, input: IssueInvoiceInput): Promise<InvoiceDetail> {
  const { companyId, draft, lines } = input
  if (lines.length === 0) throw new Error("issueInvoice: a document has at least one line")
  for (const [index, line] of lines.entries()) {
    const issue = invoiceLineShapeIssue(line)
    if (issue !== undefined) throw new Error(`invoice line ${index + 1}: ${issue}`)
  }
  const netMinor = lines.reduce((sum, line) => sum + line.netMinor, 0)
  const vatMinor = lines.reduce((sum, line) => sum + line.vatMinor, 0)
  const parties = await documentParties(tx, companyId, draft)
  if (draft.kind === "invoice") {
    const issue = invoiceAddressIssue(parties)
    if (issue !== undefined) throw Refused.conflict(issue)
  }
  const number = await nextNumber(tx, companyId, "nextInvoiceNumber")
  const { paymentReferenceScheme, ...columns } = draft
  const [row] = await tx
    .insert(invoice)
    .values({ id: input.newId(), companyId, ...columns, number, netMinor, vatMinor, grossMinor: netMinor + vatMinor, paymentReference: draft.kind === "invoice" ? paymentReference(paymentReferenceScheme, number) : null, parties })
    .returning(invoiceColumns)
  const values = lines.map((line, index) => ({ id: input.newId(), companyId, projectId: draft.projectId, invoiceId: row.id, position: index + 1, ...line }))
  // A statement at a time of `LINES_PER_INSERT`: a run's invoice may carry up to the run's ceiling of lines, past the 65 534 parameters one statement binds.
  const written = await refuseDuplicate({ [EVENT_ON_ONE_LINE]: INVOICED_BY_ANOTHER_RUN }, async () => {
    const rows = []
    for (let start = 0; start < values.length; start += LINES_PER_INSERT) rows.push(...(await tx.insert(invoiceLine).values(values.slice(start, start + LINES_PER_INSERT)).returning(lineColumns)))
    return rows
  })
  const detail: InvoiceDetail = { ...invoiceOf(row), lines: written.sort((a, b) => a.position - b.position).map(lineOf), creditNotes: [] }
  await emit(tx, { companyId }, { aggregateId: row.id, kind: "invoice-issued", payload: detail, projectId: draft.projectId, occurredAt: input.now() })
  return detail
}

/** The parties a document freezes: as they stand, and on a credit note each address cleared since its invoice was issued taken from that invoice. */
async function documentParties(tx: Tx, companyId: string, draft: InvoiceDraft): Promise<InvoiceParties> {
  const parties = await partiesAt(tx, companyId, draft.customerId)
  if (draft.kind !== "credit-note" || draft.creditsInvoiceId === null) return parties
  const [credited] = await tx
    .select({ parties: invoice.parties })
    .from(invoice)
    .where(and(eq(invoice.companyId, companyId), eq(invoice.id, draft.creditsInvoiceId)))
  return credited === undefined ? parties : creditNoteParties(parties, credited.parties)
}

/**
 * The seller and the payer as they stand, the parties a document freezes at
 * issue (#291 C5): the company's legal identity and invoice identity, and the
 * customer's name, registration and billing address — `INVOICE_PARTIES_OBJECT`
 * (src/sql/invoice-parties.ts) in TypeScript, which finance.test.ts holds equal.
 */
export async function partiesAt(tx: Tx, companyId: string, customerId: string): Promise<InvoiceParties> {
  const [seller] = await tx
    .select({
      legalName: company.legalName,
      registrationNumber: company.registrationNumber,
      vatNumber: company.vatNumber,
      postalAddress: company.postalAddress,
      bankIban: company.bankIban,
      bankBic: company.bankBic,
      fikCreditorNumber: company.fikCreditorNumber,
    })
    .from(company)
    .where(eq(company.id, companyId))
  const [buyer] = await tx
    .select({ name: customer.name, registrationNumber: customer.registrationNumber, billingAddress: customer.billingAddress })
    .from(customer)
    .where(and(eq(customer.companyId, companyId), eq(customer.id, customerId)))
  if (seller === undefined || buyer === undefined) throw new Error(`partiesAt: no company ${companyId} or no customer ${customerId} of it`)
  return { seller, buyer }
}
