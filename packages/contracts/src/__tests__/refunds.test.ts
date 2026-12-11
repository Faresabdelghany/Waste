// Refunds of a payer's credit on the wire (#429): a refund drawn on one
// source, its standing and its reversal, the office's record of one, and a
// payer's sources of credit. Each shape refuses what the database would.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { CustomerRefundable, ONE_SOURCE, Refund, RefundCreate, RefundListQuery } from "../refunds"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"

const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) => result.error?.issues.map((issue) => issue.path.join(".")) ?? []

describe("a refund on the wire", () => {
  const refund = {
    id: ID,
    recordedAt: "2026-10-14T09:30:00.000Z",
    projectId: ID,
    number: 7,
    label: "RF-7",
    customerId: OTHER,
    amountMinor: 37_500,
    currency: "DKK",
    refundedOn: "2026-10-14",
    source: "payment",
    paymentId: OTHER,
    creditNoteId: null,
    reason: "overpaid",
    note: null,
    payeeName: "Østerbro Housing",
    payeeAccount: "5470-0001234567",
    recordedBy: ID,
    status: "recorded",
    paidOutOn: null,
    reversal: null,
  }

  test("is the money paid back, its source, its reason and who recorded it, and reads recorded, paid out or reversed", () => {
    assert.deepEqual(Refund.parse(refund), refund)
    assert.equal(Refund.parse({ ...refund, status: "paid-out", paidOutOn: "2026-10-15" }).status, "paid-out")
    const reversal = { id: OTHER, recordedAt: "2026-10-15T09:30:00.000Z", refundedOn: "2026-10-15", recordedBy: ID }
    assert.deepEqual(Refund.parse({ ...refund, status: "reversed", reversal }).reversal, reversal)
    assert.deepEqual(issues(Refund.safeParse({ ...refund, amountMinor: 0 })), ["amountMinor"])
  })

  test("is recorded naming one source, a positive amount, the day and the reason; nothing the server owns", () => {
    const body = { paymentId: ID, amountMinor: 37_500, refundedOn: "2026-10-14", reason: "overpaid", payeeAccount: "DK5000400440116243" }
    assert.deepEqual(RefundCreate.parse(body), body)
    assert.deepEqual(RefundCreate.parse({ creditNoteId: ID, amountMinor: 1, refundedOn: "2026-10-14", reason: "credited" }).creditNoteId, ID)
    const neither = RefundCreate.safeParse({ amountMinor: 1, refundedOn: "2026-10-14", reason: "other" })
    assert.deepEqual([issues(neither), neither.error?.issues[0]?.message], [["paymentId"], ONE_SOURCE])
    assert.deepEqual(issues(RefundCreate.safeParse({ ...body, creditNoteId: OTHER })), ["creditNoteId"], "one source, never two")
    assert.deepEqual(issues(RefundCreate.safeParse({ ...body, amountMinor: 0 })), ["amountMinor"])
    assert.deepEqual(issues(RefundCreate.safeParse({ ...body, reason: "because" })), ["reason"])
    assert.deepEqual(issues(RefundCreate.safeParse({ ...body, payeeAccount: "5470 0001234567" })), ["payeeAccount"])
    assert.deepEqual(issues(RefundCreate.safeParse({ ...body, customerId: ID })), [""], "the payer is the source's")
  })

  test("is listed by project, payer, source, the outstanding alone and a window of days", () => {
    assert.deepEqual(RefundListQuery.parse({ customerId: ID, outstanding: "true", from: "2026-10-01" }), { limit: 50, customerId: ID, outstanding: true, from: "2026-10-01" })
  })

  test("a payer's credit is its sources, each with what it holds to refund", () => {
    const read = { customerId: ID, sources: [{ source: "credit-note", id: OTHER, projectId: ID, label: "CN-26007189", on: "2026-10-12", currency: "DKK", refundableMinor: 30_000 }] }
    assert.deepEqual(CustomerRefundable.parse(read), read)
  })
})
