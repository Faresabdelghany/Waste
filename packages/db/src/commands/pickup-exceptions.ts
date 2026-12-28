// The statements the API's history of a place's Pickup Exceptions reads
// (apps/api/src/routes/pickup-exceptions.ts): which stops are exceptions as
// their rows say so, and the proof that recorded each stop's outcome. What an
// exception is stays the domain's (@waste/domain/execution/pickup-exceptions).
import { CODED_PROOF_KINDS, MISSED_PICKUP_STATUSES, PICKUP_EXCEPTION_REASONS } from "@waste/domain/execution/vocabulary"
import { and, asc, desc, eq, inArray, isNotNull, or, type SQL } from "drizzle-orm"

import type { Tx } from "../client"
import { pickup, proofOfService } from "../schema/execution"

/** The stops that are exceptions as a row says so: missed for a reason caused at the property, or collected but tagged — the domain's `isPickupException` in SQL. */
export const pickupExceptionRows = (): SQL | undefined =>
  or(
    and(inArray(pickup.status, [...MISSED_PICKUP_STATUSES]), inArray(pickup.reason, [...PICKUP_EXCEPTION_REASONS])),
    and(eq(pickup.status, "completed"), isNotNull(pickup.contaminantCodeId)),
  )

/** The latest proof recording each stop's outcome — the driver's completion, skip or failure, or the office's correction — by stop. */
export async function latestOutcomeProofs(tx: Tx, companyId: string, pickupIds: readonly string[]): Promise<Map<string, string>> {
  if (pickupIds.length === 0) return new Map()
  const rows = await tx
    .selectDistinctOn([proofOfService.pickupId], { pickupId: proofOfService.pickupId, id: proofOfService.id })
    .from(proofOfService)
    .where(and(eq(proofOfService.companyId, companyId), inArray(proofOfService.pickupId, [...pickupIds]), inArray(proofOfService.kind, [...CODED_PROOF_KINDS])))
    // The server's clock, then the id: a driver's proof is minted on the device's clock, which may run ahead of the office's correction recorded after it.
    .orderBy(asc(proofOfService.pickupId), desc(proofOfService.recordedAt), desc(proofOfService.id))
  return new Map(rows.flatMap((row) => (row.pickupId === null ? [] : [[row.pickupId, row.id] as const])))
}
