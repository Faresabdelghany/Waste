"use client"

// The Holidays tab of a Route Scheme's page: the dates of its project's
// holiday list and what the scheme does on each, the coming ones first and
// the past ones beneath them (`schemeHolidayRows`). The list itself is kept in
// Settings, which the toolbar leads to.

import Link from "next/link"
import { Fragment, useMemo, useState } from "react"
import { ArrowSquareOut, CalendarBlank } from "@phosphor-icons/react/dist/ssr"

import { NoRecordsShown } from "@/components/platform/business-record-views"
import {
  defaultBusinessViewOptions,
  type BusinessOrderingOption,
  type BusinessViewOptions,
} from "@/components/platform/business-view-options-popover"
import { densityClass, RecordToolbar } from "@/components/platform/record-toolbar"
import { TableCard } from "@/components/page-layout"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TablePagination, useTablePagination } from "@/components/ui/table-pagination"
import { formatShortDayWithYear } from "@/lib/format/dates"
import { settingsHref } from "@/lib/modules/settings-panes"
import { applyBusinessFilters, emptyBusinessFilters, type BusinessFilters } from "@/lib/prototype/business-filters"
import { NO_HOLIDAY_LIST_LABEL, schemeCalendarOf, UNKNOWN_CALENDAR_SENTENCE, weekendLabel, type ProjectCalendar } from "@/lib/prototype/route-schemes/project-calendar"
import { schemeHolidayRows, SCHEME_HOLIDAY_FILTER_READERS } from "@/lib/prototype/route-schemes/scheme-tabs"
import { recordCountLabel } from "@/lib/table-copy"
import type { HolidayPolicy } from "@waste/domain/planning/occurrences"
import type { SchemeRecurrence } from "@waste/domain/planning/recurrence"

const FIXED_COLUMNS = ["Date", "Holiday", "Collection"]
const OPTIONAL_COLUMNS = ["Week"] as const

const ORDERS: readonly BusinessOrderingOption[] = [
  { value: "default", label: "Date" },
  { value: "name", label: "Holiday" },
]

const VIEW_DEFAULTS: BusinessViewOptions = { ...defaultBusinessViewOptions, ordering: "default", factColumns: [...OPTIONAL_COLUMNS] }

function SettingsLink() {
  return (
    <Button size="sm" variant="outline" asChild>
      <Link href={settingsHref("holiday-lists")}>
        <ArrowSquareOut className="h-4 w-4" />
        View in Settings
      </Link>
    </Button>
  )
}

export function SchemeHolidaysTab({
  calendar,
  policy,
  recurrence,
  today,
}: {
  calendar: ProjectCalendar
  policy: HolidayPolicy
  /** Null while the scheme is too incomplete to plan by. */
  recurrence: SchemeRecurrence | null
  /** The project's day. */
  today: string
}) {
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<BusinessFilters>(emptyBusinessFilters)
  const [view, setView] = useState<BusinessViewOptions>(VIEW_DEFAULTS)

  const rows = useMemo(() => schemeHolidayRows({ calendar: schemeCalendarOf(calendar), policy, recurrence, today }), [calendar, policy, recurrence, today])
  const records = useMemo(() => rows.map((row) => row.record), [rows])
  const shown = useMemo(() => {
    const kept = new Set(applyBusinessFilters(records, filters, SCHEME_HOLIDAY_FILTER_READERS, query).map((record) => record.id))
    const matching = rows.filter((row) => kept.has(row.date))
    return view.ordering === "name" ? matching.sort((left, right) => left.name.localeCompare(right.name) || left.date.localeCompare(right.date)) : matching
  }, [filters, query, records, rows, view.ordering])
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(shown)
  const showWeek = view.factColumns.includes("Week")
  const columnCount = FIXED_COLUMNS.length + Number(showWeek)
  // The line between the coming dates and the past ones, where the table stands in date order.
  const firstPast = view.ordering === "name" ? undefined : shown.find((row) => row.past)?.date

  if (!calendar.known || !calendar.list) {
    return (
      <div className="flex h-full min-h-64 items-center justify-center p-8">
        <div className="max-w-sm text-center">
          <CalendarBlank className="mx-auto h-6 w-6 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium text-warning-foreground">{calendar.known ? NO_HOLIDAY_LIST_LABEL : UNKNOWN_CALENDAR_SENTENCE}</p>
          {calendar.known && (
            <>
              <p className="mt-1 text-xs text-muted-foreground">{weekendLabel(calendar.weekend)} weekend</p>
              <div className="mt-3">
                <SettingsLink />
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4 p-4">
      <RecordToolbar
        className="gap-3"
        placeholder="Search holidays"
        query={query}
        onQueryChange={(next) => {
          setQuery(next)
          setPage(1)
        }}
        records={records}
        readers={SCHEME_HOLIDAY_FILTER_READERS}
        filters={filters}
        onFiltersChange={(next) => {
          setFilters(next)
          setPage(1)
        }}
        view={{
          value: view,
          onChange: setView,
          orderingOptions: ORDERS,
          defaults: VIEW_DEFAULTS,
          columnOptions: OPTIONAL_COLUMNS,
          builtinColumnChips: [],
          fixedColumnChips: FIXED_COLUMNS,
        }}
        actions={<SettingsLink />}
      />

      <TableCard summary={recordCountLabel(shown.length, rows.length)}>
        <div className="overflow-x-auto">
          <Table className={densityClass(view)}>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Date</TableHead>
                {showWeek && <TableHead>Week</TableHead>}
                <TableHead>Holiday</TableHead>
                <TableHead>Collection</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={columnCount}>
                    <NoRecordsShown narrowed={rows.length > 0} />
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((row) => (
                  <Fragment key={row.date}>
                    {row.date === firstPast && (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell colSpan={columnCount} className="py-2 text-xs text-muted-foreground">
                          Past
                        </TableCell>
                      </TableRow>
                    )}
                    <TableRow>
                      <TableCell className="whitespace-nowrap text-sm font-medium text-foreground">{formatShortDayWithYear(row.date)}</TableCell>
                      {showWeek && <TableCell className="text-sm tabular-nums text-muted-foreground">{row.week}</TableCell>}
                      <TableCell className="text-sm text-foreground">{row.name}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {row.collection === "skipped" ? <Badge variant="outline">{row.label}</Badge> : row.label}
                      </TableCell>
                    </TableRow>
                  </Fragment>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageCount={pageCount} totalCount={totalCount} onPageChange={setPage} />
      </TableCard>
    </div>
  )
}
