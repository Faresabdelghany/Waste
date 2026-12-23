// A stop opened from its route's page closes back onto it, with the tab, the
// stop search, the filter and the stop it opened; one opened from the Stops
// list closes onto the list.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { returnQueryOf, ROUTE_PAGE_OPENED, routePageQuery, routePageStateOf, stopOpenedFrom } from "../route-return"

const route = new URLSearchParams("module=routes&record=route-1")
const stop = { moduleId: "pickups", recordId: "pickup-9" }

describe("a stop opened from its route's page", () => {
  test("carries the route page's query, and its close returns to it", () => {
    const opened = stopOpenedFrom(route, stop, ROUTE_PAGE_OPENED)
    assert.equal(opened.get("module"), "pickups")
    assert.equal(opened.get("record"), "pickup-9")
    assert.equal(returnQueryOf(opened), "module=routes&record=route-1")
  })

  test("the tab, the search, the filter and the stop ride along, and the route page reads them back", () => {
    const state = { tab: "tickets", search: "bin 7", filter: { statuses: ["planned", "skipped"], services: ["empty"] }, stop: "pickup-9" }
    const back = returnQueryOf(stopOpenedFrom(route, stop, state))
    assert.notEqual(back, null)
    const params = new URLSearchParams(back ?? "")
    assert.deepEqual(routePageStateOf(params), state)
    assert.equal(routePageQuery(route, state).toString(), back, "the route page's own history entry names the same, so Back finds it as it was")
    assert.equal(routePageQuery(route, ROUTE_PAGE_OPENED).toString(), "module=routes&record=route-1", "a state at rest names nothing")
  })

  test("survives a reload: everything is in the address, and the stop's own address names none of the route page's state", () => {
    const opened = new URLSearchParams(stopOpenedFrom(new URLSearchParams("module=routes&record=route-1&tab=plans"), stop, { ...ROUTE_PAGE_OPENED, tab: "plans" }).toString())
    assert.equal(opened.has("tab"), false)
    assert.equal(returnQueryOf(opened), "module=routes&record=route-1&tab=plans")
  })

  test("a page opened from a page returns one step, never through a from inside a from", () => {
    const opened = stopOpenedFrom(new URLSearchParams("module=routes&record=route-1&from=module%3Dpickups%26record%3Dpickup-2"), stop, ROUTE_PAGE_OPENED)
    assert.equal(returnQueryOf(opened), "module=routes&record=route-1")
  })
})

describe("a record with no page to return to", () => {
  test("opened from its list, or naming a from with no record, closes onto its module", () => {
    assert.equal(returnQueryOf(new URLSearchParams("module=pickups&record=pickup-9")), null)
    assert.equal(returnQueryOf(new URLSearchParams("module=pickups&record=pickup-9&from=module%3Droutes")), null)
    assert.deepEqual(routePageStateOf(route), ROUTE_PAGE_OPENED)
  })
})
