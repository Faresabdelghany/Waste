import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { legEnds, type PathVisit } from "../path"

const A: PathVisit = { at: [12.5, 55.6] }
const B: PathVisit = { at: [12.6, 55.7] }
const C: PathVisit = { at: [12.7, 55.8] }

describe("where a Plan's legs lead", () => {
  test("a stops-only trip's first leg leads to its second stop", () => {
    assert.deepEqual(legEnds("stops-only", [A, B, C], 2), [1, 2])
  })
  test("a full trip starts at the depot and ends by the station at the depot", () => {
    assert.deepEqual(legEnds("full", [A, B], 4), [0, 1, "home", "home"])
  })
  test("two visits at one place span no leg between them", () => {
    assert.deepEqual(legEnds("stops-only", [A, A, B], 1), [2])
    assert.deepEqual(legEnds("full", [A, B, B, C], 5), [0, 1, 3, "home", "home"])
  })
  test("legs that do not fit the visits lead nowhere that can be said", () => {
    assert.equal(legEnds("stops-only", [A, B, C], 3), null)
    assert.equal(legEnds("stops-only", [A, { at: null }, C], 2), null)
    assert.deepEqual(legEnds("full", [], 0), [])
  })
})
