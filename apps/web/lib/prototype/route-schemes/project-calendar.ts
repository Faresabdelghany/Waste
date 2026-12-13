// The project's calendar (round 3, 2026-09-16): its weekend and its holiday
// list, resolved by ONE function — resolveProjectCalendar — for the guided
// setup, the scheme detail, and the list. Both are explicit project
// attributes:
//   weekend      the weekdays the project rests on (Egypt Friday–Saturday,
//                Denmark Saturday–Sunday), never derived from the weekday
//                number; planning's DEFAULT_WEEKEND only when nothing is set;
//   holidayList  the name of the company's Holiday List the project rests
//                on, or absent = no list. Since 2026-11-05 the list is a
//                record of its own (holiday-list-records.ts), riding among
//                the calendar records, and its dates are the list's; a name
//                no list record carries is a list with no days (a calendar
//                carries no holidays). The Settings screen edits both; the
//                wizard only reads them.
// A role that views neither the organisation nor the holiday lists (an
// Operations Manager, a Route Planner) reads its projects off `/me`, each
// carrying its weekend and its list's days (#777, me-projects.ts): the days a
// project record carries itself stand in where no list record is held. A
// project the records do not hold at all has a calendar nobody knows
// (`known: false`), told as such (`UNKNOWN_CALENDAR_LABEL`) and never as
// "no list, Saturday–Sunday".
// Pure data logic (type-only import of BusinessRecord).

import type { BusinessRecord } from "../prototype-record"
import { typedString } from "../record-values"
import { formatWorkingDays } from "./calendar-list"
import { holidayListEntries, holidayListNamed } from "./holiday-list-records"
import { holidayListOf } from "@waste/domain/planning/generation"
import { holidayDecision, type SchemeCalendar } from "@waste/domain/planning/occurrences"
import { type HolidayList, NO_HOLIDAYS, type ServiceDay } from "@waste/domain/days"
import type { HolidayPolicy } from "@waste/domain/planning/vocabulary"
import { DEFAULT_WEEKEND } from "@waste/domain/planning/vocabulary"
import { parseServiceDays } from "./recurrence-values"

/** The list name shown when the project has no holiday list. */
export const NO_HOLIDAY_LIST_LABEL = "None on this project"

/** What a calendar fact reads where the project's calendar was not read: never a default told as the project's (#777). */
export const UNKNOWN_CALENDAR_LABEL = "Unknown"

/** The calendar in one line where it was not read. */
export const UNKNOWN_CALENDAR_SENTENCE = "Holiday list and weekend unknown: the project's calendar is not read"

export type ProjectHolidayList = {
  name: string
  dates: HolidayList
  /** The company's Holiday List record the dates are read from; absent where no record carries the name. */
  listRecord?: BusinessRecord
}

export type ProjectCalendar = {
  /** null when the project has no holiday list. */
  list: ProjectHolidayList | null
  weekend: ServiceDay[]
  /**
   * False where no project record of that id is held, so neither its list
   * nor its weekend is known: `list` is null and `weekend` planning's default
   * only so a preview can still be drawn, and a surface says it is unknown.
   */
  known: boolean
}

export type ProjectCalendarRecords = {
  projects: readonly BusinessRecord[]
  calendars: readonly BusinessRecord[]
}

/**
 * The days the project rests on. A record that spells its weekend is read as
 * it stands, an empty text being a project that works every day (#744, as
 * the organisation's mapping says it); planning's default only where the
 * record says nothing of it.
 */
export function projectWeekend(project: BusinessRecord | undefined): ServiceDay[] {
  const spelled = project?.submittedValues?.weekend
  if (typeof spelled === "string") return parseServiceDays(spelled)
  return [...DEFAULT_WEEKEND]
}

export function projectHolidayListName(project: BusinessRecord | undefined): string | null {
  return typedString(project?.submittedValues, "holidayList") ?? null
}

/** The calendar the wizard, generation, detail, and list all read for a project. */
export function resolveProjectCalendar(
  projectId: string | undefined,
  records: ProjectCalendarRecords,
): ProjectCalendar {
  const project = projectId
    ? records.projects.find((record) => record.id === projectId)
    : undefined
  const known = project !== undefined
  const name = projectHolidayListName(project)
  if (!name) return { list: null, weekend: projectWeekend(project), known }
  const listRecord = holidayListNamed(name, records.calendars)
  // The list's record where it is held; else the days the project record carries itself (`/me`'s, #777).
  const entries = listRecord ? holidayListEntries(listRecord) : project ? holidayListEntries(project) : []
  return {
    list: {
      name,
      dates: holidayListOf(
        entries.map((entry) => ({ day: entry.date, name: entry.name || null })),
        name,
      ),
      ...(listRecord ? { listRecord } : {}),
    },
    weekend: projectWeekend(project),
    known,
  }
}

export function schemeCalendarOf(calendar: ProjectCalendar): SchemeCalendar {
  return { holidays: calendar.list?.dates ?? NO_HOLIDAYS, weekend: calendar.weekend }
}

export function weekendLabel(weekend: readonly ServiceDay[]): string {
  return formatWorkingDays([...weekend])
}

/** The list's name as a detail reads it: the unknown's label, "None on this project", or the list's. */
export function holidayListLabel(calendar: ProjectCalendar): string {
  return calendar.known ? (calendar.list?.name ?? NO_HOLIDAY_LIST_LABEL) : UNKNOWN_CALENDAR_LABEL
}

export function projectCalendarLabel(calendar: ProjectCalendar): string {
  if (!calendar.known) return UNKNOWN_CALENDAR_SENTENCE
  return `${calendar.list?.name ?? NO_HOLIDAY_LIST_LABEL} · ${weekendLabel(calendar.weekend)} weekend`
}

/**
 * The dates a scheme collects on, of the recurrence's dates in order, once
 * the project's holidays have had their say under the scheme's policy, as
 * generation decides them (`holidayDecision`): a skipped holiday drops out, a
 * shifted one moves to its working day, and the list stays in date order,
 * each date once, `count` long at most. A preview that showed the raw dates
 * listed Christmas Day on a scheme that skips it.
 */
export function collectionDatesOf(dates: readonly string[], calendar: SchemeCalendar, holidayPolicy: HolidayPolicy, count: number): string[] {
  const kept = new Set<string>()
  for (const date of dates) {
    const decision = holidayDecision(date, holidayPolicy, calendar)
    if (decision.status !== "skipped") kept.add(decision.date)
  }
  return [...kept].sort().slice(0, count)
}
