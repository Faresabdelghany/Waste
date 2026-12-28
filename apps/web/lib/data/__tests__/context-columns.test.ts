import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { MODULES } from "@/lib/modules/manifest"

import { collectFactColumnOptions } from "../business-view-kinds"
import { contextCell, groupedUnder, shownContextColumns } from "../context-columns"

const ticket = { context: "Parkvej 18", facts: { Property: "Parkvej 18", Route: "RC-1042" } }

describe("a context's columns", () => {
  test("read the first of their facts the row holds, the column's own label where none are named", () => {
    assert.equal(contextCell(ticket, { label: "Route" }), "RC-1042")
    assert.equal(contextCell(ticket, { label: "Property" }), "Parkvej 18")
    assert.equal(contextCell({ context: "", facts: { Kind: "Transfer station" } }, { label: "Type", facts: ["Type", "Kind"] }), "Transfer station")
  })

  test("never move a value into the column before it: a fact the row has not is the dash", () => {
    const placeOnly = { context: "Parkvej 18", facts: { Property: "Parkvej 18" } }
    assert.equal(contextCell(placeOnly, { label: "Route" }), "—")
    assert.equal(contextCell(placeOnly, { label: "Property" }), "Parkvej 18")
  })

  test("keep a name whole that holds the separator itself", () => {
    const property = { context: "Istedgade 79 · stairwell B · Residential", facts: { Address: "Istedgade 79 · stairwell B", "Property type": "Residential" } }
    const columns = MODULES["customers.properties"].contextColumns ?? []
    assert.deepEqual(columns.map((column) => contextCell(property, column)), ["Istedgade 79 · stairwell B", "Residential"])
  })

  test("read a part of the context where no fact says it", () => {
    const suggestion = { context: "Østerbro · Weighbridge", facts: { Kind: "Capacity" } }
    assert.equal(contextCell(suggestion, { label: "Source", part: 1 }), "Weighbridge")
    assert.equal(contextCell({ context: "Østerbro", facts: {} }, { label: "Source", part: 1 }), "—")
  })

  test("are shown but for the ones the view hides", () => {
    assert.deepEqual(shownContextColumns([{ label: "Route" }, { label: "Station" }], ["Route"]), [{ label: "Station" }])
    assert.deepEqual(shownContextColumns(undefined, []), [])
  })

  test("group the rows by what they show", () => {
    const { contextColumns } = MODULES["operate.tickets"]
    assert.equal(groupedUnder(ticket, "Property", contextColumns), "Parkvej 18")
    assert.equal(groupedUnder(ticket, "Route", contextColumns), "RC-1042")
    assert.equal(groupedUnder(ticket, "Vehicle", contextColumns), "")
    assert.deepEqual(collectFactColumnOptions(MODULES["operate.tickets"], [ticket]), ["Property", "Route"])
  })
})
