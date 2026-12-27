// A record's `context` joins the facts its list is read by — a pickup's route
// and waste fraction — into one line, which a card, a search answer and a
// details header show whole. A table draws each on its own: the module's
// `contextColumns` name them, and the table, its export, its grouping and its
// View panel all read a cell here.
import type { BusinessRecord } from "@/lib/prototype/prototype-record"
import type { ContextColumn } from "@/lib/modules/spec"
import { partsOf } from "@/lib/records/parts"

const NOTHING = "—"

/** The facts a column stands for, which the module's table offers no second column of. */
export const factsOfColumn = (column: ContextColumn): readonly string[] => (column.part === undefined ? (column.facts ?? [column.label]) : [column.label])

function saidBy(record: Pick<BusinessRecord, "context" | "facts">, column: ContextColumn): string | undefined {
  if (column.part !== undefined) return partsOf(record.context)[column.part]
  for (const fact of factsOfColumn(column)) {
    const value = record.facts[fact]?.trim()
    if (value) return value
  }
  return undefined
}

/** What a row says in one of its context's columns, "—" where it says nothing. */
export const contextCell = (record: Pick<BusinessRecord, "context" | "facts">, column: ContextColumn): string => saidBy(record, column) ?? NOTHING

/** The context columns the view leaves shown, in the module's order. */
export const shownContextColumns = (columns: readonly ContextColumn[] | undefined, hidden: readonly string[]): readonly ContextColumn[] =>
  (columns ?? []).filter((column) => !hidden.includes(column.label))

/** What a row is grouped under by a label of the view's: the context column of that label, else the fact; blank where it says neither. */
export function groupedUnder(record: Pick<BusinessRecord, "context" | "facts">, label: string, columns: readonly ContextColumn[] | undefined): string {
  const column = columns?.find((candidate) => candidate.label === label)
  return (column === undefined ? record.facts[label]?.trim() : saidBy(record, column)) ?? ""
}
