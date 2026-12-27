import type { BusinessRecord } from "@/lib/prototype/prototype-record"

import { moduleAt } from "./keys"
import { vehicleOptionLabel } from "@/lib/records/vehicle-warning"

import { workspaceSpec } from "./spec"

/**
 * Whether a fleet row is a trailer: its typed kind, which the server's rows
 * and the fixture form carry (`resourceKind`), else the fixture id's
 * `trailer-` prefix. The Vehicle pickers offer the rest, the Trailer pickers
 * these alone (#179): the vehicles' `offers`, the reservations' pickers and a
 * vehicle's compartments all read it.
 */
export function isTrailerRecord(record: BusinessRecord): boolean {
  const kind = record.submittedValues?.resourceKind
  return typeof kind === "string" && kind !== "" ? kind === "trailer" : record.id.startsWith("trailer-")
}

/**
 * Whether a vehicles-module row is offered by a field of this id: a trailer
 * field its trailers alone, a vehicle field — a route's or an allocation's
 * `vehicleId`, the route scheme quick form's `plannedVehicleId` — no trailer,
 * since the API takes a powered vehicle there alone ("Not a powered vehicle
 * of this project"), and any other field every row.
 */
export function vehicleRowOffered(fieldId: string, record: BusinessRecord): boolean {
  if (fieldId === "trailerId") return isTrailerRecord(record)
  if (fieldId === "vehicleId" || fieldId === "plannedVehicleId") return !isTrailerRecord(record)
  return true
}

export const FLEET = workspaceSpec("fleet", {
  label: "Fleet",
  description: "Manage vehicles, drivers, availability, compatibility, and planned allocation.",
  path: "/fleet",
  modules: {
    vehicles: {
      shown: "tab",
      providerOperated: true,
      picked: {
        offers: vehicleRowOffered,
        // A vehicle's name carries its registration plate; its facts show the callsign.
        named: (record) => record.name.split(" · ")[0],
        // One in maintenance or unavailable is offered, as the domain plans with it, and marked so (the route scheme quick form's planned vehicle).
        label: (record) => vehicleOptionLabel(record),
      },
      providerPage: "fleet",
      // A provider's manager registers its own vehicles (#291 slice 23b) without reading the company's projects or master data:
      // the project, the type, the fractions and the home depot (one of the project's) are picked by name from the API's fleet
      // options, and the ownership and the provider are its own, stamped and refused otherwise by the API.
      providerForm: {
        description: "Register a vehicle or trailer of your own fleet, in a project your service provider holds an award in.",
        hides: ["ownershipType", "serviceProviderId"],
        stamps: { ownershipType: "service-provider" },
        named: { projectId: "projects", vehicleType: "vehicleTypes", wasteFractionIds: "wasteFractions", homeDepotId: "depots" },
      },
      // The rich view for its edit and delete paths: a service provider manager keeps its own fleet.
      view: { seededFactColumns: ["Ownership", "Capacity", "Fractions", "Fuel"] },
      label: "Vehicles",
      title: "Vehicles and Fleet",
      description: "Capacity, compatibility, ownership, live status, assignment, utilization, and history.",
      entityLabel: "Vehicle",
      contextColumns: [{ label: "Type" }, { label: "Home depot" }],
      valueLabel: "Current state",
      primaryAction: "Register vehicle",
      lifecycle: ["Active", "Unavailable", "Maintenance", "Retired"],
      rules: [
        "Compatibility includes fraction, capacity, compartment, dimensions, and route constraints.",
        "Service provider ownership controls visibility and structural editing.",
        "Current location exposes freshness and permitted access purpose.",
      ],
    },
    drivers: {
      shown: "tab",
      providerOperated: true,
      providerPage: "fleet",
      // As a vehicle: the project and the home depot by name from the fleet options, the employment and the provider its own;
      // the login one of its own team's accounts, which the API holds it to.
      providerForm: {
        description: "Add a driver of your own workforce, in a project your service provider holds an award in.",
        hides: ["employmentType", "serviceProviderId"],
        stamps: { employmentType: "service-provider" },
        named: { projectId: "projects", homeDepotId: "depots" },
        relations: { linkedUserId: moduleAt("service-providers.service-provider-workspace") },
      },
      // The rich view for its edit and delete paths: a service provider manager keeps its own fleet.
      view: { seededFactColumns: ["Licence", "AppAccess"] },
      label: "Drivers",
      title: "Drivers and Workforce Capacity",
      description: "Skills, licences, app access, availability, absence, actual assignment, and field performance.",
      entityLabel: "Driver",
      contextColumns: [{ label: "Employer" }, { label: "Employment" }],
      valueLabel: "Availability",
      primaryAction: "Add driver",
      lifecycle: ["Invited", "Active", "Absent", "Suspended", "Inactive"],
      rules: [
        "Driver access is limited to assigned work and necessary customer information.",
        "Skills and licences participate in route compatibility checks.",
        "Location tracking follows configured lawful purpose, notice, and retention.",
      ],
    },
    "vehicle-planning": {
      shown: "tab",
      layout: "allocations",
      label: "Vehicle Planning",
      title: "Vehicle and Workforce Planning",
      description: "Time-based allocation, capacity, compatibility, availability, and absence planning.",
      entityLabel: "Allocation",
      contextLabel: "Vehicle and driver",
      valueLabel: "Capacity",
      primaryAction: "Plan allocation",
      lifecycle: ["Draft", "Allocated", "Confirmed", "Released"],
      rules: [
        "Compatibility checks include fraction, capacity, compartment, skills, and availability.",
        "Planned allocation does not overwrite actual execution assignment.",
        "Service provider-owned resources expose ownership and permitted visibility.",
      ],
    },
  },
})
