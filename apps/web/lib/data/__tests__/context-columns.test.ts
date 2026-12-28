import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { MODULES } from "@/lib/modules/manifest"

import { collectFactColumnOptions } from "../business-view-kinds"
import { contextCell, groupedUnder, shownContextColumns } from "../context-columns"

const ticket = { context: "Harbor Offices · Parkvej 18", facts: { Customer: "Harbor Offices", Property: "Parkvej 18", Route: "RC-1042" } }

describe("a context's columns", () => {
  test("read the first of their facts the row holds, the column's own label where none are named", () => {
    assert.equal(contextCell(ticket, { label: "Customer" }), "Harbor Offices")
    assert.equal(contextCell(ticket, { label: "Property" }), "Parkvej 18")
    assert.equal(contextCell({ context: "AGR-2408", facts: { Agreement: "AGR-2408" } }, { label: "Customer", facts: ["Customer", "Agreement"] }), "AGR-2408")
  })

  test("never move a value into the column before it: a fact the row has not is the dash", () => {
    const placeOnly = { context: "Parkvej 18", facts: { Property: "Parkvej 18" } }
    assert.equal(contextCell(placeOnly, { label: "Customer" }), "—")
    assert.equal(contextCell(placeOnly, { label: "Property" }), "Parkvej 18")
  })

  test("keep a name whole that holds the separator itself", () => {
    const payment = { context: "Private owner · Istedgade 79 · 2026-12-23", facts: { Payer: "Private owner · Istedgade 79", "Paid on": "2026-12-23" } }
    const columns = MODULES["commercial.payments"].contextColumns ?? []
    assert.deepEqual(columns.map((column) => contextCell(payment, column)), ["Private owner · Istedgade 79", "—", "2026-12-23"])
  })

  test("read a part of the context where no fact says it", () => {
    const customer = { context: "Person · Owner, Payer · 2 properties", facts: { Kind: "Person" } }
    assert.equal(contextCell(customer, { label: "Role", part: 1 }), "Owner, Payer")
    assert.equal(contextCell({ context: "Person", facts: {} }, { label: "Role", part: 1 }), "—")
  })

  test("are shown but for the ones the view hides", () => {
    assert.deepEqual(shownContextColumns([{ label: "Route" }, { label: "Station" }], ["Route"]), [{ label: "Station" }])
    assert.deepEqual(shownContextColumns(undefined, []), [])
  })

  test("group the rows by what they show, and are offered as no second fact column", () => {
    const { contextColumns } = MODULES["operate.tickets"]
    assert.equal(groupedUnder(ticket, "Property", contextColumns), "Parkvej 18")
    assert.equal(groupedUnder(ticket, "Route", contextColumns), "RC-1042")
    assert.equal(groupedUnder(ticket, "Vehicle", contextColumns), "")
    assert.deepEqual(collectFactColumnOptions(MODULES["operate.tickets"], [ticket]), ["Route"])
  })
})
