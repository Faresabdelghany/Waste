"use client"

// The day the Timeline is read on, beside its list's search and filters: a
// day back, the day itself, which opens the browser's calendar as every date
// field here does, a day on, and back to today.

import { useRef } from "react"
import { CalendarBlank, CaretLeft, CaretRight } from "@phosphor-icons/react/dist/ssr"

import { Button } from "@/components/ui/button"
import { addDays, formatShortDay } from "@waste/domain/days"

export function TimelineDayPicker({
  day,
  today,
  onChange,
}: {
  day: string
  /** The project's day. */
  today: string
  /** The day picked; empty where the calendar's own Clear emptied the field. */
  onChange: (day: string) => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const label = day.slice(0, 4) === today.slice(0, 4) ? formatShortDay(day) : `${formatShortDay(day)} ${day.slice(0, 4)}`

  return (
    <div role="group" aria-label="Timeline day" className="flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" type="button" aria-label="Previous day" onClick={() => onChange(addDays(day, -1))}>
        <CaretLeft className="h-4 w-4" />
      </Button>
      <div className="relative">
        <Button
          variant="outline"
          size="sm"
          type="button"
          aria-label={`${label}, pick a day`}
          className="h-8 min-w-40 gap-2 rounded-lg border-border/60 bg-background px-3 tabular-nums"
          onClick={() => field.current?.showPicker()}
        >
          <CalendarBlank className="h-4 w-4" />
          {label}
        </Button>
        {/* The calendar opens under the field it belongs to, so the field lies unseen behind its button. */}
        <input
          ref={field}
          type="date"
          tabIndex={-1}
          aria-label="Day"
          className="pointer-events-none absolute inset-0 opacity-0"
          value={day}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      <Button variant="ghost" size="icon-sm" type="button" aria-label="Next day" onClick={() => onChange(addDays(day, 1))}>
        <CaretRight className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="sm" type="button" disabled={day === today} onClick={() => onChange(today)}>
        Today
      </Button>
    </div>
  )
}
