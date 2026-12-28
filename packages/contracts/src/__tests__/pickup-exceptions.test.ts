import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { CODE_WITH_CONTAMINATION } from "@waste/domain/execution/office-stops"
import { PICKUP_EXCEPTION_HISTORY_MAX } from "@waste/domain/execution/pickup-exceptions"

import { PickupCorrection } from "../pickups"
import { ContaminantCode, ContaminantCodeCreate, ContaminantCodeFractionsSet, ContaminantCodePatch, PickupException, PickupExceptionHistory } from "../pickup-exceptions"

const ID = "01a0d2a4-a280-7001-8000-000000000001"
const OTHER = "01a0d2a4-a280-7001-8000-000000000002"
const STAMPS = { id: ID, createdAt: "2026-10-01T08:00:00.000Z", updatedAt: "2026-10-01T08:00:00.000Z" }
const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) => result.error?.issues.map((issue) => issue.path.join(".")) ?? []

describe("ContaminantCode", () => {
  test("is a slug, a name, a status and the fractions it applies to; a create defaults to active and every fraction", () => {
    const code = { ...STAMPS, code: "plastic-in-organic", name: "Plastic in organic waste", status: "active", wasteFractionIds: [OTHER] }
    assert.deepEqual(ContaminantCode.parse(code), code)
    assert.deepEqual(ContaminantCodeCreate.parse({ code: "food-in-paper", name: "Food in paper" }), { code: "food-in-paper", name: "Food in paper", status: "active", wasteFractionIds: [] })
    assert.deepEqual(paths(ContaminantCodeCreate.safeParse({ code: "Food In Paper", name: "x" })), ["code"], "the slug is lowercase")
    assert.deepEqual(paths(ContaminantCodeCreate.safeParse({ code: "x", name: "x", wasteFractionIds: [OTHER, OTHER] })), ["wasteFractionIds"], "each fraction once")
  })

  test("a patch moves the name and the status, never the code; the fractions are a set of their own", () => {
    assert.deepEqual(ContaminantCodePatch.parse({ status: "inactive" }), { status: "inactive" })
    assert.equal(ContaminantCodePatch.safeParse({ code: "other" }).success, false, "the code is the slug the system quotes")
    assert.equal(ContaminantCodePatch.safeParse({ wasteFractionIds: [] }).success, false, "the fractions are PUT whole")
    assert.equal(ContaminantCodePatch.safeParse({}).success, false, "a patch changes something")
    assert.deepEqual(ContaminantCodeFractionsSet.parse({ wasteFractionIds: [] }), { wasteFractionIds: [] }, "empty is every fraction")
  })
})

describe("the exception history", () => {
  test("names the stop, what it was missed or tagged for, and its evidence", () => {
    const exception = {
      pickupId: ID,
      routeId: OTHER,
      projectId: ID,
      serviceDate: "2026-10-05",
      status: "failed",
      reason: "contamination",
      contaminantCodeId: OTHER,
      origin: "generation",
      service: "empty",
      propertyId: OTHER,
      evidenceProofId: ID,
    }
    assert.deepEqual(PickupException.parse(exception), exception)
    assert.equal(PickupExceptionHistory.safeParse({ items: Array(PICKUP_EXCEPTION_HISTORY_MAX + 1).fill(exception), truncated: true }).success, false, "a history is bounded")
  })
})

describe("the correction's code", () => {
  test("tags a stop missed for contamination, or one collected all the same, and nothing else", () => {
    assert.equal(PickupCorrection.safeParse({ outcome: "failed", reason: "contamination", note: "Bags of plastic", contaminantCodeId: ID }).success, true)
    assert.equal(PickupCorrection.safeParse({ outcome: "completed", note: "Emptied, but plastic in it", contaminantCodeId: ID }).success, true)
    assert.equal(PickupCorrection.safeParse({ outcome: "failed", reason: "inaccessible", note: "x", contaminantCodeId: null }).success, true, "null leaves it untagged")
    const refused = PickupCorrection.safeParse({ outcome: "failed", reason: "inaccessible", note: "x", contaminantCodeId: ID })
    assert.deepEqual(refused.error?.issues.map((issue) => [issue.path.join("."), issue.message]), [["contaminantCodeId", CODE_WITH_CONTAMINATION]])
  })
})
