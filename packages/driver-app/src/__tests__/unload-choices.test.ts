// What Record unload offers and starts on (#759): the route's own station
// first and picked, none picked where the route names none the door lists,
// and the fraction the route's stops collect most.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { DriverUnloadingStation } from "@waste/contracts/driver-commands"

import { plannedStation, routeFraction, unloadStations } from "../unload-choices"
import { pickup, route } from "../testing/driver-fixtures"

const station = (id: string, name: string): DriverUnloadingStation => ({ id, name, location: { type: "Point", coordinates: [31.2, 30.0] }, weighbridge: false, wasteFractionIds: [] })
const amager = station("01950000-0000-7000-8000-0000000000a1", "ARC Amager")
const may15 = station("01950000-0000-7000-8000-0000000000a2", "CAIRO 15th of May Transfer Station")
const stations = [amager, may15]
const planned = (unloadingStationId: string | null) => {
  const base = route()
  return { planned: { ...base.planned, unloadingStationId } }
}

describe("the station Record unload starts on", () => {
  test("is the route's own, listed first", () => {
    assert.deepEqual(unloadStations(stations, planned(may15.id)).map((candidate) => candidate.name), ["CAIRO 15th of May Transfer Station", "ARC Amager"])
    assert.equal(plannedStation(stations, planned(may15.id)), may15.id)
  })

  test("is none where the route names no station, or one the door does not list, never the first in the list", () => {
    assert.equal(plannedStation(stations, planned(null)), "")
    assert.equal(plannedStation(stations, planned("01950000-0000-7000-8000-0000000000a9")), "", "a closed station is not listed")
    assert.deepEqual(unloadStations(stations, planned(null)), stations, "the door's order stands")
  })
})

describe("the fraction Record unload starts on", () => {
  const residual = "01950000-0000-7000-8000-0000000000b1"
  const organic = "01950000-0000-7000-8000-0000000000b2"
  test("is the one the route's stops collect most, the first in stop order on a tie", () => {
    assert.equal(routeFraction([pickup(1, { wasteFractionId: organic }), pickup(2, { wasteFractionId: residual }), pickup(3, { wasteFractionId: residual })]), residual)
    assert.equal(routeFraction([pickup(1, { wasteFractionId: organic }), pickup(2, { wasteFractionId: residual })]), organic)
    assert.equal(routeFraction([]), undefined)
  })
})
