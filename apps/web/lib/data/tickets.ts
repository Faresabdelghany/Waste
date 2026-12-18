// Tickets on the Pilot (Issue #182, slice 8 of #81, for #147): the forms
// Operate › Tickets offers once it reads the API — the office's New ticket,
// trimmed to what `TicketCreate` carries, the edit of a case's own words, and
// the dialogs of the commands that say something, the reply with the stop's
// record among them (M6 of #293) — and the list's categories, read off a row
// for the person looking.
//
// Every field id is a key the adapter reads (lib/api/records/tickets.ts):
// the create's `toCreateBody`, a command's `toBody`. The pickers name rows by
// web id — the project, the assignee (Users & roles), and what the ticket is
// about, each from its switched module — and a closed list by the wire's
// token, shown as a person reads it.
import { singleFilterValue, type FilterValueReaders } from "@/lib/prototype/business-filters"
import { pickupMissed } from "@waste/domain/execution/vocabulary"
import { DUE_BEFORE_OCCURRED, dueBeforeOccurred } from "@waste/domain/resolution/tickets"
import { BILLABLE_RESOLUTIONS, OFFICE_TICKET_SOURCES, OPEN_TICKET_STATUSES, TICKET_KINDS, TICKET_PRIORITIES, TICKET_RESOLUTIONS } from "@waste/domain/resolution/vocabulary"

import { moduleAt } from "@/lib/modules/keys"
import { statusLabel, statusToken, webIdOf } from "@/lib/records/fields"
import { workspaceHref } from "@/lib/data/workspace-href"
import { AGREEMENTS_MODULE } from "./agreements"
import { DRIVERS_MODULE } from "./allocations"
import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { formLabels } from "./business-form-records"
import { PRODUCTS_MODULE } from "./commercial"
import { CONTAINERS_MODULE, mintedRecord, ORGANISATION_MODULE } from "./containers"
import { CONTACTS_MODULE, NO_ONE, PROPERTIES_MODULE, SHARED_POINTS_MODULE } from "./properties"
import { PICKUPS_MODULE, ROUTES_MODULE } from "./routes"
import { TICKET_LOCATION } from "./ticket-location"
import { TICKET_TEAMS_MODULE } from "./ticket-teams"
import { ticketTypeFormFields, TICKET_TYPES_MODULE } from "./ticket-types"

/** Configure › Users & roles: the accounts a ticket is assigned to, where the access module is switched. */
export const ACCESS_MODULE = moduleAt("configure.access")

export const TICKETS_MODULE = moduleAt("operate.tickets")

/** Where a ticket listed outside its module opens (a route's Tickets tab): its row in Operate › Tickets, the one address its title and its Open link share. */
export function ticketHref(ticketId: string): string {
  return workspaceHref(TICKETS_MODULE, ticketId)
}

/** The fact a ticket record carries its label under (`T-1001`): never "Ticket", the table's title column's heading (#253). */
export const TICKET_NUMBER_FACT = "Number"

/** The fact a ticket record carries what its due date reads as under (O4 of #290), the list's SLA category. */
export const TICKET_SLA_FACT = "SLA"

/** The submitted value a ticket record carries its assignee's server id under, for the list's "Mine" (`/me`'s account). */
export const ASSIGNEE_ACCOUNT_KEY = "assigneeAccountId"

export const isOpenTicketStatus = (status: string): boolean => (OPEN_TICKET_STATUSES as readonly string[]).includes(status)

export const tokenOptions = (tokens: readonly string[]): BusinessFormOption[] => tokens.map((value) => ({ value, label: statusLabel(value) }))

/** The kinds whose words keep their hyphen, as the glossary and the seeded types spell them; every other kind reads as its token's words. */
const HYPHENATED_KINDS: Readonly<Record<string, string>> = { "fly-tipping": "Fly-tipping", "proof-follow-up": "Proof follow-up" }

/** A ticket kind as a person reads it: "Fly-tipping", "Proof follow-up", "Missed collection". */
export const ticketKindLabel = (kind: string): string => HYPHENATED_KINDS[kind] ?? statusLabel(kind)

/** The kinds as a picker offers them, each under its label. */
export const ticketKindOptions = (): BusinessFormOption[] => TICKET_KINDS.map((value) => ({ value, label: ticketKindLabel(value) }))

const project: BusinessFormField = { id: "projectId", label: "Project", type: "select", required: true, relation: ORGANISATION_MODULE }
const subject: BusinessFormField = { id: "subject", label: "Subject", type: "text", required: true }
const description: BusinessFormField = { id: "description", label: "Description", type: "textarea", required: true, description: "What happened, or what is asked." }
const kind: BusinessFormField = { id: "kind", label: "Kind", type: "select", required: true, options: ticketKindOptions() }
/** No type picked: blank, or the picker's None (#545 of #544). */
const UNTYPED = { fieldId: "ticketTypeId", oneOf: ["", NO_ONE] } as const
/** The company's type of case (#545 of #544): its kind and its fields come with it. */
const ticketType: BusinessFormField = {
  id: "ticketTypeId",
  label: "Type",
  type: "select",
  relation: TICKET_TYPES_MODULE,
  description: "The company's type of case: its kind comes with it, and the form asks for its fields. None to pick a kind, which opens its default type.",
}
/** The kind, asked only while no type is picked: a ticket opened by kind alone is of the kind's default type. */
const kindWithoutType: BusinessFormField = { ...kind, required: false, visibleWhen: UNTYPED, requiredWhen: UNTYPED }
const priority: BusinessFormField = { id: "priority", label: "Priority", type: "select", defaultValue: "none", options: tokenOptions(TICKET_PRIORITIES) }
/** Left blank on opening, the API takes the project's SLA for the kind and priority (O4 of #290). */
/** What a due before the ticket occurred is told (#728), and whether it does: the domain's rule, which the API holds too (#740). */
export { DUE_BEFORE_OCCURRED, dueBeforeOccurred }

const due: BusinessFormField = { id: "dueAt", label: "Due", type: "datetime", description: "On the project's clock. Left blank, the project's SLA for the kind and priority sets it." }
const assignee = (description?: string): BusinessFormField => ({ id: "assigneeUserAccountId", label: "Assignee", type: "select", relation: ACCESS_MODULE, description })

/**
 * The accounts `GET /ticket-assignees` answers for a project, as the Assign picker offers them (QA of the Pilot's demo): a role that works
 * tickets and reads no users — Customer Service, a Dispatcher — picks among them by name, each under the id chip the record and the
 * `assign` command name an account it has not loaded by (`user-<uuid>`).
 */
export function ticketAssigneeOptions(rows: ReadonlyArray<{ id: string; fullName: string }>): BusinessFormOption[] {
  return rows.map((row) => ({ value: webIdOf("user", row.id), label: row.fullName }))
}

/** What a ticket may be about, field by field, each from its module: the office's nine links — the parent case among them — the stop among its route's, and whether the stop's record may answer the case. */
export const TICKET_LINK_FIELDS: readonly BusinessFormField[] = [
  { id: "routeId", label: "Route", type: "select", relation: ROUTES_MODULE },
  {
    id: "pickupId",
    label: "Stop",
    type: "select",
    relation: PICKUPS_MODULE,
    description: "A stop of that route.",
  },
  {
    id: "answerFromRecord",
    label: "Answer from the stop's record",
    type: "checkbox",
    defaultValue: true,
    description: "A missed collection whose driver recorded the bin was not put out is answered with that record and completed as it opens. Clear it to open the case for the office to judge.",
  },
  { id: "containerId", label: "Container", type: "select", relation: CONTAINERS_MODULE },
  { id: "customerId", label: "Customer", type: "select", relation: CONTACTS_MODULE },
  { id: "propertyId", label: "Property", type: "select", relation: PROPERTIES_MODULE },
  { id: "sharedCollectionPointId", label: "Shared collection point", type: "select", relation: SHARED_POINTS_MODULE },
  { id: "agreementId", label: "Agreement", type: "select", relation: AGREEMENTS_MODULE },
  { id: "driverId", label: "Driver", type: "select", relation: DRIVERS_MODULE },
  // A sub-case (7.10 of #290): a ticket of the same project, which the API holds.
  { id: "parentTicketId", label: "Parent ticket", type: "select", relation: TICKETS_MODULE, description: "The case this one is part of; a ticket of the same project." },
]

/** New ticket on the Pilot: `TicketCreate`, and nothing the wire has no home for — no SLA, attachment or create-time message. The picked type's fields are `ticketFormFor`'s. */
export const TICKET_FORM: BusinessFormSchema = {
  key: "operate.tickets",
  mode: "create",
  recordKind: "Ticket",
  title: "New ticket",
  description: "Open a case for the office to resolve. A comment is written on the case once it exists, never at its creation.",
  submitLabel: "Open ticket",
  nameField: "subject",
  execution: { kind: "create-record", completionMessage: "Ticket opened." },
  validationRules: [{ type: "date-order", startField: "occurredAt", endField: "dueAt", allowSame: true, message: DUE_BEFORE_OCCURRED }],
  sections: [
    { id: "case", title: "Case", fields: [project, subject, description, ticketType, kindWithoutType, priority] },
    {
      id: "when",
      title: "Source and timing",
      fields: [
        { id: "source", label: "Opened via", type: "select", defaultValue: "office", options: tokenOptions(OFFICE_TICKET_SOURCES), description: "Where the case reached the office; the Driver App's are the consumer's." },
        { id: "occurredAt", label: "Occurred", type: "datetime", description: "When it happened, on the project's clock; now when blank." },
        due,
        assignee("Who works it; nobody when blank."),
        { id: "teamId", label: "Team", type: "select", relation: TICKET_TEAMS_MODULE, description: "The team it waits with. Left blank, the project's default team for the kind; None for no team." },
      ],
    },
    { id: "links", title: "What it is about", fields: [TICKET_LOCATION, ...TICKET_LINK_FIELDS] },
  ],
}

/** New ticket with the company's types' fields (#545 of #544): each type's shown while that type is picked, after the case. */
export function ticketFormFor(types: readonly BusinessRecord[]): BusinessFormSchema {
  const fields = ticketTypeFormFields(types)
  if (fields.length === 0) return TICKET_FORM
  const [caseSection, ...rest] = TICKET_FORM.sections
  return { ...TICKET_FORM, sections: [caseSection, { id: "type-fields", title: "Type fields", description: "What the picked type asks for.", fields }, ...rest] }
}

/** The links an open case may be moved to (#767): the office's nine, never whether the stop's record answers it, which is a create's alone. */
const EDITED_LINK_FIELDS = TICKET_LINK_FIELDS.filter((field) => field.id !== "answerFromRecord")

/** The form fields a ticket's link keys are: the record's submitted value each picker reads and writes. */
export const TICKET_LINK_KEYS: readonly string[] = EDITED_LINK_FIELDS.map((field) => field.id)

/** Edit case: the case's own words, its point (M12 of #293) and what it is about (#767); its kind, type, priority, due and team change in place in the details. */
export const TICKET_EDIT_FORM: BusinessFormSchema = {
  key: "operate.tickets",
  mode: "action",
  recordKind: "Ticket",
  title: "Edit case",
  description: "The subject, the description, where the case is and what it is about. The kind, type, priority, due and team change in the details; the status moves by the ticket's commands, never here.",
  submitLabel: "Save",
  execution: { kind: "append-event", completionMessage: "Ticket saved." },
  sections: [
    { id: "case", title: "Case", fields: [subject, description, TICKET_LOCATION] },
    { id: "links", title: "What it is about", fields: EDITED_LINK_FIELDS },
  ],
}

/** The words a refusal of a ticket's body names each field by (#767): the forms' labels, a link under its wire path too (`links.pickupId` is Stop). */
export const TICKET_LABELS = formLabels(TICKET_FORM, Object.fromEntries(TICKET_LINK_KEYS.map((key) => [`links.${key}`, key])))

/** The commands that say something, each a dialog; `start` is sent as it stands. */
export type TicketCommandWithForm = "assign" | "wait" | "hold" | "complete" | "reject" | "reopen"

const commandForm = (title: string, description: string, submitLabel: string, fields: readonly BusinessFormField[]): BusinessFormSchema => ({
  key: "operate.tickets",
  mode: "action",
  recordKind: "Ticket",
  title,
  description,
  submitLabel,
  sections: [{ id: "command", title, fields }],
  execution: { kind: "append-event", completionMessage: `${title} recorded.` },
})

const note = (label: string, required: boolean): BusinessFormField => ({ id: "note", label, type: "textarea", required })
const RECOLLECTED = { fieldId: "resolution", oneOf: ["recollected"] } as const
/** The resolutions whose work Finance charges for (#291 C3): what a completion's product goes with. */
const BILLABLE = { fieldId: "resolution", oneOf: [...BILLABLE_RESOLUTIONS] } as const

/** Each command's dialog, its fields the keys its `toBody` reads. */
export const TICKET_COMMAND_FORMS: Readonly<Record<TicketCommandWithForm, BusinessFormSchema>> = {
  assign: commandForm("Assign", "Who works the case: an account working in the ticket's project. None takes it off everyone.", "Assign", [assignee(), note("Note", false)]),
  wait: commandForm("Waiting for the customer", "The case waits on the customer; say for what.", "Set waiting", [note("Waiting for", true)]),
  hold: commandForm("Put on hold", "The case waits on the office; say for what.", "Put on hold", [note("Held for", true)]),
  complete: commandForm("Complete", "What the case ended in. A re-collection rides on a route of the project that has not ended, and may name the stop of it the office added for it — both made in Route Studio, never here. A re-collection or a service may name the product its work is charged at.", "Complete", [
    { id: "resolution", label: "Resolution", type: "select", required: true, options: tokenOptions(TICKET_RESOLUTIONS) },
    { id: "recollectionRouteId", label: "Re-collection route", type: "select", relation: ROUTES_MODULE, visibleWhen: RECOLLECTED, requiredWhen: RECOLLECTED, description: "The routes that have not ended." },
    { id: "recollectionPickupId", label: "Re-collection stop", type: "select", relation: PICKUPS_MODULE, visibleWhen: RECOLLECTED, description: "A stop on that route, planned or collected: the one the office added for it. None names the route alone." },
    { id: "productId", label: "Charged at", type: "select", relation: PRODUCTS_MODULE, visibleWhen: BILLABLE, description: "A product of the ticket's project, never one sold by the month. None takes the charge Settings › Tickets › Charges sets for its type, else its kind." },
    note("How it was resolved", true),
  ]),
  reject: commandForm("Reject", "The case is not taken; the reason goes into its history.", "Reject", [{ id: "reason", label: "Reason", type: "textarea", required: true }]),
  reopen: commandForm("Reopen", "A closed case opens again; say why.", "Reopen", [note("Why it is reopened", true)]),
}

/**
 * The stops a completion's re-collection may name (#111): the picked route's
 * that are planned or collected, by the stops module's records, after None —
 * the route alone; only None until a route is picked.
 */
export function recollectionStopOptions(stops: readonly BusinessRecord[], routeWebId: string | undefined): BusinessFormOption[] {
  // A repair or a wash collects nothing (O3 of #290), so it is no re-collection.
  const empties = (stop: BusinessRecord) => (stop.submittedValues?.service ?? "empty") === "empty"
  const ofRoute = routeWebId === undefined || routeWebId === "" ? [] : stops.filter((stop) => stop.submittedValues?.routeId === routeWebId && !pickupMissed(String(stop.submittedValues?.status ?? "")) && empties(stop))
  return [{ value: NO_ONE, label: "None: the route alone" }, ...ofRoute.map((stop) => ({ value: stop.id, label: stop.status === "Planned" ? stop.name : `${stop.name} · ${stop.status}` }))]
}

export function ticketStopOptions(stops: readonly BusinessRecord[], routeWebId: string | undefined): BusinessFormOption[] {
  const ofRoute = routeWebId === undefined || routeWebId === "" || routeWebId === NO_ONE ? [] : stops.filter((stop) => stop.submittedValues?.routeId === routeWebId)
  return [{ value: NO_ONE, label: "None" }, ...ofRoute.map((stop) => ({ value: stop.id, label: `${stop.name} · ${stop.status}` }))]
}

/**
 * Reply with the record (M6 of #293): the reply quoting what the stop
 * recorded goes on the customer's thread as the details show it, the note
 * after it; an open case may be completed `answered` in the same step, a
 * closed one takes the reply alone.
 */
export function replyWithEvidenceForm(open: boolean): BusinessFormSchema {
  const fields: BusinessFormField[] = [note("Note after the record", false)]
  if (open) fields.push({ id: "complete", label: "Complete the case as answered", type: "checkbox", defaultValue: false })
  return commandForm("Reply with the record", "The customer is told what the stop recorded, in the words shown under Evidence, then your note. It is recorded on the customer's thread; sending it is not part of the Pilot.", "Record reply", fields)
}

/** A ticket the New ticket form made: the generic create path's id and kind, so the adapter owns it until the API's answer replaces it. `extra` rides along unseen — the alert a ticket answers. */
export function createTicketRecord(values: BusinessFormValues, { now, extra = {} }: { now: number; extra?: BusinessFormValues }): BusinessRecord {
  const name = typeof values.subject === "string" ? values.subject.trim() : ""
  return mintedRecord({ id: `operate-ticket-${now}`, name, status: "Open", recordKind: "Ticket", values: { ...values, ...extra } })
}

export function updateTicketRecord(record: BusinessRecord, values: BusinessFormValues): BusinessRecord {
  const name = typeof values.subject === "string" && values.subject.trim() !== "" ? values.subject.trim() : record.name
  return { ...record, name, submittedValues: { ...record.submittedValues, ...values } }
}

/**
 * New sub-ticket (7.10 of #290): New ticket opened on the parent's project,
 * naming the parent, its kind and priority taken over for the office to
 * change. The words are the sub-case's own.
 */
export function subTicketValues(parent: BusinessRecord): BusinessFormValues {
  const value = (key: string) => (typeof parent.submittedValues?.[key] === "string" ? (parent.submittedValues[key] as string) : "")
  const projectId = value("projectId") || parent.projectIds?.[0] || ""
  return { projectId, parentTicketId: parent.id, ...(value("kind") === "" ? {} : { kind: value("kind") }), ...(value("priority") === "" ? {} : { priority: value("priority") }) }
}

/** The number a ticket reads by, for ordering: a row the API has not numbered yet sorts last. */
const numberOf = (record: BusinessRecord): number => {
  const digits = /\d+/.exec(record.facts[TICKET_NUMBER_FACT] ?? "")
  return digits === null ? Number.POSITIVE_INFINITY : Number(digits[0])
}

export function subTicketsOf(tickets: readonly BusinessRecord[], parentWebId: string): BusinessRecord[] {
  return tickets.filter((record) => record.submittedValues?.parentTicketId === parentWebId).sort((a, b) => numberOf(a) - numberOf(b))
}

/** A sub-ticket is opened under an open case; a closed one is reopened first. */
export const offersSubTicket = (status: string): boolean => isOpenTicketStatus(status)

/**
 * "Open" or "Closed": a ticket's status read as the switch the list opens on —
 * the row's own status, so a row the API has not answered yet (one made this
 * session, the fixtures a failed load falls back on) reads as it shows; the
 * fixtures' Created folds into open, as it did on the wire.
 */
export const opennessOf = (record: Pick<BusinessRecord, "status">): "Open" | "Closed" => {
  const token = statusToken(record.status)
  return token === "created" || isOpenTicketStatus(token) ? "Open" : "Closed"
}

export const MINE = "Mine"

/**
 * The tickets list's categories on the Pilot (#147), read off a row for the
 * person looking: open or closed, the status, the kind, the priority, the
 * assignee — "Mine" among the values where the ticket is `/me`'s account's —
 * the team it waits with (O30 of #290) — with Open and an Assignee of
 * Unassigned, the team's queue, which anyone with the tickets grant takes
 * from — where it came from, and what its due date reads as (O4 of #290:
 * overdue, on track, met, breached or none). The configured type is no
 * category: the wire has none.
 */
export function ticketListReaders(accountId: string | null): FilterValueReaders {
  return {
    openness: (record) => [opennessOf(record)],
    statuses: (record) => [record.status],
    kinds: (record) => singleFilterValue(record.facts.Kind),
    priorities: (record) => singleFilterValue(record.facts.Priority),
    assignees: (record) => [...singleFilterValue(record.facts.Assignee), ...(accountId !== null && record.submittedValues?.[ASSIGNEE_ACCOUNT_KEY] === accountId ? [MINE] : [])],
    teams: (record) => singleFilterValue(record.facts.Team),
    sources: (record) => singleFilterValue(record.facts["Opened via"]),
    sla: (record) => singleFilterValue(record.facts[TICKET_SLA_FACT]),
  }
}

export const TICKET_LIST_INITIAL = { openness: ["Open"] }
