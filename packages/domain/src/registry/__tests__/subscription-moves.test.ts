// A container moved to another subscription where it stands (subscription-moves.ts):
// the same place, another subscription of the project, in force on the day.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { movableTo, movedTo, samePlace, type MoveSource, type MoveTarget } from "../subscription-moves"

const PROJECT = "01a0d3a5-e5e0-7000-8000-0000000000a1"
const OTHER_PROJECT = "01a0d3a5-e5e0-7000-8000-0000000000a2"
const PROPERTY = "01a0d3a5-e5e0-7000-8000-0000000000b1"
const OTHER_PROPERTY = "01a0d3a5-e5e0-7000-8000-0000000000b2"
const POINT = "01a0d3a5-e5e0-7000-8000-0000000000c1"
const OLD = "01a0d3a5-e5e0-7000-8000-0000000000d1"
const NEW = "01a0d3a5-e5e0-7000-8000-0000000000d2"

const atProperty = { propertyId: PROPERTY, sharedCollectionPointId: null }
const from: MoveSource = { projectId: PROJECT, place: atProperty, subscriptionId: OLD }
const target = (over: Partial<MoveTarget> = {}): MoveTarget => ({ id: NEW, projectId: PROJECT, ...atProperty, validFrom: "2026-12-14", validTo: null, ...over })

describe("samePlace", () => {
  test("the same property, or the same point, and never two rows that name no place", () => {
    assert.equal(samePlace(atProperty, { propertyId: PROPERTY, sharedCollectionPointId: null }), true)
    assert.equal(samePlace(atProperty, { propertyId: OTHER_PROPERTY, sharedCollectionPointId: null }), false)
    assert.equal(samePlace(atProperty, { propertyId: null, sharedCollectionPointId: POINT }), false)
    assert.equal(samePlace({ propertyId: null, sharedCollectionPointId: POINT }, { propertyId: null, sharedCollectionPointId: POINT }), true)
    assert.equal(samePlace({ propertyId: null, sharedCollectionPointId: null }, { propertyId: null, sharedCollectionPointId: null }), false)
  })
})

describe("movableTo", () => {
  test("another subscription of the project at the same place, in force on the day", () => {
    assert.equal(movableTo(target(), from, "2026-12-14"), true)
  })

  test("not the subscription it serves, another project's, or one at another place", () => {
    assert.equal(movableTo(target({ id: OLD }), from, "2026-12-14"), false)
    assert.equal(movableTo(target({ projectId: OTHER_PROJECT }), from, "2026-12-14"), false)
    assert.equal(movableTo(target({ propertyId: OTHER_PROPERTY }), from, "2026-12-14"), false)
  })

  test("its period half-open: not before its first day, and not on its first day out", () => {
    assert.equal(movableTo(target(), from, "2026-12-13"), false)
    assert.equal(movableTo(target({ validTo: "2027-01-01" }), from, "2026-12-31"), true)
    assert.equal(movableTo(target({ validTo: "2027-01-01" }), from, "2027-01-01"), false)
  })

  test("a public placement moves to a subscription at its point", () => {
    const publicly: MoveSource = { projectId: PROJECT, place: { propertyId: null, sharedCollectionPointId: POINT }, subscriptionId: null }
    assert.equal(movableTo(target({ propertyId: null, sharedCollectionPointId: POINT }), publicly, "2026-12-14"), true)
  })
})

describe("movedTo", () => {
  test("names the subscription and the first day under it", () => {
    assert.equal(movedTo("CAI-AGR-006 · Residual 240L", "2026-12-14"), "Moved to subscription CAI-AGR-006 · Residual 240L from 2026-12-14")
  })
})
