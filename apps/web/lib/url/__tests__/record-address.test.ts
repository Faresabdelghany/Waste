// What a workspace's address says about its record (#674): once the record
// it names has opened, the address names it by the id every session reads it
// under, every other param kept; and an address naming a record the module
// does not hold says so once the module's rows are all in, never while they
// are still to come, nor over a module that says itself why it shows none.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { IDLE, KEPT_ON_API, loaded, loading, notGranted } from "../../api/records/server-records"
import { addressedQuery, moduleNotFound, recordNotFound, rowsAllIn } from "../record-address"

describe("the address of an opened record", () => {
  test("names a record made this session by its lasting id, every other param kept in its place", () => {
    assert.equal(addressedQuery("module=routes&record=routes-route-1795096955801&view=map", "route-0193"), "module=routes&record=route-0193&view=map")
  })

  test("is left alone where it names the record so already", () => {
    assert.equal(addressedQuery(new URLSearchParams("module=routes&record=route-0193"), "route-0193"), null)
  })
})

describe("whether a module's rows are all in", () => {
  test("a module on the browser's path once the browser's own records are loaded", () => {
    assert.equal(rowsAllIn(null, false), false)
    assert.equal(rowsAllIn(null, true), true)
  })

  test("a switched module once read, never while its read is still to come or out", () => {
    assert.equal(rowsAllIn(IDLE, true), false)
    assert.equal(rowsAllIn(loading(IDLE), true), false)
    assert.equal(rowsAllIn(loaded({ records: [], serverIds: new Map() }, 1), true), true)
  })

  test("never a module that says itself why it shows no rows: not the role's to view, or kept on the API", () => {
    assert.equal(rowsAllIn(notGranted("route-studio.routes"), true), false)
    assert.equal(rowsAllIn(KEPT_ON_API, true), false)
    assert.equal(rowsAllIn({ status: "failed" }, true), false)
  })
})

test("a record the address names that is not there is said by its kind and the id the address gives", () => {
  assert.deepEqual(recordNotFound("Route", "routes-route-1795096955801"), {
    title: "Route not found",
    description: "No route shown here is routes-route-1795096955801, the one this address names. It may have been removed, or not be shown to your role.",
  })
})

test("an address naming a module the workspace does not offer says so over the module shown instead", () => {
  assert.deepEqual(moduleNotFound("Customers", "no-such-module", "Properties"), {
    title: "Module not found",
    description: "Customers has no module no-such-module shown to your role, the one this address names. Properties is shown instead.",
  })
})
