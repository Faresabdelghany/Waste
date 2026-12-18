import assert from "node:assert/strict"
import { test } from "node:test"

import { NO_STOP_FILTER, stopFilterCount, stopFilterMatches, stopFilterOptions, stopFilterToggled } from "../stop-filter"

const emptying = { status: "planned", service: "empty" }
const skippedWash = { status: "skipped", service: "wash" }

test("with nothing ticked every stop is shown", () => {
  assert.equal(stopFilterCount(NO_STOP_FILTER), 0)
  assert.equal(stopFilterMatches(NO_STOP_FILTER, emptying), true)
  assert.equal(stopFilterMatches(NO_STOP_FILTER, skippedWash), true)
})

test("a stop is shown when its status is one of the ticked ones", () => {
  const filter = { statuses: ["skipped", "failed"], services: [] }
  assert.equal(stopFilterMatches(filter, skippedWash), true)
  assert.equal(stopFilterMatches(filter, emptying), false)
})

test("the two groups narrow together: the status and the service both have to be ticked", () => {
  const filter = { statuses: ["skipped"], services: ["empty"] }
  assert.equal(stopFilterMatches(filter, skippedWash), false)
  assert.equal(stopFilterMatches(filter, { status: "skipped", service: "empty" }), true)
  assert.equal(stopFilterCount(filter), 2)
})

test("ticking a value adds it to its group and ticking it again takes it off, leaving the other group alone", () => {
  const ticked = stopFilterToggled({ statuses: [], services: ["wash"] }, "statuses", "failed")
  assert.deepEqual(ticked, { statuses: ["failed"], services: ["wash"] })
  assert.deepEqual(stopFilterToggled(ticked, "statuses", "failed"), { statuses: [], services: ["wash"] })
})

test("statuses are all offered with their counts, in the vocabulary's order; services only when a stop is for one", () => {
  const carried = ["completed", "planned", "planned"]
  assert.deepEqual(stopFilterOptions(["planned", "completed", "skipped"], carried, true), [
    { value: "planned", count: 2 },
    { value: "completed", count: 1 },
    { value: "skipped", count: 0 },
  ])
  assert.deepEqual(stopFilterOptions(["empty", "wash", "repair"], ["wash", "wash"], false), [{ value: "wash", count: 2 }])
})
