// A row's history as the details sheet reads it (#291). The API's audit log
// answers one event per row a request touched, newest first; a person reads
// one entry per request — who, when, why — with a line for each row it
// touched: the row itself created, changed or deleted, or a row of one of its
// sets (a role's grant, a container's placement) added, changed or
// removed. A line of the row's own create or delete says so alone; any other
// lists the columns that moved, in words, a reference named by the row it
// points at where the store holds that row, and the column naming the row
// itself — a set row's parent — left out, since the whole history is the
// row's. A period's end is said as its last day in, never the wire's first
// day out. No value is shown in the wire's spelling: a token of the
// column's own closed list in words (as people spell it), a time of day
// without its seconds, and an id by the row it names — the change's own
// author where it names them — else as unnamed, never the uuid.
import type { AuditEvent } from "@waste/contracts/audit"
import * as access from "@waste/domain/access/vocabulary"
import * as audit from "@waste/domain/audit/vocabulary"
import * as days from "@waste/domain/days"
import * as execution from "@waste/domain/execution/vocabulary"
import * as finance from "@waste/domain/finance/vocabulary"
import * as imports from "@waste/domain/imports/vocabulary"
import * as inspections from "@waste/domain/inspections/vocabulary"
import * as messaging from "@waste/domain/messaging/vocabulary"
import * as notifications from "@waste/domain/notifications/vocabulary"
import * as outbox from "@waste/domain/outbox/vocabulary"
import { lastDayIn } from "@waste/domain/periods"
import * as planning from "@waste/domain/planning/vocabulary"
import * as registry from "@waste/domain/registry/vocabulary"
import * as resolution from "@waste/domain/resolution/vocabulary"
import { displayLicenceClass, isLicenceClassToken } from "@waste/domain/resources/licence"
import * as resources from "@waste/domain/resources/vocabulary"
import * as routing from "@waste/domain/routing/vocabulary"
import * as scaleHouse from "@waste/domain/scale-house/vocabulary"
import * as serviceProviders from "@waste/domain/service-providers/vocabulary"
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

/** `waste_fraction_id` → "Waste fraction": the database's spelling in words, a reference by what it names. */
function labelOf(column: string): string {
  return capitalised(column.replace(/_id$/, "").replaceAll("_", " "))
}

/** A row's id as the log spells it. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A `time` as the database keeps it, `09:00:00`: read to the minute. */
const TIME_OF_DAY = /^(\d{2}:\d{2}):\d{2}(\.\d+)?$/

/** What an id reads as where the reader holds no row of it. */
export const UNNAMED = "Unnamed"

/**
 * The closed list each enum column holds, by its name in any table (the database's `text({ enum })` columns): a value reads in
 * words only in a column known to hold that list, so free text that happens to equal a token stays as typed.
 */
const VOCABULARY_OF: Readonly<Record<string, ReadonlyArray<readonly string[]>>> = {
  account_kind: [access.USER_ACCOUNT_KINDS],
  action: [audit.AUDIT_ACTIONS, resources.ALLOCATION_ACTIONS],
  aggregate_kind: [outbox.OUTBOX_AGGREGATES],
  author: [execution.ROUTE_MESSAGE_AUTHORS],
  cancel_reason_code: [execution.ROUTE_CANCEL_REASON_CODES],
  channel: [messaging.MESSAGE_CHANNELS],
  command: [resolution.TICKET_COMMANDS],
  days: [days.SERVICE_DAYS],
  decision: [finance.WEIGHT_REVIEW_DECISIONS],
  edit_policy: [planning.SCHEME_EDIT_POLICIES],
  employment: [resources.EMPLOYMENT_TYPES],
  event: [notifications.NOTIFICATION_EVENTS],
  family: [routing.ROUTING_QUOTA_FAMILIES],
  fill_level: [execution.FILL_LEVELS],
  findings: [inspections.INSPECTION_FINDINGS],
  frequency: [planning.RECURRENCE_FREQUENCIES, planning.SEASON_FREQUENCIES],
  from_kind: [resources.STOCK_PLACE_KINDS],
  fuel: [resources.FUEL_TYPES],
  holiday_policy: [planning.HOLIDAY_POLICIES],
  input: [resolution.TICKET_FIELD_INPUTS],
  kind: [imports.IMPORT_KINDS, access.USER_ACCOUNT_KINDS, execution.DRIVER_COMMAND_KINDS, execution.PROOF_KINDS, registry.PROPERTY_KINDS, registry.TANK_KINDS, resolution.ALERT_KINDS, resolution.TICKET_ACTION_KINDS, resolution.TICKET_EVENT_KINDS, resolution.TICKET_KINDS, resources.DROP_OFF_POINT_KINDS, resources.STOCK_MOVEMENT_KINDS, resources.VEHICLE_KINDS, routing.PLAN_STOP_KINDS, serviceProviders.SERVICE_PROVIDER_ACTIVITY_KINDS],
  licence_class: [resources.LICENCE_CLASSES],
  min_severity: [resolution.ALERT_SEVERITIES],
  origin: [execution.PICKUP_ORIGINS],
  outcome: [imports.IMPORT_ROW_OUTCOMES, execution.COMMAND_OUTCOMES, inspections.FIELD_INSPECTION_OUTCOMES, registry.TANK_INSPECTION_OUTCOMES],
  outlet: [registry.TANK_OUTLETS],
  ownership: [registry.CONTAINER_OWNERSHIPS, resources.DEPOT_OWNERSHIPS, resources.UNLOADING_STATION_OWNERSHIPS, resources.VEHICLE_OWNERSHIPS],
  period: [resolution.COUNTING_PERIODS],
  priority: [resolution.TICKET_PRIORITIES],
  purpose: [planning.PLANNING_AREA_PURPOSES],
  reason: [execution.PICKUP_EXCEPTION_REASONS, execution.PICKUP_REASONS, resources.DRIVER_ABSENCE_REASONS, resources.VEHICLE_UNAVAILABILITY_REASONS],
  refusal_reason: [execution.UNLOAD_REFUSAL_REASONS],
  required_licence_class: [resources.LICENCE_CLASSES],
  requirement: [resolution.TICKET_FIELD_REQUIREMENTS],
  resolution: [resolution.TICKET_RESOLUTIONS],
  rule: [resolution.ALERT_RULES],
  service: [execution.PICKUP_SERVICES],
  service_days: [days.SERVICE_DAYS],
  service_type: [planning.SERVICE_TYPES],
  severity: [resolution.ALERT_SEVERITIES],
  solver: [routing.PLAN_SOLVERS],
  source: [execution.EXECUTION_SOURCES, resolution.ALERT_SOURCES, resolution.TICKET_SOURCES],
  status: [access.COMPANY_STATUSES, access.PROJECT_STATUSES, execution.CONTAMINANT_CODE_STATUSES, execution.OUTBOUND_LOAD_STATUSES, execution.PICKUP_STATUSES, execution.ROUTE_STATUSES, execution.WEIGHBRIDGE_TICKET_STATUSES, inspections.FIELD_INSPECTION_STATUSES, messaging.MESSAGE_STATUSES, planning.GENERATION_RUN_STATUSES, planning.ROUTE_SCHEME_STATUSES, registry.PROPERTY_STATUSES, resolution.ALERT_STATUSES, resolution.COUNTING_RULE_STATUSES, resolution.TEAM_STATUSES, resolution.TICKET_STATUSES, resolution.TICKET_TYPE_STATUSES, resources.ALLOCATION_STATUSES, resources.DECOMMISSION_REASON_STATUSES, resources.DEPOT_STATUSES, resources.DRIVER_STATUSES, resources.DROP_OFF_POINT_STATUSES, resources.MAINTENANCE_ORDER_STATUSES, resources.MAINTENANCE_PLAN_STATUSES, resources.VEHICLE_STATUSES, resources.WAREHOUSE_STATUSES, routing.PLAN_STATUSES, scaleHouse.SCALE_TICKET_STATUSES, scaleHouse.VEHICLE_TARE_STATUSES, serviceProviders.SERVICE_PROVIDER_ACTIVITY_STATUSES, serviceProviders.SERVICE_PROVIDER_STATUSES],
  stop_source: [planning.STOP_SOURCES],
  tare_source: [scaleHouse.TARE_SOURCES],
  ticket_kind: [resolution.TICKET_KINDS],
  to_kind: [resources.STOCK_PLACE_KINDS],
  treatment: [registry.WASTE_TREATMENTS],
  trigger: [planning.GENERATION_TRIGGERS],
  trip: [routing.PLAN_TRIPS],
  unmatched_reason: [execution.WEIGHBRIDGE_UNMATCHED_REASONS],
  visibility: [resolution.TICKET_VISIBILITIES],
  void_reason: [scaleHouse.SCALE_TICKET_VOID_REASONS],
  week_rotation: [planning.WEEK_ROTATIONS],
  weekday: [days.SERVICE_DAYS],
  weekend: [days.SERVICE_DAYS],
  window_warning: [routing.PLAN_STOP_WARNINGS],
}

/** A list people spell otherwise than a status: a licence class is "CE", never "Ce". */
const SPELLED: Readonly<Record<string, (token: string) => string>> = {
  licence_class: (token) => (isLicenceClassToken(token) ? displayLicenceClass(token) : token),
  required_licence_class: (token) => (isLicenceClassToken(token) ? displayLicenceClass(token) : token),
}

/** A token of the column's own list in words, else undefined. */
function tokenOf(column: string, value: string): string | undefined {
  if (!(VOCABULARY_OF[column]?.some((tokens) => tokens.includes(value)) ?? false)) return undefined
  return (SPELLED[column] ?? statusLabel)(value)
}

/** A `timestamptz` as the log spells it (`2026-12-11T16:08:41.706+00:00`): an instant, never a bare day. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$/

/** A day as the database keeps it, which a period's end is. */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** How a column's value reads: a reference by the row's name, a status in words, an instant on the project's clock as the entry's own. */
type Reading = { nameOf: HistoryReading["nameOf"]; instant: (value: string) => string; actor: AuditEvent["actor"] }

function valueOf(column: string, value: unknown, { nameOf, instant, actor }: Reading): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === "string") {
    // An id — a reference, or the account a `closed_by` names — by the row's name, the change's author by theirs, never the uuid.
    if (column.endsWith("_id") || UUID.test(value)) return nameOf(value) ?? (actor !== null && actor.id === value && actor.fullName !== "" ? actor.fullName : UNNAMED)
    if (INSTANT.test(value)) return instant(value)
    // A period's `valid_to` is its first day out (ADR-0005); a person reads every end as its last day in, as the record's facts and forms do.
    if (column === "valid_to" && ISO_DAY.test(value)) return lastDayIn(value)
    const time = TIME_OF_DAY.exec(value)
    if (time !== null) return time[1]
    return tokenOf(column, value) ?? (column === "status" ? statusLabel(value) : value)
  }
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (typeof value === "number") return String(value)
  return JSON.stringify(value)
}

const OWN: Record<AuditEvent["action"], string> = { insert: "Created", update: "Changed", delete: "Deleted" }
const OF_A_SET: Record<AuditEvent["action"], string> = { insert: "Added", update: "Changed", delete: "Removed" }

function lineOf(event: AuditEvent, subject: { table: string; rowId: string }, reading: HistoryReading): HistoryLine {
  const values: Reading = { nameOf: reading.nameOf, instant: (value) => reading.when(value, event), actor: event.actor }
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
