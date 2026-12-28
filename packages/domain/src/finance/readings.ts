// What is read off a weight review and never stored (Issue #112 §2, ADR-0005:
// a status is stored only where the columns do not say it): an Unload's review
// status is its latest review's decision, or `captured` when nobody has
// looked. A pure fold the API runs on every read, so the wire never carries a
// status a form could set.
import type { WeightReviewDecision, WeightReviewStatus } from "./vocabulary"

export const weightReviewStatus = (latestDecision: WeightReviewDecision | null): WeightReviewStatus => latestDecision ?? "captured"
