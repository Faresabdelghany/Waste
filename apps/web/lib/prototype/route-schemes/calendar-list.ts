// How working days and a period read in the lists of schemes and holidays.
// Pure data logic.

import { EMPTY_FACT } from "../record-values"
import { formatDayMonth, SERVICE_DAY_SHORT_LABELS, SERVICE_DAYS, type ServiceDay } from "@waste/domain/days"

function dayMonthYear(iso: string): string {
  return `${formatDayMonth(iso)} ${iso.slice(0, 4)}`
}

export function formatWorkingDays(days: ServiceDay[]): string {
  if (days.length === 0) return EMPTY_FACT
  const ordered = [...days].sort(
    (a, b) => SERVICE_DAYS.indexOf(a) - SERVICE_DAYS.indexOf(b),
  )
  if (ordered.length === 1) return SERVICE_DAY_SHORT_LABELS[ordered[0]]
  const contiguous = ordered.every(
    (day, index) =>
      index === 0 ||
      SERVICE_DAYS.indexOf(day) === SERVICE_DAYS.indexOf(ordered[index - 1]) + 1,
  )
  if (contiguous) {
    return `${SERVICE_DAY_SHORT_LABELS[ordered[0]]}–${SERVICE_DAY_SHORT_LABELS[ordered[ordered.length - 1]]}`
  }
  return ordered.map((day) => SERVICE_DAY_SHORT_LABELS[day]).join("/")
}

export function formatValidity(validFrom: string, validTo: string): string {
  if (!validFrom && !validTo) return EMPTY_FACT
  if (!validTo) return `From ${dayMonthYear(validFrom)}`
  if (!validFrom) return `Until ${dayMonthYear(validTo)}`
  const start =
    validFrom.slice(0, 4) === validTo.slice(0, 4)
      ? formatDayMonth(validFrom)
      : dayMonthYear(validFrom)
  return `${start} – ${dayMonthYear(validTo)}`
}
