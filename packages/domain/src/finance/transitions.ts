// The weight review's state machine (Issue #112 §2), a pure function over the
// vocabulary's tokens with its sentence: what an Unload's review status does
// under a decision. The API reads a row under its lock, asks here, and either
// appends the review row or answers the sentence as its 409; the shape is
// `Transition` (../machine), as Execution's (execution/transitions.ts) is, so
// a reader of one machine reads the other.
//
// `captured | approved | rejected → approved | rejected | corrected` by the
// decision named, the same decision again `stay`, and anything on `corrected`
// a refusal, "This unload was corrected by unload <id>; review that one" — the
// correction is a new Unload row, and it is that row a person reviews from
// here on.
import type { Transition } from "../machine"
import type { WeightReviewDecision, WeightReviewStatus } from "./vocabulary"

/** A decision asked of an unload that was corrected: the new row is the one to review. */
export const correctedUnload = (correctionUnloadId: string): string => `This unload was corrected by unload ${correctionUnloadId}; review that one`

/**
 * The review machine: a captured, approved or rejected unload takes the
 * decision named — the same decision again being nothing to do — and a
 * corrected one takes none, naming the row that replaced it. The correction's
 * id is what the sentence names, so the caller hands it in where the status
 * is `corrected`; it is unread otherwise.
 */
export function weightReviewTransition(status: WeightReviewStatus, decision: WeightReviewDecision, correctionUnloadId: string | null): Transition<WeightReviewDecision> {
  if (status === "corrected") return { kind: "refuse", sentence: correctedUnload(correctionUnloadId ?? "unknown") }
  if (status === decision) return { kind: "stay" }
  return { kind: "move", to: decision }
}
