// What the stop a ticket is about recorded (Issue #293, M6), read for the
// office's ticket through the domain's one rule
// (`@waste/domain/resolution/evidence`). The stop is the ticket's
// `links.pickupId`, held to the ticket's project when it was linked. Its
// proofs are read here under the ticket's grant and told narrowed
// (`EvidenceProof`: no device, account, session, driver's note or weight,
// which the stop's own read keeps under the stops' grant); a photo's or a
// signature's bytes are signed for through `GET /pickups/{id}/proof-objects`
// alone, never a second door to Storage.
import type { StopEvidence } from "@waste/contracts/tickets"
import type { Tx } from "@waste/db/client"
import { pickup } from "@waste/db/schema/execution"
import type { ProofKind } from "@waste/domain/execution/vocabulary"
import { answeredByRecord, stopEvidenceOf, type Coordinates } from "@waste/domain/resolution/evidence"
import { and, eq } from "drizzle-orm"

import type { TicketRow } from "@waste/db/shapes/tickets"
import { pickupColumns } from "@waste/db/shapes/pickups"
import { proofOf, proofsOfPickup } from "@waste/db/shapes/proofs"

export async function stopEvidenceFor(tx: Tx, companyId: string, row: TicketRow): Promise<StopEvidence | null> {
  if (row.pickupId === null) return null
  const [stop] = await tx
    .select(pickupColumns)
    .from(pickup)
    .where(and(eq(pickup.companyId, companyId), eq(pickup.projectId, row.projectId), eq(pickup.id, row.pickupId)))
    .limit(1)
  if (stop === undefined) return null
  const proofs = (await proofsOfPickup(tx, companyId, stop.id)).map(proofOf)
  const evidence = stopEvidenceOf(
    { status: stop.status, reason: stop.reason, service: stop.service, arrivedAt: stop.arrivedAt?.toISOString() ?? null, outcomeAt: stop.outcomeAt?.toISOString() ?? null },
    proofs.map((proof) => ({ id: proof.id, kind: proof.kind as ProofKind, occurredAt: proof.occurredAt, location: (proof.location?.coordinates as Coordinates | undefined) ?? null, objectKey: proof.objectKey })),
  )
  return {
    pickupId: stop.id,
    routeId: stop.routeId,
    outcome: evidence.outcome,
    reason: evidence.reason,
    service: evidence.service,
    corrected: evidence.corrected,
    at: evidence.at,
    location: evidence.location === null ? null : { type: "Point", coordinates: [evidence.location[0], evidence.location[1]] },
    proofs: proofs.map(({ id, kind, source, occurredAt, reason, outcome, objectKey }) => ({ id, kind, source, occurredAt, reason, outcome, objectKey })),
    answeredByRecord: answeredByRecord(row.kind, evidence),
  }
}
