// What the Driver App's screens read off the door's last read and the queue
// (Issue #145): the stops in execution order, what the read model makes
// impossible (no Start on an active route, no outcome on a decided stop),
// a second tap held off while one waits, the end-route confirm's count, and
// the sentences the banner and the confirm say. No local `decide`: nothing
// here judges a licence, a vehicle or another route.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { stopsInOrder } from "@waste/domain/execution/routes"

import type { QueueEntry } from "../command-queue"
import type { PilotCommand } from "../commands"
import { endRouteWarning, entriesInOrder, fillQuestion, keptLine, MAPS_STOPS_MAX, mapsHref, pausedSince, progressWithTaps, routeActions, routeMapsHref, routesInDayOrder, stopActions, stopCollects, tapConfirmation, waitingOn, withTaps } from "../route-view"
import { pickup, pickupId, route, ROUTE_ID, routeDetail } from "../testing/driver-fixtures"

const queued = (command: Pick<PilotCommand, "kind" | "body"> & { routeId?: string }): QueueEntry =>
  ({ owner: "mads", state: "ready", command: { id: `id-${Math.random()}`, routeId: ROUTE_ID, occurredAt: "2027-01-15T08:00:00.000Z", deviceId: "web-x", ...command } }) as QueueEntry

describe("the stops", () => {
  test("run in the Plan's sequence where the read carries one, else by position", () => {
    const pickups = [pickup(1, { sequence: 3 }), pickup(2, { sequence: 1 }), pickup(3, { sequence: 2 })]
    assert.deepEqual(stopsInOrder(pickups).map((stop) => stop.position), [2, 3, 1])
    const unsequenced = [pickup(2, { sequence: undefined }), pickup(1, { sequence: undefined })]
    assert.deepEqual(stopsInOrder(unsequenced).map((stop) => stop.position), [1, 2])
  })

  test("carry the active Plan's unload visits on the way, each after the stop it follows (O15 of #290); a visit after a stop the read lacks, or a Plan without them, adds nothing", () => {
    const pickups = [pickup(1, { sequence: 2 }), pickup(2, { sequence: 1 }), pickup(3, { sequence: 3 })]
    const station = "01950000-0000-7000-8000-000000000501"
    const entries = entriesInOrder(pickups, { unloads: [{ afterPickupId: pickupId(1), unloadingStationId: station }, { afterPickupId: pickupId(9), unloadingStationId: station }] })
    assert.deepEqual(
      entries.map((entry) => (entry.kind === "stop" ? entry.stop.position : entry.unloadingStationId)),
      [2, 1, station, 3],
    )
    assert.deepEqual(
      entriesInOrder(pickups, null).map((entry) => entry.kind),
      ["stop", "stop", "stop"],
    )
  })

  test("say what they collect beneath the address: the container and the fraction, or at an address-only stop the office added, the fraction alone (#111)", () => {
    assert.equal(stopCollects(pickup(1)), "BIN-91001, residual")
    assert.equal(stopCollects(pickup(2, { containerId: null, origin: "office", containerLabel: null })), "Residual", "no container, no separator")
  })

  test("ask how full a stop was with its container named once beneath the question (M23 of #293)", () => {
    assert.deepEqual(fillQuestion(pickup(1), 3), { title: "How full was stop 3?", description: "BIN-91001, residual" })
    assert.equal(fillQuestion(pickup(2, { containerId: null, origin: "office", containerLabel: null }), 2).description, "Residual")
  })

  test("offer a clearance of fly-tipping, at its point with no container, as any stop (M12 of #293)", () => {
    const point = { type: "Point" as const, coordinates: [12.5683, 55.6761] as [number, number] }
    const clearance = pickup(1, { containerId: null, containerLabel: null, origin: "office", service: "clear", address: "55.67610, 12.56830", location: point })
    assert.equal(stopCollects(clearance), "Residual", "no container, no separator")
    assert.equal(mapsHref(clearance.location), "https://www.google.com/maps/search/?api=1&query=55.6761%2C12.5683")
    const active = routeDetail({ status: "active", pickups: [clearance] })
    assert.deepEqual(stopActions(active, clearance, []), { sending: false, arrive: true, outcome: true, report: true }, "complete, skip or fail, as any planned stop")
  })

  test("open in Maps over the pickup's own point, and not at all without one", () => {
    assert.equal(mapsHref({ type: "Point", coordinates: [12.5683, 55.6761] }), "https://www.google.com/maps/search/?api=1&query=55.6761%2C12.5683")
    assert.equal(mapsHref(null), null)
  })
})

describe("what a stop offers", () => {
  const active = routeDetail({ status: "active" })

  test("an outcome and a problem on a planned stop of an active route", () => {
    assert.deepEqual(stopActions(active, active.pickups[0], []), { sending: false, arrive: true, outcome: true, report: true })
  })

  test("no outcome on a decided stop, though a problem may still be reported", () => {
    assert.deepEqual(stopActions(active, pickup(1, { status: "completed" }), []), { sending: false, arrive: false, outcome: false, report: true })
  })

  test("nothing while its outcome waits: it is sending", () => {
    const waiting = [queued({ kind: "complete-pickup", body: { pickupId: pickupId(1) } })]
    assert.deepEqual(stopActions(active, active.pickups[0], waiting), { sending: true, arrive: false, outcome: false, report: false })
    assert.deepEqual(stopActions(active, active.pickups[1], waiting), { sending: false, arrive: true, outcome: true, report: true }, "another stop is untouched")
  })

  test("everything but a second arrival while what only adds to its record waits: a weight sent slowly never keeps the driver from completing", () => {
    const waiting = [queued({ kind: "arrive", body: { pickupId: pickupId(1) } }), queued({ kind: "add-weight", body: { pickupId: pickupId(1), weightKg: 120 } })]
    assert.deepEqual(stopActions(active, active.pickups[0], waiting), { sending: false, arrive: false, outcome: true, report: true })
  })

  test("nothing on a route not yet started, unless its start is waiting to be sent", () => {
    const ready = routeDetail({ status: "ready" })
    assert.deepEqual(stopActions(ready, ready.pickups[0], []), { sending: false, arrive: false, outcome: false, report: false })
    const starting = [queued({ kind: "start-route", body: { vehicleId: "v" } })]
    assert.deepEqual(stopActions(ready, ready.pickups[0], starting), { sending: false, arrive: true, outcome: true, report: true })
  })

  test("nothing once the route is completed, or its end is waiting", () => {
    const done = routeDetail({ status: "completed" })
    assert.deepEqual(stopActions(done, done.pickups[0], []), { sending: false, arrive: false, outcome: false, report: false })
    assert.deepEqual(stopActions(active, active.pickups[0], [queued({ kind: "end-route", body: {} })]), { sending: false, arrive: false, outcome: false, report: false })
  })

  test("an arrival once, on a stop still to do: not again once the read says the driver arrived, nor while it is being sent", () => {
    assert.equal(stopActions(active, pickup(1, { arrivedAt: "2027-01-15T08:02:00.000Z" }), []).arrive, false)
    assert.equal(stopActions(active, pickup(1), [queued({ kind: "arrive", body: { pickupId: pickupId(1) } })]).arrive, false)
  })

  test("a note and a weight go with a problem: on any stop of a route underway, decided or not", () => {
    const decided = stopActions(active, pickup(1, { status: "completed" }), [])
    assert.equal(decided.report, true, "a weight is often read as the bin is emptied, after the outcome")
  })
})

describe("a route as the driver has worked it", () => {
  const read = routeDetail({ status: "active", pickups: [pickup(1), pickup(2), pickup(3, { status: "completed" })], progress: { planned: 2, completed: 1, skipped: 0, failed: 0, total: 3, fraction: 1 / 3 } })

  test("shows each stop as pressed and counts it, with nothing to wait for", () => {
    const worked = withTaps(read, [queued({ kind: "arrive", body: { pickupId: pickupId(1) } }), queued({ kind: "record-fill", body: { pickupId: pickupId(1), fill: "overflowing" } }), queued({ kind: "complete-pickup", body: { pickupId: pickupId(1) } }), queued({ kind: "skip-pickup", body: { pickupId: pickupId(2), reason: "not-presented" } })])
    assert.deepEqual(
      worked.pickups.map((stop) => [stop.status, stop.reason, stop.fill, stop.arrivedAt !== null]),
      [["completed", null, "overflowing", true], ["skipped", "not-presented", null, false], ["completed", null, null, false]],
    )
    assert.deepEqual(worked.progress, { planned: 0, completed: 2, skipped: 1, failed: 0, total: 3, fraction: 1 })
  })

  test("adds what the driver recorded to any stop's record, once while its read and its queue both carry it", () => {
    const weight = queued({ kind: "add-weight", body: { pickupId: pickupId(3), weightKg: 120 } })
    const problem = queued({ kind: "report-problem", body: { pickupId: pickupId(3), reason: "safety", note: "x" } })
    const recorded = (stops: typeof read) => stops.pickups[2].recorded.map((proof) => [proof.kind, proof.weightKg])
    const once = withTaps(read, [weight, problem])
    assert.deepEqual(recorded(once), [["weight", 120], ["problem", null]])
    assert.deepEqual(recorded(withTaps(once, [weight, problem])), recorded(once))
    assert.deepEqual(once.progress, read.progress)
    // An API from before the record answers none.
    const older = { ...read, pickups: read.pickups.map((stop) => ({ ...stop, recorded: undefined })) } as unknown as typeof read
    assert.deepEqual(recorded(withTaps(older, [weight])), [["weight", 120]])
  })

  test("is the read itself where nothing was pressed on it, and leaves a stop the server has decided as decided", () => {
    assert.equal(withTaps(read, [queued({ kind: "complete-pickup", body: { pickupId: pickupId(1) }, routeId: "another-route" }), queued({ kind: "pause", body: {} })]), read)
    const worked = withTaps(read, [queued({ kind: "fail-pickup", body: { pickupId: pickupId(3), reason: "safety" } })])
    assert.equal(worked.pickups[2].status, "completed")
    assert.deepEqual(worked.progress, read.progress)
  })
})

describe("the start screen's count", () => {
  test("counts an outcome that waits to be sent as made, and nothing else", () => {
    const listed = route({ progress: { planned: 1, completed: 2, skipped: 0, failed: 0, total: 3, fraction: 2 / 3 } })
    const note = queued({ kind: "add-note", body: { pickupId: pickupId(3), note: "x" } })
    assert.deepEqual(progressWithTaps(listed, [note]), listed.progress)
    assert.deepEqual(progressWithTaps(listed, [note, queued({ kind: "fail-pickup", body: { pickupId: pickupId(3), reason: "other" } })]), { planned: 0, completed: 2, skipped: 0, failed: 1, total: 3, fraction: 1 })
  })
})

describe("the route in Maps", () => {
  const at = (n: number) => ({ type: "Point" as const, coordinates: [12.58, 55.7 + n / 1000] as [number, number] })
  /** The fixture's stop n as Maps reads it: latitude, longitude. */
  const place = (n: number) => `${55.7 + n / 1000},12.58`
  const onRoute = (pickups: ReturnType<typeof pickup>[]) => routeDetail({ status: "active", pickups })
  const directions = (destination: string, waypoints: string[] = []) =>
    `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destination)}${waypoints.length > 0 ? `&waypoints=${encodeURIComponent(waypoints.join("|"))}` : ""}`

  test("drives the next places still to do in order: the last of them the destination, the rest waypoints, from wherever the phone is", () => {
    const stops = [pickup(1, { status: "completed" }), pickup(2), pickup(3), pickup(4)]
    assert.equal(routeMapsHref(onRoute(stops), []), directions(place(4), [place(2), place(3)]))
  })

  test("follows the order driven, leaves out a stop with no point, and goes without waypoints for one place", () => {
    const stops = [pickup(1, { sequence: 2 }), pickup(2, { sequence: 1, location: null }), pickup(3, { sequence: 3, status: "skipped" })]
    assert.equal(routeMapsHref(onRoute(stops), []), directions(place(1)))
  })

  test("a stop whose outcome waits to be sent is behind the driver, out of reach or not", () => {
    const stops = [pickup(1), pickup(2), pickup(3)]
    const waiting = [queued({ kind: "complete-pickup", body: { pickupId: pickupId(1) } }), queued({ kind: "skip-pickup", body: { pickupId: pickupId(2), reason: "not-presented" } })]
    assert.equal(routeMapsHref(onRoute(stops), waiting), directions(place(3)))
    assert.equal(routeMapsHref(onRoute(stops), [queued({ kind: "add-note", body: { pickupId: pickupId(1), note: "x" } })]), directions(place(3), [place(1), place(2)]), "a note decides nothing")
  })

  test("stops at one place, a property's several bins, are one waypoint", () => {
    const stops = [pickup(1), pickup(2, { location: at(1) }), pickup(3, { location: at(1) }), pickup(4)]
    assert.equal(routeMapsHref(onRoute(stops), []), directions(place(4), [place(1)]))
  })

  test(`hands over at most ${MAPS_STOPS_MAX} places, the next ones, as many as Maps takes in a phone's browser`, () => {
    const stops = Array.from({ length: MAPS_STOPS_MAX + 5 }, (_, index) => pickup(index + 1, { location: at(index + 1) }))
    const href = new URL(routeMapsHref(onRoute(stops), []) ?? "")
    assert.equal(href.searchParams.get("destination"), place(MAPS_STOPS_MAX))
    assert.equal(href.searchParams.get("waypoints")?.split("|").length, MAPS_STOPS_MAX - 1)
  })

  test("is nothing when no stop still to do has a point", () => {
    assert.equal(routeMapsHref(onRoute([pickup(1, { status: "completed" }), pickup(2, { location: null })]), []), null)
    assert.equal(routeMapsHref(onRoute([]), []), null)
  })
})

describe("what a route offers", () => {
  test("a ready route offers its start, and not while the start waits", () => {
    assert.equal(routeActions(route({ status: "ready" }), null, []).start, true)
    assert.equal(routeActions(route({ status: "ready" }), null, [queued({ kind: "start-route", body: { vehicleId: "v" } })]).start, false)
    assert.equal(routeActions(route({ status: "active" }), null, []).start, false, "no Start on an active route")
  })

  test("another route's open session is the server's to refuse: the start stays on offer", () => {
    assert.equal(routeActions(route({ status: "ready" }), null, [queued({ kind: "start-route", body: { vehicleId: "v" }, routeId: "another-route" })]).start, true)
  })

  test("an active route offers pause or resume by its session, a problem, an unload and its end", () => {
    const running = routeDetail({ status: "active", session: { ...sessionOf(), pausedAt: null } })
    assert.deepEqual(routeActions(running, running.session, []), { start: false, pause: true, resume: false, report: true, unload: true, end: true, sending: false })
    const paused = routeDetail({ status: "active", session: { ...sessionOf(), pausedAt: "2027-01-15T09:00:00.000Z" } })
    assert.deepEqual(routeActions(paused, paused.session, []), { start: false, pause: false, resume: true, report: true, unload: true, end: true, sending: false })
  })

  test("a pause or a resume shows from the press, the last one pressed standing, and everything is held once the end waits", () => {
    const running = routeDetail({ status: "active", session: sessionOf() })
    const pause = queued({ kind: "pause", body: {} })
    const pausing = routeActions(running, running.session, [pause])
    assert.deepEqual([pausing.pause, pausing.resume, pausing.unload], [false, true, true])
    assert.equal(pausedSince(running, running.session, [pause]), pause.command.occurredAt)
    assert.equal(pausedSince(running, { pausedAt: "2027-01-15T09:00:00.000Z" }, []), "2027-01-15T09:00:00.000Z")
    assert.equal(pausedSince(running, { pausedAt: "2027-01-15T09:00:00.000Z" }, [pause, queued({ kind: "resume", body: {} })]), null)
    assert.deepEqual(routeActions(running, running.session, [queued({ kind: "end-route", body: {} })]), { start: false, pause: false, resume: false, report: false, unload: false, end: false, sending: true })
  })
})

describe("the sentences", () => {
  test("the end-route confirm counts the planned stops no waiting outcome covers", () => {
    const detail = routeDetail({ status: "active", pickups: [pickup(1), pickup(2), pickup(3), pickup(4, { status: "completed" })] })
    assert.equal(endRouteWarning(detail, []), "3 stops not done will be marked skipped.")
    assert.equal(endRouteWarning(detail, [queued({ kind: "complete-pickup", body: { pickupId: pickupId(1) } }), queued({ kind: "report-problem", body: { pickupId: pickupId(2), reason: "other", note: "x" } })]), "2 stops not done will be marked skipped.")
    assert.equal(endRouteWarning(routeDetail({ status: "active", pickups: [pickup(1)] }), []), "1 stop not done will be marked skipped.")
    assert.equal(endRouteWarning(routeDetail({ status: "active", pickups: [pickup(1, { status: "failed" })] }), []), "Every stop has an outcome.")
  })
})

describe("the start screen", () => {
  test("lists the routes by operating date, then planned start, then number", () => {
    const routes = [
      route({ id: "c", operatingDate: "2027-01-16", number: 1, label: "RC-1" }),
      route({ id: "b", operatingDate: "2027-01-15", plannedStartTime: "07:00", number: 3, label: "RC-3" }),
      route({ id: "a", operatingDate: "2027-01-15", plannedStartTime: "06:00", number: 9, label: "RC-9" }),
    ]
    assert.deepEqual(routesInDayOrder(routes).map((candidate) => candidate.id), ["a", "b", "c"])
  })

  test("reads a route's waiting commands apart from another's", () => {
    const mine = queued({ kind: "pause", body: {} })
    const other = queued({ kind: "pause", body: {}, routeId: "another-route" })
    assert.deepEqual(waitingOn([mine, other], ROUTE_ID), [mine])
  })
})

function sessionOf() {
  return {
    id: "01950000-0000-7000-8000-00000000a501",
    createdAt: "2027-01-15T06:00:00.000Z",
    updatedAt: "2027-01-15T06:00:00.000Z",
    projectId: route().projectId,
    routeId: ROUTE_ID,
    driverId: route().planned.driverId ?? "",
    vehicleId: route().planned.vehicleId ?? "",
    trailerId: null,
    deviceId: "web-x",
    appVersion: null,
    startedAt: "2027-01-15T06:00:00.000Z",
    endedAt: null,
    pausedAt: null,
    lastSeenAt: "2027-01-15T06:00:00.000Z",
  }
}

describe("a read the display cache stands in for (O25 of #290)", () => {
  test("says when the server gave it, on the project's clock", () => {
    assert.equal(keptLine("Your routes", "2027-01-15T06:42:10.000Z", "Europe/Copenhagen"), "Your routes as of 07:42")
    // The project's clock, not the phone's (#781): Cairo's 10:27, where the phone set to New York said 03:27.
    assert.equal(keptLine("Your routes", "2026-12-13T08:27:00.000Z", "Africa/Cairo"), "Your routes as of 10:27")
  })
})

describe("a tap the screen confirms", () => {
  const reported = { ...queued({ kind: "report-problem", body: { reason: "safety", note: "Gate blocked" } as PilotCommand["body"] }) }
  const tap = { commandId: reported.command.id, kind: "report-problem" } as const

  test("a problem waiting in the queue is saved on the phone, and reported once it has left the queue", () => {
    assert.equal(tapConfirmation(tap, [reported], []), "Problem saved on this phone. It goes to the office as soon as the server answers.")
    assert.equal(tapConfirmation(tap, [], []), "Problem reported to the office.")
  })

  test("an unload is saved on the phone, then recorded", () => {
    const unload = queued({ kind: "record-unload", body: { unloadingStationId: "station", weights: [] } as unknown as PilotCommand["body"] })
    const unloadTap = { commandId: unload.command.id, kind: "record-unload" } as const
    assert.equal(tapConfirmation(unloadTap, [unload], []), "Unload saved on this phone. It is recorded as soon as the server answers.")
    assert.equal(tapConfirmation(unloadTap, [], []), "Unload recorded.")
  })

  test("a rejected tap is told by its rejection alone", () => {
    assert.equal(tapConfirmation(tap, [], [{ commandId: tap.commandId }]), null)
  })

  test("another command waiting does not hold the confirmation back", () => {
    const other = queued({ kind: "pause", body: {} as PilotCommand["body"] })
    assert.equal(tapConfirmation(tap, [other], []), "Problem reported to the office.")
  })
})
