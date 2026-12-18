// What a scheme's collection group offers for its vehicle and its default
// driver (#779), as the API judges a group's crew: a powered vehicle and a
// driver of the scheme's project (`fleetAndPlaceRows`, "Not a powered vehicle
// of this project"), in the statuses a new reference takes (`ROUTE_VEHICLES`,
// `ROUTE_DRIVERS`: a retired vehicle or a trailer is never offered). A rule
// group's vehicle with no compartment for a fraction the rule matches is
// listed disabled, saying so in the fleet's words, as Assign lists one
// (#723) — the API refuses it at save. The value the group holds stays
// offered and pickable, whatever its project or status, since leaving it is
// no new reference (`keptOptions`).
import { carriesFraction, fractionsCarried, noCompartmentFor } from "@waste/domain/resources/fleet-fit"

import { compartmentDraftsOf } from "./fleet"

import type { BusinessFormOption } from "@/lib/data/business-form-types"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { masterDataKindOf } from "@/lib/data/master-data-kinds"
import { fleetAndPlaceRows, keptOptions, rowOptions } from "@/lib/data/place-pickers"
import { ROUTE_DRIVERS, ROUTE_VEHICLES } from "@/lib/data/referable"

/** A vehicle's callsign: its record's name carries the registration plate after it. */
const callsignOf = (name: string) => name.split(" · ")[0]

/** The fractions a vehicle record's compartments carry, by name; null where none names one, which carries any, or where one is not read yet, which judges nothing. */
function carriedNames(vehicle: BusinessRecord, fractions: readonly BusinessRecord[]): string[] | null {
  const nameOf = (webId: string) => fractions.find((record) => record.id === webId && masterDataKindOf(record) === "waste-fraction")?.name
  const named = compartmentDraftsOf(vehicle).map((draft) => draft.wasteFractionIds.map(nameOf))
  if (named.some((names) => names.some((name) => name === undefined))) return null
  return fractionsCarried(named.map((names) => ({ wasteFractionIds: names as string[] })))
}

/**
 * The vehicles a collection group offers: the scheme's project's powered
 * vehicles in service, and the one the group holds. Where the group matches
 * by rule (`collects`, the fractions by name), a vehicle carrying none of
 * one of them is disabled, its label saying which.
 */
export function groupVehicleOptions(
  fleet: readonly BusinessRecord[],
  projectId: string | undefined,
  current: string | undefined,
  collects?: { fractions: readonly string[]; fractionRecords: readonly BusinessRecord[] },
): BusinessFormOption[] {
  const rows = fleetAndPlaceRows({ id: "vehicleId", relation: ROUTE_VEHICLES }, { fleet, drivers: [], depots: [], stations: [] }, projectId) ?? []
  const options = rowOptions(rows).map((option): BusinessFormOption => {
    const vehicle = rows.find((record) => record.id === option.value)
    if (collects === undefined || vehicle === undefined || option.value === current) return option
    const carried = carriedNames(vehicle, collects.fractionRecords)
    const uncarried = collects.fractions.find((fraction) => !carriesFraction(carried, fraction))
    return uncarried === undefined ? option : { ...option, label: `${option.label} — ${noCompartmentFor(callsignOf(vehicle.name), uncarried)}`, disabled: true }
  })
  return [...keptOptions({ type: "select" }, options, current, (id) => rowOptions(fleet.filter((record) => record.id === id))[0]?.label)]
}

/** The drivers a collection group offers: the scheme's project's active drivers, and the one the group holds. */
export function groupDriverOptions(drivers: readonly BusinessRecord[], projectId: string | undefined, current: string | undefined): BusinessFormOption[] {
  const rows = fleetAndPlaceRows({ id: "driverId", relation: ROUTE_DRIVERS }, { fleet: [], drivers, depots: [], stations: [] }, projectId) ?? []
  return [...keptOptions({ type: "select" }, rowOptions(rows), current, (id) => rowOptions(drivers.filter((record) => record.id === id))[0]?.label)]
}

/**
 * Vehicle options judged against the fraction a scheme collects, by name (the
 * quick form's waste fraction): a vehicle with no compartment for it is
 * listed disabled, saying so in the fleet's words, as a group's vehicle is
 * (`groupVehicleOptions`) — the API refuses it at save. The value the form
 * opened with stays pickable; with no fraction nothing is judged.
 */
export function fractionFitOptions(options: readonly BusinessFormOption[], fleet: readonly BusinessRecord[], fraction: string | undefined, fractionRecords: readonly BusinessRecord[], current?: string): BusinessFormOption[] {
  if (fraction === undefined || fraction === "") return [...options]
  return options.map((option) => {
    const vehicle = fleet.find((record) => record.id === option.value)
    if (vehicle === undefined || option.value === current) return option
    return carriesFraction(carriedNames(vehicle, fractionRecords), fraction) ? option : { ...option, label: `${option.label} — ${noCompartmentFor(callsignOf(vehicle.name), fraction)}`, disabled: true }
  })
}
