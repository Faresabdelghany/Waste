import { isIsoDate } from "@waste/domain/days"

import type { TimelineFacts } from "@/lib/modules/spec"
import { typed } from "@/lib/records/fields"

import type { BusinessRecord } from "./business-modules"

/** A record's place within one day, in minutes from midnight, as the Timeline layout draws it; `endMinutes` is null for a moment, a start with no end known. */
export type TimeWindow = {
  startMinutes: number
  endMinutes: number | null
  label: string
}

const TIME_WINDOW_PATTERN = /(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/
const CLOCK_TIME_PATTERN = /\b([01]?\d|2[0-3]):([0-5]\d)\b/
/** A length of time as `formatDuration` writes one: `45 min`, `1 h 05 min`. */
const DURATION_PATTERN = /^(?:(\d+) h )?(\d+) min$/

const DAY_MINUTES = 24 * 60

const clockTime = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

function minutesOf(text: string | undefined): number | null {
  const match = text?.match(CLOCK_TIME_PATTERN)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

function durationOf(text: string | undefined): number | null {
  const match = text?.match(DURATION_PATTERN)
  return match ? Number(match[1] ?? 0) * 60 + Number(match[2]) : null
}

const firstTimeOf = (record: BusinessRecord, facts: readonly string[] = []): number | null => {
  for (const fact of facts) {
    const minutes = minutesOf(record.facts[fact])
    if (minutes !== null) return minutes
  }
  return null
}

/** The window the module's own facts tell: one that runs past midnight is drawn to the day's end, under its true label. */
function windowFromFacts(record: BusinessRecord, facts: TimelineFacts): TimeWindow | null {
  const startMinutes = firstTimeOf(record, facts.start)
  if (startMinutes === null) return null
  const duration = facts.duration === undefined ? null : durationOf(record.facts[facts.duration])
  const end = duration === null ? firstTimeOf(record, facts.end) : startMinutes + duration
  if (end === null || end <= startMinutes) return { startMinutes, endMinutes: null, label: clockTime(startMinutes) }
  return { startMinutes, endMinutes: Math.min(end, DAY_MINUTES), label: `${clockTime(startMinutes)}–${clockTime(end)}` }
}

/**
 * Where a record stands in its day: by the facts its module names, and by
 * those alone, so a route is never placed by its driver's shift; for a module
 * naming none, the first `HH:MM–HH:MM` its value or facts hold, ending after
 * it starts. Null where neither says.
 */
export function timeWindowOf(record: BusinessRecord, facts?: TimelineFacts): TimeWindow | null {
  if (facts !== undefined) return windowFromFacts(record, facts)
  const candidates = [record.value, ...Object.values(record.facts)]
  for (const candidate of candidates) {
    const match = candidate?.match(TIME_WINDOW_PATTERN)
    if (!match) continue
    const startMinutes = Number(match[1]) * 60 + Number(match[2])
    const endMinutes = Number(match[3]) * 60 + Number(match[4])
    if (endMinutes <= startMinutes) continue
    return { startMinutes, endMinutes, label: match[0] }
  }
  return null
}

/**
 * Whether a list offers the Timeline layout: always where its module names the
 * facts it is drawn from (Route Studio's), else only where one of its rows,
 * before any search or filter, has a window to place on it (#657).
 */
export const offersTimeline = (records: readonly BusinessRecord[], facts?: TimelineFacts): boolean => facts !== undefined || records.some((record) => timeWindowOf(record) !== null)

/** The day a record stands on, by the typed value or the fact its module names; undefined where neither says one. */
export function timelineDayOf(record: BusinessRecord, facts: TimelineFacts | undefined): string | undefined {
  if (facts?.day === undefined) return undefined
  const day = (typed(record, facts.day) ?? record.facts[facts.day])?.slice(0, 10)
  return day !== undefined && isIsoDate(day) ? day : undefined
}

/** Whether the Timeline is read a day at a time: where its module's records stand on days and one of them says its own. */
export const timelineByDay = (records: readonly BusinessRecord[], facts: TimelineFacts | undefined): boolean => records.some((record) => timelineDayOf(record, facts) !== undefined)

/** The records of a day: one that does not say its day is kept on every day, never lost from the Timeline. */
export const recordsOnDay = (records: readonly BusinessRecord[], facts: TimelineFacts | undefined, day: string): BusinessRecord[] =>
  records.filter((record) => (timelineDayOf(record, facts) ?? day) === day)

/** Where a day with no records leads: the next day that has some, else the last one before it. */
export function nearestTimelineDay(records: readonly BusinessRecord[], facts: TimelineFacts | undefined, day: string): string | null {
  let after: string | null = null
  let before: string | null = null
  for (const record of records) {
    const own = timelineDayOf(record, facts)
    if (own === undefined || own === day) continue
    if (own > day) {
      if (after === null || own < after) after = own
    } else if (before === null || own > before) before = own
  }
  return after ?? before
}

/** The hours the Timeline draws: those its windows cover, with an hour's room after each start so the last label is read whole. */
export function timelineHours(windows: readonly TimeWindow[]): { startHour: number; endHour: number } {
  if (windows.length === 0) return { startHour: 6, endHour: 18 }
  const startHour = Math.floor(Math.min(...windows.map((window) => window.startMinutes)) / 60)
  const endHour = Math.ceil(Math.max(...windows.map((window) => Math.max(window.endMinutes ?? 0, window.startMinutes + 60))) / 60)
  return { startHour, endHour }
}

/** What a Timeline with nothing to place says: the filters only where some are set. */
export const noWindowSentence = (narrowed: boolean): string =>
  narrowed ? "No records with a time window match the current filters." : "No record here has a time window."
