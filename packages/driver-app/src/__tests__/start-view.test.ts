// The start screen's lines (start-view.ts).
import assert from "node:assert/strict"
import { test } from "node:test"

import { nextPlace, notADriverLine, routesToDrive, startLine, unreachableLine } from "../start-view"
import { pickup, route, routeDetail } from "../testing/driver-fixtures"

test("a route says its day on the project's clock, its start and its stops", () => {
  // 23:30 UTC on the 14th is already the 15th in Copenhagen.
  const now = new Date("2027-01-14T23:30:00.000Z")
  assert.equal(startLine(route(), now, "Europe/Copenhagen"), "Today at 06:00, 3 stops")
  assert.equal(startLine(route(), now, "UTC"), "Tomorrow at 06:00, 3 stops")
  assert.equal(startLine(route({ operatingDate: "2027-01-17", plannedStartTime: null }), now, "Europe/Copenhagen"), "Sunday 17 January, 3 stops")
})

test("the route underway says where it goes next, and nothing once every stop is closed", () => {
  const name = () => "ARC Amager"
  assert.equal(nextPlace(routeDetail({ pickups: [pickup(1, { status: "completed" }), pickup(2)] }), [], name), "Strandvejen 2")
  assert.equal(nextPlace(routeDetail({ pickups: [pickup(1, { status: "completed" })] }), [], name), null)
})

test("the routes to drive are the one underway and then the rest in day order, without what has ended", () => {
  const labels = (routes: ReturnType<typeof route>[]) => routesToDrive(routes, []).map(({ label }) => label)
  const routes = [route({ label: "ended", status: "completed" }), route({ label: "later", operatingDate: "2027-01-17" }), route({ label: "today" }), route({ label: "underway", operatingDate: "2027-01-16", status: "active" }), route({ label: "off", status: "cancelled" })]
  assert.deepEqual(labels(routes), ["underway", "today", "later"])
})

test("a phone with nothing to show says what waits on it, and whose login drives nothing", () => {
  assert.equal(unreachableLine(0), "Your routes load as soon as there is a connection. Nothing on this phone is waiting to be sent.")
  assert.equal(unreachableLine(2), "Your routes load as soon as there is a connection. 2 actions saved on this phone.")
  assert.equal(unreachableLine(2, 1), "Your routes load as soon as there is a connection. 2 actions and 1 message saved on this phone.")
  assert.equal(unreachableLine(0, 1), "Your routes load as soon as there is a connection. 1 message saved on this phone.")
  assert.equal(notADriverLine("olivia@kystbyen.test"), "olivia@kystbyen.test is not an active driver’s login.")
  assert.equal(notADriverLine(null), "This login is not an active driver’s login.")
})
