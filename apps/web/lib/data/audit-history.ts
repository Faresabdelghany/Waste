// A row's history as the details sheet reads it (#291). The API's audit log
// answers one event per row a request touched, newest first; a person reads
// one entry per request — who, when, why — with a line for each row it
// touched: the row itself created, changed or deleted, or a row of one of its
// sets (a role's grant, an agreement's subscription) added, changed or
// removed. A line of the row's own create or delete says so alone; any other
// lists the columns that moved, in words, a reference named by the row it
// points at where the store holds that row, and the column naming the row
// itself — a set row's parent — left out, since the whole history is the
// row's. A period's end is said as its last day in, never the wire's first
// day out.
import type { AuditEvent } from "@waste/contracts/audit"
import { lastDayIn } from "@waste/domain/periods"
import { capitalised } from "@/lib/format/words"
import { statusLabel } from "@/lib/records/fields"

/** A column that moved: its label, and its value before and after in words, null where it had none. */
export type HistoryChange = { label: string; before: string | null; after: string | null }
export type HistoryLine = { what: string; changes: HistoryChange[] }
export type HistoryEntry = { key: string; when: string; who: string; reason: string | null; lines: HistoryLine[] }

export type HistoryReading = {
  /** A row's name by its server id, where the store holds it. */
  nameOf: (serverId: string) => string | undefined
  /** An event's instant as a person reads it: on its project's clock. */
  when: (recordedAt: string, event: AuditEvent) => string
  /**
   * The row's own column as its module's form asks it, where the form has a field of it: the field's label, and the label of each
   * option a value may be. A field the form calls something else than its column — an inspection's `outcome` is its Verdict — is
   * read as the form says it, never in the database's words.
   */
  fieldOf?: (column: string) => HistoryField | undefined
}

/** A form's field as the history reads a column through it. */
export type HistoryField = { label: string; options?: ReadonlyArray<{ value: string; label: string }> }

/** `container_id` → `containerId`: the form's id of a column. */
export const fieldIdOf = (column: string): string => column.replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase())

/** The fields of a form by the column each is the database's, for `fieldOf`. */
export function historyFieldsOf(fields: ReadonlyArray<{ id: string; label: string; options?: ReadonlyArray<{ value: string; label: string }> }>): (column: string) => HistoryField | undefined {
  const byId = new Map(fields.map((field) => [field.id, field]))
  return (column) => byId.get(fieldIdOf(column))
}

const tableWords = (table: string): string => table.replaceAll("_", " ")

/** `payer_customer_id` → "Payer customer": the database's spelling in words, a reference by what it names. */
function labelOf(column: string): string {
  return capitalised(column.replace(/_id$/, "").replaceAll("_", " "))
}

/** A `timestamptz` as the log spells it (`2026-12-11T16:08:41.706+00:00`): an instant, never a bare day. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$/

/** A day as the database keeps it, which a period's end is. */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** How a column's value reads: a reference by the row's name, a status in words, an instant on the project's clock as the entry's own. */
type Reading = { nameOf: HistoryReading["nameOf"]; instant: (value: string) => string }

function valueOf(column: string, value: unknown, { nameOf, instant }: Reading): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === "string") {
    if (column.endsWith("_id")) return nameOf(value) ?? value
    if (INSTANT.test(value)) return instant(value)
    // A period's `valid_to` is its first day out (ADR-0005); a person reads every end as its last day in, as the record's facts and forms do.
    if (column === "valid_to" && ISO_DAY.test(value)) return lastDayIn(value)
    return column === "status" ? statusLabel(value) : value
  }
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (typeof value === "number") return String(value)
  return JSON.stringify(value)
}

const OWN: Record<AuditEvent["action"], string> = { insert: "Created", update: "Changed", delete: "Deleted" }
const OF_A_SET: Record<AuditEvent["action"], string> = { insert: "Added", update: "Changed", delete: "Removed" }

function lineOf(event: AuditEvent, subject: { table: string; rowId: string }, reading: HistoryReading): HistoryLine {
  const values: Reading = { nameOf: reading.nameOf, instant: (value) => reading.when(value, event) }
  const own = event.table === subject.table && event.rowId === subject.rowId
  if (own && event.action !== "update") return { what: OWN[event.action], changes: [] }
  const changes = Object.entries(event.changed)
    .filter(([column, [before, after]]) => own || !(column.endsWith("_id") && (before === event.parentId || after === event.parentId) && event.parentId !== null))
    .map(([column, [before, after]]) => {
      // The row's own columns as its form asks them; a set's rows are other tables, which the form does not name.
      const field = own ? reading.fieldOf?.(column) : undefined
      const said = (value: unknown) => {
        const option = typeof value === "string" ? field?.options?.find((candidate) => candidate.value === value) : undefined
        return option?.label ?? valueOf(column, value, values)
      }
      return { label: field?.label ?? labelOf(column), before: said(before), after: said(after) }
    })
  return { what: own ? OWN.update : `${OF_A_SET[event.action]} ${tableWords(event.table)}`, changes }
}

/** Who made a change: the account's name, the system's where no person did, and a word for an account no longer here. */
function whoOf(actor: AuditEvent["actor"]): string {
  if (actor === null) return "System"
  return actor.fullName === "" ? "A removed account" : actor.fullName
}

/** The history of `subject`, one entry per request, newest first as the log answered it. */
export function historyEntriesOf(events: readonly AuditEvent[], subject: { table: string; rowId: string }, reading: HistoryReading): HistoryEntry[] {
  const entries = new Map<string, HistoryEntry>()
  for (const event of events) {
    const entry = entries.get(event.transactionId)
    const line = lineOf(event, subject, reading)
    if (entry === undefined) {
      entries.set(event.transactionId, { key: event.transactionId, when: reading.when(event.recordedAt, event), who: whoOf(event.actor), reason: event.reason, lines: [line] })
    } else {
      entry.lines.push(line)
    }
  }
  return [...entries.values()]
}
