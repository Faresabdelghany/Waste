// Dunning on the wire (#291 C17): the policy's body holds each step to its
// bounds and the legal cap's highest fee, and owns nothing the server does.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { DunningPolicy, DunningPolicyPut, InvoiceReminder } from "../dunning"

const TEMPLATE = "019a0d2a-4a28-7050-8000-000000000001"
const PRODUCT = "019a0d2a-4a28-7050-8000-000000000002"

describe("a dunning policy's body", () => {
  test("takes up to three steps with their days, templates and fees, and none to switch it off", () => {
    const body = { appliesFrom: "2026-12-01", feeProductId: PRODUCT, steps: [{ daysOverdue: 7, templateId: TEMPLATE, feeMinor: 0 }, { daysOverdue: 17, templateId: TEMPLATE, feeMinor: 10_000 }] }
    assert.deepEqual(DunningPolicyPut.parse(body), body)
    assert.deepEqual(DunningPolicyPut.parse({ steps: [] }), { steps: [] })
  })

  test("refuses a fourth step, a step on the due day, a fee above any cap, and a member the server owns", () => {
    const step = { daysOverdue: 7, templateId: TEMPLATE, feeMinor: 0 }
    const paths = (body: unknown) => DunningPolicyPut.safeParse(body).error?.issues.map((issue) => issue.path.join("."))
    assert.deepEqual(paths({ steps: [step, step, step, step] }), ["steps"])
    assert.deepEqual(paths({ steps: [{ ...step, daysOverdue: 0 }] }), ["steps.0.daysOverdue"])
    assert.deepEqual(paths({ steps: [{ ...step, feeMinor: 10_001 }] }), ["steps.0.feeMinor"])
    assert.deepEqual(paths({ steps: [{ ...step, position: 1 }] }), ["steps.0"])
    assert.deepEqual(paths({ steps: [], feeCap: null }), [""])
  })
})

describe("a dunning policy and a reminder", () => {
  test("read as the server answers them", () => {
    const policy = { projectId: PRODUCT, appliesFrom: null, feeProductId: null, steps: [], feeCap: { currency: "DKK", feeMaxMinor: 10_000, feeRemindersMax: 3, minDaysApart: 10, basis: "Renteloven § 9 b, stk. 2" } }
    assert.deepEqual(DunningPolicy.parse(policy), policy)
    const reminder = { id: TEMPLATE, recordedAt: "2026-12-11T08:23:00.000Z", projectId: PRODUCT, invoiceId: PRODUCT, position: 1, remindedOn: "2026-12-11", outstandingMinor: 125_000, currency: "DKK", feeMinor: 0, feeEventId: null, messageId: TEMPLATE }
    assert.deepEqual(InvoiceReminder.parse(reminder), reminder)
  })
})
