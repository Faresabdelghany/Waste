// A status chip's tone (`recordStatusTone`, business-record-views.tsx): an
// issued invoice is the normal state of a fresh one, never the destructive red
// its spelling's "issue" used to match (#261); a fault called an issue still is.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { recordProgress, recordStatusTone } from "@/components/platform/business-record-views"

describe("recordStatusTone", () => {
  test("a record as it should be asks for nobody: a draft or a scheduled one is no warning, where a pending or a partial one is", () => {
    for (const status of ["Draft", "Scheduled", "Planned"]) assert.equal(recordStatusTone(status), "neutral", status)
    for (const status of ["Pending", "Partial", "Needs review"]) assert.equal(recordStatusTone(status), "warning", status)
  })

  test("an issued invoice is a good state, as an active or published row is", () => {
    assert.equal(recordStatusTone("Issued"), "success")
    assert.equal(recordStatusTone("Published"), "success")
  })

  test("an issue, or issues, is still a fault, as a failure is", () => {
    assert.equal(recordStatusTone("Validation issue"), "destructive")
    assert.equal(recordStatusTone("Issues found"), "destructive")
    assert.equal(recordStatusTone("Failed"), "destructive")
  })

  test("a stock movement's kinds are all plain: an Issue into service is no fault", () => {
    for (const kind of ["Receipt", "Issue", "Return", "Transfer", "Adjustment", "Decommission"]) assert.equal(recordStatusTone(kind), "neutral", kind)
  })
})

describe("recordProgress", () => {
  test("a ring says how far along a record is, by its value or its completion", () => {
    assert.equal(recordProgress({ status: "In progress", value: "3/10 stops" }), 30)
    assert.equal(recordProgress({ status: "Completed", value: "" }), 100)
    assert.equal(recordProgress({ status: "Planned", value: "" }), null)
  })

  test("a cancelled record has no ring, however many of its stops were decided", () => {
    assert.equal(recordProgress({ status: "Cancelled", value: "10/10 stops" }), null)
  })
})
