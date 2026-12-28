// Pickup Exceptions (Issue #293, M5): a Pickup whose outcome was caused at the
// property — failed or skipped for one of `PICKUP_EXCEPTION_REASONS`, or
// completed but tagged with a contaminant code. The office reads them as the
// history of a place, whoever put the stop on its route.
import { PICKUP_EXCEPTION_REASONS, pickupMissed, type PickupReason, type PickupStatus } from "./vocabulary"

/** The most exceptions one place's history answers; a place past it is told it was cut short. */
export const PICKUP_EXCEPTION_HISTORY_MAX = 500

/** The most fractions a contaminant code applies to: every fraction a company would keep. */
export const CONTAMINANT_CODE_FRACTIONS_MAX = 200

/** What a tag naming a retired contaminant code is told (`ACTIVE_CONTAMINANT_CODE_STATUSES`): a stop tagged before the code was retired keeps its tag. */
export const retiredCode = (code: string): string => `The contaminant code ${code} is retired; a tag names an active one`

const isPickupExceptionReason = (reason: PickupReason | null): boolean => reason !== null && (PICKUP_EXCEPTION_REASONS as readonly string[]).includes(reason)

/** Whether a stop is a Pickup Exception: missed for a reason caused at the property, or collected with a contaminant code. */
export function isPickupException(stop: { status: PickupStatus; reason: PickupReason | null; contaminantCodeId: string | null }): boolean {
  if (pickupMissed(stop.status)) return isPickupExceptionReason(stop.reason)
  return stop.status === "completed" && stop.contaminantCodeId !== null
}
