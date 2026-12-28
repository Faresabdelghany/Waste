// The switched modules a row of each id prefix is read in (#720): what a
// reference the resolver cannot name yet waits on. A mapping that names a row
// of a module still being read says "…" for it, and one the role does not
// read, or that is read and holds no such row, says "—" — never the row's id
// chip, which is no name for a person. The table is data rather than a walk of
// `SERVER_MODULES`, since every adapter is a module this file's readers are
// imported by; `reference-kinds.test.ts` holds it to the adapters' prefixes.
import type { SwitchedModuleKey } from "./modules"

export const MODULES_OF_PREFIX: Readonly<Record<string, readonly SwitchedModuleKey[]>> = {
  company: ["configure.organization"],
  project: ["configure.organization"],
  "service-provider": ["service-providers.service-providers"],
  role: ["configure.access", "service-providers.service-provider-workspace"],
  user: ["configure.access", "service-providers.service-provider-workspace"],
  team: ["configure.templates"],
  "ticket-type": ["configure.templates"],
  area: ["configure.areas"],
  "holiday-list": ["configure.calendars"],
  fraction: ["configure.master"],
  "container-type": ["configure.master"],
  frequency: ["configure.master"],
  "vehicle-type": ["configure.master"],
  "contaminant-code": ["configure.master"],
  "decommission-reason": ["configure.master"],
  depot: ["resources.depots"],
  station: ["resources.depots"],
  warehouse: ["resources.warehouses"],
  "drop-off": ["resources.drop-off-points"],
  vehicle: ["fleet.vehicles"],
  driver: ["fleet.drivers"],
  property: ["customers.properties"],
  asset: ["resources.containers"],
  "field-inspection": ["operate.inspections"],
  movement: ["resources.inventory"],
  allocation: ["fleet.vehicle-planning"],
  "service-area": ["service-providers.service-areas"],
  assignment: ["service-providers.service-areas"],
  scheme: ["route-studio.schemes"],
  route: ["route-studio.routes"],
  "provider-activity": ["service-providers.activities"],
  pickup: ["route-studio.pickups"],
  ticket: ["operate.tickets"],
  alert: ["operate.exceptions"],
  unload: ["route-studio.weights"],
  "weighbridge-ticket": ["route-studio.weighbridge"],
  "scale-ticket": ["operate.scale-house"],
  "vehicle-tare": ["operate.scale-house"],
}
