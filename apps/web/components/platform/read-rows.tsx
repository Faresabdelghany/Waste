import type { ReactNode } from "react"

/** A list as its read stands: `rows` null while it is out, `problem` the API's words where it was refused. */
export type RowsRead<T> = { rows: T[] | null; problem: string | null }

/**
 * A row's own read beside its commands — a container's ledger, an
 * allocation's history, a route's stops — told as the read stands: its
 * problem in the API's words, still reading, nothing to show, or the rows,
 * one line each (`useRowHistory` in use-command-support.ts answers the read).
 */
export function ReadRows<T>({ read, empty, label, testId, line }: { read: RowsRead<T>; empty: string; label: string; testId: string; line: (row: T, index: number) => ReactNode }) {
  if (read.problem !== null) return <p className="text-sm text-destructive-foreground">{read.problem}</p>
  if (read.rows === null) return <p className="text-sm text-muted-foreground">{label}</p>
  if (read.rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <ol className="divide-y divide-border/60 border-y border-border/60 text-sm" data-testid={testId}>
      {read.rows.map((row, index) => (
        <li key={index} className="py-2">
          {line(row, index)}
        </li>
      ))}
    </ol>
  )
}
