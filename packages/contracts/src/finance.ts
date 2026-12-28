// The weight review's closed lists at the API boundary (Issue #112): the tuples
// of @waste/domain/finance/vocabulary turned into the `z.enum` the routes
// validate against, so an unknown token never reaches a `CHECK` that would
// refuse it as a 500 naming nothing.
//
// An Unload's review status travels beside every `Unload` as
// `WeightReviewState` — the reading, the latest review's id and the
// correction it wrote, `captured` with two nulls where nobody has looked —
// defined here rather than in weight-control.ts, which imports the unload's
// weights rule from unloads.ts and could not be imported back by it.
import { WEIGHT_REVIEW_DECISIONS, WEIGHT_REVIEW_STATUSES } from "@waste/domain/finance/vocabulary"
import * as z from "zod"

import { Id } from "./ids"

/** What a review says of an Unload's weight. */
export const WeightReviewDecision = z.enum(WEIGHT_REVIEW_DECISIONS)
export type WeightReviewDecision = z.infer<typeof WeightReviewDecision>

/** An Unload's review status: the latest decision, or `captured`. */
export const WeightReviewStatus = z.enum(WEIGHT_REVIEW_STATUSES)
export type WeightReviewStatus = z.infer<typeof WeightReviewStatus>

/** The reading an Unload carries: its review status, the latest review's id, and the new Unload a correction wrote — `captured` with two nulls where no review exists, and never null itself. */
export const WeightReviewState = z.object({
  status: WeightReviewStatus,
  /** The latest review, in recording order; null where there is none. */
  latestReviewId: Id.nullable(),
  /** The Unload row a correction wrote, where the latest decision is `corrected`. */
  correctionUnloadId: Id.nullable(),
})
export type WeightReviewState = z.infer<typeof WeightReviewState>
