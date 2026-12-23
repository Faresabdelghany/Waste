// The two addresses an invoice prints (#291 C5, `InvoiceParties` in
// ./invoice-document): the seller's postal address, the Company's own, and the
// buyer's billing address, the paying Customer's. An invoice is not issued
// without both — a Danish invoice names both parties' addresses
// (momsbekendtgørelsen § 58), and one printed with neither is a document the
// payer cannot be held to. The Customer's billing address is the one the
// invoice prints: no fallback to a Property's address, since a payer may pay
// for several properties, or for none it lives at.
//
// Where it is refused: `issueInvoice` (@waste/db/commands/invoice-writes)
// refuses an invoice without either, and a billing run, the office's or the
// worker's, holds the payer's events with the sentence instead of issuing —
// the run completes and the payer is excluded as held. Saving the address
// releases what was held for it at once, in the save's transaction, and the
// next run invoices it; a run's start releases too, for an address written
// another way (`releaseAddressHolds` in @waste/db/commands/billing-runs). A credit note is not refused:
// the invoice it credits stood with its addresses, and where one has since
// been cleared it prints the credited invoice's (`creditNoteParties`).
import type { InvoiceParties } from "./invoice-document"

/** What an invoice is held or refused with while its seller, the Company, has no postal address: what is missing, whose, and where it is filled in. */
export const COMPANY_WITHOUT_POSTAL_ADDRESS =
  "The Company has no postal address, and an invoice is not issued without the seller's address. Fill it in under Settings › Finance & invoicing: saving it releases what was held for it, and the next billing run invoices it."

/** What an invoice is held or refused with while its buyer, the paying Customer, has no billing address: what is missing, whose, and where it is filled in. */
export const CUSTOMER_WITHOUT_BILLING_ADDRESS =
  "The Customer has no billing address, and an invoice is not issued without the buyer's address. Fill it in on the Customer under Customers: saving it releases what was held for it, and the next billing run invoices it."

/**
 * The sentences the first release of the rule held with (#801), still on the
 * holds it wrote then: the marker reads them as its own, and a release judging
 * one again writes it in today's words.
 */
const EARLIER_ADDRESS_HOLD_REASONS = [
  "The Company has no postal address, and an invoice is not issued without the seller's address. Fill it in under Settings › Finance & invoicing; the next billing run releases what was held for it.",
  "The Customer has no billing address, and an invoice is not issued without the buyer's address. Fill it in on the Customer under Customers; the next billing run releases what was held for it.",
] as const

/** The reasons a billing run holds events with for a missing address: the marker, with no person, of the holds it releases itself once the address is there. */
export const ADDRESS_HOLD_REASONS = [COMPANY_WITHOUT_POSTAL_ADDRESS, CUSTOMER_WITHOUT_BILLING_ADDRESS, ...EARLIER_ADDRESS_HOLD_REASONS] as const

/** Whether an address is there: some line of it that is not blank. */
export const hasAddress = (address: string | null | undefined): boolean => address !== null && address !== undefined && address.trim() !== ""

/** The addresses the rule reads: the seller's postal address and the buyer's billing address, as `InvoiceParties` holds them. */
export type InvoiceAddresses = { seller: { postalAddress: string | null }; buyer: { billingAddress: string | null } }

/** Why an invoice between these parties is not issued, the seller's address first; undefined where both are there. */
export function invoiceAddressIssue(parties: InvoiceAddresses): string | undefined {
  if (!hasAddress(parties.seller.postalAddress)) return COMPANY_WITHOUT_POSTAL_ADDRESS
  if (!hasAddress(parties.buyer.billingAddress)) return CUSTOMER_WITHOUT_BILLING_ADDRESS
  return undefined
}

/** A credit note's parties: as they stand, each address cleared since taken from the invoice it credits, which was issued with it. */
export function creditNoteParties(current: InvoiceParties, credited: InvoiceParties): InvoiceParties {
  return {
    seller: { ...current.seller, postalAddress: hasAddress(current.seller.postalAddress) ? current.seller.postalAddress : credited.seller.postalAddress },
    buyer: { ...current.buyer, billingAddress: hasAddress(current.buyer.billingAddress) ? current.buyer.billingAddress : credited.buyer.billingAddress },
  }
}
