// The sales pipeline's wire (M9 of #293): a lead's and a quotation's write
// bodies, strict; a line at exactly one place; a draft's lines each once; the
// acceptance's body.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { QUOTATION_LINES_MAX } from "@waste/domain/sales/quotations"

import { EACH_LINE_ONCE, LeadActivityCreate, LeadCreate, LeadLose, LeadPatch, ONE_PLACE_A_LINE, QuotationAccept, QuotationCreate, QuotationLines, QuotationPatch, QuotationSend } from "../sales"

const ID = "018f7c31-a000-7000-8000-000000000001"
const OTHER = "018f7c31-a000-7000-8000-000000000002"

describe("a lead's bodies", () => {
  test("a create takes the project, the kind, the name and the source; the rest is optional; the status is the server's", () => {
    const body = { projectId: ID, kind: "organisation", name: "Havnens Bageri ApS", source: "phone" }
    assert.equal(LeadCreate.safeParse(body).success, true)
    assert.equal(LeadCreate.safeParse({ ...body, status: "won" }).success, false)
    assert.equal(LeadCreate.safeParse({ ...body, source: "carrier-pigeon" }).success, false)
    assert.equal(LeadCreate.safeParse({ ...body, customerId: ID, email: "bager@example.dk" }).success, true)
  })

  test("a patch moves no project and changes something", () => {
    assert.equal(LeadPatch.safeParse({}).success, false)
    assert.equal(LeadPatch.safeParse({ projectId: ID }).success, false)
    assert.equal(LeadPatch.safeParse({ phone: null }).success, true)
  })

  test("a loss says why, and an activity says what happened", () => {
    assert.equal(LeadLose.safeParse({}).success, false)
    assert.equal(LeadLose.safeParse({ reason: "Chose another hauler" }).success, true)
    assert.equal(LeadActivityCreate.safeParse({ kind: "call", summary: "Asked for a price on two 660 L bins" }).success, true)
    assert.equal(LeadActivityCreate.safeParse({ kind: "call", summary: "x", recordedBy: ID }).success, false)
  })
})

describe("a quotation's bodies", () => {
  test("a create names its lead; the cadence defaults to monthly; a patch keeps the lead", () => {
    assert.equal(QuotationCreate.parse({ leadId: ID }).billingCadence, "monthly")
    assert.equal(QuotationCreate.safeParse({ leadId: ID, status: "sent" }).success, false)
    assert.equal(QuotationPatch.safeParse({ leadId: ID }).success, false)
    assert.equal(QuotationPatch.safeParse({ validTo: "2027-01-01" }).success, true)
  })

  test("a line is at exactly one place, and a quantity defaults to one", () => {
    const line = { productId: ID, propertyId: OTHER }
    assert.equal(QuotationLines.parse({ lines: [line] }).lines[0]?.quantity, 1)
    const neither = QuotationLines.safeParse({ lines: [{ productId: ID }] })
    assert.equal(neither.error?.issues[0]?.message, ONE_PLACE_A_LINE)
    assert.equal(QuotationLines.safeParse({ lines: [{ productId: ID, propertyId: OTHER, sharedCollectionPointId: ID }] }).success, false)
  })

  test("a product at a place is named once, and the lines are bounded", () => {
    const line = { productId: ID, propertyId: OTHER }
    assert.equal(QuotationLines.safeParse({ lines: [line, line] }).error?.issues[0]?.message, EACH_LINE_ONCE)
    assert.equal(QuotationLines.safeParse({ lines: [line, { ...line, quantity: 2, propertyId: ID }] }).success, true)
    const many = Array.from({ length: QUOTATION_LINES_MAX + 1 }, (_, index) => ({ productId: ID, propertyId: `018f7c31-a000-7000-8000-${String(index).padStart(12, "0")}` }))
    assert.equal(QuotationLines.safeParse({ lines: many }).success, false)
  })

  test("a send takes a template or nothing", () => {
    assert.equal(QuotationSend.safeParse({}).success, true)
    assert.equal(QuotationSend.safeParse({ templateId: ID }).success, true)
    assert.equal(QuotationSend.safeParse({ to: "x@example.dk" }).success, false)
  })

  test("an acceptance names the day, the person, the channel and the agreement's number", () => {
    const body = { acceptedOn: "2026-12-11", acceptedBy: "Mette Holm", channel: "signed-copy", agreementNumber: "AGR-3001" }
    assert.equal(QuotationAccept.safeParse(body).success, true)
    for (const field of Object.keys(body)) {
      const { [field as keyof typeof body]: _left, ...short } = body
      assert.equal(QuotationAccept.safeParse(short).success, false, field)
    }
    assert.equal(QuotationAccept.safeParse({ ...body, channel: "carrier-pigeon" }).success, false)
  })
})
