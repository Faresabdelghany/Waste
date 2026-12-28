import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { answeredByRecord, stopEvidenceOf, type EvidenceProof, type EvidenceStop } from "../evidence"

const proof = (kind: EvidenceProof["kind"], occurredAt: string, extra: Partial<EvidenceProof> = {}): EvidenceProof => ({ id: `${kind}-${occurredAt}`, kind, occurredAt, location: null, objectKey: null, ...extra })
const stop = (values: Partial<EvidenceStop>): EvidenceStop => ({ status: "failed", reason: "not-presented", service: "empty", arrivedAt: null, outcomeAt: "2026-10-24T05:42:00Z", ...values })

describe("stopEvidenceOf", () => {
  test("the stop's outcome, when it was recorded, where the device stood for it, and the proofs, in recording order", () => {
    const proofs = [
      proof("arrival", "2026-10-24T05:40:00Z", { location: [12.6, 55.7] }),
      proof("photo", "2026-10-24T05:41:00Z", { objectKey: "c/r/p.jpg", location: [12.6001, 55.7001] }),
      proof("failure", "2026-10-24T05:42:00Z", { location: [12.6002, 55.7002] }),
    ]
    assert.deepEqual(stopEvidenceOf(stop({ arrivedAt: "2026-10-24T05:40:00Z" }), proofs), {
      outcome: "failed",
      reason: "not-presented",
      service: "empty",
      corrected: false,
      at: "2026-10-24T05:42:00Z",
      location: [12.6002, 55.7002],
      proofs,
    })
  })

  test("a correction is the outcome's latest word and the office's: its place stands where the office recorded it, and the arrival's place stands in for an outcome recorded without one", () => {
    const corrected = stopEvidenceOf(stop({ status: "completed", reason: null, outcomeAt: "2026-10-24T09:00:00Z" }), [
      proof("failure", "2026-10-24T05:42:00Z", { location: [1, 1] }),
      proof("correction", "2026-10-24T09:00:00Z", { location: null }),
    ])
    assert.deepEqual([corrected.corrected, corrected.location], [true, null], "the correction is the office's: it stands nowhere")
    const arrivedOnly = stopEvidenceOf(stop({ status: "completed", reason: null, arrivedAt: "2026-10-24T05:40:00Z", outcomeAt: "2026-10-24T05:45:00Z" }), [
      proof("arrival", "2026-10-24T05:40:00Z", { location: [2, 2] }),
      proof("completion", "2026-10-24T05:45:00Z"),
    ])
    assert.deepEqual([arrivedOnly.corrected, arrivedOnly.location], [false, [2, 2]])
    assert.equal(stopEvidenceOf(stop({ status: "planned", reason: null, outcomeAt: null }), []).at, null)
  })
})

describe("answeredByRecord", () => {
  test("a missed collection is answered by the record where the driver recorded the bin was not presented at an emptying, and only then", () => {
    const notPresented = stopEvidenceOf(stop({}), [proof("failure", "2026-10-24T05:42:00Z")])
    assert.equal(answeredByRecord("missed-collection", notPresented), true)
    assert.equal(answeredByRecord("missed-collection", stopEvidenceOf(stop({ status: "skipped" }), [proof("skip", "2026-10-24T05:42:00Z")])), true)
    assert.equal(answeredByRecord("complaint", notPresented), false, "another kind of case is the office's to judge")
    assert.equal(answeredByRecord("missed-collection", { ...notPresented, reason: "inaccessible" }), false)
    assert.equal(answeredByRecord("missed-collection", { ...notPresented, outcome: "planned", reason: null, at: null }), false)
    assert.equal(answeredByRecord("missed-collection", stopEvidenceOf(stop({}), [proof("correction", "2026-10-24T09:00:00Z")])), false, "the office's correction is its word, not the driver's record: the office judges the case")
    assert.equal(answeredByRecord("missed-collection", stopEvidenceOf(stop({ service: "wash" }), [])), false, "a work order not done is never a missed collection")
  })
})
