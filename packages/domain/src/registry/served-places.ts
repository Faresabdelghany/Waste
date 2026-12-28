// A place that still serves (Issue #79: a status gates a new reference and
// never an existing one). A subscription is made at a property, a container
// is placed at one through its subscription, a stop is added at an address
// and a bulky booking is made at one: each needs the property active. One
// definition, so a property a subscription may not be made at is one a
// container may not be placed at and a stop may not be added at either. The
// refusal is a conflict naming the status the property has and what the
// reference needs: the id is right and the row is there, and what refuses is
// the state it is in.
import { Refused } from "../refusal"
import { takesReference } from "../status-gates"
import { SERVED_PROPERTY_STATUSES, type PropertyStatus } from "./vocabulary"

/** What names the place, and how its sentence begins: a placement reaches it through its subscription, the others name it themselves. */
export type PlaceReference = "subscription" | "placement" | "stop" | "booking"
const PLACE_OF: Readonly<Record<PlaceReference, string>> = { subscription: "The", placement: "The subscription's", stop: "The", booking: "The" }

/** The property a reference is made at, by its status (none for a row not there): served, or a conflict naming the status it has and what the reference needs. */
export function refuseUnservedPlace(propertyStatus: PropertyStatus | null | undefined, reference: PlaceReference): void {
  if (propertyStatus != null && !takesReference(propertyStatus, SERVED_PROPERTY_STATUSES)) {
    throw Refused.conflict(`${PLACE_OF[reference]} property is ${propertyStatus}; a ${reference} needs an active property`)
  }
}
