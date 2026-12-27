// Two readings a project's calendar rests on. Pure data logic: no UI or store
// dependencies. A project's holidays are the days of the company's Holiday
// List it names (holiday-list-records.ts, project-calendar.ts), whose dates
// are spelled as `parseHolidayDates` reads them.
import { isIsoDate } from "@waste/domain/days"

// Pre-rename user-created records carry the drifted calendar name that the
// issue #13 fixture alignment retired; read sides fold it onto the real
// calendar record's name so facets and derived cells stay one value and
// filters match. Lives here (not in the filter popover) so pure lib readers
// share the fold too.
const legacyCalendarNames: Record<string, string> = {
  "Copenhagen 2026": "Copenhagen Central 2026",
}

export function canonicalCalendarName(value: string | undefined) {
  return value ? legacyCalendarNames[value] ?? value : value
}

export function parseHolidayDates(value: string | undefined): string[] {
  if (!value) return []
  return [
    ...new Set(
      value
        .split(/[\n,]/)
        .map((token) => token.trim())
        .filter((token) => isIsoDate(token)),
    ),
  ].sort()
}
