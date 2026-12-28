// The closed lists of a weight review (Issue #112): what a review says of an
// Unload's weight, and the status an Unload is read as. The database reads the
// decisions into its `CHECK` (`oneOf` in packages/db/src/schema/checks.ts) and
// the contracts read the same list into a `z.enum`, so the check at the API
// boundary and the check in the column cannot drift.
//
// `WEIGHT_REVIEW_STATUSES` is a reading and never a column, spelled here as
// Planning's `OCCURRENCE_STATUSES` is: the latest review's decision, or
// `captured` when there is none.
//
// A value is a kebab-case token: it goes into a migration as a SQL literal
// and onto the wire as an enum member, and those are the same string. A list
// is a `readonly` tuple with a type read off it; `FINANCE_VOCABULARIES` names
// them all for the test that walks them.

/** What a review row says of an Unload's weight. */
export const WEIGHT_REVIEW_DECISIONS = ["approved", "rejected", "corrected"] as const
/** An Unload's review status: the latest decision, or `captured` when none; a reading, never a column. */
export const WEIGHT_REVIEW_STATUSES = ["captured", "approved", "rejected", "corrected"] as const

export type WeightReviewDecision = (typeof WEIGHT_REVIEW_DECISIONS)[number]
export type WeightReviewStatus = (typeof WEIGHT_REVIEW_STATUSES)[number]

/** Every list of this module by its name, for a test that walks them and for a reader looking for the whole vocabulary at once. */
export const FINANCE_VOCABULARIES = {
  WEIGHT_REVIEW_DECISIONS,
  WEIGHT_REVIEW_STATUSES,
} as const satisfies Record<string, readonly [string, ...string[]]>
