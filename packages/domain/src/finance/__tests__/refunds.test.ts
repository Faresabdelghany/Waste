// Refunds of a payer's credit (#429): what a payment and a credit note hold
// to refund, how a refund stands, what a match reversal may not take back,
// and an outgoing bank line matched to the one refund it pays out.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { refundLabel } from "../../numbering"
import { coversRefunds, creditNoteRefundable, matchRefundLine, overpaidOf, PAYEE_ACCOUNT_PATTERN, paymentRefundable, refundLabels, refundStatus, type OpenRefund } from "../refunds"

describe("what a source of credit holds to refund", () => {
  test("a payment holds its amount less its allocations and its refunds, never less than nothing", () => {
    assert.equal(paymentRefundable({ amountMinor: 150_000, allocatedMinor: 100_000, refundedMinor: 0 }), 50_000)
    assert.equal(paymentRefundable({ amountMinor: 150_000, allocatedMinor: 100_000, refundedMinor: 20_000 }), 30_000)
    assert.equal(paymentRefundable({ amountMinor: 100_000, allocatedMinor: 100_000, refundedMinor: 0 }), 0)
  })

  test("an invoice is overpaid by what its allocations put on it past what it owes after its credit notes", () => {
    assert.equal(overpaidOf({ grossMinor: 100_000, creditedMinor: -30_000, allocatedMinor: 100_000 }), 30_000)
    assert.equal(overpaidOf({ grossMinor: 100_000, creditedMinor: -30_000, allocatedMinor: 50_000 }), 0, "a part paid is no overpayment")
  })

  test("a credit note holds what its invoice was overpaid, less every credit note's refunds, and at most its own gross less its own", () => {
    const invoice = { grossMinor: 100_000, creditedMinor: -50_000, allocatedMinor: 100_000 }
    // Two notes of 30 000 and 20 000 share the 50 000 the invoice was overpaid.
    assert.equal(creditNoteRefundable({ invoice, refundedOnInvoiceMinor: 0, creditNoteGrossMinor: -30_000, refundedOnCreditNoteMinor: 0 }), 30_000)
    assert.equal(creditNoteRefundable({ invoice, refundedOnInvoiceMinor: 30_000, creditNoteGrossMinor: -20_000, refundedOnCreditNoteMinor: 0 }), 20_000)
    assert.equal(creditNoteRefundable({ invoice, refundedOnInvoiceMinor: 30_000, creditNoteGrossMinor: -30_000, refundedOnCreditNoteMinor: 30_000 }), 0)
    // Paid 80 000 of what was 100 000: the credit of 50 000 leaves 30 000 owing to the payer.
    assert.equal(creditNoteRefundable({ invoice: { ...invoice, allocatedMinor: 80_000 }, refundedOnInvoiceMinor: 0, creditNoteGrossMinor: -50_000, refundedOnCreditNoteMinor: 0 }), 30_000)
    assert.equal(creditNoteRefundable({ invoice: { ...invoice, allocatedMinor: 0 }, refundedOnInvoiceMinor: 0, creditNoteGrossMinor: -50_000, refundedOnCreditNoteMinor: 0 }), 0, "an unpaid invoice's credit is owed to nobody")
  })

  test("a match reversal may not take back money a credit note's refund paid out", () => {
    const invoice = { grossMinor: 100_000, creditedMinor: -100_000, allocatedMinor: 100_000 }
    assert.equal(coversRefunds(invoice, 0, 100_000), true)
    assert.equal(coversRefunds(invoice, 40_000, 60_000), true)
    assert.equal(coversRefunds(invoice, 40_000, 60_001), false)
  })
})

describe("a refund's standing", () => {
  test("reads recorded, then paid out once a bank line shows it, and reversed whatever else", () => {
    assert.equal(refundStatus({ reversed: false, paidOutOn: null }), "recorded")
    assert.equal(refundStatus({ reversed: false, paidOutOn: "2026-10-12" }), "paid-out")
    assert.equal(refundStatus({ reversed: true, paidOutOn: null }), "reversed")
  })

  test("pays out to an IBAN or a Danish registration number and account", () => {
    const account = new RegExp(PAYEE_ACCOUNT_PATTERN)
    assert.equal(account.test("DK5000400440116243"), true)
    assert.equal(account.test("5470-0001234567"), true)
    assert.equal(account.test("5470 0001234567"), false, "spaces are the reader's, not the account's")
    assert.equal(account.test("dk5000400440116243"), false)
  })
})

describe("matching an outgoing bank line to a refund", () => {
  const open = (overrides: Partial<OpenRefund> = {}): OpenRefund => ({ id: "r1", label: refundLabel(7), currency: "DKK", amountMinor: 30_000, open: true, ...overrides })
  const line = (overrides: { amountMinor?: number; currency?: string; reference?: string; text?: string } = {}) => ({ amountMinor: -30_000, currency: "DKK", reference: "", text: "", ...overrides })

  test("by the one refund label its reference or its text names, in the refund's currency for exactly its amount", () => {
    assert.equal(matchRefundLine(line({ reference: "RF-7" }), [open()]), "r1")
    assert.equal(matchRefundLine(line({ text: "Tilbagebetaling RF-7, Østerbro Housing" }), [open()]), "r1")
    assert.deepEqual(refundLabels({ reference: "RF-7", text: "RF-7 igen" }), ["RF-7"], "a label named twice is one")
  })

  test("matches nothing it is not certain of: two labels, another amount or currency, a refund paid out or reversed, or money coming in", () => {
    assert.equal(matchRefundLine(line({ reference: "RF-7", text: "RF-8" }), [open(), open({ id: "r2", label: "RF-8" })]), null)
    assert.equal(matchRefundLine(line({ reference: "RF-7", amountMinor: -29_999 }), [open()]), null)
    assert.equal(matchRefundLine(line({ reference: "RF-7", currency: "EUR" }), [open()]), null)
    assert.equal(matchRefundLine(line({ reference: "RF-7" }), [open({ open: false })]), null)
    assert.equal(matchRefundLine(line({ reference: "RF-7", amountMinor: 30_000 }), [open()]), null)
    assert.equal(matchRefundLine(line({ reference: "RF-70" }), [open()]), null, "a label is a word of its own")
  })
})
