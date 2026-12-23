// What a collection group offers for its vehicle and its driver (#779): the
// scheme's project's powered vehicles and drivers in service, a rule group's
// vehicle with no compartment for its fractions disabled saying so, and the
// value the group holds kept.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { COMPARTMENT_DRAFTS_KEY } from "../records/fleet"
import type { BusinessRecord } from "../../data/business-modules"
import { fractionFitOptions, groupDriverOptions, groupVehicleOptions } from "../records/collection-group-crew"

const CAIRO = "project-cairo"
const COPENHAGEN = "project-copenhagen"

function row(id: string, name: string, status: string, projectId: string, values: Record<string, string> = {}): BusinessRecord {
  return { id, name, context: "", status, owner: "", value: "", updated: "", description: "", facts: {}, related: [], source: "Waste API", freshness: "Now", projectIds: [projectId], submittedValues: values }
}

const compartments = (...fractionIds: string[][]) => JSON.stringify(fractionIds.map((wasteFractionIds) => ({ name: "", capacityKg: "", volumeLitres: "", wasteFractionIds })))

const residual = row("fraction-residual", "Residual", "Active", CAIRO, { kind: "waste-fraction" })
const paper = row("fraction-paper", "Paper", "Active", CAIRO, { kind: "waste-fraction" })
const fractionRecords = [residual, paper]

const truck = row("vehicle-cai-rl1", "CAI-RL1 · 123 ABC", "Active", CAIRO, { resourceKind: "vehicle", [COMPARTMENT_DRAFTS_KEY]: compartments([residual.id]) })
const paperTruck = row("vehicle-cai-pc1", "CAI-PC1 · 456 DEF", "Active", CAIRO, { resourceKind: "vehicle", [COMPARTMENT_DRAFTS_KEY]: compartments([paper.id]) })
const anyTruck = row("vehicle-cai-any", "CAI-ANY", "Active", CAIRO, { resourceKind: "vehicle" })
const retiredTrailer = row("vehicle-jev", "JEV-tor1owvb", "Retired", CAIRO, { resourceKind: "trailer" })
const activeTrailer = row("vehicle-cai-tr1", "CAI-TR1", "Active", CAIRO, { resourceKind: "trailer" })
const retired = row("vehicle-cai-old", "CAI-OLD", "Retired", CAIRO, { resourceKind: "vehicle" })
const copenhagen = row("vehicle-wh-24", "WH-24", "Active", COPENHAGEN, { resourceKind: "vehicle" })
const fleet = [truck, paperTruck, anyTruck, retiredTrailer, activeTrailer, retired, copenhagen]

describe("a collection group's vehicle", () => {
  test("offers the scheme's project's powered vehicles in service: no trailer, no retired vehicle, none of another project", () => {
    assert.deepEqual(groupVehicleOptions(fleet, CAIRO, undefined).map((option) => option.value), [truck.id, paperTruck.id, anyTruck.id])
  })

  test("a rule group's vehicle with no compartment for a fraction it matches is listed disabled, saying which; one carrying any is offered", () => {
    const options = groupVehicleOptions(fleet, CAIRO, undefined, { fractions: ["Residual"], fractionRecords })
    assert.deepEqual(options, [
      { value: truck.id, label: truck.name },
      { value: paperTruck.id, label: `${paperTruck.name} — CAI-PC1 has no compartment for Residual`, disabled: true },
      { value: anyTruck.id, label: anyTruck.name },
    ])
  })

  test("judges nothing of a vehicle whose compartments name a fraction not read yet", () => {
    assert.deepEqual(groupVehicleOptions([paperTruck], CAIRO, undefined, { fractions: ["Residual"], fractionRecords: [] }), [{ value: paperTruck.id, label: paperTruck.name }])
  })

  test("keeps the vehicle the group holds, by its name and status, though it is retired, another project's or lacks the compartment", () => {
    assert.deepEqual(groupVehicleOptions(fleet, CAIRO, retired.id).at(-1), { value: retired.id, label: "CAI-OLD · Retired" })
    assert.deepEqual(groupVehicleOptions(fleet, CAIRO, copenhagen.id).at(-1), { value: copenhagen.id, label: "WH-24" })
    assert.deepEqual(groupVehicleOptions(fleet, CAIRO, paperTruck.id, { fractions: ["Residual"], fractionRecords })[1], { value: paperTruck.id, label: paperTruck.name })
  })
})

describe("a collection group's driver", () => {
  const omar = row("driver-omar", "Omar Farouk", "Active", CAIRO)
  const suspended = row("driver-sami", "Sami Adel", "Suspended", CAIRO)
  const henrik = row("driver-henrik", "Henrik Jensen", "Active", COPENHAGEN)

  test("offers the scheme's project's active drivers, and keeps the one the group holds", () => {
    assert.deepEqual(groupDriverOptions([omar, suspended, henrik], CAIRO, undefined).map((option) => option.value), [omar.id])
    assert.deepEqual(groupDriverOptions([omar, suspended, henrik], CAIRO, suspended.id).map((option) => option.label), ["Omar Farouk", "Sami Adel · Suspended"])
  })
})

describe("the scheme quick form's planned vehicle", () => {
  const options = [truck, paperTruck, anyTruck].map((vehicle) => ({ value: vehicle.id, label: vehicle.name }))

  test("a vehicle with no compartment for the form's waste fraction is listed disabled, saying so; the one the scheme holds stays pickable", () => {
    assert.deepEqual(fractionFitOptions(options, fleet, "Residual", fractionRecords), [
      { value: truck.id, label: truck.name },
      { value: paperTruck.id, label: `${paperTruck.name} — CAI-PC1 has no compartment for Residual`, disabled: true },
      { value: anyTruck.id, label: anyTruck.name },
    ])
    assert.deepEqual(fractionFitOptions(options, fleet, "Residual", fractionRecords, paperTruck.id), options, "the value it opened with is no new reference")
  })

  test("judges nothing before a waste fraction is picked", () => {
    assert.deepEqual(fractionFitOptions(options, fleet, "", fractionRecords), options)
    assert.deepEqual(fractionFitOptions(options, fleet, undefined, fractionRecords), options)
  })
})
