// What a property or a shared collection point is served with (#753): the
// subscriptions delivered there, read from the agreements module, and the
// containers whose placement serves there today, read from the containers
// module. A subscription names its place by the place's web id
// (`propertyId`, `sharedPointId`); a container carries the place its
// placement serves today under `SERVES_AT_KEY` (lib/api/records/
// container-places.ts). The Properties list's Services column and a place's
// details both read from here.
import { typed } from "@/lib/records/fields"

import { isSubscriptionRecord } from "./agreements"
import type { BusinessRecord } from "./business-modules"

/** The typed value a container's record names the place its placement serves today by, as that place's web id; absent while it serves nowhere today. */
export const SERVES_AT_KEY = "servesAtPlaceId"

/** The place a subscription is delivered at, as the web id its record names: a property's or a shared collection point's. */
export const subscriptionPlaceOf = (record: BusinessRecord): string | undefined => typed(record, "propertyId") ?? typed(record, "sharedPointId")

/** The subscriptions of a module's rows delivered at the place, in their order. */
export function subscriptionsAt(records: readonly BusinessRecord[], placeId: string): BusinessRecord[] {
  return records.filter((record) => isSubscriptionRecord(record) && subscriptionPlaceOf(record) === placeId)
}

/** The containers of a module's rows whose placement serves at the place today, in their order. */
export function containersAt(records: readonly BusinessRecord[], placeId: string): BusinessRecord[] {
  return records.filter((record) => typed(record, SERVES_AT_KEY) === placeId)
}

/** Whether a subscription is in force on the project's day, as its record's status reads its period. */
export const inForce = (subscription: BusinessRecord): boolean => subscription.status === "Active"

/** One subscription as the Services column reads it: its product and its quantity. */
export function serviceLine(subscription: BusinessRecord): string {
  return `${subscription.facts.Product ?? subscription.name} ×${subscription.facts.Quantity ?? "1"}`
}

/** What a place is served with today, for the Services column: each subscription in force, joined; empty where none is. */
export function servicesSummary(subscriptions: readonly BusinessRecord[]): string {
  return subscriptions.filter(inForce).map(serviceLine).join(" · ")
}
