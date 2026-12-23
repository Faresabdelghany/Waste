// The relations a new reference picks from (#746, #748, #759): a module with the
// statuses the API takes a new reference to its rows in. A picker over one
// offers the form's project's rows in those statuses alone (`referableRows`,
// lib/data/place-pickers.ts; the workspace's generic forms the same through
// `allowedStatuses`), the value a form opens with kept. The statuses are the
// domain's own lists, which the API's gates read.
import { SERVED_PROPERTY_STATUSES, SERVING_POINT_STATUSES } from "@waste/domain/registry/vocabulary"
import { ACTIVE_DRIVER_STATUSES, ACTIVE_VEHICLE_STATUSES, RECEIVING_STATION_STATUSES, STOCKING_WAREHOUSE_STATUSES } from "@waste/domain/resources/vocabulary"

import { moduleAt } from "@/lib/modules/keys"

import type { BusinessRelationTarget } from "./business-form-types"

/** A warehouse a movement arrives at: an active or a restricted one; a draft or a closed one takes no stock. */
export const STOCKING_WAREHOUSES: BusinessRelationTarget = { ...moduleAt("resources.warehouses"), allowedStatuses: STOCKING_WAREHOUSE_STATUSES }

/** What a warehouse picker says when the project has none that takes stock. */
export const NO_STOCKING_WAREHOUSE = "No active or restricted warehouse in this project: activate one in Assets & Inventory › Warehouses"

/** A property a subscription, a stop or a booking is delivered at: an active one. */
export const SERVED_PROPERTIES: BusinessRelationTarget = { ...moduleAt("customers.properties"), allowedStatuses: SERVED_PROPERTY_STATUSES }

/** What a property picker says when the project has no active property. */
export const NO_SERVED_PROPERTY = "No active property in this project"

/** A shared collection point a subscription, a placement, a stop or a booking is delivered at: an open or a restricted one. */
export const SERVING_POINTS: BusinessRelationTarget = { ...moduleAt("customers.shared"), allowedStatuses: SERVING_POINT_STATUSES }

/** What a point picker says when the project has no open or restricted point. */
export const NO_SERVING_POINT = "No open or restricted shared collection point in this project"

/** A vehicle or a trailer a route is planned with (#759): an active one; the API refuses a retired, an unavailable or one in maintenance. */
export const ROUTE_VEHICLES: BusinessRelationTarget = { ...moduleAt("fleet.vehicles"), allowedStatuses: ACTIVE_VEHICLE_STATUSES }

/** A driver a route is planned with (#759): an active one; the API refuses an inactive or a suspended driver. */
export const ROUTE_DRIVERS: BusinessRelationTarget = { ...moduleAt("fleet.drivers"), allowedStatuses: ACTIVE_DRIVER_STATUSES }

/** An unloading station a route empties at (#759): an active or a seasonal one; a draft is not open yet and a closed one takes no load. The places module holds it beside the depots. */
export const RECEIVING_STATIONS: BusinessRelationTarget = { ...moduleAt("resources.depots"), allowedStatuses: RECEIVING_STATION_STATUSES }

/** What Issue into service's subscription picker says when the project has none whose product takes the container's type and collects the fraction picked (#754, #792). */
export const NO_FITTING_SUBSCRIPTION = "No subscription in this project whose product takes this container's type and collects this fraction"
