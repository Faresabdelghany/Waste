// What a changed recurrence does to the dates a scheme collects on: the dates
// it makes, each new one marked, and the dates it no longer makes among them.
// Both sides come from generateOccurrences (occurrences.ts), so a date here is
// a date the preview shows and generation writes.
// Pure date math: no UI, store or fixture dependencies.

import { generateOccurrences, occurrencePreview, type Occurrence, type OccurrencePreview, type OccurrencePreviewInput } from "./occurrences"

/** A date of the changed recurrence, or one it removed. */
export type ComparedOccurrence = {
  row: Occurrence
  /** Null for a date collected on, or skipped, both before and after. */
  change: "added" | "removed" | null
}

export type OccurrenceChanges = {
  /** Every row of the changed recurrence with the removed dates between them, in date order. */
  rows: ComparedOccurrence[]
  added: number
  removed: number
}

const collects = (row: Occurrence) => row.status !== "skipped"
const datesCollected = (rows: readonly Occurrence[]) => new Set(rows.filter(collects).map((row) => row.date))

/** The last date the two are compared on: `then`'s end, stretched or cut to `now`'s where one of them has none of its own. */
function reachOf(then: OccurrencePreview, now: OccurrencePreview): string {
  const [end, other] = [then.horizon ?? "", now.horizon ?? ""]
  if (then.ongoing && other > end) return other
  if (now.ongoing && other !== "" && other < end) return other
  return end
}

/**
 * The dates `after` plans over its preview, against `before`'s. A date counts
 * by the day it is collected on, so a holiday shifted the other way is one
 * date removed and one added. An open-ended preview ends a year from its own
 * start, which is no change to the scheme: `before` is read as far as `after`
 * reaches, and no further where `after` runs on past its preview.
 */
export function occurrenceChanges(before: OccurrencePreviewInput, after: OccurrencePreviewInput): OccurrenceChanges {
  const now = occurrencePreview(after)
  const then = occurrencePreview(before)
  const previous = generateOccurrences({ ...before, window: { from: before.recurrence.effectiveFrom, to: reachOf(then, now) } })

  const collectedBefore = datesCollected(previous)
  const collectedNow = datesCollected(now.rows)
  const rows = now.rows.map((row): ComparedOccurrence => ({ row, change: collects(row) && !collectedBefore.has(row.date) ? "added" : null }))
  // A date the change turned into a skipped holiday is already a row, which says so.
  const listed = new Set(now.rows.map((row) => row.date))
  const removed = previous.filter((row) => collects(row) && !collectedNow.has(row.date))
  for (const row of removed) if (!listed.has(row.date)) rows.push({ row, change: "removed" })
  rows.sort((a, b) => a.row.date.localeCompare(b.row.date) || a.row.plannedDate.localeCompare(b.row.plannedDate))
  return { rows, added: rows.filter((row) => row.change === "added").length, removed: removed.length }
}
