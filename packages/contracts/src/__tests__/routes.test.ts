import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { DAY_WINDOW_ORDERED, dayWindowOrdered } from "@waste/domain/days"
import { DISPATCH_MANY_MAX, EACH_PICKUP_ONCE, EACH_ROUTE_ONCE, LABEL_IS_THE_NUMBER, PICKUP_ORDER_MAX } from "@waste/domain/execution/routes"
import { EACH_STOP_MOVED_ONCE } from "@waste/domain/execution/stop-moves"

import { RouteMerge, RouteMoveStops, RouteSplit, labelMatches, LiveRoute, LiveRouteQuery, PickupOrderSet, Route, RouteAssign, RouteCancel, RouteCreate, RouteDetail, RouteDispatchMany, RouteDispatchResults, RouteListItem, RouteListQuery, RouteWorkload, RouteProgress, RouteReschedule } from "../routes"
import { refusal, refusesAnEmptyPatch } from "./expect"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"
const THIRD = "01a0d3a5-e5e0-7000-8000-000000000003"
const STAMPS = { createdAt: "2026-10-04T22:00:00.000Z", updatedAt: "2026-10-05T06:00:00.000Z" }

const progress = { planned: 28, completed: 10, skipped: 1, failed: 1, total: 40, fraction: 0.3 }

/** A route whose stops take and weigh nothing known (O10 of #290). */
const workload = { stopSeconds: 0, expectedKg: null, unexpectedStops: 0, capacityKg: null, overCapacityKg: null }
const shift = { shift: null, startsAt: null, workSeconds: null, overShiftSeconds: null }
const route = {
  id: ID,
  projectId: OTHER,
  routeSchemeId: THIRD,
  collectionGroupId: ID,
  serviceDate: "2026-10-05",
  operatingDate: "2026-10-05",
  number: 1042,
  label: "RC-1042",
  status: "active",
  note: null,
  cancelReasonCode: null,
  cancelledByGeneration: false,
  generationRunId: null,
  plannedStartTime: "06:30",
  planned: { vehicleId: OTHER, driverId: THIRD, trailerId: null, serviceProviderId: null, depotId: ID, unloadingStationId: OTHER },
  heldAt: null,
  actual: { vehicleId: OTHER, driverId: THIRD, trailerId: null },
  dispatchedAt: "2026-10-04T22:00:00.000Z",
  startedAt: "2026-10-05T06:00:00.000Z",
  completedAt: null,
  cancelledAt: null,
  progress,
  ...STAMPS,
}
/** A route as a read carries it (#760): with its depot's and its unloading station's names, and its project's and planning area's. */
const read = { ...route, depotName: "Nordhavn Depot", unloadingStationName: "ARC Amager", projectName: "Copenhagen Central", planningAreaName: "Indre By" }

const session = {
  id: THIRD,
  projectId: OTHER,
  routeId: ID,
  driverId: THIRD,
  vehicleId: OTHER,
  trailerId: null,
  deviceId: "device-7",
  appVersion: null,
  startedAt: "2026-10-05T06:00:00.000Z",
  endedAt: null,
  pausedAt: null,
  lastSeenAt: "2026-10-05T06:05:00.000Z",
  ...STAMPS,
}

const pickup = {
  id: OTHER,
  projectId: OTHER,
  routeId: ID,
  containerId: THIRD,
  position: 1,
  status: "planned",
  origin: "generation",
  service: "empty",
  reason: null,
  contaminantCodeId: null,
  note: null,
  propertyId: ID,
  sharedCollectionPointId: null,
  wasteFractionId: THIRD,
  arrivedAt: null,
  outcomeAt: null,
  subscriptionId: null,
  warehouseId: null,
  replacementContainerId: null,
  location: null,
  bulkyBookingId: null,
  movedFromPickupId: null,
  fill: null,
  ...STAMPS,
}

describe("Route", () => {
  test("carries its identity, its day, its number under the label, the two assignments, the four stamps and its progress", () => {
    assert.deepEqual(Route.parse(route), route)
    const planned = { ...route, status: "planned", actual: { vehicleId: null, driverId: null, trailerId: null }, dispatchedAt: null, startedAt: null, progress: { ...progress, planned: 40, completed: 0, skipped: 0, failed: 0, fraction: 0 } }
    assert.deepEqual(Route.parse(planned), planned)
    const held = { ...planned, heldAt: "2026-10-04T09:15:00.000Z" }
    assert.deepEqual(Route.parse(held), held, "a planned route the office moved by hand carries its hold (#209)")
    assert.equal(Route.safeParse({ ...planned, heldAt: "2026-10-04" }).success, false, "the hold is an instant, not a day")
    const { heldAt: _heldAt, ...unsaid } = route
    assert.equal(Route.safeParse(unsaid).success, false, "the hold is always said, null while the route is the scheme's")
    const adHoc = { ...planned, routeSchemeId: null, collectionGroupId: null, note: "Re-collections for Tuesday" }
    assert.deepEqual(Route.parse(adHoc), adHoc, "the office's ad-hoc route names no scheme and no group (#111)")
    assert.equal(RouteProgress.safeParse({ ...progress, fraction: 1.2 }).success, false)
    assert.equal(RouteProgress.safeParse({ ...progress, planned: -1 }).success, false)
  })

  test("holds the label to the number: the prefix is presentation, and a label that says another number does not parse", () => {
    assert.equal(labelMatches({ number: 1042, label: "RC-1042" }), true)
    assert.equal(labelMatches({ number: 1042, label: "RC-1043" }), false)
    assert.deepEqual(refusal(Route.safeParse({ ...route, label: "RC-1043" })), [{ path: "label", message: LABEL_IS_THE_NUMBER }])
    assert.deepEqual(refusal(RouteDetail.safeParse({ ...read, label: "1042", pickups: [], activePlan: null, workload, shift, session: null, sessions: [], unloads: [] })), [{ path: "label", message: LABEL_IS_THE_NUMBER }])
    // The label moves with the number, so the number's own rule is the one issue.
    assert.deepEqual(refusal(Route.safeParse({ ...route, number: 0, label: "RC-0" })).map((issue) => issue.path), ["number"])
    assert.equal(Route.safeParse({ ...route, plannedStartTime: "06:30:00" }).success, false, "HH:MM, no seconds")
    assert.equal(Route.safeParse({ ...route, serviceDate: "2026-10-05T00:00:00Z" }).success, false, "a day, not an instant")
  })

  test("a detail carries the pickups by position, the open session, every session and the unloads; a live route its open session and its readings", () => {
    const named = { ...pickup, containerLabel: "BIN-91001", wasteFractionName: "Residual", address: "Jagtvej 101, 2200 København N" }
    const detail = { ...read, pickups: [named], activePlan: null, workload, shift, session, sessions: [session], unloads: [] }
    assert.deepEqual(RouteDetail.parse(detail), detail)
    const extra = { ...named, id: THIRD, containerId: null, containerLabel: null, origin: "office", position: 2, note: "Re-collection of T-8831" }
    assert.deepEqual(RouteDetail.parse({ ...detail, pickups: [named, extra] }), { ...detail, pickups: [named, extra] }, "an address-only stop the office added sits beside the generated ones (#111)")
    assert.equal(RouteDetail.safeParse({ ...detail, pickups: [pickup] }).success, false, "each stop says what it is called (#700)")
    const lastPosition = { at: "2026-10-05T06:04:00.000Z", location: { type: "Point", coordinates: [12.5951, 55.7089] }, accuracyM: 9, speedKmh: null, headingDeg: null }
    const eta = { nextPickupId: THIRD, nextAt: "2026-10-05T06:20:00.000Z", finishAt: "2026-10-05T10:00:00.000Z" }
    const live = { ...read, activePlan: null, session, lastLocation: { type: "Point", coordinates: [12.5951, 55.7089] }, lastPosition, eta, lastSeenAt: "2026-10-05T06:05:00.000Z", paused: false }
    assert.deepEqual(LiveRoute.parse(live), live)
    assert.equal(LiveRoute.safeParse({ ...live, eta: undefined }).success, false, "the estimates are there, null or not (O8 of #290)")
    const due = { ...live, status: "ready", session: null, lastLocation: null, lastPosition: null, eta: null, lastSeenAt: null, startedAt: null, actual: { vehicleId: null, driverId: null, trailerId: null } }
    assert.deepEqual(LiveRoute.parse(due), due)
    assert.equal(LiveRoute.safeParse({ ...live, lastLocation: { type: "Point", coordinates: [12.5951, 55.7089, 10] } }).success, false, "a flat point")
    assert.deepEqual(LiveRouteQuery.parse({ projectId: OTHER }), { projectId: OTHER, limit: 50 })
  })

  test("a listed route carries its active Plan's reading, or null, and holds the label to the number like the rest (#173)", () => {
    const activePlan = { id: OTHER, solver: "manual", status: "calculating", trip: "full", distanceMetres: null, durationSeconds: null, stale: false, deferredUntil: "2026-10-05T09:00:30.000Z", stopWarnings: [], unloads: [] }
    assert.deepEqual(RouteListItem.parse({ ...read, activePlan, workload, shift }), { ...read, activePlan, workload, shift })
    assert.deepEqual(RouteListItem.parse({ ...read, activePlan: null, workload, shift }), { ...read, activePlan: null, workload, shift })
    assert.deepEqual(refusal(RouteListItem.safeParse({ ...read, workload, shift })).map((issue) => issue.path), ["activePlan"], "the reading is there, null or not")
    assert.deepEqual(refusal(RouteListItem.safeParse({ ...read, label: "RC-1043", activePlan: null, workload, shift })), [{ path: "label", message: LABEL_IS_THE_NUMBER }])
  })

  test("a read names its depot, its unloading station, its project and its planning area, null where the route names none, always there (#760)", () => {
    const listed = { ...read, activePlan: null, workload, shift }
    const unnamed = { depotName: null, unloadingStationName: null, projectName: null, planningAreaName: null }
    assert.deepEqual(RouteListItem.parse({ ...listed, ...unnamed }), { ...listed, ...unnamed })
    assert.deepEqual(refusal(RouteListItem.safeParse({ ...route, activePlan: null, workload, shift })).map((issue) => issue.path), ["depotName", "unloadingStationName", "projectName", "planningAreaName"], "the names are there, null or not")
    assert.equal(Route.safeParse(read).success, true, "a command's `Route` carries no names, and a read's still parses as one")
  })

  test("a listed or detailed route carries its workload (O10 of #290): the stop time and the expected load against a payload, unknowns null", () => {
    assert.deepEqual(refusal(RouteListItem.safeParse({ ...read, activePlan: null, shift })).map((issue) => issue.path), ["workload"], "the workload is always there")
    const over = { stopSeconds: 5_400, expectedKg: 14_200, unexpectedStops: 2, capacityKg: 12_000, overCapacityKg: 2_200 }
    assert.deepEqual(RouteWorkload.parse(over), over)
    assert.deepEqual(refusal(RouteWorkload.safeParse({ ...over, capacityKg: 0 })).map((issue) => issue.path), ["capacityKg"], "no payload is null, never zero")
  })
})

describe("the dispatcher's commands", () => {
  test("create makes an ad-hoc route on a project's day, with the depot, the station, the vehicle, the driver and a note where given, and nothing the server or the scheme owns (#111)", () => {
    assert.deepEqual(RouteCreate.parse({ projectId: OTHER, operatingDate: "2026-10-06" }), { projectId: OTHER, operatingDate: "2026-10-06" })
    const full = { projectId: OTHER, operatingDate: "2026-10-06", depotId: ID, unloadingStationId: THIRD, vehicleId: OTHER, driverId: THIRD, note: "Re-collections" }
    assert.deepEqual(RouteCreate.parse(full), full)
    const fromAForm = { projectId: OTHER, operatingDate: "2026-10-06", depotId: null, unloadingStationId: null, vehicleId: null, driverId: null, note: null }
    assert.deepEqual(RouteCreate.parse(fromAForm), fromAForm)
    assert.deepEqual(refusal(RouteCreate.safeParse({ projectId: OTHER })).map((issue) => issue.path), ["operatingDate"])
    assert.deepEqual(refusal(RouteCreate.safeParse({ operatingDate: "2026-10-06" })).map((issue) => issue.path), ["projectId"])
    for (const key of ["serviceDate", "routeSchemeId", "collectionGroupId", "number", "status", "trailerId", "id"]) {
      assert.match(refusal(RouteCreate.safeParse({ projectId: OTHER, operatingDate: "2026-10-06", [key]: OTHER }))[0].message, new RegExp(key), key)
    }
  })

  test("assign moves any field of the Planned Assignment, clears one with null, and changes something", () => {
    assert.deepEqual(RouteAssign.parse({ driverId: THIRD }), { driverId: THIRD })
    assert.deepEqual(RouteAssign.parse({ trailerId: null, unloadingStationId: OTHER, depotId: null }), { trailerId: null, unloadingStationId: OTHER, depotId: null })
    // The service provider is the Planned Assignment's too (O5 of #290), moved or cleared like the rest.
    assert.deepEqual(RouteAssign.parse({ serviceProviderId: OTHER }), { serviceProviderId: OTHER })
    assert.deepEqual(RouteAssign.parse({ serviceProviderId: null }), { serviceProviderId: null })
    refusesAnEmptyPatch(RouteAssign)
    for (const key of ["status", "operatingDate", "actualDriverId", "id"]) assert.match(refusal(RouteAssign.safeParse({ driverId: THIRD, [key]: THIRD }))[0].message, new RegExp(key), key)
  })

  test("reschedule moves the operating date or the planned start and never the service date, the identity", () => {
    assert.deepEqual(RouteReschedule.parse({ operatingDate: "2026-10-06" }), { operatingDate: "2026-10-06" })
    assert.deepEqual(RouteReschedule.parse({ plannedStartTime: null }), { plannedStartTime: null })
    refusesAnEmptyPatch(RouteReschedule)
    assert.match(refusal(RouteReschedule.safeParse({ serviceDate: "2026-10-06" }))[0].message, /serviceDate/)
    assert.equal(RouteReschedule.safeParse({ operatingDate: "2026-10-06T06:00:00Z" }).success, false)
  })

  test("reschedule takes a day the project rests on only when it says so, and that alone moves nothing (O5 of #290)", () => {
    assert.deepEqual(RouteReschedule.parse({ operatingDate: "2026-10-10", acceptNonWorkingDay: true }), { operatingDate: "2026-10-10", acceptNonWorkingDay: true })
    assert.equal(RouteReschedule.safeParse({ operatingDate: "2026-10-10", acceptNonWorkingDay: false }).success, false, "the flag is said or left out, never false")
    assert.deepEqual(refusal(RouteReschedule.safeParse({ acceptNonWorkingDay: true })).map((issue) => issue.message), ["Give at least one field to change"])
  })

  test("assign, reschedule, a split and an ad-hoc route take the crew's same day only when they say so, and that alone moves nothing (O7 of #290)", () => {
    assert.deepEqual(RouteAssign.parse({ driverId: THIRD, acceptSameDay: true }), { driverId: THIRD, acceptSameDay: true })
    assert.deepEqual(refusal(RouteAssign.safeParse({ acceptSameDay: true })).map((issue) => issue.message), ["Give at least one field to change"])
    assert.equal(RouteAssign.safeParse({ driverId: THIRD, acceptSameDay: false }).success, false, "the flag is said or left out, never false")
    assert.deepEqual(RouteReschedule.parse({ plannedStartTime: "07:00", acceptSameDay: true }), { plannedStartTime: "07:00", acceptSameDay: true })
    assert.deepEqual(refusal(RouteReschedule.safeParse({ acceptSameDay: true, acceptNonWorkingDay: true })).map((issue) => issue.message), ["Give at least one field to change"])
    assert.equal(RouteSplit.safeParse({ pickupIds: [THIRD], acceptSameDay: true }).success, true)
    assert.equal(RouteCreate.safeParse({ projectId: THIRD, operatingDate: "2026-10-05", acceptSameDay: true }).success, true)
  })

  test("cancel carries one of the office's reason codes and the reason, and nothing else (O5 of #290)", () => {
    assert.deepEqual(RouteCancel.parse({ reasonCode: "weather", reason: "Snowed in" }), { reasonCode: "weather", reason: "Snowed in" })
    assert.deepEqual(refusal(RouteCancel.safeParse({})).map((issue) => issue.path), ["reasonCode", "reason"])
    assert.equal(RouteCancel.safeParse({ reasonCode: "regeneration", reason: "x" }).success, false, "a run's code is not the office's to give")
    assert.match(refusal(RouteCancel.safeParse({ reasonCode: "other", reason: "x", note: "y" }))[0].message, /note/)
  })

  test("a bulk dispatch names each route once, one to fifty of them, and is answered route by route (O5 of #290)", () => {
    assert.deepEqual(RouteDispatchMany.parse({ routeIds: [ID, OTHER] }), { routeIds: [ID, OTHER] })
    assert.deepEqual(refusal(RouteDispatchMany.safeParse({ routeIds: [ID, OTHER, ID] })), [{ path: "routeIds", message: EACH_ROUTE_ONCE }])
    assert.equal(RouteDispatchMany.safeParse({ routeIds: [] }).success, false)
    assert.equal(RouteDispatchMany.safeParse({ routeIds: Array.from({ length: DISPATCH_MANY_MAX + 1 }, (_, index) => `01a0d3a5-e5e0-7000-8000-${String(index).padStart(12, "0")}`) }).success, false)
    const answered = RouteDispatchResults.parse({
      results: [
        { routeId: ID, outcome: "dispatched", route: { ...route, status: "ready", startedAt: null, actual: { vehicleId: null, driverId: null, trailerId: null } } },
        { routeId: OTHER, outcome: "refused", status: 409, detail: "Route RC-1043 has no planned driver; assign one first" },
      ],
    })
    assert.deepEqual(answered.results.map((result) => result.outcome), ["dispatched", "refused"])
    assert.equal(RouteDispatchResults.safeParse({ results: [{ routeId: ID, outcome: "refused", status: 500, detail: "x" }] }).success, false, "a refusal is its own dispatch's 404 or 409")
  })

  test("a pickup order names each pickup once, one to five hundred of them", () => {
    assert.deepEqual(PickupOrderSet.parse({ pickupIds: [ID, OTHER] }), { pickupIds: [ID, OTHER] })
    assert.deepEqual(refusal(PickupOrderSet.safeParse({ pickupIds: [ID, OTHER, ID] })), [{ path: "pickupIds", message: EACH_PICKUP_ONCE }])
    assert.deepEqual(refusal(PickupOrderSet.safeParse({ pickupIds: [] })).map((issue) => issue.path), ["pickupIds"])
    const tooMany = Array.from({ length: PICKUP_ORDER_MAX + 1 }, (_unused, index) => `01a0d3a5-e5e0-7000-8000-${String(index).padStart(12, "0")}`)
    assert.deepEqual(refusal(PickupOrderSet.safeParse({ pickupIds: tooMany })).map((issue) => issue.path), ["pickupIds"])
    assert.equal(PickupOrderSet.safeParse({ pickupIds: tooMany.slice(1) }).success, true)
  })
})

describe("moving stops, splitting and merging (O23 of #290)", () => {
  test("a move names open stops once each, one to five hundred of them, and the route they go to", () => {
    assert.deepEqual(RouteMoveStops.parse({ pickupIds: [ID, OTHER], toRouteId: THIRD }), { pickupIds: [ID, OTHER], toRouteId: THIRD })
    assert.deepEqual(refusal(RouteMoveStops.safeParse({ pickupIds: [ID, ID], toRouteId: THIRD })), [{ path: "pickupIds", message: EACH_STOP_MOVED_ONCE }])
    assert.deepEqual(refusal(RouteMoveStops.safeParse({ pickupIds: [], toRouteId: THIRD })).map((issue) => issue.path), ["pickupIds"])
    assert.deepEqual(refusal(RouteMoveStops.safeParse({ pickupIds: [ID] })).map((issue) => issue.path), ["toRouteId"])
    const tooMany = Array.from({ length: PICKUP_ORDER_MAX + 1 }, (_unused, index) => `01a0d3a5-e5e0-7000-8000-${String(index).padStart(12, "0")}`)
    assert.equal(RouteMoveStops.safeParse({ pickupIds: tooMany, toRouteId: THIRD }).success, false)
    assert.equal(RouteMoveStops.safeParse({ pickupIds: [ID], toRouteId: THIRD, position: 3 }).success, false, "a member the server owns is refused")
  })

  test("a split names its stops and, where it names them, the new route's vehicle, driver and note", () => {
    assert.deepEqual(RouteSplit.parse({ pickupIds: [ID] }), { pickupIds: [ID] })
    assert.deepEqual(RouteSplit.parse({ pickupIds: [ID], vehicleId: OTHER, driverId: null, note: "Second truck" }), { pickupIds: [ID], vehicleId: OTHER, driverId: null, note: "Second truck" })
    assert.equal(RouteSplit.safeParse({ pickupIds: [ID], operatingDate: "2026-10-05" }).success, false, "the new route runs on the route's day")
    assert.deepEqual(refusal(RouteSplit.safeParse({ pickupIds: [OTHER, OTHER] })), [{ path: "pickupIds", message: EACH_STOP_MOVED_ONCE }])
  })

  test("a merge names the route it takes the stops of, and nothing else", () => {
    assert.deepEqual(RouteMerge.parse({ routeId: OTHER }), { routeId: OTHER })
    assert.equal(RouteMerge.safeParse({}).success, false)
    assert.equal(RouteMerge.safeParse({ routeId: OTHER, reasonCode: "merged" }).success, false)
  })
})

describe("RouteListQuery", () => {
  test("pages by project, scheme, group, a window of operating days, service date, status, planned driver and vehicle, the window ordered", () => {
    assert.deepEqual(RouteListQuery.parse({}), { limit: 50 })
    const query = { projectId: OTHER, routeSchemeId: THIRD, collectionGroupId: ID, from: "2026-10-05", to: "2026-10-11", serviceDate: "2026-10-05", status: "ready", plannedDriverId: THIRD, plannedVehicleId: OTHER }
    assert.deepEqual(RouteListQuery.parse(query), { ...query, limit: 50 })
    assert.deepEqual(refusal(RouteListQuery.safeParse({ from: "2026-10-11", to: "2026-10-05" })), [{ path: "to", message: DAY_WINDOW_ORDERED }])
    assert.equal(RouteListQuery.safeParse({ from: "2026-10-05", to: "2026-10-05" }).success, true, "one day is a window")
    assert.equal(dayWindowOrdered({ from: "2026-10-05" }), true, "a half-given window is not judged")
    assert.equal(RouteListQuery.safeParse({ status: "draft" }).success, false)
  })
})
