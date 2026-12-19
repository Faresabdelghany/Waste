// What a stop is for, as a person reads it (O3 of #290): an emptying of its
// container, generation's only service, or one of the office's work orders.
// The office books any of them on a stop it adds (`OFFICE_STOP_SERVICES`),
// each work order of a container; the stop's details and the Driver App's
// card say which. A bulky collection (O11 of #290) is routed from its
// booking rather than picked here, and a clearance of fly-tipping (M12 of
// #293) from its ticket.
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
  bulky: "Bulky collection",
  clear: "Clearance",
}

/** What an office stop may be booked as, for the Add stop form: every service but one routed from its booking (a bulky collection, O11 of #290) or booked from its ticket (a clearance, M12 of #293). */
export const OFFICE_STOP_SERVICE_OPTIONS = OFFICE_STOP_SERVICES.filter((service) => ADDED_STOP_PLACES[service] !== "booking" && ADDED_STOP_PLACES[service] !== "ticket").map((service) => ({ value: service, label: PICKUP_SERVICE_LABELS[service] }))

/** "Sofa · 2 × Chair": a bulky collection's items in one line (O11 of #290), what the stop's details and the Driver App's card say it takes away. */
export const itemsSentence = (items: readonly { description: string; quantity: number }[]): string =>
  items.map((item) => (item.quantity === 1 ? item.description : `${item.quantity} × ${item.description}`)).join(" · ")
