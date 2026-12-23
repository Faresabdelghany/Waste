// A vehicle not in service put on work: one in maintenance or unavailable is offered (the domain plans with it), marked in the picker, and warned about once picked; an active one is not, and a retired one is never offered.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { PLANNABLE_VEHICLE_STATUSES, VEHICLE_STATUSES } from "@waste/domain/resources/vocabulary"

import { vehicleOptionLabel, vehicleWarning, vehicleWarnings, worthAWarning } from "../vehicle-warning"

const vehicle = (id: string, status: string) => ({ id: `vehicle-${id}`, name: `${id} · AB 12 345`, status })

describe("a vehicle not in service put on work", () => {
  test("maintenance and unavailable are worth a warning, as their label or their token; active and retired are not", () => {
    assert.deepEqual(
      VEHICLE_STATUSES.filter((status) => worthAWarning({ status })),
      ["unavailable", "maintenance"],
    )
    for (const label of ["Maintenance", " maintenance ", "UNAVAILABLE", "Unavailable"]) assert.equal(worthAWarning({ status: label }), true, label)
    for (const label of ["Active", "Retired", ""]) assert.equal(worthAWarning({ status: label }), false, label)
    assert.equal(worthAWarning(undefined), false)
  })

  test("every status warned about is one the domain lets pass, and retired is not", () => {
    for (const status of VEHICLE_STATUSES.filter((token) => worthAWarning({ status: token }))) assert.ok((PLANNABLE_VEHICLE_STATUSES as readonly string[]).includes(status), status)
    assert.ok(!(PLANNABLE_VEHICLE_STATUSES as readonly string[]).includes("retired"))
  })

  test("the picker marks each by its status and leaves every other label as given", () => {
    assert.equal(vehicleOptionLabel(vehicle("WH-21", "Maintenance")), "WH-21 · AB 12 345 · In maintenance")
    assert.equal(vehicleOptionLabel(vehicle("WH-21", "Maintenance"), "AB 12 345"), "AB 12 345 · In maintenance")
    assert.equal(vehicleOptionLabel(vehicle("WH-23", "Unavailable")), "WH-23 · AB 12 345 · Unavailable")
    assert.equal(vehicleOptionLabel(vehicle("WH-23", "Unavailable"), "AB 1"), "AB 1 · Unavailable")
    assert.equal(vehicleOptionLabel(vehicle("WH-22", "Active")), "WH-22 · AB 12 345")
  })

  test("one sentence shape names the callsign and the status; an active vehicle has none", () => {
    assert.equal(vehicleWarning(vehicle("WH-21", "Maintenance")), "WH-21 is in maintenance and may not be available on that day.")
    assert.equal(vehicleWarning(vehicle("WH-23", "Unavailable")), "WH-23 is unavailable and may not be available on that day.")
    assert.equal(vehicleWarning(vehicle("WH-22", "Active")), undefined)
    assert.equal(vehicleWarning(undefined), undefined)
  })

  test("a form's warnings are its vehicle fields whose pick is worth one", () => {
    const fleet = [vehicle("WH-21", "Maintenance"), vehicle("WH-22", "Active"), vehicle("WH-T1", "Unavailable")]
    assert.deepEqual(vehicleWarnings({ vehicleId: "vehicle-WH-21", trailerId: "vehicle-WH-T1", note: "vehicle-WH-21" }, ["vehicleId", "trailerId"], fleet), {
      vehicleId: "WH-21 is in maintenance and may not be available on that day.",
      trailerId: "WH-T1 is unavailable and may not be available on that day.",
    })
    assert.deepEqual(vehicleWarnings({ vehicleId: "vehicle-WH-22", trailerId: "" }, ["vehicleId", "trailerId"], fleet), {})
    assert.deepEqual(vehicleWarnings({ vehicleId: "vehicle-unknown" }, ["vehicleId"], fleet), {})
  })
})
