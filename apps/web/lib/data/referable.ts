// The relations a new reference picks from (#746, #748): a module with the
// statuses the API takes a new reference to its rows in. A picker over one
// offers the form's project's rows in those statuses alone (`referableRows`,
// lib/data/place-pickers.ts; the workspace's generic forms the same through
// `allowedStatuses`), the value a form opens with kept. The statuses are the
// domain's own lists, which the API's gates read.
import { SERVED_PROPERTY_STATUSES, SERVING_POINT_STATUSES } from "@waste/domain/registry/vocabulary"
import { STOCKING_WAREHOUSE_STATUSES } from "@waste/domain/resources/vocabulary"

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
