// The office's hand on a route's stops: a stop it adds (#111, O3 and O3b of
// #290) and the outcome it corrects. What each service's stop names is the
// pickup table's shapes, held at the boundary first so a body that breaks one
// is a 400 at its field rather than a failed write: a work order is of a
// container where it stands (`pickup_service_container_shape`), a delivery of
// one brought to the property it names, with the fraction it will take there,
// what a service books beside its container is its own and nothing else books
// it (`BOOKED_WITH`), and an emptying of no container is at one address with
// the fraction collected there. A clearance (M12 of #293) is a fly-tipping
// ticket's: it stands at the ticket's point (`pickup_location_shape`), names
// the ticket and the fraction it collects, and nothing else. A correction's
// reason goes with a skip or a failure and a contaminant code with the wrong
// waste (`pickup_reason_shape`, `pickup_contaminant_code_shape`).
import { BOOKED_WITH, type BookedField } from "./work-orders"
import { PICKUP_SERVICES, pickupMissed, type PickupService } from "./vocabulary"

/** What a stop of each service takes its place and fraction from: its ticket, the address it names beside its container, its container, or its container or one address. */
export const ADDED_STOP_PLACES = {
  empty: "container-or-address",
  deliver: "address",
  remove: "container",
  swap: "container",
  repair: "container",
  wash: "container",
  clear: "ticket",
} as const satisfies Record<PickupService, "ticket" | "address" | "container" | "container-or-address">

/** The services whose stop may stand without a container: an emptying at an address, a clearance. */
export const CONTAINERLESS_SERVICES = PICKUP_SERVICES.filter((service) => ADDED_STOP_PLACES[service] !== "address" && ADDED_STOP_PLACES[service] !== "container")

/** The services whose stop stands at a point rather than an address (M12 of #293): a clearance, at its ticket's point. */
export const POINT_SERVICES = PICKUP_SERVICES.filter((service) => ADDED_STOP_PLACES[service] === "ticket")

/** What a stop the office adds that names neither a container nor an address is told. */
export const A_CONTAINER_OR_AN_ADDRESS = "Name a container, or a property with the waste fraction collected there"
/** What a container's stop naming a place or a fraction beside it is told: the placement gives both. */
export const THE_CONTAINER_ALONE = "A container's stop takes its place and fraction from the container's placement on the route's service date; name the container alone"
/** What an address-only stop without its fraction is told. */
export const AN_ADDRESS_WITH_ITS_FRACTION = "An address-only stop names the waste fraction collected there"
/** What a work order at an address alone is told. */
export const A_WORK_ORDER_OF_A_CONTAINER = "A work order is of a container: name the container"
/** What a delivery without its place is told. */
export const A_DELIVERY_AT_A_PROPERTY = "A delivery names the property the container goes to"
/** What a delivery without its fraction is told. */
export const A_DELIVERY_WITH_ITS_FRACTION = "A delivery names the waste fraction the container takes there"
/** What a clearance without its ticket is told (M12 of #293). */
export const A_FLY_TIPPING_TICKET = "A clearance names the fly-tipping ticket it clears"
/** What a clearance naming a container, a place or a ledger booking is told: the ticket's point is where it stands. */
export const THE_TICKET_ALONE = "A clearance stands at its ticket's point; name the ticket and the waste fraction collected, nothing else"
/** What a clearance without the fraction it collects is told. */
export const A_CLEARANCE_WITH_ITS_FRACTION = "A clearance names the waste fraction it collects"

/** What a swap of a container for itself is told. */
export const A_SWAP_FOR_ANOTHER = "A swap's replacement is another container"

/** What a booking a removal or a swap needs is told when it is missing (O3b of #290, `BOOKED_WITH`); a delivery's service frequency may be left out, for a container not emptied on a schedule. */
export const BOOKS: Readonly<Record<Exclude<BookedField, "serviceFrequencyId">, string>> = {
  warehouseId: "A removal or a swap names the warehouse the container goes back to",
  replacementContainerId: "A swap names the container that replaces it",
}
/** What a booking the service does not take is told. */
export const BOOKED_BY_NO_OTHER: Readonly<Record<BookedField, string>> = {
  serviceFrequencyId: "Only a delivery names a service frequency",
  warehouseId: "Only a removal or a swap names a warehouse",
  replacementContainerId: "Only a swap names a replacement",
}

export type AddedStopField = "containerId" | "propertyId" | "wasteFractionId" | "ticketId" | BookedField

/** A stop as the office's body names it; a null counts as not given, as a form sends one for the field it leaves empty. */
export type AddedStop = { service?: string } & Partial<Record<AddedStopField, string | null>>

export type AddedStopIssue = { path: AddedStopField; message: string }

const PLACE_FIELDS = ["propertyId", "wasteFractionId"] as const
const BOOKED_FIELDS = ["serviceFrequencyId", "replacementContainerId", "warehouseId"] as const

/** Every way the stop breaks its service's shape, each at its field, in the order a reader fixes them; none for a stop that will do. */
export function addedStopIssues(stop: AddedStop): AddedStopIssue[] {
  const issues: AddedStopIssue[] = []
  const given = (field: AddedStopField): boolean => stop[field] != null
  const service = (stop.service ?? "empty") as PickupService
  const placedBy = ADDED_STOP_PLACES[service]
  if (placedBy === "ticket") {
    if (!given("ticketId")) issues.push({ path: "ticketId", message: A_FLY_TIPPING_TICKET })
    for (const path of ["containerId", "propertyId", ...BOOKED_FIELDS] as const) {
      if (given(path)) issues.push({ path, message: THE_TICKET_ALONE })
    }
    if (!given("wasteFractionId")) issues.push({ path: "wasteFractionId", message: A_CLEARANCE_WITH_ITS_FRACTION })
    return issues
  }
  if (placedBy !== "container-or-address" && !given("containerId")) {
    issues.push({ path: "containerId", message: A_WORK_ORDER_OF_A_CONTAINER })
    return issues
  }
  const booked: readonly BookedField[] = BOOKED_WITH[service] ?? []
  for (const field of BOOKED_FIELDS) {
    if (field !== "serviceFrequencyId" && booked.includes(field) && !given(field)) issues.push({ path: field, message: BOOKS[field] })
    if (!booked.includes(field) && given(field)) issues.push({ path: field, message: BOOKED_BY_NO_OTHER[field] })
  }
  if (booked.includes("replacementContainerId") && given("replacementContainerId") && stop.replacementContainerId === stop.containerId) {
    issues.push({ path: "replacementContainerId", message: A_SWAP_FOR_ANOTHER })
  }
  if (placedBy === "address") {
    if (!given("propertyId")) issues.push({ path: "propertyId", message: A_DELIVERY_AT_A_PROPERTY })
    if (!given("wasteFractionId")) issues.push({ path: "wasteFractionId", message: A_DELIVERY_WITH_ITS_FRACTION })
    return issues
  }
  if (given("containerId")) {
    for (const path of PLACE_FIELDS) {
      if (given(path)) issues.push({ path, message: THE_CONTAINER_ALONE })
    }
    return issues
  }
  if (!given("propertyId")) issues.push({ path: "containerId", message: A_CONTAINER_OR_AN_ADDRESS })
  else if (!given("wasteFractionId")) issues.push({ path: "wasteFractionId", message: AN_ADDRESS_WITH_ITS_FRACTION })
  return issues
}

/** What a correction giving a reason with a completion, or none with a skip or a failure, is told. */
export const REASON_WITH_A_MISS = "Give a reason with skipped or failed, and none with completed"

/** A reason goes with a skip or a failure and not with a completion. */
export const reasonWithOutcome = (value: { outcome: string; reason?: string | null }): boolean => pickupMissed(value.outcome) === (value.reason != null)

/** What a code given with an outcome it does not tag is told (M5 of #293). */
export const CODE_WITH_CONTAMINATION = "A contaminant code goes with contamination, or with a collection made all the same"

/** A code tags the wrong waste: a stop missed for contamination, or one collected all the same. */
export const codeWithOutcome = (value: { outcome: string; reason?: string | null; contaminantCodeId?: string | null }): boolean =>
  value.contaminantCodeId == null || value.reason === "contamination" || value.outcome === "completed"
