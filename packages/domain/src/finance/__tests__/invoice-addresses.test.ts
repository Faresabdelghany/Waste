// The two addresses an invoice prints, and the rule that it is not issued
// without them: the seller's postal address and the buyer's billing address,
// each refused in a sentence that says what is missing, whose and where it is
// filled in; a credit note prints the credited invoice's where one has since
// been cleared.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { ADDRESS_HOLD_REASONS, COMPANY_WITHOUT_POSTAL_ADDRESS, creditNoteParties, CUSTOMER_WITHOUT_BILLING_ADDRESS, hasAddress, invoiceAddressIssue } from "../invoice-addresses"
import { invoiceDocumentOf, type InvoiceDocumentInput, type InvoiceParties } from "../invoice-document"

const PARTIES: InvoiceParties = {
  seller: { legalName: "Fjordby Affald ApS", registrationNumber: "41234567", vatNumber: null, postalAddress: "Havnevej 2\n4000 Roskilde", bankIban: null, bankBic: null, fikCreditorNumber: null },
  buyer: { name: "Anna Andersen", registrationNumber: null, billingAddress: "Strandvejen 100\n2900 Hellerup" },
}
const withSeller = (postalAddress: string | null): InvoiceParties => ({ ...PARTIES, seller: { ...PARTIES.seller, postalAddress } })
const withBuyer = (billingAddress: string | null): InvoiceParties => ({ ...PARTIES, buyer: { ...PARTIES.buyer, billingAddress } })

describe("an invoice's addresses", () => {
  test("an address is there when some line of it is not blank", () => {
    assert.equal(hasAddress("Havnevej 2"), true)
    assert.equal(hasAddress(null), false)
    assert.equal(hasAddress(undefined), false)
    assert.equal(hasAddress(""), false)
    assert.equal(hasAddress("  \n\t "), false, "blank lines are no address")
  })

  test("both there: the invoice is issued", () => {
    assert.equal(invoiceAddressIssue(PARTIES), undefined)
  })

  test("no seller's postal address: refused in the Company's sentence, which says where it is filled in", () => {
    assert.equal(invoiceAddressIssue(withSeller(null)), COMPANY_WITHOUT_POSTAL_ADDRESS)
    assert.equal(invoiceAddressIssue(withSeller(" \n ")), COMPANY_WITHOUT_POSTAL_ADDRESS)
    assert.match(COMPANY_WITHOUT_POSTAL_ADDRESS, /^The Company has no postal address/)
    assert.match(COMPANY_WITHOUT_POSTAL_ADDRESS, /Settings › Finance & invoicing/)
  })

  test("no buyer's billing address: refused in the Customer's sentence, which says where it is filled in", () => {
    assert.equal(invoiceAddressIssue(withBuyer(null)), CUSTOMER_WITHOUT_BILLING_ADDRESS)
    assert.equal(invoiceAddressIssue(withBuyer("")), CUSTOMER_WITHOUT_BILLING_ADDRESS)
    assert.match(CUSTOMER_WITHOUT_BILLING_ADDRESS, /^The Customer has no billing address/)
    assert.match(CUSTOMER_WITHOUT_BILLING_ADDRESS, /under Customers/)
  })

  test("neither: the seller's is named first, since no invoice of the Company's is issued until it is there", () => {
    assert.equal(invoiceAddressIssue({ seller: { postalAddress: null }, buyer: { billingAddress: null } }), COMPANY_WITHOUT_POSTAL_ADDRESS)
  })

  test("the hold reasons a run releases itself are today's two sentences first, then the two the holds written before saving released them still carry", () => {
    assert.deepEqual(ADDRESS_HOLD_REASONS.slice(0, 2), [COMPANY_WITHOUT_POSTAL_ADDRESS, CUSTOMER_WITHOUT_BILLING_ADDRESS])
    assert.equal(ADDRESS_HOLD_REASONS.length, 4)
    assert.ok(ADDRESS_HOLD_REASONS.slice(2).every((reason) => reason.endsWith("the next billing run releases what was held for it.")))
  })

  test("each sentence says that saving the address releases the hold, and that the next run invoices it", () => {
    for (const sentence of [COMPANY_WITHOUT_POSTAL_ADDRESS, CUSTOMER_WITHOUT_BILLING_ADDRESS]) assert.ok(sentence.endsWith("saving it releases what was held for it, and the next billing run invoices it."))
  })

  test("a credit note prints its parties as they stand, an address cleared since taken from the invoice it credits", () => {
    const credited = PARTIES
    const cleared: InvoiceParties = { seller: { ...PARTIES.seller, legalName: "Fjordby Affald A/S", postalAddress: null }, buyer: { ...PARTIES.buyer, billingAddress: "  " } }
    const parties = creditNoteParties(cleared, credited)
    assert.equal(parties.seller.postalAddress, credited.seller.postalAddress)
    assert.equal(parties.buyer.billingAddress, credited.buyer.billingAddress)
    assert.equal(parties.seller.legalName, "Fjordby Affald A/S", "the rest as it stands")
    const moved = withBuyer("Nørrebrogade 1\n2200 København N")
    assert.equal(creditNoteParties(moved, credited).buyer.billingAddress, "Nørrebrogade 1\n2200 København N", "an address that is there is the one printed")
  })

  test("the document of an invoice the rule lets through prints both addresses, line by line, the same rows the same model", () => {
    const input: InvoiceDocumentInput = {
      kind: "invoice",
      label: "INV-1000",
      language: "da",
      currency: "DKK",
      issuedOn: "2026-12-17",
      dueOn: "2026-12-25",
      periodFrom: "2026-12-01",
      periodTo: "2026-12-17",
      paymentReference: null,
      credits: null,
      netMinor: 4_550,
      vatMinor: 1_138,
      grossMinor: 5_688,
      lines: [{ description: "Tømning 240 L", serviceDate: "2026-12-17", quantity: 1, unitPriceMinor: 4_550, netMinor: 4_550, vatPercent: 25, vatMinor: 1_138 }],
      parties: PARTIES,
    }
    assert.equal(invoiceAddressIssue(input.parties), undefined)
    const document = invoiceDocumentOf(input)
    assert.deepEqual(document.seller.slice(0, 3), ["Fjordby Affald ApS", "Havnevej 2", "4000 Roskilde"])
    assert.deepEqual(document.buyer, ["Anna Andersen", "Strandvejen 100", "2900 Hellerup"])
    assert.deepEqual(invoiceDocumentOf(input), document)
  })
})
