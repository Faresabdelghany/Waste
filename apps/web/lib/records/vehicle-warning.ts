// A vehicle not in service put on work (the feature round's "warnings" item):
// the domain plans with one in maintenance or unavailable on purpose — one in
// the workshop today is planned with for next month (`refuseRetiredVehicle`,
// @waste/domain/resources/fleet, passes every status but `retired`) — so
// nothing refuses it. What the office is owed is a word: the picker marks it
// ("· In maintenance", "· Unavailable"), and the form that names it says the
// vehicle may not be available on that day; the save still goes. Every
// surface that puts a vehicle or a trailer on work reads it here: the
// allocation's Allocate and Change, the route scheme quick form's planned
// vehicle and a transfer station's haul-out. A route's Assign, a collection
// group and the Driver App offer active vehicles alone, so they never meet one.
import type { VehicleStatus } from "@waste/domain/resources/vocabulary"

import type { BusinessRecord } from "@/lib/prototype/prototype-record"

import { statusToken } from "./fields"

/** The vocabulary's tokens worth a warning, each with the mark a picker puts beside it and the words its sentence says it is in. */
const WARNED: Readonly<Partial<Record<VehicleStatus, { mark: string; is: string }>>> = {
  maintenance: { mark: "In maintenance", is: "in maintenance" },
  unavailable: { mark: "Unavailable", is: "unavailable" },
}

const warnedAs = (record: Pick<BusinessRecord, "status"> | undefined) => (record === undefined ? undefined : WARNED[statusToken(record.status) as VehicleStatus])

/** Whether a vehicle or a trailer is worth a warning when put on work: its status is Maintenance or Unavailable. Active is not, and a retired one is never offered. */
export function worthAWarning(record: Pick<BusinessRecord, "status"> | undefined): boolean {
  return warnedAs(record) !== undefined
}

/** A vehicle's callsign: its record's name carries the registration plate after it. */
const callsignOf = (record: Pick<BusinessRecord, "name">) => record.name.split(" · ")[0]

/** A vehicle as a picker lists it: "WH-21 · In maintenance", "WH-22 · Unavailable"; any other, the label given. */
export function vehicleOptionLabel(record: Pick<BusinessRecord, "name" | "status">, label: string = record.name): string {
  const warned = warnedAs(record)
  return warned === undefined ? label : `${label} · ${warned.mark}`
}

/** What a form naming such a vehicle says under it, or nothing: "WH-21 is in maintenance and may not be available on that day.", "WH-22 is unavailable and may not be available on that day." */
export function vehicleWarning(record: Pick<BusinessRecord, "name" | "status"> | undefined): string | undefined {
  const warned = warnedAs(record)
  return record === undefined || warned === undefined ? undefined : `${callsignOf(record)} is ${warned.is} and may not be available on that day.`
}

/** The warnings a form's vehicle fields carry, by field id: each field whose picked vehicle is worth one. */
export function vehicleWarnings(values: Readonly<Record<string, unknown>>, fieldIds: readonly string[], vehicles: readonly Pick<BusinessRecord, "id" | "name" | "status">[]): Record<string, string> {
  const warnings: Record<string, string> = {}
  for (const fieldId of fieldIds) {
    const picked = values[fieldId]
    if (typeof picked !== "string" || picked === "") continue
    const warning = vehicleWarning(vehicles.find((record) => record.id === picked))
    if (warning !== undefined) warnings[fieldId] = warning
  }
  return warnings
}
