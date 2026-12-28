// What a stop is for, as a person reads it (O3 of #290): an emptying of its
// container, generation's only service, or one of the office's work orders.
// The office books any of them on a stop it adds (`OFFICE_STOP_SERVICES`),
// each work order of a container; the stop's details and the Driver App's
// card say which. A clearance of fly-tipping (M12 of #293) is booked from its
// ticket rather than picked here.
import type { PickupService } from "@waste/contracts/execution"
import { ADDED_STOP_PLACES } from "@waste/domain/execution/office-stops"
import { OFFICE_STOP_SERVICES } from "@waste/domain/execution/vocabulary"

export const PICKUP_SERVICE_LABELS: Readonly<Record<PickupService, string>> = {
  empty: "Emptying",
  deliver: "Delivery",
  remove: "Removal",
  swap: "Swap",
  repair: "Repair",
  wash: "Wash",
  clear: "Clearance",
}

/** What an office stop may be booked as, for the Add stop form: every service but one booked from its ticket (a clearance, M12 of #293). */
export const OFFICE_STOP_SERVICE_OPTIONS = OFFICE_STOP_SERVICES.filter((service) => ADDED_STOP_PLACES[service] !== "ticket").map((service) => ({ value: service, label: PICKUP_SERVICE_LABELS[service] }))
