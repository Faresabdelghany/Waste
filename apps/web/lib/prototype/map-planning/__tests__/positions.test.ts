import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../../prototype-record"
import { inBounds } from "@waste/domain/map-planning/geo"
import { containerLocation, placeLocation } from "../positions"
import { TEST_GAZETTEER } from "./gazetteer-fixture"

function container(
  facts: Record<string, string>,
  extra: Partial<BusinessRecord> = {},
): BusinessRecord {
  return {
    id: "c",
    name: "BIN-1",
    context: "",
    status: "Available",
    owner: "",
    value: "",
    updated: "",
    description: "",
    facts: { Address: "Ryesgade 45, 2200 København N", Property: "Ryesgade 45", ...facts },
    related: [],
    source: "",
    freshness: "",
    ...extra,
  }
}

describe("containerLocation", () => {
  test("containers at one property share one spot; different properties differ", () => {
    const a = containerLocation(container({}, { id: "a" }), TEST_GAZETTEER)
    const b = containerLocation(container({}, { id: "b" }), TEST_GAZETTEER)
    const other = containerLocation(
      container({ Address: "Jagtvej 10, 2200 København N", Property: "Jagtvej 10" }, { id: "c" }), TEST_GAZETTEER)
    assert.ok(a && b && other)
    assert.deepEqual(a, b)
    assert.notDeepEqual(a, other)
  })

  test("out-of-service containers have no place on the map", () => {
    assert.equal(
      containerLocation(
        container({ Address: "Warehouse West · aisle C2", Property: "—" }, { status: "In storage" }), TEST_GAZETTEER),
      null,
    )
    assert.equal(containerLocation(container({}, { status: "In transit" }), TEST_GAZETTEER), null)
    assert.equal(containerLocation(container({}, { status: "Ended" }), TEST_GAZETTEER), null)
    assert.equal(containerLocation(container({ Address: "—", Property: "—" }), TEST_GAZETTEER), null)
  })

  test("typed coordinates win over the address", () => {
    const located = containerLocation(
      container({}, { submittedValues: { latitude: "55.7000", longitude: "12.6000" } }), TEST_GAZETTEER)
    assert.deepEqual(located, { lng: 12.6, lat: 55.7 })
    const garbage = containerLocation(
      container({}, { submittedValues: { latitude: "north", longitude: "12.6" } }), TEST_GAZETTEER)
    assert.ok(garbage && garbage.lat !== 55.7, "unparseable coordinates fall back to the address")
  })
})

describe("placeLocation", () => {
  const record = (id: string, facts: Record<string, string>, extra: Partial<BusinessRecord> = {}): BusinessRecord => ({ ...container({}, extra), id, facts })
  const depot = record("depot", { Address: "Sundkrogsgade 21, 2100 København Ø" })
  const station = record("station", { Address: "Kraftværksvej 31" }, { submittedValues: { latitude: "55.6512", longitude: "12.6180" } })
  const unplacedDepot = record("depot-2", { Address: "Gammel Køge Landevej 1" })

  test("typed coordinates place a depot or a station; an address does so only on a gazetteer street", () => {
    assert.deepEqual(placeLocation(station, TEST_GAZETTEER), { lng: 12.618, lat: 55.6512 })
    const placed = placeLocation(depot, TEST_GAZETTEER)
    assert.ok(placed && inBounds(placed, { west: 12.58, south: 55.7, east: 12.6, north: 55.72 }), JSON.stringify(placed))
  })

  test("a base the gazetteer cannot place is null, never a hashed spot", () => {
    assert.equal(placeLocation(unplacedDepot, TEST_GAZETTEER), null)
    assert.equal(placeLocation(record("nowhere", {}), TEST_GAZETTEER), null)
    // The form's typed address counts when no display fact carries one.
    const typedAddress = record("typed", {}, { submittedValues: { address: "Jagtvej 4, 2200 København N" } })
    assert.deepEqual(placeLocation(typedAddress, TEST_GAZETTEER), placeLocation(record("f", { Address: "Jagtvej 4" }), TEST_GAZETTEER))
  })

  test("garbage coordinates fall back to the address", () => {
    const garbage = record("g", { Address: "Ryesgade 3, 2200 København N" }, { submittedValues: { latitude: "north", longitude: "12" } })
    assert.deepEqual(placeLocation(garbage, TEST_GAZETTEER), placeLocation(record("h", { Address: "Ryesgade 3, 2200 København N" }), TEST_GAZETTEER))
  })
})
