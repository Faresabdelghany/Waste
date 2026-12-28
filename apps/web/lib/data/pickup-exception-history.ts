// A property's Pickup Exceptions (M5 of #293) as its details read them: each
// stop at the property that was missed for a reason at the property, or
// collected and tagged with a contaminant code, newest service date first,
// read from `GET /properties/:id/pickup-exceptions`.
import type { PickupException, PickupExceptionHistory } from "@waste/contracts/pickup-exceptions"

import { type Grants, mayOn } from "@/lib/modules/grants"
import { statusLabel } from "@/lib/records/fields"

/** Whether the role reads a property's history: the properties and the stops, the API's two grants for it. */
export const historyReadable = (grants: Grants | null): boolean =>
  mayOn(grants, "customers.properties", "view") && mayOn(grants, "route-studio.pickups", "view")

export function exceptionSentence(item: Pick<PickupException, "status" | "reason" | "contaminantCodeId">, codeName: (id: string) => string): string {
  const code = item.contaminantCodeId === null ? null : codeName(item.contaminantCodeId)
  if (item.status === "completed") return code === null ? "Collected" : `Collected, tagged ${code}`
  const said = item.reason === null ? statusLabel(item.status) : `${statusLabel(item.status)}: ${statusLabel(item.reason).toLowerCase()}`
  return code === null ? said : `${said}, coded ${code}`
}

export function historySummary(history: PickupExceptionHistory): string {
  const total = history.items.length
  if (total === 0) return "No exceptions in the year before today."
  const counted = total === 1 ? "One exception in the year before today" : `${total} exceptions in the year before today`
  return history.truncated ? `${counted}: the latest ${total} are shown.` : `${counted}.`
}
