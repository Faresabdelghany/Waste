"use client"

// Step 2 — When does this scheme collect? Effective window, cadence, start
// time, service days, the holiday policy beside the project's read-only
// calendar (holiday list and working week), the live next-dates table with its
// View all dialog, and the simulation panel (Issue #40).

import { useState } from "react"
import Link from "next/link"
import { CalendarDots } from "@phosphor-icons/react/dist/ssr"

import { Button } from "@/components/ui/button"
import { Parts } from "@/components/ui/parts"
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
import { settingsHref } from "@/lib/modules/settings-panes"
import { projectCalendarLabel } from "@/lib/prototype/route-schemes/project-calendar"
import {
  PREVIEW_HORIZON_MONTHS,
  formatClockTime,
  formatOccurrenceDate,
} from "@waste/domain/planning/occurrences"
import type { GuidedSchemeData } from "@/lib/prototype/route-schemes/quick-create"
import { sortServiceDays, todayIso } from "@waste/domain/planning/recurrence"
import { SERVICE_DAY_LABELS, SERVICE_DAY_SHORT_LABELS, SERVICE_DAYS, type ServiceDay, serviceDayOf } from "@waste/domain/days"
import { cn } from "@/lib/utils"

import { AllDatesDialog } from "./all-dates-dialog"
import { OccurrenceStatusBadge } from "./occurrence-status-badge"
import { SimulationPanel } from "./simulation-panel"
import type { WizardModel } from "./wizard-model"
import {
  HOLIDAY_POLICY_OPTIONS,
  WIZARD_FREQUENCIES,
  applyWizardFrequency,
  fortnightRotation,
  wizardFrequencyValue,
} from "./wizard-options"
import { Field, PILL_TOGGLE_ITEM_CLASS, SimpleSelect } from "./wizard-fields"

const PREVIEW_ROWS = 8
const PREVIEW_ROWS_EXPANDED = 60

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
  const [allDatesOpen, setAllDatesOpen] = useState(false)
  const { occurrences } = model
  const rows = occurrences.rows.slice(0, showAll ? PREVIEW_ROWS_EXPANDED : PREVIEW_ROWS)
  const startTime = formatClockTime(data.plannedStartTime)
  const daily = data.frequency === "daily"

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
      </div>

      <div className="space-y-2">
        <Label className="text-sm" id="scheme-days-label">
          Service days
        </Label>
        <ToggleGroup
          type="multiple"
          variant="outline"
          value={data.serviceDays}
          onValueChange={(values) =>
            update({ serviceDays: sortServiceDays(values as ServiceDay[]) })
          }
          aria-labelledby="scheme-days-label"
          className="gap-2"
          disabled={daily}
        >
          {SERVICE_DAYS.map((day) => (
            <ToggleGroupItem
              key={day}
              value={day}
              aria-label={SERVICE_DAY_LABELS[day]}
              className={cn(PILL_TOGGLE_ITEM_CLASS, "h-10")}
            >
              {SERVICE_DAY_SHORT_LABELS[day]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Field id="scheme-holiday" label="On a public holiday">
          <SimpleSelect
            id="scheme-holiday"
            value={data.holidayPolicy}
            onChange={(value) => update({ holidayPolicy: value as GuidedSchemeData["holidayPolicy"] })}
            options={HOLIDAY_POLICY_OPTIONS}
            placeholder="Select"
          />
        </Field>
        {/* The project's calendar, read-only — there is no control to bind,
            so the label is plain text in label styling (a span, so it sits on
            the same baseline as the labels beside it). Which list the project
            brings and which days it rests on; amber while it has no list. */}
        <div className="space-y-2">
          <Label className="text-sm" asChild>
            <span>Holiday list and working week</span>
          </Label>
          <div
            data-testid="project-calendar"
            className={cn(
              "flex h-10 items-center gap-2 rounded-xl border border-input bg-muted/50 px-3 text-sm",
              !model.calendar.list &&
                "border-warning/30 bg-warning/10 text-warning-foreground",
            )}
          >
            <CalendarDots
              className={cn(
                "size-4 shrink-0",
                model.calendar.list ? "text-muted-foreground" : "text-current",
              )}
            />
            <span className="min-w-0 flex-1 truncate">
              <Parts value={projectCalendarLabel(model.calendar)} />
            </span>
            <Button
              variant="link"
              size="sm"
              className="h-auto shrink-0 p-0 text-xs text-current"
              asChild
            >
              <Link href={settingsHref("holiday-lists")}>Settings</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-muted/40">
        <div className="flex h-12 items-center justify-between px-5">
          <span className="text-sm font-medium text-muted-foreground">
            Next dates
          </span>
          {occurrences.rows.length > 0 && (
            <span className="text-xs text-muted-foreground">
              <Parts
                items={[
                  `${occurrences.count.toLocaleString("en-GB")} collections`,
                  occurrences.ongoing
                    ? `next ${PREVIEW_HORIZON_MONTHS} months`
                    : occurrences.horizon
                      ? `until ${formatOccurrenceDate(occurrences.horizon)}`
                      : null,
                ]}
              />
            </span>
          )}
        </div>
        {occurrences.rows.length === 0 ? (
          <div className="px-5 pb-5 text-sm text-muted-foreground">—</div>
        ) : (
          <div className="border-t border-border bg-background">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 pl-5">#</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Day</TableHead>
                  <TableHead>ISO week</TableHead>
                  <TableHead>Start</TableHead>
                  <TableHead className="pr-5">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => (
                  <TableRow
                    key={`${row.plannedDate}-${index}`}
                    className={row.status === "skipped" ? "text-muted-foreground" : undefined}
                  >
                    <TableCell className="pl-5 tabular-nums text-muted-foreground">
                      {row.n ?? "—"}
                    </TableCell>
                    <TableCell className="tabular-nums">{formatOccurrenceDate(row.date)}</TableCell>
                    <TableCell>{SERVICE_DAY_LABELS[serviceDayOf(row.date)]}</TableCell>
                    <TableCell className="tabular-nums">{row.week}</TableCell>
                    <TableCell className="tabular-nums">{startTime}</TableCell>
                    <TableCell className="pr-5">
                      <OccurrenceStatusBadge row={row} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {/* Show all widens the table in place to the first 60 rows; View
                all opens every row the preview generated in its own dialog. */}
            <div className="flex h-11 items-center justify-between border-t border-border px-5 text-xs text-muted-foreground">
              <span>
                Showing 1–{rows.length} of {occurrences.rows.length}
              </span>
              <span className="flex items-center gap-4">
                {occurrences.rows.length > PREVIEW_ROWS && (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={() => setShowAll((current) => !current)}
                  >
                    {showAll ? "Show fewer" : "Show all"}
                  </Button>
                )}
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0 text-xs"
                  onClick={() => setAllDatesOpen(true)}
                >
                  View all
                </Button>
              </span>
            </div>
          </div>
        )}
      </div>

      <SimulationPanel
        data={data}
        model={model}
        today={todayIso()}
        onApply={(candidate) => update(candidate)}
      />

      <AllDatesDialog
        open={allDatesOpen}
        onOpenChange={setAllDatesOpen}
        occurrences={occurrences}
        startTime={startTime}
      />
    </div>
  )
}
