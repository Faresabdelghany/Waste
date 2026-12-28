// A place that still serves (Issue #79: a status gates a new reference and
// never an existing one). A container is placed at a property and a stop is
// added at one: each needs the property active. One definition, so a property
// a container may not be placed at is one a stop may not be added at either.
// The refusal is a conflict naming the status the property has and what the
// reference needs: the id is right and the row is there, and what refuses is
// the state it is in.
import { Refused } from "../refusal"
import { takesReference } from "../status-gates"
import { SERVED_PROPERTY_STATUSES, type PropertyStatus } from "./vocabulary"

/** What names the place. */
export type PlaceReference = "placement" | "stop"

/** The property a reference is made at, by its status (none for a row not there): served, or a conflict naming the status it has and what the reference needs. */
export function refuseUnservedPlace(propertyStatus: PropertyStatus | null | undefined, reference: PlaceReference): void {
  if (propertyStatus != null && !takesReference(propertyStatus, SERVED_PROPERTY_STATUSES)) {
    throw Refused.conflict(`The property is ${propertyStatus}; a ${reference} needs an active property`)
  }
}
