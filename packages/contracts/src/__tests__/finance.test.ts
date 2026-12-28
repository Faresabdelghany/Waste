import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { WeightReviewState } from "../finance"
import { refusal } from "./expect"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"

describe("WeightReviewState", () => {
  test("is the reading an unload carries: captured with two nulls where nobody has looked, the decision with the review and the correction it wrote", () => {
    assert.deepEqual(WeightReviewState.parse({ status: "captured", latestReviewId: null, correctionUnloadId: null }), { status: "captured", latestReviewId: null, correctionUnloadId: null })
    assert.deepEqual(WeightReviewState.parse({ status: "corrected", latestReviewId: ID, correctionUnloadId: OTHER }), { status: "corrected", latestReviewId: ID, correctionUnloadId: OTHER })
    assert.deepEqual(refusal(WeightReviewState.safeParse({ status: "needs-review", latestReviewId: null, correctionUnloadId: null })).map((issue) => issue.path), ["status"])
    assert.deepEqual(refusal(WeightReviewState.safeParse({ status: "approved" })).map((issue) => issue.path).sort(), ["correctionUnloadId", "latestReviewId"], "never null itself, and its two ids are given, null or not")
  })
})
