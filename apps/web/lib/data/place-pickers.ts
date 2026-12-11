// What the command surfaces' pickers offer for place-bound rows (Issue #184):
// the pure half of `useRelationPickers` (components/platform/
// use-command-support.ts) for the fields slice 9b adds. A picker hides no row
// by status — a status gates a new reference and never an existing one, and
// the API's 409 says why one is refused (#79) — so a row not Active shows its
// status beside its name. A subscription is named with the place it is
// delivered at, since a container put into service under it serves there.
// The fleet and the places a route or an allocation names are its project's
// (#673), as the API judges them.
import { isTrailerRecord } from "@/lib/modules/fleet"
import { splitList } from "@/lib/prototype/record-values"
import { containerServesAhead } from "@/lib/prototype/route-schemes/matching"

import { isSubscriptionRecord } from "./agreements"
import type { BusinessFormField, BusinessFormOption, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { recordsForProject } from "./project-scope"
import { NO_ONE } from "./properties"

const optionOf = (record: BusinessRecord, label = record.name): BusinessFormOption => ({ value: record.id, label: record.status === "Active" ? label : `${label} · ${record.status}` })

export const rowOptions = (records: readonly BusinessRecord[]): BusinessFormOption[] => records.map((record) => optionOf(record))

/** The rows of a single optional pick, None first: a select cannot be emptied, so taking a pick back is picking None (`NO_ONE`). */
export const optionalRowOptions = (records: readonly BusinessRecord[]): BusinessFormOption[] => [{ value: NO_ONE, label: "None" }, ...rowOptions(records)]

/**
 * The value a picker keeps offered although no row holds it: the one the
 * dialog opened with — a create opens with nothing (`{}`), an edit with the
 * row's values — so a pick made since and no longer offered, a member ticked
 * before the project changed, is flagged by the dialog and never kept. A
 * dialog that says nothing of its opening keeps what it holds, as before.
 */
export const keptValue = (fieldId: string, values: BusinessFormValues, opened: BusinessFormValues | undefined): BusinessFormValues[string] | undefined =>
  opened === undefined ? values[fieldId] : opened[fieldId]

export function subscriptionOptions(records: readonly BusinessRecord[], projectId: string | undefined): BusinessFormOption[] {
  return records
    .filter(isSubscriptionRecord)
    .filter((record) => projectId === undefined || record.projectIds === undefined || record.projectIds.length === 0 || record.projectIds.includes(projectId))
    .map((record) => {
      const place = record.facts.Property ?? record.facts["Shared collection point"]
      return optionOf(record, place === undefined ? record.name : `${record.name} · ${place}`)
    })
}

/** The fleet's rows and the places', the depots apart from the unloading stations: what a crew or a route's ends are picked from. */
export type FleetAndPlaces = {
  /** The fleet module's rows, powered vehicles and trailers alike. */
  fleet: readonly BusinessRecord[]
  drivers: readonly BusinessRecord[]
  depots: readonly BusinessRecord[]
  stations: readonly BusinessRecord[]
}

/**
 * The rows a vehicle, trailer, driver, depot or unloading station field
 * offers, each of its own kind (#179) and of the form's project (#673): the
 * one the route runs in, or the one the form picked. The API takes a vehicle,
 * a trailer, a driver and a depot of the route's project alone ("Not a
 * powered vehicle of this project"), and an unloading station of the
 * company, which names no project and so is offered in every one
 * (`recordsForProject`). Every row before a project is known; undefined for
 * any other field.
 */
export function fleetAndPlaceRows(fieldId: string, rows: FleetAndPlaces, projectId: string | undefined): BusinessRecord[] | undefined {
  const ofProject = (records: readonly BusinessRecord[]) => recordsForProject(records, projectId)
  switch (fieldId) {
    case "vehicleId":
      return ofProject(rows.fleet.filter((record) => !isTrailerRecord(record)))
    case "trailerId":
      return ofProject(rows.fleet.filter(isTrailerRecord))
    case "driverId":
      return ofProject(rows.drivers)
    case "depotId":
      return ofProject(rows.depots)
    case "unloadingStationId":
      return ofProject(rows.stations)
    default:
      return undefined
  }
}

/**
 * The containers Add stop offers for a stop at a container (#111): a stop
 * empties, repairs or takes away a container where its placement serves on
 * the route's service date, so a container no placement serves today or
 * later is left out — the API refuses it as having no place to collect it
 * at. A delivery brings a container from stock, which serves nowhere yet, so
 * it is offered every container.
 */
export function stopContainerRows(records: readonly BusinessRecord[], service: unknown): BusinessRecord[] {
  return service === "deliver" ? [...records] : records.filter(containerServesAhead)
}

/**
 * The options with the value a form opens with kept among them — as its id
 * chip where no offered row holds it, each pick of a multiselect on its own —
 * so an existing reference is never refused as no longer permitted.
 */
export function keptOptions(field: Pick<BusinessFormField, "type">, offered: readonly BusinessFormOption[], current: unknown): readonly BusinessFormOption[] {
  if (typeof current !== "string" || current.trim() === "") return offered
  const values = field.type === "multiselect" ? splitList(current) : [current]
  const missing = values.filter((value) => !offered.some((option) => option.value === value))
  return missing.length === 0 ? offered : [...offered, ...missing.map((value) => ({ value, label: value }))]
}
