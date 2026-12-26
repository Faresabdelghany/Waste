"use client"

// The scheme page's next collections: the first dates the scheme plans
// (`useSchemeOccurrences`), on the Details tab, with the way to the Routes
// tab, which lists every one of them among the scheme's routes.
import type { Occurrence } from "@waste/contracts/route-schemes"
import { formatShortDay } from "@waste/domain/days"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { StatusBadge } from "@/components/ui/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { NOT_GENERATED, occurrenceNote, SKIPPED } from "@/lib/prototype/route-schemes/scheme-tabs"

import type { SchemeOccurrences } from "./use-scheme-occurrences"

/** The dates the Details tab shows before it leads to the Routes tab. */
const PREVIEW_ROWS = 6

function CollectionStatus({ occurrence, generated }: { occurrence: Occurrence; generated: boolean }) {
  if (generated) return <StatusBadge tone="success">Generated</StatusBadge>
  if (occurrence.status === "skipped") return <Badge variant="outline">{SKIPPED}</Badge>
  return <StatusBadge>{NOT_GENERATED}</StatusBadge>
}

export function SchemeNextCollections({
  occurrences,
  generatedDates,
  onViewAll,
}: {
  occurrences: SchemeOccurrences
  /** The service dates the scheme has a route for. */
  generatedDates: ReadonlySet<string>
  /** The way to every date. */
  onViewAll: () => void
}) {
  const { from, to, rows, problem, onApi } = occurrences
  // The Season column stands only for a scheme some of whose dates fall in a season (O17 of #290).
  const seasonal = rows?.some((row) => row.season !== undefined) ?? false

  return (
    <section aria-labelledby="scheme-next-collections">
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
      {!onApi ? (
        <p className="text-sm text-muted-foreground">This scheme is not on the API yet.</p>
      ) : problem !== null ? (
        <p role="alert" className="text-sm text-destructive-foreground">
          The next collections could not be read: {problem}
        </p>
      ) : rows === null ? (
        <p className="text-sm text-muted-foreground">Reading the next collections…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No collection falls in these eight weeks.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow className="bg-card/60 text-xs hover:bg-card/60 [&>th]:h-10">
                <TableHead>Date</TableHead>
                <TableHead>Week</TableHead>
                {seasonal && <TableHead>Season</TableHead>}
                <TableHead>Status</TableHead>
                <TableHead>Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, PREVIEW_ROWS).map((row) => (
                <TableRow key={`${row.plannedDate}:${row.date}`}>
                  <TableCell className="font-medium">{formatShortDay(row.date)}</TableCell>
                  <TableCell className="tabular-nums">{row.week}</TableCell>
                  {seasonal && <TableCell className="text-muted-foreground">{row.season ?? "—"}</TableCell>}
                  <TableCell>
                    <CollectionStatus occurrence={row} generated={generatedDates.has(row.plannedDate)} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{occurrenceNote(row) ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}
