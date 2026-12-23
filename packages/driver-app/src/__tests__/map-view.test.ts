// What the map draws of a route (map-view.ts): the pins and the road, off the
// same steps as the screen.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { DriverRouteDetail, DriverRoutePath } from "@waste/contracts/driver-commands"

import { boundsOf, cameraOn, legsFrom, mapLegs, mapPins, NEAREST_ZOOM, type MapLeg, type MapStates } from "../map-view"
import { routeSteps } from "../stop-view"
import { driverMe, pickup, pickupId, routeDetail, STATION_ID } from "../testing/driver-fixtures"

const plan = { unloads: [{ afterPickupId: pickupId(2), unloadingStationId: STATION_ID }] } as unknown as DriverRouteDetail["activePlan"]
const done = (n: number, status: "completed" | "skipped" = "completed") => pickup(n, { status, outcomeAt: `2027-01-15T08:0${n}:00.000Z` })
const steps = routeSteps(routeDetail({ pickups: [done(1), done(2, "skipped"), pickup(3), pickup(4), pickup(5, { location: null })], activePlan: plan }), [])
const stations = driverMe().unloadingStations
const states = (more: Partial<MapStates> = {}): MapStates => ({ heading: pickupId(3), opened: null, sending: () => false, refused: new Set(), ...more })
const drawn = (more?: Partial<MapStates>) => Object.fromEntries(mapPins(steps, stations, states(more)).map((pin) => [pin.key, pin.state]))

describe("the pins", () => {
  test("say what each place is, the one the driver is heading for on top, and a stop with no point has none", () => {
    assert.deepEqual(drawn(), { [pickupId(1)]: "done", [pickupId(2)]: "skipped", "unload-1": "unload", [pickupId(4)]: "todo", [pickupId(3)]: "now" })
    assert.equal(mapPins(steps, stations, states()).at(-1)?.key, pickupId(3))
    assert.equal(drawn({ sending: (id) => id === pickupId(1) })[pickupId(1)], "waiting")
    assert.equal(drawn({ refused: new Set([pickupId(4)]) })[pickupId(4)], "refused")
    const again = drawn({ opened: pickupId(1) })
    assert.deepEqual([again[pickupId(1)], again[pickupId(3)]], ["opened", "now"])
  })

  test("stand once at a place several stops share, for the one that matters most", () => {
    const location = pickup(1).location
    const shared = routeSteps(routeDetail({ pickups: [done(1), pickup(2, { location }), pickup(3, { location })] }), [])
    assert.deepEqual(mapPins(shared, stations, states({ heading: pickupId(3) })).map((pin) => [pin.number, pin.state]), [[3, "now"]])
  })
})

describe("the road", () => {
  const path = { type: "LineString", coordinates: [[12.58, 55.7], [12.6, 55.71]] } as const
  const road = {
    planId: "plan",
    legs: [
      { path, to: { kind: "pickup", pickupId: pickupId(1) } },
      { path, to: { kind: "unload", afterPickupId: pickupId(2) } },
      { path, to: { kind: "pickup", pickupId: pickupId(3) } },
      { path, to: { kind: "home" } },
      { path, to: null },
    ],
  } as unknown as DriverRoutePath

  test("is behind, being driven or ahead by the step each leg leads to", () => {
    const states = (over = false) => mapLegs(road, steps, pickupId(3), over).map((leg) => leg.state)
    assert.deepEqual(states(), ["done", "ahead", "now", "ahead", "ahead"])
    assert.deepEqual(states(true), ["done", "done", "done", "done", "done"])
    assert.deepEqual(mapLegs(undefined, steps, null, false), [])
  })

  test("and the box around the route", () => {
    assert.deepEqual(boundsOf([[12.58, 55.7], [12.5, 55.72], [12.6, 55.69]]), [12.5, 55.69, 12.6, 55.72])
    assert.equal(boundsOf([]), null)
  })
})

describe("where the map looks", () => {
  const frame = { width: 400, height: 800, top: 100, bottom: 300 }
  const world = 512
  /** Where a place falls on the screen under a camera, in points from its top left. */
  const onScreen = ([longitude, latitude]: readonly [number, number], { center, zoom }: { center: readonly [number, number]; zoom: number }) => {
    const x = (degrees: number) => ((degrees + 180) / 360) * world * 2 ** zoom
    const y = (degrees: number) => (0.5 - Math.asinh(Math.tan((degrees * Math.PI) / 180)) / (2 * Math.PI)) * world * 2 ** zoom
    return { x: x(longitude) - x(center[0]) + frame.width / 2, y: y(latitude) - y(center[1]) + frame.height / 2 }
  }

  test("every place is in the part no card covers", () => {
    const places = [[12.5, 55.69], [12.6, 55.72], [12.58, 55.7]] as const
    const camera = cameraOn(places, frame)
    assert.ok(camera !== null && camera.zoom < NEAREST_ZOOM)
    for (const place of places) {
      const { x, y } = onScreen(place, camera)
      assert.ok(x >= 0 && x <= frame.width, `x ${x}`)
      assert.ok(y >= frame.top && y <= frame.height - frame.bottom, `y ${y}`)
    }
  })

  test("one place alone is in the middle of that part, no nearer than the street", () => {
    const camera = cameraOn([[12.58, 55.7]], frame)
    assert.equal(camera?.zoom, NEAREST_ZOOM)
    const { x, y } = onScreen([12.58, 55.7], camera!)
    assert.ok(Math.abs(x - 200) < 0.01 && Math.abs(y - 300) < 0.01, `${x}, ${y}`)
    assert.equal(cameraOn([], frame), null)
  })
})

describe("the road as far as the vehicle has come", () => {
  const legs: MapLeg[] = [
    { state: "now", line: [[12.58, 55.7], [12.6, 55.7], [12.6, 55.72]] },
    { state: "ahead", line: [[12.6, 55.72], [12.62, 55.72]] },
  ]

  test("is behind it up to where it is", () => {
    const vehicle = [12.6, 55.71] as const
    assert.deepEqual(legsFrom(legs, vehicle), [
      { state: "done", line: [[12.58, 55.7], [12.6, 55.7], vehicle] },
      { state: "now", line: [vehicle, [12.6, 55.72]] },
      legs[1],
    ])
  })

  test("is as it was with no position, off that road, or with no leg being driven", () => {
    assert.equal(legsFrom(legs, null), legs)
    assert.equal(legsFrom(legs, [12.59, 55.71]), legs)
    const over = legs.slice(1)
    assert.equal(legsFrom(over, [12.6, 55.72]), over)
  })
})
