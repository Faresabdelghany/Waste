import type { BusinessRecord } from "@/lib/prototype/prototype-record"

import { workspaceSpec } from "./spec"

/**
 * Whether a place is an unloading station: its typed kind, which the server's
 * rows and the fixture form carry (`locationType`), else the server id's
 * `station-` prefix. The depots module holds the depots and the unloading
 * stations alike.
 */
export function isUnloadingStationRecord(record: Pick<BusinessRecord, "id" | "submittedValues">): boolean {
  const kind = record.submittedValues?.locationType
  return typeof kind === "string" && kind !== "" ? kind === "unloading" : record.id.startsWith("station-")
}

/** The fields that name a depot: a route scheme's Departure depot, a vehicle's or a driver's Home depot, a warehouse's Colocated depot (#728). */
const DEPOT_FIELDS: ReadonlySet<string> = new Set(["depotId", "homeDepotId", "colocatedDepotId"])

/**
 * Whether a depots-module row is offered by a field of this id: a depot field
 * (`DEPOT_FIELDS`) the depots alone, an unloading station field the stations
 * alone, as the route's own pickers split them (#179), and any other field
 * every row.
 */
export function placeRowOffered(fieldId: string, record: Pick<BusinessRecord, "id" | "submittedValues">): boolean {
  if (DEPOT_FIELDS.has(fieldId)) return !isUnloadingStationRecord(record)
  if (fieldId === "unloadingStationId") return isUnloadingStationRecord(record)
  return true
}

/** A bale's station field: a transfer station alone, since bales are pressed only where material is held. */
export const BALE_STATION_FIELD = "transferStationId"

/** Whether a depot or unloading row is a transfer station: an unloading station with Transfer station ticked. */
export const isTransferStation = (record: Pick<BusinessRecord, "submittedValues">): boolean =>
  record.submittedValues?.locationType === "unloading" && record.submittedValues?.transferStation === true

export const RESOURCES = workspaceSpec("resources", {
  label: "Assets & Inventory",
  description: "Manage the office asset registry, container groups, stock, and warehouse movements.",
  path: "/resources",
  modules: {
    containers: {
      shown: "tab",
      layout: "containers",
      filters: "containers",
      writes: "container",
      label: "Containers",
      title: "Containers",
      description: "Office-facing registry for physical containers, their service configuration, sensor pairing, agreements, and lifecycle history.",
      entityLabel: "Container",
      contextLabel: "Location",
      valueLabel: "Fill level",
      primaryAction: "Add container",
      lifecycle: ["Available", "On hold", "Future", "Ended", "Defect", "In storage", "In transit"],
      rules: [
        "Available, Future, Ended, and On hold are synchronized from the linked agreement and are display-only.",
        "In storage requires a storage depot; a decommissioned Ended container is terminal.",
        "Container identity, ordered waste fractions, location, routing inputs, sensor pairing, and audit history remain distinct.",
      ],
    },
    inventory: {
      shown: "tab",
      movements: true,
      label: "Inventory",
      title: "Inventory and Stock Control",
      description: "Calculated physical, available, reserved, and in-transit balances from an append-only ledger.",
      // A row is one Stock Movement of the ledger: its kind and container, where it went from and to, and the day it occurred.
      entityLabel: "Stock movement",
      contextColumns: [{ label: "From" }, { label: "To" }],
      valueLabel: "Occurred on",
      primaryAction: "New movement",
      lifecycle: ["OK", "Low", "Out of stock", "Not monitored"],
      rules: [
        "Balances are calculated from append-only movements and never edited directly.",
        "Transfers have origin, destination, and an explicit in-transit state.",
        "Low-stock alerts deduplicate until the condition is resolved.",
      ],
    },
    warehouses: {
      shown: "tab",
      movements: true,
      label: "Warehouses",
      title: "Warehouses and Movement Ledger",
      description: "Balances, individual units, reservations, transfers, thresholds, and append-only stock movements.",
      entityLabel: "Warehouse",
      contextColumns: [{ label: "Project" }, { label: "Address" }],
      valueLabel: "Stock position",
      primaryAction: "New warehouse",
      lifecycle: ["Draft", "Active", "Restricted", "Closed"],
      rules: [
        "A warehouse controls stock; a depot controls route resources.",
        "Corrections are adjustment movements referencing the original.",
        "Individual units and fungible stock remain distinguishable.",
      ],
    },
    depots: {
      shown: "tab",
      // A Departure depot offers the depots, an Unloading station the stations, and a bale's station a transfer station alone, since the API refuses a depot or any other unloading station there.
      picked: { offers: (fieldId, record) => placeRowOffered(fieldId, record) && (fieldId !== BALE_STATION_FIELD || isTransferStation(record)) },
      label: "Depots & Unloading",
      title: "Depots and Unloading Stations",
      description: "Route bases, operating windows, vehicle facilities, disposal destinations, and compatibility.",
      entityLabel: "Location",
      contextColumns: [{ label: "Type", facts: ["Kind"] }, { label: "Project", facts: ["Project", "Projects"] }, { label: "Ownership" }],
      valueLabel: "Operating status",
      primaryAction: "New location",
      lifecycle: ["Draft", "Active", "Seasonal", "Closed"],
      rules: [
        "Depots and warehouses are distinct even when colocated.",
        "Unloading compatibility includes accepted fraction, hours, capacity, and commercial rules.",
        "Historic route destinations remain unchanged when a location is edited.",
      ],
    },
    "drop-off-points": {
      shown: "more",
      // The Drop-off Points (#293 M3c): the office keeps their hours and
      // exceptions current, so they join the rich view for its row Edit; a point
      // is closed, never deleted, which the API holds.
      view: { seededFactColumns: ["Opening", "Takes"] },
      // The Drop-off Points (Issue #293, M3): on the API only, so no fixture records; the office's pane and the public map are M3b's.
      label: "Drop-off Points",
      title: "Drop-off Points",
      description: "The recycling centres and bring banks residents bring waste to themselves: the fractions each takes, its weekly hours and exceptions, on the project's public map.",
      entityLabel: "Drop-off point",
      contextColumns: [{ label: "Kind" }, { label: "Project" }],
      valueLabel: "Opening",
      primaryAction: "New drop-off point",
      lifecycle: ["Draft", "Active", "Closed"],
      rules: [
        "Only an active point of a published project reaches the public map.",
        "A point is closed, never deleted.",
      ],
    },
    sensors: {
      shown: "more",
      // The fill-level Sensors (O26 of #290, row 9.10): on the API only, so no fixture records (lib/api/records/sensors.ts); a sensor's pairing and readings are its details' (components/waste/commands/sensor-surfaces.tsx). The containers' fixture facts (Sensor, Fill level) are the prototype's.
      label: "Sensors",
      title: "Fill-level Sensors",
      description: "The fill-level sensors on the company's containers: the container each measures over a period at its full threshold, and the readings a vendor's integration sends.",
      entityLabel: "Sensor",
      contextColumns: [{ label: "Network" }, { label: "Container", part: 1 }],
      valueLabel: "Fill level",
      primaryAction: "New sensor",
      lifecycle: ["Active", "Retired"],
      rules: [
        "A sensor measures one container at a time, and a container is measured by one sensor at a time.",
        "A container read at or past its pairing's threshold raises an alert.",
        "A sensor is retired, never deleted.",
      ],
    },
    bales: {
      shown: "more",
      // The Bales a sorting facility presses (M25 of #293): on the API only, so no fixture records (lib/api/records/bales.ts); a bale's void is its details' (components/waste/commands/commodity-surfaces.tsx), and a transfer station's commodity stock is read in its details beside the loose stock.
      label: "Bales",
      title: "Bales",
      description: "The bales a transfer station presses from its sorted material: the grade, the net, where each stands in the yard, and what the station holds of each grade.",
      entityLabel: "Bale",
      contextColumns: [{ label: "Grade" }, { label: "Station" }],
      valueLabel: "Net",
      primaryAction: "Press bale",
      lifecycle: ["In stock", "Voided"],
      rules: [
        "A bale is pressed only at a transfer station, of an active grade.",
        "A bale's kilograms leave the station's loose stock of the fraction its grade is sorted from; a voided bale's come back.",
        "A bale is voided saying why, never deleted.",
      ],
    },
  },
})
