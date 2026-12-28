import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Transition } from "../../machine"
import { correctedUnload, weightReviewTransition } from "../transitions"
import { WEIGHT_REVIEW_DECISIONS, WEIGHT_REVIEW_STATUSES, type WeightReviewDecision, type WeightReviewStatus } from "../vocabulary"

const CORRECTION = "018f7c34-a000-7000-8000-0000000000c1"
const CORRECTED = "This unload was corrected by unload 018f7c34-a000-7000-8000-0000000000c1; review that one"

const reviewTable: Record<WeightReviewStatus, Record<WeightReviewDecision, Transition<WeightReviewStatus>>> = {
  captured: {
    approved: { kind: "move", to: "approved" },
    rejected: { kind: "move", to: "rejected" },
    corrected: { kind: "move", to: "corrected" },
  },
  approved: {
    approved: { kind: "stay" },
    rejected: { kind: "move", to: "rejected" },
    corrected: { kind: "move", to: "corrected" },
  },
  rejected: {
    approved: { kind: "move", to: "approved" },
    rejected: { kind: "stay" },
    corrected: { kind: "move", to: "corrected" },
  },
  corrected: {
    approved: { kind: "refuse", sentence: CORRECTED },
    rejected: { kind: "refuse", sentence: CORRECTED },
    corrected: { kind: "refuse", sentence: CORRECTED },
  },
}

describe("weightReviewTransition", () => {
  test("every status under every decision, as the table spells it", () => {
    for (const status of WEIGHT_REVIEW_STATUSES) {
      for (const decision of WEIGHT_REVIEW_DECISIONS) {
        assert.deepEqual(weightReviewTransition(status, decision, status === "corrected" ? CORRECTION : null), reviewTable[status][decision], `${status} under ${decision}`)
      }
    }
  })

  test("the same decision again is nothing to do, a corrected unload takes no decision and names the row to review, and a correction is a decision like the other two", () => {
    assert.deepEqual(weightReviewTransition("approved", "approved", null), { kind: "stay" })
    assert.deepEqual(weightReviewTransition("rejected", "approved", null), { kind: "move", to: "approved" }, "a rejection reconsidered")
    assert.deepEqual(weightReviewTransition("approved", "corrected", null), { kind: "move", to: "corrected" }, "an approved weight corrected after all")
    assert.deepEqual(weightReviewTransition("corrected", "approved", CORRECTION), { kind: "refuse", sentence: correctedUnload(CORRECTION) })
    assert.equal(correctedUnload("x"), "This unload was corrected by unload x; review that one")
    assert.equal(weightReviewTransition("corrected", "corrected", CORRECTION).kind, "refuse", "a second correction goes on the new row, not this one")
  })
})
