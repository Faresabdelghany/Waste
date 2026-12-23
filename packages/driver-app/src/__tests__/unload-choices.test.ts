// What Record unload offers and starts on (#759): the route's own station
// first and picked, none picked where the route names none the door lists,
// and the fraction the route's stops collect most.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { DriverUnloadingStation } from "@waste/contracts/driver-commands"
import { UnloadRefusal } from "@waste/contracts/unloads"

import { netOf, plannedStation, refusalOf, routeFraction, tareLine, unloadMissing, unloadStations } from "../unload-choices"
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

describe("what the load weighs", () => {
  test("is the pair's difference, or the net typed alone, from a kilogram up", () => {
    assert.equal(netOf({ gross: "15200", tare: "11000", net: "" }), 4200)
    assert.equal(netOf({ gross: "", tare: "", net: "640" }), 640)
    assert.equal(netOf({ gross: "15200,5", tare: "11000,4", net: "" }), 4201, "the whole weights the office is sent add up")
    for (const weights of [{ gross: "15200", tare: "", net: "" }, { gross: "", tare: "11000", net: "4000" }, { gross: "11000", tare: "11000", net: "" }, { gross: "500", tare: "0", net: "" }, { gross: "", tare: "", net: "0" }, { gross: "", tare: "", net: "" }]) assert.equal(netOf(weights), undefined, JSON.stringify(weights))
  })

  test("is said beneath the tare as it is typed", () => {
    assert.equal(tareLine("15200", ""), undefined)
    assert.equal(tareLine("15200", "11000"), "Net is 4200 kg")
    assert.equal(tareLine("15200", "16000"), "Tare must be less than gross")
  })
})

test("the form says the one thing it still asks for", () => {
  assert.equal(unloadMissing({ station: false, weighed: false }), "Pick the station and fill in the weights.")
  assert.equal(unloadMissing({ station: false, weighed: true }), "Pick the station.")
  assert.equal(unloadMissing({ station: true, weighed: false }), "Fill in the weights.")
  assert.equal(unloadMissing({ station: true, weighed: true }), null)
})

test("a refusal carries the driver's own words, or says there were none, as the door takes it", () => {
  assert.deepEqual(refusalOf("Too much cardboard"), { reason: "other", note: "Too much cardboard" })
  for (const note of ["", "Too much cardboard"]) assert.ok(UnloadRefusal.safeParse(refusalOf(note)).success)
})
