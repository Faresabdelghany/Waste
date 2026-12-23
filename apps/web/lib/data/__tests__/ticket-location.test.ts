// A ticket's point (M12 of #293), as the office types it and reads it back:
// latitude first, as a map gives it, longitude first on the wire.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { FlatPoint } from "@waste/contracts/geojson"

import { mapsHref, pointFromText, pointText } from "../ticket-location"

describe("a ticket's location", () => {
  test("reads latitude, then longitude, separated by a comma, a semicolon or spaces, onto the wire's longitude-first point", () => {
    const point = { type: "Point", coordinates: [12.5683, 55.6761] }
    assert.deepEqual(pointFromText("55.6761, 12.5683"), point)
    assert.deepEqual(pointFromText(" 55.6761;12.5683 "), point)
    assert.deepEqual(pointFromText("55.6761 12.5683"), point)
    assert.ok(FlatPoint.safeParse(pointFromText("55.6761, 12.5683")).success)
  })

  test("is none when blank, and nothing at all when it is no point", () => {
    assert.equal(pointFromText("  "), null)
    for (const text of ["Nørrebrogade 1", "55.6761", "55.6761, 12.5683, 3", "95, 12", "55, 181", "55,6761 12,5683x"]) assert.equal(pointFromText(text), undefined, text)
  })

  test("is shown to five decimals, latitude first, and opens in Maps over the point", () => {
    const point = { type: "Point" as const, coordinates: [12.5683, 55.6761] as [number, number] }
    assert.equal(pointText(point), "55.67610, 12.56830")
    assert.deepEqual(pointFromText(pointText(point)), point)
    assert.equal(mapsHref(point), "https://www.google.com/maps/search/?api=1&query=55.6761%2C12.5683")
  })
})
