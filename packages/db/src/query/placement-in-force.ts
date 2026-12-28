// The placement in force on a day: where a container stands, what it takes and
// how often it is emptied are the placement's own, so the placement valid that
// day answers all three.
//
// Every reader asks it through here: generation's stop matching (apps/worker's
// planning/stop-matching.ts) by `inForceOn`, and a container's place for every
// office stop by `placementInForce` (Add stop, a ticket type's plan in a
// route).
import { and, eq, type SQL, type SQLWrapper } from "drizzle-orm"

import type { Tx } from "../client"
import { containerServicePlacement } from "../schema/containers"
import { validOn } from "./valid-on"

/** A project of a company: every read here is fenced to one. */
export type PlacementScope = { companyId: string; projectId: string }

/** The placement in force on `day`, as a condition over the placement for a `where` or a join. `day` is a day or an expression yielding one per row (`d.day`, a route's service date). */
export const inForceOn = (day: string | SQLWrapper): SQL => validOn(containerServicePlacement, day)

/** Where and what a container's stop collects on a day. */
export type PlacementStop = { propertyId: string; wasteFractionId: string }

/** The place and the fraction of a container's stop on a service date, as the placement in force holds them; undefined for a container placed nowhere that day. */
export async function placementInForce(tx: Tx, scope: PlacementScope, containerId: string, serviceDate: string): Promise<PlacementStop | undefined> {
  const [place] = await tx
    .select({
      propertyId: containerServicePlacement.propertyId,
      wasteFractionId: containerServicePlacement.wasteFractionId,
    })
    .from(containerServicePlacement)
    .where(
      and(
        eq(containerServicePlacement.companyId, scope.companyId),
        eq(containerServicePlacement.projectId, scope.projectId),
        eq(containerServicePlacement.containerId, containerId),
        inForceOn(serviceDate),
      ),
    )
    .limit(1)
  return place
}
