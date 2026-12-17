// What a route and a stop offer of their commands (#678): only what their
// status takes by the domain's two machines, so nothing is offered that the
// API can only refuse — no Dispatch on a ready or a cancelled route, no
// Assign, Reschedule or Cancel on a cancelled one, no correction before the
// route has run, no removal of a decided stop — Dispatch waits on a planned
// driver and asks first, naming an empty route, and Dispatch day leaves a
// route it cannot send unticked.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { ROUTE_STATUSES } from "@waste/domain/execution/vocabulary"

import type { BusinessRecord } from "../business-modules"
import { dispatchDayRow, dispatchHeldBack, dispatchQuestion, openStopsOf, pickupCommandsTaken, routeCommandsTaken } from "../routes"

const route = (values: Record<string, string>, facts: Record<string, string> = {}): BusinessRecord => ({
  id: "route-1",
  name: "RC-1024",
  context: "",
  status: "Planned",
  owner: "",
  value: "",
  updated: "",
  description: "",
  facts,
  related: [],
  source: "Waste API",
  freshness: "",
  recordKind: "Route",
  submittedValues: values,
})

describe("a route's commands by its status", () => {
  test("a planned route takes every command", () => {
    assert.deepEqual(routeCommandsTaken("planned"), { dispatch: true, cancel: true, notStarted: true })
  })

  test("a ready route is dispatched already: no Dispatch, which the API answers unchanged, and the rest as before it ran", () => {
    assert.deepEqual(routeCommandsTaken("ready"), { dispatch: false, cancel: true, notStarted: true })
  })

  test("an active route is cancelled and nothing else: its crew, its day and its order are the session's", () => {
    assert.deepEqual(routeCommandsTaken("active"), { dispatch: false, cancel: true, notStarted: false })
  })

  test("a completed or a cancelled route does not change", () => {
    for (const status of ["completed", "cancelled"]) assert.deepEqual(routeCommandsTaken(status), { dispatch: false, cancel: false, notStarted: false }, status)
  })

  test("a status not read takes nothing", () => {
    assert.deepEqual(routeCommandsTaken(undefined), { dispatch: false, cancel: false, notStarted: false })
    assert.deepEqual(routeCommandsTaken("Planned"), { dispatch: false, cancel: false, notStarted: false }, "the label is not the token")
  })

  test("Dispatch is offered on exactly the statuses the machine moves by it", () => {
    assert.deepEqual(
      ROUTE_STATUSES.filter((status) => routeCommandsTaken(status).dispatch),
      ["planned"],
    )
  })
})

describe("Dispatch on a route's page", () => {
  test("waits on a planned driver, saying so", () => {
    assert.equal(dispatchHeldBack(route({ status: "planned", driverId: "" })), "RC-1024 has no planned driver: assign one, then dispatch it")
    assert.equal(dispatchHeldBack(route({ status: "planned" })), "RC-1024 has no planned driver: assign one, then dispatch it")
    assert.equal(dispatchHeldBack(route({ status: "planned", driverId: "driver-1" })), undefined)
  })

  test("asks before it sends, with the driver and the open stops", () => {
    assert.deepEqual(dispatchQuestion(route({ driverId: "driver-1" }, { Driver: "Mads Jensen" }), 3), {
      title: "Dispatch RC-1024",
      description: "RC-1024 goes to Mads Jensen's device with its 3 open stops, and from here no generation run changes it.",
      confirm: "Dispatch",
    })
    assert.match(dispatchQuestion(route({}, { Driver: "Mads Jensen" }), 1).description, /with its 1 open stop,/)
  })

  test("asks about an empty route as such, since the API sends it all the same", () => {
    assert.deepEqual(dispatchQuestion(route({ driverId: "driver-1" }, { Driver: "Mads Jensen" }), 0), {
      title: "Dispatch RC-1024",
      description: "RC-1024 has no open stop: Mads Jensen is sent a route with nothing to collect. Dispatch it all the same?",
      confirm: "Dispatch with no stops",
    })
  })

  test("reads the open stops the route's read counted, and nothing for a route not read", () => {
    assert.equal(openStopsOf(route({ openStops: "4" })), 4)
    assert.equal(openStopsOf(route({ openStops: "0" })), 0)
    assert.equal(openStopsOf(route({})), undefined)
  })
})

describe("Dispatch day's rows", () => {
  test("tick a route with a planned driver and open stops", () => {
    assert.deepEqual(dispatchDayRow(route({ driverId: "driver-1", openStops: "3" }, { Driver: "Mads Jensen", Vehicle: "WH-24" })), { line: "RC-1024 · Mads Jensen · WH-24", ticked: true, tickable: true })
  })

  test("leave a route with no planned driver unticked, and not to be ticked: the API refuses it", () => {
    assert.deepEqual(dispatchDayRow(route({ driverId: "", openStops: "3" }, { Vehicle: "WH-24" })), { line: "RC-1024 · No planned driver · WH-24", ticked: false, tickable: false })
  })

  test("leave a route with no open stop unticked, to be ticked knowingly", () => {
    assert.deepEqual(dispatchDayRow(route({ driverId: "driver-1", openStops: "0" }, { Driver: "Mads Jensen" })), { line: "RC-1024 · Mads Jensen · No open stop", ticked: false, tickable: true })
  })
})

describe("a stop's commands by its status and its route's", () => {
  const on = (status: string) => ({ status, label: "RC-1024" })

  test("a planned stop of a route that has not started is removed, and has nothing to correct", () => {
    for (const status of ["planned", "ready"]) assert.deepEqual(pickupCommandsTaken({ status: "planned", position: 3 }, on(status)), { remove: true, correct: false }, status)
  })

  test("a planned stop of a running route is the driver's", () => {
    assert.deepEqual(pickupCommandsTaken({ status: "planned", position: 3 }, on("active")), { remove: false, correct: false, heldBack: "Route RC-1024 is active; a stop is skipped by the driver" })
  })

  test("a decided stop of a route that has not run is neither removed again nor corrected", () => {
    assert.deepEqual(pickupCommandsTaken({ status: "skipped", position: 3 }, on("planned")), { remove: false, correct: false, heldBack: "Route RC-1024 has not run" })
  })

  test("a decided stop of a route that ran is corrected", () => {
    for (const status of ["active", "completed"]) {
      for (const outcome of ["completed", "skipped", "failed"]) assert.deepEqual(pickupCommandsTaken({ status: outcome, position: 3 }, on(status)), { remove: false, correct: true }, `${outcome} on ${status}`)
    }
  })

  test("a stop of a cancelled route does not change", () => {
    assert.deepEqual(pickupCommandsTaken({ status: "skipped", position: 3 }, on("cancelled")), { remove: false, correct: false, heldBack: "Route RC-1024 is cancelled and does not change" })
  })

  test("a stop whose route is not read is judged by its own status", () => {
    assert.deepEqual(pickupCommandsTaken({ status: "planned", position: 3 }, undefined), { remove: true, correct: false })
    assert.deepEqual(pickupCommandsTaken({ status: "failed", position: 3 }, undefined), { remove: false, correct: true })
    assert.deepEqual(pickupCommandsTaken({ status: "failed", position: 3 }, on("unknown")), { remove: false, correct: true })
  })

  test("a stop whose status is not read takes nothing", () => {
    assert.deepEqual(pickupCommandsTaken({ status: undefined, position: 3 }, on("planned")), { remove: false, correct: false })
  })
})
