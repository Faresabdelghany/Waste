// Refunds on the adapter (#429): a customer's credit and refunds read through
// the client, a refund's body built from what the dialog holds — one source,
// its amount in minor units, its account without spaces — and refused before
// the API is asked where a field will not do; a refund undone only while no
// bank statement shows it paid out. A statement file's summary counts its
// outgoing lines, and each line's outcome says the refund it pays out. The
// bodies are held against the contracts' own zod schemas.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BankLineResult } from "@waste/contracts/payments"
import { RefundCreate, type Refund, type RefundableSource } from "@waste/contracts/refunds"
import { bankFileOf } from "@waste/domain/finance/payments"

import { bankFileSummary, bankOutcomeText } from "../records/payments"
import { blankRefundDraft, customerRefundable, customerRefunds, isRefundRefusal, recordRefund, refundableLine, refundBodyOf, refundLine, refundUndoable, reverseRefund } from "../records/refunds"
import { bodyOf, clientOver, json, scripted } from "./scripted-fetch"

const CUSTOMER = "01a0d2a4-a280-700b-8000-000000000002"
const PROJECT = "01a0d2a4-a280-7002-8000-000000000001"
const payment: RefundableSource = { source: "payment", id: "01a0d2a4-a280-7090-8000-000000000001", projectId: PROJECT, label: "Faktura okt", on: "2026-10-05", currency: "DKK", refundableMinor: 30_000 }
const creditNote: RefundableSource = { source: "credit-note", id: "01a0d2a4-a280-7080-8000-000000000002", projectId: PROJECT, label: "CN-26007189", on: "2026-10-12", currency: "DKK", refundableMinor: 12_500 }
const refund: Refund = {
  id: "01a0d2a4-a280-70a0-8000-000000000001",
  recordedAt: "2026-10-12T08:00:00.000Z",
  projectId: PROJECT,
  number: 7,
  label: "RF-7",
  customerId: CUSTOMER,
  amountMinor: 12_500,
  currency: "DKK",
  refundedOn: "2026-10-12",
  source: "credit-note",
  paymentId: null,
  creditNoteId: creditNote.id,
  reason: "credited",
  note: null,
  payeeName: null,
  payeeAccount: null,
  recordedBy: null,
  status: "recorded",
  paidOutOn: null,
  reversal: null,
}

describe("a customer's refunds through the client", () => {
  test("reads the credit to refund and the refunds paid back, records one and undoes one", async () => {
    const { fetch, calls } = scripted([
      () => json({ customerId: CUSTOMER, sources: [payment, creditNote] }),
      () => json({ items: [refund], nextCursor: null }),
      () => json(refund, 201, { location: `/refunds/${refund.id}` }),
      () => json({ ...refund, status: "reversed" }, 201),
    ])
    const client = clientOver(fetch)
    assert.deepEqual(await customerRefundable(client, CUSTOMER), [payment, creditNote])
    assert.deepEqual(await customerRefunds(client, CUSTOMER), [refund])
    const body = refundBodyOf(blankRefundDraft(creditNote, "2026-10-14"), creditNote)
    assert.ok(!isRefundRefusal(body))
    assert.equal((await recordRefund(client, body)).label, "RF-7")
    assert.equal((await reverseRefund(client, refund.id)).status, "reversed")
    assert.deepEqual(
      calls.map((call) => [call.init.method ?? "GET", call.url.replace("http://api.test", "")]),
      [
        ["GET", `/customers/${CUSTOMER}/refundable`],
        ["GET", `/refunds?limit=200&customerId=${CUSTOMER}`],
        ["POST", "/refunds"],
        ["POST", `/refunds/${refund.id}/reverse`],
      ],
    )
    assert.ok(RefundCreate.safeParse(bodyOf(calls[2])).success, "the body is the contract's")
  })
})

describe("the refund dialog's body", () => {
  test("a draft starts at all the source holds, paid out today or on the source's own day if that is later", () => {
    assert.deepEqual(blankRefundDraft(payment, "2026-10-14"), { amount: "300.00", refundedOn: "2026-10-14", reason: "overpaid", payeeName: "", payeeAccount: "", note: "" })
    assert.equal(blankRefundDraft(creditNote, "2026-10-10").refundedOn, "2026-10-12")
    assert.equal(blankRefundDraft(creditNote, "2026-10-14").reason, "credited")
  })

  test("names its one source, the amount in minor units and the account without spaces", () => {
    const body = refundBodyOf({ amount: "120,50", refundedOn: "2026-10-14", reason: "paid-twice", payeeName: " Anna Jensen ", payeeAccount: "dk50 0040 0440 1162 43", note: "" }, payment)
    assert.deepEqual(body, { paymentId: payment.id, amountMinor: 12_050, refundedOn: "2026-10-14", reason: "paid-twice", payeeName: "Anna Jensen", payeeAccount: "DK5000400440116243" })
    assert.ok(RefundCreate.safeParse(body).success)
    const fromNote = refundBodyOf(blankRefundDraft(creditNote, "2026-10-14"), creditNote)
    assert.deepEqual([("creditNoteId" in fromNote && fromNote.creditNoteId) || null, "paymentId" in fromNote], [creditNote.id, false])
  })

  test("refuses at its field what will not do, before the API is asked", () => {
    const draft = blankRefundDraft(payment, "2026-10-14")
    const field = (patch: Partial<typeof draft>) => {
      const body = refundBodyOf({ ...draft, ...patch }, payment)
      return isRefundRefusal(body) ? body.field : null
    }
    assert.equal(field({ amount: "0" }), "amount")
    assert.equal(field({ amount: "300.01" }), "amount", "more than the source holds")
    assert.equal(field({ refundedOn: "" }), "refundedOn")
    assert.equal(field({ reason: "" }), "reason")
    assert.equal(field({ payeeAccount: "not an account" }), "payeeAccount")
    assert.equal(field({}), null)
  })
})

describe("how a refund and a statement's lines read", () => {
  test("a source says what it holds, a refund where it stands, and only a recorded one is undone", () => {
    assert.equal(refundableLine(creditNote).startsWith("Credit note CN-26007189 of 2026-10-12 · "), true)
    assert.match(refundLine(refund), /^RF-7 · .+ on 2026-10-12 · Credited after payment · not yet on a bank statement$/)
    assert.match(refundLine({ ...refund, status: "paid-out", paidOutOn: "2026-10-13" }), /paid out on 2026-10-13$/)
    assert.deepEqual([refundUndoable(refund), refundUndoable({ ...refund, status: "paid-out" }), refundUndoable({ ...refund, status: "reversed" })], [true, false, false])
  })

  test("a statement file's summary counts the outgoing lines, and an outgoing line's outcome says whether it pays out a refund", () => {
    const file = bankFileOf(["booked_on;amount;currency;reference;text", "2026-10-12;625,00;DKK;;Betaling", "2026-10-12;-125,00;DKK;RF-7;Refund", "2026-10-12;-12,00;DKK;;Bank fee"].join("\n"))
    assert.equal(bankFileSummary("october.csv", file), "october.csv: 1 incoming line, 2 outgoing, 0 not read.")
    const none: BankLineResult = { row: 3, outcome: "matched", paymentId: null, invoiceId: null, allocatedMinor: 0, by: null, refundId: refund.id }
    const name = () => "INV-26007188"
    assert.equal(bankOutcomeText(none, name, "DKK"), "Pays out the refund it names")
    assert.equal(bankOutcomeText({ ...none, outcome: "skipped", refundId: null }, name, "DKK"), "Outgoing: names no refund to pay out")
    assert.equal(bankOutcomeText({ ...none, outcome: "duplicate" }, name, "DKK"), "Imported already")
  })
})
