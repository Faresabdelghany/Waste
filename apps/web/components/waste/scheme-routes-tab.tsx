"use client"

// The Routes tab of a Route Scheme's page: one table of the scheme's routes
// and of the coming dates it has made no route for yet, each date reading
// what its collection group plans for that weekday (`schemeCollectionRows`).
// A route's row opens the route's own page; a date's opens nothing.

import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { ArrowsClockwise, Warning } from "@phosphor-icons/react/dist/ssr"

import { NoRecordsShown, recordStatusTone } from "@/components/platform/business-record-views"
import {
  defaultBusinessViewOptions,
  type BusinessOrderingOption,
  type BusinessViewOptions,
} from "@/components/platform/business-view-options-popover"
import { densityClass, RecordToolbar } from "@/components/platform/record-toolbar"
import { TableCard } from "@/components/page-layout"
import { Badge } from "@/components/ui/badge"
import { Parts } from "@/components/ui/parts"
import { StatusBadge } from "@/components/ui/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TABLE_PAGINATION_PAGE_SIZE, TablePagination, useTablePagination } from "@/components/ui/table-pagination"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { ROUTES_MODULE } from "@/lib/data/routes"
import { workspaceHref } from "@/lib/data/workspace-href"
import { applyBusinessFilters, emptyBusinessFilters, type BusinessFilters } from "@/lib/prototype/business-filters"
import { containerDriftMovement, type CollectionGroupContainerDrift } from "@/lib/prototype/route-schemes/container-drift"
import {
  pageOfDay,
  routeWasteFractionsLabel,
  schemeCollectionRows,
  SCHEME_ROUTE_FILTER_READERS,
  SKIPPED,
  type SchemeCollectionRow,
  type SchemeDayPlan,
} from "@/lib/prototype/route-schemes/scheme-tabs"
import { LOADING_RECORDS, recordCountLabel } from "@/lib/table-copy"
import { cn } from "@/lib/utils"
import { formatShortDay, isoWeek } from "@waste/domain/days"

import { openableRow } from "./scheme-tab-row"
import type { SchemeOccurrences } from "./use-scheme-occurrences"

const OPTIONAL_COLUMNS = ["Week", "Stops", "Waste fraction", "Vehicle", "Driver"] as const
const FIXED_COLUMNS = ["Service date", "Route ID", "Status"]

const ORDERS: readonly BusinessOrderingOption[] = [
  { value: "default", label: "Service date" },
  { value: "name", label: "Route ID" },
  { value: "status", label: "Status" },
]

const VIEW_DEFAULTS: BusinessViewOptions = { ...defaultBusinessViewOptions, ordering: "default", factColumns: [...OPTIONAL_COLUMNS] }

function inOrder(rows: SchemeCollectionRow[], ordering: BusinessViewOptions["ordering"]): SchemeCollectionRow[] {
  if (ordering === "status") return [...rows].sort((left, right) => left.record.status.localeCompare(right.record.status))
  // The dates without a route have no ID to order by: they follow the routes.
  if (ordering === "name") return [...rows].sort((left, right) => Number(right.isRoute) - Number(left.isRoute) || left.record.name.localeCompare(right.record.name))
  return rows
}

function cellOf(column: (typeof OPTIONAL_COLUMNS)[number], { record, date, isRoute }: SchemeCollectionRow): string {
  if (column === "Week") return date === "" ? "—" : String(isoWeek(date))
  if (column === "Waste fraction") return routeWasteFractionsLabel(record) ?? "—"
  if (column === "Stops") return record.facts.Stops ?? (isRoute ? "0" : "—")
  return record.facts[column] ?? (isRoute ? "Unassigned" : "—")
}

function DriftNotice({ drift }: { drift: readonly CollectionGroupContainerDrift[] }) {
  return (
    <section className="rounded-xl border border-warning/40 bg-warning/10 p-4">
      <div className="flex min-w-0 items-start gap-2.5">
        <Warning className="mt-0.5 h-4 w-4 shrink-0 text-warning-foreground" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-warning-foreground">Matched containers shifted between generation runs</p>
          <p className="mt-1 text-xs text-warning-foreground/90">
            The stop rule resolved a different container set than before, so the routes below changed shape. Review them, or adjust the rule via Edit collection
            groups; the notice stays until the matched set moves again.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-warning-foreground/90">
            {drift.map((group) => (
              <li key={group.groupId}>
                {group.groupName ? `${group.groupName}: ` : ""}
                {containerDriftMovement(group)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

export function SchemeRoutesTab({
  routes,
  pickups,
  occurrences,
  plans,
  today,
  generationBlocked,
  containerDrift,
  waiting,
}: {
  routes: readonly BusinessRecord[]
  /** The scheme's generated Stops: a route's waste fractions derive from them. */
  pickups: readonly BusinessRecord[]
  occurrences: SchemeOccurrences
  /** What each collection group plans per weekday, which a date without a route yet reads. */
  plans: readonly SchemeDayPlan[]
  /** The project's day: the table opens on the page that holds it. */
  today: string
  generationBlocked: boolean
  /** Rule groups whose matched containers shifted at their most recent change (issue #41) — derived, never persisted. */
  containerDrift: readonly CollectionGroupContainerDrift[]
  /** Why the routes are not here yet; null once the routes module holds the API's rows (#179). */
  waiting: string | null
}) {
  const router = useRouter()
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<BusinessFilters>(emptyBusinessFilters)
  const [view, setView] = useState<BusinessViewOptions>(VIEW_DEFAULTS)

  const rows = useMemo(
    () => (waiting === null ? schemeCollectionRows({ routes, pickups, occurrences: occurrences.rows ?? [], plans }) : []),
    [occurrences.rows, pickups, plans, routes, waiting],
  )
  // With no route yet the table is its dates, so it waits for them rather than read empty.
  const readingDates = occurrences.onApi && occurrences.rows === null && occurrences.problem === null
  const awaited = waiting ?? (rows.length === 0 && readingDates ? LOADING_RECORDS : null)
  const records = useMemo(() => rows.map((row) => row.record), [rows])
  const shown = useMemo(() => {
    const kept = new Set(applyBusinessFilters(records, filters, SCHEME_ROUTE_FILTER_READERS, query).map((record) => record.id))
    return inOrder(rows.filter((row) => kept.has(row.record.id)), view.ordering)
  }, [filters, query, records, rows, view.ordering])
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(shown, TABLE_PAGINATION_PAGE_SIZE, view.ordering === "default" ? pageOfDay(shown, today, TABLE_PAGINATION_PAGE_SIZE) : 1)
  const columns = OPTIONAL_COLUMNS.filter((column) => view.factColumns.includes(column))
  const columnCount = FIXED_COLUMNS.length + columns.length
  const cell = "whitespace-nowrap text-sm text-muted-foreground"

  return (
    <div className="space-y-4 p-4">
      {containerDrift.length > 0 && <DriftNotice drift={containerDrift} />}

      <RecordToolbar
        className="gap-3"
        placeholder="Search routes"
        query={query}
        onQueryChange={(next) => {
          setQuery(next)
          setPage(1)
        }}
        records={records}
        readers={SCHEME_ROUTE_FILTER_READERS}
        filters={filters}
        onFiltersChange={(next) => {
          setFilters(next)
          setPage(1)
        }}
        view={{
          value: view,
          onChange: (next) => {
            setView(next)
            if (next.ordering !== view.ordering) setPage(null)
          },
          orderingOptions: ORDERS,
          defaults: VIEW_DEFAULTS,
          columnOptions: OPTIONAL_COLUMNS,
          builtinColumnChips: [],
          fixedColumnChips: FIXED_COLUMNS,
        }}
      />

      {occurrences.problem !== null && (
        <p role="alert" className="text-sm text-destructive-foreground">
          The dates without a route could not be read: {occurrences.problem}
        </p>
      )}

      <TableCard summary={awaited === null ? `${recordCountLabel(shown.length, rows.length)}, ${shown.filter((row) => row.isRoute).length} with a route` : null}>
        <div className="overflow-x-auto">
          <Table className={densityClass(view)}>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Service date</TableHead>
                {columns.includes("Week") && <TableHead>Week</TableHead>}
                <TableHead>Route ID</TableHead>
                <TableHead>Status</TableHead>
                {columns
                  .filter((column) => column !== "Week")
                  .map((column) => (
                    <TableHead key={column}>{column}</TableHead>
                  ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {awaited !== null || (shown.length === 0 && rows.length > 0) ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={columnCount}>
                    <NoRecordsShown narrowed={awaited === null} waiting={awaited} />
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={columnCount} className="h-52 text-center">
                    <ArrowsClockwise className="mx-auto h-6 w-6 text-muted-foreground" />
                    <p className="mt-2 text-sm font-medium">{generationBlocked ? "Route generation is blocked by scheme validation" : "No routes generated yet"}</p>
                    <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
                      {generationBlocked
                        ? "See the Details tab for what blocks this scheme. Its routes generate once it validates."
                        : "Use Generate routes or turn on Plan Ahead to create this scheme's dated routes."}
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((row) => {
                  const { record, date, note, isRoute } = row
                  return (
                    <TableRow key={record.id} {...(isRoute ? openableRow(record.name, () => router.push(workspaceHref(ROUTES_MODULE, record.id))) : {})}>
                      <TableCell className="min-w-[180px]">
                        <p className="text-sm font-medium text-foreground">{date ? formatShortDay(date) : "—"}</p>
                        {note && <p className={cn("mt-1 max-w-[340px] truncate text-xs", isRoute ? "text-warning-foreground" : "text-muted-foreground")}>{note}</p>}
                      </TableCell>
                      {columns.includes("Week") && <TableCell className={cn(cell, "tabular-nums")}>{cellOf("Week", row)}</TableCell>}
                      <TableCell className={cn("whitespace-nowrap text-sm", isRoute ? "text-foreground" : "text-muted-foreground")}>{isRoute ? record.name : "—"}</TableCell>
                      <TableCell>
                        {record.status === SKIPPED && !isRoute ? (
                          <Badge variant="outline">{SKIPPED}</Badge>
                        ) : (
                          <StatusBadge tone={isRoute ? recordStatusTone(record.status) : "neutral"} className="rounded-full px-2 py-0.5 text-xs font-medium">
                            {record.status}
                          </StatusBadge>
                        )}
                      </TableCell>
                      {columns
                        .filter((column) => column !== "Week")
                        .map((column) => (
                          <TableCell key={column} className={cn(cell, column === "Stops" && "tabular-nums")}>
                            <Parts value={cellOf(column, row)} />
                          </TableCell>
                        ))}
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageCount={pageCount} totalCount={totalCount} onPageChange={setPage} answered={awaited === null} />
      </TableCard>
    </div>
  )
}
