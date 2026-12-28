// An unload's review status over the latest decision or none.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { weightReviewStatus } from "../readings"
import { WEIGHT_REVIEW_DECISIONS } from "../vocabulary"

describe("weightReviewStatus", () => {
  test("is the latest decision, or captured when nobody has looked", () => {
    assert.equal(weightReviewStatus(null), "captured")
    for (const decision of WEIGHT_REVIEW_DECISIONS) assert.equal(weightReviewStatus(decision), decision)
  })
})
