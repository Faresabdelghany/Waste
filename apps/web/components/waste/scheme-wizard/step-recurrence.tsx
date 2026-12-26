"use client"

// Step 2 — When does this scheme collect? The six answers, then the dates
// they plan in one table, computed from the draft as it stands. When the step
// opens on answers that already plan dates, a change marks what it adds and
// removes there, and Undo puts the answers back.

import { useState } from "react"
import Link from "next/link"
import { Info, Warning } from "@phosphor-icons/react/dist/ssr"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { formatShortDayWithYear } from "@/lib/format/dates"
import { settingsHref } from "@/lib/modules/settings-panes"
import { draftOccurrenceInput } from "@/lib/prototype/route-schemes/draft"
import { weekendLabel, type ProjectCalendar } from "@/lib/prototype/route-schemes/project-calendar"
import { occurrenceNote } from "@/lib/prototype/route-schemes/scheme-tabs"
import type { GuidedSchemeData } from "@/lib/prototype/route-schemes/quick-create"
import { occurrenceChanges, type ComparedOccurrence } from "@waste/domain/planning/occurrence-changes"
import { PREVIEW_HORIZON_MONTHS, type Occurrence, type OccurrencePreview } from "@waste/domain/planning/occurrences"
import { sortServiceDays } from "@waste/domain/planning/recurrence"
import { SERVICE_DAY_LABELS, SERVICE_DAY_SHORT_LABELS, SERVICE_DAYS, type ServiceDay } from "@waste/domain/days"
import { cn } from "@/lib/utils"

import type { WizardModel } from "./wizard-model"
import {
  HOLIDAY_POLICY_OPTIONS,
  WIZARD_FREQUENCIES,
  applyWizardFrequency,
  fortnightRotation,
  wizardFrequencyValue,
} from "./wizard-options"
import { Field, PILL_TOGGLE_ITEM_CLASS, SimpleSelect } from "./wizard-fields"

/** The dates shown before "Show all dates". */
const FIRST_DATES = 8

/** What the dates add up to: "101 collections in 12 months", "7 collections until Thu 31 Dec 2026". */
function collectionsSentence({ count, ongoing, horizon }: OccurrencePreview): string {
  const span = ongoing ? `in ${PREVIEW_HORIZON_MONTHS} months` : horizon ? `until ${formatShortDayWithYear(horizon)}` : ""
  return `${count.toLocaleString("en-GB")} collection${count === 1 ? "" : "s"} ${span}`.trim()
}

/** Why there are no dates yet. */
function noDatesSentence(data: GuidedSchemeData): string {
  if (data.serviceDays.length === 0) return "Choose the service days to see the collection dates"
  if (!data.effectiveFrom) return "Set Effective from to see the collection dates"
  return "No collections in this period"
}

/** The holiday a date falls on and what the policy made of it. */
function dateNote(row: Occurrence): string | null {
  const note = occurrenceNote(row)
  return row.status === "skipped" ? [note, "skipped"].filter(Boolean).join(", ") : note
}

/** The project's calendar the dates are judged against, beside the holiday question; in a tab of its own, so the draft stays open. */
function HolidayListMark({ calendar }: { calendar: ProjectCalendar }) {
  const sentence = !calendar.known
    ? "The project's holiday list and weekend could not be read."
    : calendar.list
      ? `Uses ${calendar.list.name}, with ${weekendLabel(calendar.weekend)} as the weekend. Open to change them in Settings.`
      : "This project has no holiday list. Open to choose one in Settings."
  const Icon = calendar.list ? Info : Warning
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href={settingsHref("holiday-lists")}
          target="_blank"
          aria-label={sentence}
          data-testid="project-calendar"
          className={calendar.list ? "text-muted-foreground hover:text-foreground" : "text-warning-foreground"}
        >
          <Icon className="size-4" />
        </Link>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">{sentence}</TooltipContent>
    </Tooltip>
  )
}

export function StepRecurrence({
  data,
  update,
  model,
}: {
  data: GuidedSchemeData
  update: (patch: Partial<GuidedSchemeData>) => void
  model: WizardModel
}) {
  const [showAll, setShowAll] = useState(false)
  // The answers as they stood when the step opened: what a change is measured against, and what Undo restores.
  const [opened] = useState(data)
  const { occurrences } = model
  const daily = data.frequency === "daily"

  const openedInput = draftOccurrenceInput(opened, model.schemeCalendar)
  const changes = openedInput && model.occurrenceInput ? occurrenceChanges(openedInput, model.occurrenceInput) : null
  const changed = changes !== null && (changes.added > 0 || changes.removed > 0)
  const undoable = changed || (openedInput !== null && occurrences.rows.length === 0)
  const dates: ComparedOccurrence[] = changed ? changes.rows : occurrences.rows.map((row) => ({ row, change: null }))
  const shown = showAll ? dates : dates.slice(0, FIRST_DATES)

  const undo = () =>
    update({
      frequency: opened.frequency,
      weekRotation: opened.weekRotation,
      serviceDays: opened.serviceDays,
      effectiveFrom: opened.effectiveFrom,
      effectiveTo: opened.effectiveTo,
      holidayPolicy: opened.holidayPolicy,
      // A service day taken off left the groups too (`patchGuidedDraft`).
      groups: opened.groups,
    })

  const setEffectiveFrom = (effectiveFrom: string) =>
    update({
      effectiveFrom,
      ...(data.frequency === "every-2-weeks"
        ? { weekRotation: fortnightRotation(effectiveFrom) }
        : {}),
    })

  return (
    <div className="max-w-4xl space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <Field id="scheme-from" label="Effective from">
          <Input
            id="scheme-from"
            type="date"
            className="h-10"
            value={data.effectiveFrom}
            onChange={(event) => setEffectiveFrom(event.target.value)}
          />
        </Field>
        <Field id="scheme-to" label="Effective to (optional)">
          <Input
            id="scheme-to"
            type="date"
            className="h-10"
            value={data.effectiveTo}
            min={data.effectiveFrom || undefined}
            onChange={(event) => update({ effectiveTo: event.target.value })}
          />
        </Field>
        <Field id="scheme-frequency" label="Collection frequency">
          <SimpleSelect
            id="scheme-frequency"
            value={wizardFrequencyValue(data)}
            onChange={(value) => update(applyWizardFrequency(value, data))}
            options={WIZARD_FREQUENCIES}
            placeholder="Select frequency"
          />
        </Field>
        <Field id="scheme-start" label="Planned start time">
          <Input
            id="scheme-start"
            type="time"
            className="h-10"
            value={data.plannedStartTime}
            onChange={(event) => update({ plannedStartTime: event.target.value })}
          />
        </Field>
        <div className="space-y-2 md:col-span-2 lg:col-span-1">
          <div className="flex items-center">
            <Label className="text-sm" id="scheme-days-label">
              Service days
            </Label>
          </div>
          <ToggleGroup
            type="multiple"
            variant="outline"
            value={data.serviceDays}
            onValueChange={(values) =>
              update({ serviceDays: sortServiceDays(values as ServiceDay[]) })
            }
            aria-labelledby="scheme-days-label"
            className="flex w-full gap-1.5"
            disabled={daily}
          >
            {SERVICE_DAYS.map((day) => (
              <ToggleGroupItem
                key={day}
                value={day}
                aria-label={SERVICE_DAY_LABELS[day]}
                className={cn(PILL_TOGGLE_ITEM_CLASS, "h-10 min-w-0 flex-1 px-0")}
              >
                {SERVICE_DAY_SHORT_LABELS[day]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <Field id="scheme-holiday" label="On a public holiday" hint={<HolidayListMark calendar={model.calendar} />}>
          <SimpleSelect
            id="scheme-holiday"
            value={data.holidayPolicy}
            onChange={(value) => update({ holidayPolicy: value as GuidedSchemeData["holidayPolicy"] })}
            options={HOLIDAY_POLICY_OPTIONS}
            placeholder="Select"
          />
        </Field>
      </div>

      <section aria-labelledby={dates.length > 0 ? "scheme-dates-heading" : undefined} aria-label={dates.length > 0 ? undefined : "Collection dates"}>
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4">
          {dates.length > 0 ? (
            <h3 id="scheme-dates-heading" className="font-semibold tabular-nums">
              {collectionsSentence(occurrences)}
            </h3>
          ) : (
            <p className="text-sm text-muted-foreground">{noDatesSentence(data)}</p>
          )}
          {undoable && (
            <div className="flex items-center gap-3 text-sm tabular-nums">
              {changed && (
                <span>
                  {[
                    changes.added > 0 ? `${changes.added.toLocaleString("en-GB")} added` : null,
                    changes.removed > 0 ? `${changes.removed.toLocaleString("en-GB")} removed` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              )}
              <Button variant="link" className="h-auto p-0 text-sm" onClick={undo}>
                Undo
              </Button>
            </div>
          )}
        </div>
        {dates.length > 0 && (
          <Table className="table-fixed">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-2/5 pl-0">Date</TableHead>
                <TableHead className="w-1/5">Week</TableHead>
                <TableHead className="pr-0">Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map(({ row, change }) => {
                const gone = change === "removed" || row.status === "skipped"
                const note = change === "removed" ? null : dateNote(row)
                return (
                  <TableRow key={`${row.plannedDate}-${change ?? ""}`} className={cn("hover:bg-transparent", gone && "text-muted-foreground")}>
                    <TableCell className="pl-0 tabular-nums">{formatShortDayWithYear(row.date)}</TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{row.week}</TableCell>
                    <TableCell className="truncate pr-0" title={note ?? undefined}>
                      {change === "added" && <span className={cn("text-success-foreground", note && "mr-2")}>New</span>}
                      {change === "removed" && "Removed"}
                      {note}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        {dates.length > FIRST_DATES && (
          <Button variant="link" className="mt-3 h-auto p-0 text-sm" onClick={() => setShowAll((current) => !current)}>
            {showAll ? "Show fewer dates" : "Show all dates"}
          </Button>
        )}
      </section>
    </div>
  )
}
