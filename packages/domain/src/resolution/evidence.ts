// A ticket answered with evidence (Issue #293, M6): what the stop a ticket
// is about recorded — its outcome, when, where the device stood for it, and
// the proofs taken there — read as one thing for the office's ticket.
//
// The outcome's place is its latest outcome proof's (a completion, a skip, a
// failure, or the office's correction, which stands nowhere); an outcome
// recorded without a place lends the arrival's. An outcome that stands on
// the office's correction is the office's word and never the driver's, and
// answers no case by itself. A missed-collection report against an emptying
// the driver recorded `not-presented` is answered by the record itself
// (`answeredByRecord`): the bin was not out, and the case need not open.
import { pickupMissed, type PickupReason, type PickupService, type PickupStatus, type ProofKind } from "../execution/vocabulary"
import type { TicketKind } from "./vocabulary"

/** A coordinate pair, longitude first, as the wire's points are. */
export type Coordinates = readonly [number, number]

export type EvidenceStop = { status: PickupStatus; reason: PickupReason | null; service: PickupService; arrivedAt: string | null; outcomeAt: string | null }

/** One proof recorded at the stop, in recording order: the stop's own, since a route's proofs name no stop. */
export type EvidenceProof = { id: string; kind: ProofKind; occurredAt: string; location: Coordinates | null; objectKey: string | null }

/** What the stop's record says: the outcome, whether the office's correction set it, when, where, and the proofs. */
export type StopEvidence = {
  outcome: PickupStatus
  reason: PickupReason | null
  service: PickupService
  corrected: boolean
  at: string | null
  location: Coordinates | null
  proofs: EvidenceProof[]
}

/** The proofs that record an outcome; the office's correction is one, and stands where it was recorded, nowhere. */
const OUTCOME_KINDS: ReadonlySet<ProofKind> = new Set(["completion", "skip", "failure", "correction"])

/** The stop's evidence from its row and its proofs in recording order. */
export function stopEvidenceOf(stop: EvidenceStop, proofs: readonly EvidenceProof[]): StopEvidence {
  const outcome = [...proofs].reverse().find((proof) => OUTCOME_KINDS.has(proof.kind))
  const arrival = proofs.find((proof) => proof.kind === "arrival")
  const corrected = outcome?.kind === "correction"
  const location = outcome === undefined ? (arrival?.location ?? null) : corrected ? outcome.location : (outcome.location ?? arrival?.location ?? null)
  return { outcome: stop.status, reason: stop.reason, service: stop.service, corrected, at: stop.outcomeAt ?? stop.arrivedAt, location, proofs: [...proofs] }
}

/** Whether a case of `kind` is answered by the stop's record alone: a missed collection where the driver recorded the bin was not presented. */
export const answeredByRecord = (kind: TicketKind, evidence: StopEvidence): boolean =>
  kind === "missed-collection" &&
  evidence.service === "empty" &&
  !evidence.corrected &&
  pickupMissed(evidence.outcome) &&
  evidence.reason === "not-presented"
