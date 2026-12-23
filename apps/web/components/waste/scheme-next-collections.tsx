"use client"

// The scheme page's next collections on the Pilot (slice 3 of #81): the
// dates `GET /route-schemes/:id/occurrences` says the scheme plans over the
// coming eight weeks, holidays applied by its policy. The read runs the one
// `generateOccurrences` the generation job runs, so a row here and a route
// the job writes for it agree by construction. It stands in the Routes tab,
// above the routes, and its first rows on the Details tab; the wizard's preview, before a scheme exists, stays the
// domain's own call.
import { useEffect, useState } from "react"

import type { Occurrence } from "@waste/contracts/route-schemes"
import { todayIso } from "@waste/domain/planning/recurrence"
import { addDays, formatShortDay } from "@waste/domain/days"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TablePagination, useTablePagination } from "@/components/ui/table-pagination"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { schemeOccurrences } from "@/lib/api/records/route-schemes"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { ROUTE_SCHEMES_MODULE } from "@/lib/data/route-schemes"

import { useApiClient } from "@/components/platform/api-session-store"
import { useServerModuleState } from "@/components/platform/business-record-store"
import { SCHEME_SEASONS_KEY } from "@/lib/prototype/route-schemes/recurrence-values"

/** How far ahead the tab looks: eight weeks, the fortnightly scheme's four collections. */
const WINDOW_DAYS = 56

/** The dates the Details tab shows before it leads to the Routes tab. */
const PREVIEW_ROWS = 6

const STATUS_LABELS: Record<Occurrence["status"], string> = {
  planned: "Planned",
  shifted: "Shifted",
  skipped: "Skipped",
  holiday: "On a holiday",
}

type Loaded = { key: string; rows: Occurrence[] } | { key: string; problem: string }

const NO_ROWS: Occurrence[] = []

/** What an occurrence depends on in a scheme's values: a change of any reads the dates again. */
const OCCURRENCE_KEYS = ["frequency", "weekRotation", "serviceDays", "effectiveFrom", "effectiveTo", "holidayPolicy", "projectId", SCHEME_SEASONS_KEY] as const

export function SchemeNextCollections({
  record,
  onViewAll,
}: {
  record: BusinessRecord
  /** Shows the first dates alone, with this as the way to the rest. */
  onViewAll?: () => void
}) {
  const recordId = record.id
  const client = useApiClient()
  const serverId = useServerModuleState(ROUTE_SCHEMES_MODULE.workspaceId, ROUTE_SCHEMES_MODULE.moduleId)?.serverIds.get(recordId)
  const from = todayIso()
  const to = addDays(from, WINDOW_DAYS - 1)
  const values = record.submittedValues ?? {}
  const key = JSON.stringify([serverId ?? "", from, ...OCCURRENCE_KEYS.map((name) => values[name] ?? "")])
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    if (client === null || serverId === undefined) return
    const controller = new AbortController()
    schemeOccurrences({ ...client, signal: controller.signal }, serverId, { from, to }).then(
      (rows) => setLoaded({ key, rows }),
      (error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ key, problem: problemSentence(problemOfError(error)) })
      },
    )
    return () => controller.abort()
  }, [client, from, key, serverId, to])

  const current = loaded?.key === key ? loaded : null
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(current !== null && "rows" in current ? current.rows : NO_ROWS)
  // The Season column stands only for a scheme some of whose dates fall in a season (O17 of #290).
  const seasonal = current !== null && "rows" in current && current.rows.some((row) => row.season !== undefined)

  const preview = onViewAll !== undefined
  const shownRows = preview ? pageRows.slice(0, PREVIEW_ROWS) : pageRows

  return (
    <section className={preview ? undefined : "space-y-3 rounded-xl border border-border/60 p-4"} aria-labelledby="scheme-next-collections">
      {preview ? (
        <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <h2 id="scheme-next-collections" className="text-sm font-semibold">
              Next collections
            </h2>
            <span className="text-xs text-muted-foreground">
              {formatShortDay(from)} to {formatShortDay(to)}
            </span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onViewAll}>
            View all
          </Button>
        </div>
      ) : (
        <div>
          <h3 id="scheme-next-collections" className="text-sm font-semibold">
            Next collections
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            The dates the scheme plans from {formatShortDay(from)} to {formatShortDay(to)}.
          </p>
        </div>
      )}
      {serverId === undefined ? (
        <p className="text-sm text-muted-foreground">This scheme is not on the API yet.</p>
      ) : current === null ? (
        <p className="text-sm text-muted-foreground">Reading the next collections…</p>
      ) : "problem" in current ? (
        <p role="alert" className="text-sm text-destructive-foreground">
          The next collections could not be read: {current.problem}
        </p>
      ) : current.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No collection falls in these eight weeks.</p>
      ) : (
        <>
          <div className={preview ? "overflow-hidden rounded-xl border border-border" : undefined}>
            <Table>
              <TableHeader>
                <TableRow className={preview ? "bg-card/60 text-xs hover:bg-card/60 [&>th]:h-10" : undefined}>
                  {!preview && <TableHead className="w-12">#</TableHead>}
                  <TableHead>Date</TableHead>
                  <TableHead>Week</TableHead>
                  {seasonal && <TableHead>Season</TableHead>}
                  <TableHead>Status</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownRows.map((row) => (
                  <TableRow key={`${row.plannedDate}:${row.date}`}>
                    {!preview && <TableCell className="tabular-nums text-muted-foreground">{row.n ?? "—"}</TableCell>}
                    <TableCell className={preview ? "font-medium" : undefined}>{formatShortDay(row.date)}</TableCell>
                    <TableCell className="tabular-nums">{row.week}</TableCell>
                    {seasonal && <TableCell className="text-muted-foreground">{row.season ?? "—"}</TableCell>}
                    <TableCell>
                      <Badge variant={row.status === "planned" ? "secondary" : "outline"}>{STATUS_LABELS[row.status]}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {[row.status === "shifted" ? `from ${formatShortDay(row.plannedDate)}` : null, row.note ?? null].filter(Boolean).join(" · ") || "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {!preview && <TablePagination page={page} pageCount={pageCount} totalCount={totalCount} onPageChange={setPage} />}
        </>
      )}
    </section>
  )
}
