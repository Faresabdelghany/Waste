// What a property is served with (#753): the containers whose placement stands
// there today, read from the containers module. A container carries the
// property its placement serves today under `SERVES_AT_KEY`
// (lib/api/records/container-places.ts). The Properties list's Containers
// column and a property's details both read from here.
import { typed } from "@/lib/records/fields"

import type { BusinessRecord } from "./business-modules"

/** The typed value a container's record names the property its placement serves today by, as that property's web id; absent while it serves nowhere today. */
export const SERVES_AT_KEY = "servesAtPlaceId"

/** The containers of a module's rows whose placement serves at the property today, in their order. */
export function containersAt(records: readonly BusinessRecord[], propertyId: string): BusinessRecord[] {
  return records.filter((record) => typed(record, SERVES_AT_KEY) === propertyId)
}

/** What a property is served with today, for the Containers column: each waste fraction with how many containers take it, joined; empty where none stands there. */
export function servicesSummary(containers: readonly BusinessRecord[]): string {
  const counts = new Map<string, number>()
  for (const container of containers) {
    const fraction = container.facts["Waste fractions"] ?? container.name
    counts.set(fraction, (counts.get(fraction) ?? 0) + 1)
  }
  return [...counts].map(([fraction, count]) => `${fraction} ×${count}`).join(" · ")
}
