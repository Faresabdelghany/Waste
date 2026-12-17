// Resources' status lifecycles (#726, `../lifecycle`): which status a vehicle,
// a driver, a warehouse, a depot, an unloading station or a drop-off point may
// be moved to from the one it has.
//
// A vehicle's and a driver's statuses carry no order: a vehicle unavailable
// comes back into service, goes to the workshop or is retired, and a retired
// one may be put back into service, since retiring is how a vehicle leaves
// the fleet without being deleted and a mistake is undone by a status change.
// The API holds the rules over other rows: a vehicle retired, or a driver
// taken out of service, under a live allocation is its 409.
//
// A place starts as a draft — the office's alone, not yet in use — and goes
// from there to any other status, closed included; past its draft it moves
// among the rest, closed reopened as well, and never back to draft.
import { anyToAny, fromDraft, type Lifecycle } from "../lifecycle"
import { DEPOT_STATUSES, DRIVER_STATUSES, DROP_OFF_POINT_STATUSES, UNLOADING_STATION_STATUSES, VEHICLE_STATUSES, WAREHOUSE_STATUSES, type DepotStatus, type DriverStatus, type DropOffPointStatus, type VehicleStatus, type WarehouseStatus } from "./vocabulary"

export const VEHICLE_LIFECYCLE: Lifecycle<VehicleStatus> = anyToAny(VEHICLE_STATUSES)

export const DRIVER_LIFECYCLE: Lifecycle<DriverStatus> = anyToAny(DRIVER_STATUSES)

export const WAREHOUSE_LIFECYCLE: Lifecycle<WarehouseStatus> = fromDraft(WAREHOUSE_STATUSES)

export const DEPOT_LIFECYCLE: Lifecycle<DepotStatus> = fromDraft(DEPOT_STATUSES)

/** A depot's four, read the same way. */
export const UNLOADING_STATION_LIFECYCLE: Lifecycle<DepotStatus> = fromDraft(UNLOADING_STATION_STATUSES)

export const DROP_OFF_POINT_LIFECYCLE: Lifecycle<DropOffPointStatus> = fromDraft(DROP_OFF_POINT_STATUSES)
