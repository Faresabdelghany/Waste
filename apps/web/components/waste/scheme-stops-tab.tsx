"use client"

// The Stops tab of a Route Scheme's page: the pickups generated with the
// scheme's dated routes (D9), by the day their route runs on, then route, then
// their place in it. Rule matches are never presented as Stops. A row opens
// the route it belongs to, whose page owns stop-level work.

import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { MapPin } from "@phosphor-icons/react/dist/ssr"

import { NoRecordsShown, recordStatusTone } from "@/components/platform/business-record-views"
import {
  defaultBusinessViewOptions,
  type BusinessOrderingOption,
  type BusinessViewOptions,
} from "@/components/platform/business-view-options-popover"
import { densityClass, RecordToolbar } from "@/components/platform/record-toolbar"
import { TableCard } from "@/components/page-layout"
import { StatusBadge } from "@/components/ui/status-badge"
import { Parts } from "@/components/ui/parts"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TablePagination, useTablePagination } from "@/components/ui/table-pagination"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { ROUTES_MODULE } from "@/lib/data/routes"
import { workspaceHref } from "@/lib/data/workspace-href"
import { applyBusinessFilters, emptyBusinessFilters, type BusinessFilters } from "@/lib/prototype/business-filters"
import {
  schemeStopContainerLabel,
  schemeStopContainerType,
  SCHEME_STOP_FILTER_READERS,
  stringValueOf,
  withStopServiceDate,
} from "@/lib/prototype/route-schemes/scheme-tabs"
import { recordCountLabel } from "@/lib/table-copy"
import { formatShortDay } from "@waste/domain/days"

import { openableRow } from "./scheme-tab-row"

export type SchemeStopRow = {
  pickup: BusinessRecord
  route: BusinessRecord | undefined
  /** The operating date of the stop's route. */
  date: string
}

const OPTIONAL_COLUMNS = ["Container type", "Waste fraction", "Driver"] as const
const FIXED_COLUMNS = ["Service date", "Route ID", "Stop", "Container", "Status"]

const ORDERS: readonly BusinessOrderingOption[] = [
  { value: "default", label: "Service date" },
  { value: "name", label: "Container" },
  { value: "status", label: "Status" },
]

const VIEW_DEFAULTS: BusinessViewOptions = { ...defaultBusinessViewOptions, ordering: "default", factColumns: [...OPTIONAL_COLUMNS] }

function inOrder(stops: SchemeStopRow[], ordering: BusinessViewOptions["ordering"]): SchemeStopRow[] {
  if (ordering === "status") return [...stops].sort((left, right) => left.pickup.status.localeCompare(right.pickup.status))
  if (ordering === "name") return [...stops].sort((left, right) => (schemeStopContainerLabel(left.pickup) ?? "").localeCompare(schemeStopContainerLabel(right.pickup) ?? ""))
  return stops
}

export function SchemeStopsTab({ stops, generationBlocked }: { stops: readonly SchemeStopRow[]; generationBlocked: boolean }) {
  const router = useRouter()
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<BusinessFilters>(emptyBusinessFilters)
  const [view, setView] = useState<BusinessViewOptions>(VIEW_DEFAULTS)

  // Render-time projection only (never persisted): each Stop carries its route's operating date so the Service date filter reads it like any fact.
  const pickups = useMemo(() => stops.map((stop) => withStopServiceDate(stop.pickup, stop.date)), [stops])
  const shown = useMemo(() => {
    const kept = new Set(applyBusinessFilters(pickups, filters, SCHEME_STOP_FILTER_READERS, query).map((pickup) => pickup.id))
    return inOrder(stops.filter((stop) => kept.has(stop.pickup.id)), view.ordering)
  }, [filters, pickups, query, stops, view.ordering])
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(shown)
  const columns = OPTIONAL_COLUMNS.filter((column) => view.factColumns.includes(column))
  const columnCount = FIXED_COLUMNS.length + columns.length
  const cell = "whitespace-nowrap text-sm text-muted-foreground"

  return (
    <div className="space-y-4 p-4">
      <RecordToolbar
        className="gap-3"
        placeholder="Search stops"
        query={query}
        onQueryChange={(next) => {
          setQuery(next)
          setPage(1)
        }}
        records={pickups}
        readers={SCHEME_STOP_FILTER_READERS}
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
      />

      <TableCard summary={recordCountLabel(shown.length, stops.length)}>
        <div className="overflow-x-auto">
          <Table className={densityClass(view)}>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Service date</TableHead>
                <TableHead>Route ID</TableHead>
                <TableHead>Stop</TableHead>
                <TableHead>Container</TableHead>
                {columns.includes("Container type") && <TableHead>Container type</TableHead>}
                <TableHead>Status</TableHead>
                {columns.includes("Waste fraction") && <TableHead>Waste fraction</TableHead>}
                {columns.includes("Driver") && <TableHead>Driver</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length === 0 && stops.length > 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={columnCount}>
                    <NoRecordsShown narrowed />
                  </TableCell>
                </TableRow>
              ) : stops.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={columnCount} className="h-52 text-center">
                    <MapPin className="mx-auto h-6 w-6 text-muted-foreground" />
                    <p className="mt-2 text-sm font-medium">{generationBlocked ? "Route generation is blocked by scheme validation" : "No Stops yet"}</p>
                    <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
                      {generationBlocked
                        ? "Stops are created with generated routes. Resolve the blocking issues via Edit on the Details tab first."
                        : "Stops are created when routes are generated."}
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map(({ pickup, route, date }) => {
                  const routeId = route?.id ?? stringValueOf(pickup, "routeId")
                  return (
                    <TableRow key={pickup.id} {...(routeId ? openableRow(pickup.facts.Route ?? "route", () => router.push(workspaceHref(ROUTES_MODULE, routeId))) : {})}>
                      <TableCell className="whitespace-nowrap text-sm font-medium text-foreground">{date ? formatShortDay(date) : "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-foreground">{pickup.facts.Route ?? "—"}</TableCell>
                      <TableCell className={`${cell} tabular-nums`}>{pickup.facts.Stop ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-foreground">{schemeStopContainerLabel(pickup) ?? "—"}</TableCell>
                      {columns.includes("Container type") && <TableCell className={cell}><Parts value={schemeStopContainerType(pickup) ?? "—"} /></TableCell>}
                      <TableCell>
                        <StatusBadge tone={recordStatusTone(pickup.status)} className="rounded-full px-2 py-0.5 text-xs font-medium">
                          {pickup.status}
                        </StatusBadge>
                      </TableCell>
                      {columns.includes("Waste fraction") && <TableCell className={cell}><Parts value={pickup.facts["Waste fraction"] ?? "—"} /></TableCell>}
                      {columns.includes("Driver") && <TableCell className={cell}>{pickup.facts.Driver ?? "—"}</TableCell>}
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageCount={pageCount} totalCount={totalCount} onPageChange={setPage} />
      </TableCard>
    </div>
  )
}
