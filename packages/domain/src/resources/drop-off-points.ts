// When a Drop-off Point is open (Issue #293, M3): its weekly hours and the
// exceptions the office dates, held to one rule for the office's form and the
// API alike.
//
// Times are `HH:MM` on the project's clock, a window opening before it closes
// on the same day: a recycling centre has no overnight hours. Several windows
// a day are allowed (a lunch break), never overlapping. An exception gives its
// own window, or neither time for closed all day.
import type { ServiceDay } from "../days"

/** The most dated exceptions a point's set may name: a year of them, one a day. */
export const OPENING_EXCEPTIONS_MAX = 366

export type OpeningWindow = { opensAt: string; closesAt: string }

export type WeeklyWindow = OpeningWindow & { weekday: ServiceDay }

/** A dated exception: its window, or both times null for closed all day. */
export type OpeningException = { date: string; opensAt: string | null; closesAt: string | null; note: string | null }

const byOpening = (a: OpeningWindow, b: OpeningWindow) => a.opensAt.localeCompare(b.opensAt)

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

const capitalised = (day: string) => `${day.charAt(0).toUpperCase()}${day.slice(1)}`

/** What is wrong with a window, in a sentence's tail; null when nothing is. */
function windowIssue({ opensAt, closesAt }: OpeningWindow): string | null {
  if (!CLOCK.test(opensAt) || !CLOCK.test(closesAt)) return `a time is HH:MM on the clock (${opensAt}–${closesAt})`
  if (opensAt >= closesAt) return `a window must open before it closes (${opensAt}–${closesAt})`
  return null
}

/** What is wrong with a point's weekly hours, one sentence each; empty when nothing is. */
export function hoursIssues(hours: readonly WeeklyWindow[]): string[] {
  const issues: string[] = []
  for (const window of hours) {
    const issue = windowIssue(window)
    if (issue !== null) issues.push(`${capitalised(window.weekday)}: ${issue}`)
  }
  if (issues.length > 0) return issues
  const byWeekday = new Map<ServiceDay, WeeklyWindow[]>()
  for (const window of hours) {
    const found = byWeekday.get(window.weekday)
    if (found === undefined) byWeekday.set(window.weekday, [window])
    else found.push(window)
  }
  for (const [weekday, windows] of byWeekday) {
    const sorted = [...windows].sort(byOpening)
    for (let index = 1; index < sorted.length; index++) {
      const before = sorted[index - 1]!
      const after = sorted[index]!
      if (after.opensAt < before.closesAt) issues.push(`${capitalised(weekday)}: ${before.opensAt}–${before.closesAt} and ${after.opensAt}–${after.closesAt} overlap`)
    }
  }
  return issues
}

/** What is wrong with a point's exceptions, one sentence each; empty when nothing is. */
export function exceptionIssues(exceptions: readonly OpeningException[]): string[] {
  const issues: string[] = []
  const seen = new Set<string>()
  for (const exception of exceptions) {
    if ((exception.opensAt === null) !== (exception.closesAt === null)) issues.push(`${exception.date}: give both times, or neither for closed all day`)
    else if (exception.opensAt !== null && exception.closesAt !== null) {
      const issue = windowIssue({ opensAt: exception.opensAt, closesAt: exception.closesAt })
      if (issue !== null) issues.push(`${exception.date}: ${issue}`)
    }
    if (seen.has(exception.date)) issues.push(`${exception.date}: one exception a date`)
    seen.add(exception.date)
  }
  return issues
}
