// Tickets on the prototype's records (Issue #182, slice 8 of #81, for #147):
// the cases of `operate.tickets` — the list, the office's create, the patch
// of a case's own fields, the seven commands and the comments. The wire
// shapes are the contracts' (`@waste/contracts/tickets`), imported as types
// so no zod reaches the bundle; the routes are apps/api/src/routes/tickets.ts.
//
// A ticket is `ticket-<uuid>` from the start: the fixtures' T-8831 is a
// fixture's number, never a server row's (the plan on #81, fixture ids (b)).
// Its label (`T-1001`) is the case's name in every sentence the API says, a
// fact of its own (`TICKET_NUMBER_FACT`), since the table's title column is
// already headed Ticket (#253); its subject is the row's name. The row's
// context is what the module's column heads it, Customer · property: the
// customer and the place the ticket names, each once, and nothing where it
// names neither; its other links are facts of their own, the route and the
// container among the table's columns.
//
// The status moves by command alone: `assign` moves the assignee and
// `start`, `wait`, `hold`, `complete`, `reject` and `reopen` the status
// (`ticketTransition`, @waste/domain/resolution/transitions, says which a
// status takes), so the adapter lists no `statuses` and a patch carries the
// case's own fields — subject, description, kind, priority, due — and never a
// status, the assignee, the source or the links the consumer set. Since #545
// of #544 a ticket names its Ticket Type, whose fields' values ride on the
// record as JSON (`TICKET_FIELD_VALUES_KEY`): a create names the picked type
// and the values its form holds for it, or the kind alone for the kind's
// default type, and a patch moves the type and sends the values an edit
// changed, a cleared one as null. A comment
// is appended to the history and changes nothing of the row: an action
// answering the event (`commentOnTicket`), not a command. A reply with the
// stop's record (M6 of #293) is a command, since it may complete the case:
// the API answers the ticket with its history, which replaces the row.
//
// Relations by web id through the store's resolver, the nine links each
// under its module's prefix: a route and a pickup (#179), a container (5b),
// a property and a shared point (9b), a customer, an agreement (9a), a
// driver (5a) and the parent ticket, by name once loaded and as an id chip
// until then; the assignee is a User Account of Users & roles. The assignee's
// server id rides beside its web id (`ASSIGNEE_ACCOUNT_KEY`), since what the
// list's "Mine" compares with is `/me`'s account, a server id.
import type { FlatPoint } from "@waste/contracts/geojson"
import type { EvidenceProof, StopEvidence, Ticket, TicketDetail, TicketEvent, TicketEvidence, TicketLinks, TicketNames } from "@waste/contracts/tickets"
import { aheadOfClock } from "@waste/domain/execution/commands"
import { slaStateOf, type SlaState } from "@waste/domain/resolution/sla"
import { OCCURRED_NOT_AHEAD } from "@waste/domain/resolution/tickets"
import { ticketTransition } from "@waste/domain/resolution/transitions"
import { isBillableResolution, OFFICE_TICKET_SOURCES, TICKET_COMMANDS, TICKET_KINDS, TICKET_PRIORITIES, TICKET_RESOLUTIONS, TICKET_VISIBILITIES, type TicketCommand, type TicketResolution, type TicketStatus } from "@waste/domain/resolution/vocabulary"

import { isAgreementRecord } from "@/lib/data/agreements"
import { type BusinessRecord } from "@/lib/data/business-modules"
import { isPropertyRecord, isSharedPointRecord, NO_ONE } from "@/lib/data/properties"
import { TICKET_TEAM_PREFIX, TICKET_TYPE_PREFIX } from "@/lib/modules/configure"
import { fieldValuesFromForm } from "@/lib/data/ticket-types"
import { A_POINT, LOCATION_FACT, pointFromText, pointText, TICKET_LOCATION_FIELD } from "@/lib/data/ticket-location"

import { command, create, get, listAll, patch } from "../client"
import { patchOf, said, type Client, type CommandInput, type MappingContext, type RecordAction, type RecordCommand, type RecordFields, type ResourceAdapter, type ServerModule } from "./adapter"
import { isLocalRefusal, ofKind, statusLabel, statusToken, typed, type LocalRefusal } from "@/lib/records/fields"
import { ASSIGNEE_ACCOUNT_KEY, DUE_BEFORE_OCCURRED, dueBeforeOccurred, isOpenTicketStatus, TICKET_LABELS, TICKET_NUMBER_FACT, TICKET_SLA_FACT, ticketKindLabel, TICKETS_MODULE } from "@/lib/data/tickets"
import { projectTimezoneOf } from "./clock"
import { instantOn, shownOn, wallClockIn } from "@/lib/format/clock"
import { containerAdapter } from "./containers"
import { driverAdapter } from "./fleet"
import { isCompanyRecord, userAdapter } from "./organisation"
import { pickupAdapter } from "./pickups"
import { projectServerIdOf, referenced, refusal } from "./places"
import { productAdapter } from "./pricing"
import { isTicketTeamRecord } from "./ticket-teams"
import { isTicketTypeRecord } from "./ticket-types"
import { referencedServerId, webIdVia } from "./references"
import { customerAdapter } from "./registry"
import { routeAdapter } from "./routes"
import type { ActionOutcome, SendAction } from "./server-records"

export const TICKET_PREFIX = "ticket"

/** What a due date reads as, in a person's words: an open case before its due date is on track. */
export const SLA_STATE_LABELS: Readonly<Record<SlaState, string>> = { overdue: "Overdue", due: "On track", met: "Met", breached: "Breached", none: "No due date" }

/** What opening a ticket is told, on the row the write left (#283): its number once the API has answered with it, as every other ticket toast names it; its subject only where that row is not known. A missed collection its stop's record answered (M6 of #293) comes back completed, and says so. */
export function ticketOpened(record: Pick<BusinessRecord, "name" | "facts" | "status">): { title: string; description: string } {
  const number = record.facts[TICKET_NUMBER_FACT]
  if (number !== undefined && statusToken(record.status) === "completed") return { title: "Ticket answered", description: `${number} was answered with the stop's record; the reply is on the customer's thread.` }
  return { title: "Ticket opened", description: number === undefined ? `${record.name} is open; its number follows from the API.` : `${number} is open.` }
}

/** The links the module's "Customer · property" column shows, in its order: whom and where a case is about. */
const CONTEXT_LINKS: ReadonlyArray<keyof TicketLinks> = ["customerId", "propertyId", "sharedCollectionPointId"]

/** The submitted value a ticket record carries its type's fields' values under (#545 of #544): the wire's object as JSON, which an edit of the fields replaces and the patch reads the change of. */
export const TICKET_FIELD_VALUES_KEY = "fieldValuesJson"

export const ASSIGN_TICKET = "assign"
export type TicketCommandName = typeof ASSIGN_TICKET | TicketCommand

/** The comment, an action on the ticket answering its history row. */
export const COMMENT_ON_TICKET = "comment"

/** The reply quoting the stop's record, a command: with `complete` it closes the case `answered`. */
export const REPLY_WITH_EVIDENCE = "reply-with-evidence"

export const isTicketRecord = ofKind(TICKET_PREFIX, ["Ticket"])

/** A customer of the contacts module, a person or an organisation, never the tenant's own company. */
const isCustomer = (record: BusinessRecord) => customerAdapter.owns(record) && !isCompanyRecord(record)

/** What a ticket is about, link by link: the body's key, the id chip's prefix, the fact it is shown under, and the rule a loaded row is held to — its module adapter's own. */
export const TICKET_LINKS: ReadonlyArray<readonly [keyof TicketLinks, string, string, (record: BusinessRecord) => boolean]> = [
  ["routeId", "route", "Route", routeAdapter.owns],
  ["pickupId", "pickup", "Pickup", pickupAdapter.owns],
  ["containerId", "asset", "Container", containerAdapter.owns],
  ["propertyId", "property", "Property", isPropertyRecord],
  ["sharedCollectionPointId", "shared-point", "Shared point", isSharedPointRecord],
  ["customerId", "customer", "Customer", isCustomer],
  ["agreementId", "agreement", "Agreement", isAgreementRecord],
  ["driverId", "driver", "Driver", driverAdapter.owns],
  ["parentTicketId", TICKET_PREFIX, "Parent ticket", isTicketRecord],
]

/** The links a ticket's body may name. The office's forms ask for five of them (`TICKET_LINK_KEYS`), the stop among its route's (M6 of #293); the customer, the agreement, a shared collection point and a parent are sent only where a record carries one. */
export const OFFICE_TICKET_LINKS = TICKET_LINKS

function projectOf(projectId: string, context: MappingContext): { webId: string; name?: string; timezone?: string } {
  const record = context.resolve.byServerId(projectId)
  const { webId, name } = referenced(context, "project", projectId)
  return { webId, name, timezone: record === undefined ? undefined : typed(record, "timezone") }
}

/**
 * The name a ticket shows for a row it names: the row's own where the store holds it, else the name the API
 * answered the ticket with (`names`), which reaches a role that reads none of those modules — Customer Service
 * reads no users and no containers — and only then "…" or "—" (`unnamed`), never its id chip (#720).
 */
export function ticketNameOf(context: MappingContext, names: TicketNames | undefined, prefix: string, serverId: string): string {
  const row = referenced(context, prefix, serverId)
  return row.name ?? names?.[serverId] ?? row.label
}

/** The name the API answered a ticket with for a person its history names; undefined where it named none (an API before the names, or a provider's view of the office's staff). */
export function ticketPersonName(answered: { names?: TicketNames }, serverId: string): string | undefined {
  return answered.names?.[serverId]
}

/** A ticket as the API answers it, with the names of what it names; an outbox event's ticket carries none. */
export type TicketAnswered = Ticket & { names?: TicketNames }

export function toTicketRecord(ticket: TicketAnswered, context: MappingContext): RecordFields {
  const project = projectOf(ticket.projectId, context)
  const named = (prefix: string, serverId: string) => ticketNameOf(context, ticket.names, prefix, serverId)
  const assignee = ticket.assigneeUserAccountId === null ? undefined : named("user", ticket.assigneeUserAccountId)
  const links = TICKET_LINKS.flatMap(([key, prefix, fact]) => {
    const serverId = ticket.links[key]
    return serverId === null ? [] : [{ key, fact, webId: webIdVia(context, prefix, serverId), name: named(prefix, serverId) }]
  })
  const facts: Record<string, string> = {
    [TICKET_NUMBER_FACT]: ticket.label,
    Kind: ticketKindLabel(ticket.kind),
    // Its type (#545 of #544), by name once the types are loaded; none on an event the outbox took before them.
    ...(ticket.ticketTypeId === null ? {} : { Type: named(TICKET_TYPE_PREFIX, ticket.ticketTypeId) }),
    Priority: statusLabel(ticket.priority),
    Assignee: assignee ?? "Unassigned",
    // The team it waits with (O30 of #290), by name once the teams are loaded; the list's Team category reads it.
    Team: ticket.teamId === null ? "No team" : named(TICKET_TEAM_PREFIX, ticket.teamId),
    // The wire's source under a fact of its own: the fixtures' "Source" is another vocabulary.
    "Opened via": statusLabel(ticket.source),
    Occurred: shownOn(ticket.occurredAt, project.timezone),
    Due: ticket.dueAt === null ? "None" : shownOn(ticket.dueAt, project.timezone),
    // As the list was read: a ticket that falls due while the list is open reads overdue at the next read.
    [TICKET_SLA_FACT]: SLA_STATE_LABELS[slaStateOf(ticket, context.now ?? new Date())],
    ...(project.name === undefined ? {} : { Project: project.name }),
  }
  for (const link of links) facts[link.fact] = link.name
  // Where the case is (M12 of #293): fly-tipping's point, which a clearance booked for it drives to.
  if (ticket.location !== null) facts[LOCATION_FACT] = pointText(ticket.location)
  if (ticket.resolution !== null) facts.Resolution = statusLabel(ticket.resolution)
  // The product its completion named its work charged at (#291 C3); none when the type's or the kind's charge applies.
  if (ticket.chargeProductId !== null) facts["Charged at"] = named("product", ticket.chargeProductId)
  if (ticket.recollectionRouteId !== null) facts["Re-collection route"] = named("route", ticket.recollectionRouteId)
  if (ticket.recollectionPickupId !== null) facts["Re-collection stop"] = named("pickup", ticket.recollectionPickupId)
  // The stop the office booked to answer it (O3c of #290): the latest booking.
  if (ticket.bookedRouteId !== null) facts["Booked route"] = named("route", ticket.bookedRouteId)
  if (ticket.bookedPickupId !== null) facts["Booked stop"] = named("pickup", ticket.bookedPickupId)
  if (ticket.closedAt !== null) facts.Closed = shownOn(ticket.closedAt, project.timezone)
  const linked = Object.fromEntries(TICKET_LINKS.map(([key, prefix]) => [key, ticket.links[key] === null ? "" : webIdVia(context, prefix, ticket.links[key] as string)]))
  return {
    name: ticket.subject,
    context: CONTEXT_LINKS.flatMap((key) => links.find((link) => link.key === key)?.name ?? []).join(" · "),
    status: statusLabel(ticket.status),
    owner: assignee ?? "Unassigned",
    value: ticket.dueAt === null ? "No due date" : `Due ${shownOn(ticket.dueAt, project.timezone)}`,
    description: ticket.description,
    related: links.map((link) => `${link.fact} ${link.name}`),
    facts,
    projectIds: [project.webId],
    recordKind: "Ticket",
    submittedValues: {
      projectId: project.webId,
      label: ticket.label,
      subject: ticket.subject,
      description: ticket.description,
      kind: ticket.kind,
      ticketTypeId: ticket.ticketTypeId === null ? "" : webIdVia(context, TICKET_TYPE_PREFIX, ticket.ticketTypeId),
      [TICKET_FIELD_VALUES_KEY]: JSON.stringify(ticket.fieldValues),
      priority: ticket.priority,
      source: ticket.source,
      status: ticket.status,
      occurredAt: wallClockIn(ticket.occurredAt, project.timezone),
      dueAt: ticket.dueAt === null ? "" : wallClockIn(ticket.dueAt, project.timezone),
      assigneeUserAccountId: ticket.assigneeUserAccountId === null ? "" : webIdVia(context, "user", ticket.assigneeUserAccountId),
      [ASSIGNEE_ACCOUNT_KEY]: ticket.assigneeUserAccountId ?? "",
      teamId: ticket.teamId === null ? NO_ONE : webIdVia(context, TICKET_TEAM_PREFIX, ticket.teamId),
      ...linked,
      [TICKET_LOCATION_FIELD]: ticket.location === null ? "" : pointText(ticket.location),
      resolution: ticket.resolution ?? "",
      recollectionRouteId: ticket.recollectionRouteId === null ? "" : webIdVia(context, "route", ticket.recollectionRouteId),
      recollectionPickupId: ticket.recollectionPickupId === null ? "" : webIdVia(context, "pickup", ticket.recollectionPickupId),
      bookedRouteId: ticket.bookedRouteId === null ? "" : webIdVia(context, "route", ticket.bookedRouteId),
      bookedPickupId: ticket.bookedPickupId === null ? "" : webIdVia(context, "pickup", ticket.bookedPickupId),
    },
  }
}

function tokenIn(record: BusinessRecord, key: string, tokens: readonly string[], sentence: string): string | undefined | LocalRefusal {
  const text = typed(record, key)
  if (text === undefined) return undefined
  const token = statusToken(text)
  return tokens.includes(token) ? token : refusal(key, sentence)
}

function instantIn(record: BusinessRecord, key: string, timezone: string | undefined, sentence: string): string | undefined | LocalRefusal {
  const text = typed(record, key)
  if (text === undefined) return undefined
  return instantOn(text, timezone) ?? refusal(key, sentence)
}

function linkOf(record: BusinessRecord, key: string, prefix: string, fact: string, owns: (record: BusinessRecord) => boolean, context: MappingContext): string | undefined | LocalRefusal {
  const webId = typed(record, key)
  if (webId === undefined || webId === NO_ONE) return undefined
  const noun = fact.toLowerCase()
  return referencedServerId(webId, prefix, context, { owns }) ?? refusal(key, `Pick ${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun} the API holds`)
}

function routeOfStop(stopServerId: string, context: MappingContext): string | undefined {
  const routeWebId = context.resolve.byServerId(stopServerId)?.submittedValues?.routeId
  return typeof routeWebId === "string" && routeWebId !== "" ? context.resolve.serverIdOf(routeWebId) : undefined
}

/**
 * The project a ticket is opened in, as a server id: the office's, a project
 * the organisation module holds; a Service Provider's (#291 C24), its route's
 * project, which it reads by the id chip its route names since it reads no
 * project (`projectServerIdOf`, then the chip).
 */
function ticketProjectOf(record: BusinessRecord, context: MappingContext): string | LocalRefusal {
  const loaded = projectServerIdOf(record, context)
  if (!isLocalRefusal(loaded)) return loaded
  const webId = typed(record, "projectId") ?? record.projectIds?.[0]
  return (webId === undefined ? undefined : referencedServerId(webId, "project", context)) ?? loaded
}

/** Whether a loaded row is an alert — the alerts' own rule, spelled here since their adapter is built on this one's. */
const isAlertRecord = ofKind("alert", ["Alert"])

function assigneeOf(webId: string | undefined, key: string, context: MappingContext): string | null | LocalRefusal {
  if (webId === undefined || webId === NO_ONE) return null
  return referencedServerId(webId, "user", context, { owns: userAdapter.owns }) ?? refusal(key, "Pick an account the API holds")
}

const KIND_SENTENCE = `Pick a kind the API knows: ${TICKET_KINDS.join(", ")}`
const PRIORITY_SENTENCE = `Pick a priority the API knows: ${TICKET_PRIORITIES.join(", ")}`
const SOURCE_SENTENCE = `Pick where the case came from: ${OFFICE_TICKET_SOURCES.join(", ")}`
const A_TIME = "Give the time as a date and a time"

/**
 * `POST /tickets` from the office's form: the project, the case's words, its
 * kind and priority, when it happened and when it is due on the project's
 * clock, who works it, what it is about, and the alert it answers (`alertId`,
 * the alert's Open ticket). New ticket asks for no source, team or point, so
 * the API's own stand — `office`, the project's default team, none — and a
 * record that carries one is sent as it reads.
 */
export function toTicketCreateBody(record: BusinessRecord, context: MappingContext): unknown | LocalRefusal {
  const projectId = ticketProjectOf(record, context)
  if (isLocalRefusal(projectId)) return projectId
  const subject = typed(record, "subject") ?? (record.name.trim() === "" ? undefined : record.name.trim())
  if (subject === undefined) return refusal("subject", "A ticket needs a subject")
  const description = typed(record, "description")
  if (description === undefined) return refusal("description", "Say what the case is about")
  // Its type (#545 of #544), whose kind it takes and whose fields' values it carries; or, with none picked, its kind's default type.
  const type = ticketTypeOf(record, context)
  if (isLocalRefusal(type)) return type
  const kind = type === undefined ? tokenIn(record, "kind", TICKET_KINDS, KIND_SENTENCE) : undefined
  if (type === undefined && kind === undefined) return refusal("kind", "Pick the type or the kind of case")
  if (isLocalRefusal(kind)) return kind
  const priority = tokenIn(record, "priority", TICKET_PRIORITIES, PRIORITY_SENTENCE)
  if (isLocalRefusal(priority)) return priority
  const source = tokenIn(record, "source", OFFICE_TICKET_SOURCES, SOURCE_SENTENCE)
  if (isLocalRefusal(source)) return source
  const timezone = projectTimezoneOf(record, context)
  const occurredAt = instantIn(record, "occurredAt", timezone, A_TIME)
  if (isLocalRefusal(occurredAt)) return occurredAt
  // A case is recorded once it has happened (#767): the API's bound, its skew allowed, told in its words.
  if (occurredAt !== undefined && aheadOfClock(new Date(occurredAt), context.now ?? new Date())) return refusal("occurredAt", OCCURRED_NOT_AHEAD)
  const dueAt = instantIn(record, "dueAt", timezone, A_TIME)
  if (isLocalRefusal(dueAt)) return dueAt
  // Both on the project's clock as typed, so the wall-clock strings compare as the instants do.
  if (dueBeforeOccurred(typed(record, "dueAt"), typed(record, "occurredAt"))) return refusal("dueAt", DUE_BEFORE_OCCURRED)
  const assignee = assigneeOf(typed(record, "assigneeUserAccountId"), "assigneeUserAccountId", context)
  if (isLocalRefusal(assignee)) return assignee
  const team = teamOf(typed(record, "teamId"), context)
  if (isLocalRefusal(team)) return team
  const links: Record<string, string> = {}
  for (const [key, prefix, fact, owns] of OFFICE_TICKET_LINKS) {
    const serverId = linkOf(record, key, prefix, fact, owns, context)
    if (isLocalRefusal(serverId)) return serverId
    if (serverId !== undefined) links[key] = serverId
  }
  // A stop is named with its route, and one picked before the route was changed is another route's: refused here as the contracts and the API would.
  if (links.pickupId !== undefined) {
    const stopRouteId = routeOfStop(links.pickupId, context)
    if (links.routeId === undefined || (stopRouteId !== undefined && stopRouteId !== links.routeId)) return refusal("pickupId", "Pick a stop on the ticket's route")
  }
  const alertId = linkOf(record, "alertId", "alert", "Alert", isAlertRecord, context)
  if (isLocalRefusal(alertId)) return alertId
  const location = locationOf(record)
  if (isLocalRefusal(location)) return location
  return {
    projectId,
    subject,
    description,
    ...(type === undefined ? { kind } : { ticketTypeId: type.serverId, fieldValues: fieldValuesFromForm(type.record, record.submittedValues ?? {}) }),
    ...(priority === undefined ? {} : { priority }),
    ...(source === undefined ? {} : { source }),
    ...(occurredAt === undefined ? {} : { occurredAt }),
    ...(dueAt === undefined ? {} : { dueAt }),
    ...(assignee === null ? {} : { assigneeUserAccountId: assignee }),
    // Blank leaves it to the project's default team for the kind; the picker's None is none.
    ...(team === undefined ? {} : { teamId: team }),
    ...(Object.keys(links).length === 0 ? {} : { links }),
    ...(location === null ? {} : { location }),
    ...(alertId === undefined ? {} : { alertId }),
    // The API answers a missed collection its stop's record answers unless told not to (M6 of #293): only the opt-out goes out.
    ...(record.submittedValues?.answerFromRecord === false ? { answerFromRecord: false } : {}),
  }
}

/**
 * The ticket type a record names (#545 of #544), by server id: undefined for
 * blank or the picker's None, a refusal for a type the API does not hold. A
 * type of a role that reads no types is named by the id its web id carries, as
 * a team's is, so a ticket's patch never waits on the types being read.
 */
function ticketTypeIdOf(record: BusinessRecord, context: MappingContext): string | undefined | LocalRefusal {
  const webId = typed(record, "ticketTypeId")
  if (webId === undefined || webId === NO_ONE) return undefined
  return referencedServerId(webId, TICKET_TYPE_PREFIX, context, { owns: isTicketTypeRecord }) ?? refusal("ticketTypeId", "Pick a ticket type the API holds")
}

/** The ticket type a create names, with its record for the fields its form asked for: a type is picked from the loaded ones, so a create names one the store holds. */
function ticketTypeOf(record: BusinessRecord, context: MappingContext): { serverId: string; record: BusinessRecord } | undefined | LocalRefusal {
  const serverId = ticketTypeIdOf(record, context)
  if (serverId === undefined || isLocalRefusal(serverId)) return serverId
  const type = context.resolve.byServerId(serverId)
  return type === undefined ? refusal("ticketTypeId", "Pick a ticket type the API holds") : { serverId, record: type }
}

/** The values a ticket's record carries (#545 of #544): the wire's object, kept as JSON. */
export function ticketFieldValuesOf(record: Pick<BusinessRecord, "submittedValues">): Record<string, unknown> {
  const json = record.submittedValues?.[TICKET_FIELD_VALUES_KEY]
  if (typeof json !== "string" || json === "") return {}
  try {
    const parsed: unknown = JSON.parse(json)
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** What an edit changed of the values: each value set where it moved, null where it was cleared; null for no change. */
function fieldValuesPatch(before: BusinessRecord, after: BusinessRecord): Record<string, unknown> | null {
  const was = ticketFieldValuesOf(before)
  const is = ticketFieldValuesOf(after)
  const patch: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(is)) if (JSON.stringify(value) !== JSON.stringify(was[key])) patch[key] = value
  for (const key of Object.keys(was)) if (!Object.hasOwn(is, key)) patch[key] = null
  return Object.keys(patch).length === 0 ? null : patch
}

/** The team a form names: undefined for blank, null for the picker's None, the team's server id, or a refusal for a team the API does not hold. */
function teamOf(webId: string | undefined, context: MappingContext): string | null | undefined | LocalRefusal {
  if (webId === undefined) return undefined
  if (webId === NO_ONE) return null
  return referencedServerId(webId, TICKET_TEAM_PREFIX, context, { owns: isTicketTeamRecord }) ?? refusal("teamId", "Pick a team the API holds")
}

function teamRead(record: BusinessRecord, context: MappingContext): string | null | undefined {
  const team = teamOf(typed(record, "teamId"), context)
  return isLocalRefusal(team) ? undefined : team
}

/** The point a ticket's form names (M12 of #293): null for blank, a refusal for text that is no point. */
function locationOf(record: BusinessRecord): FlatPoint | null | LocalRefusal {
  const point = pointFromText(typed(record, TICKET_LOCATION_FIELD) ?? "")
  return point === undefined ? refusal(TICKET_LOCATION_FIELD, A_POINT) : point
}

/**
 * The links an edit moved (#767): each whose web id differs, by server id, null where it was cleared; a link left as
 * it was is never resolved, so a row the role cannot load stays as the ticket names it. Null where none moved. A stop
 * picked on another route than the one the edit leaves is refused here as the API would.
 */
function linksPatch(before: BusinessRecord, after: BusinessRecord, context: MappingContext): Record<string, string | null> | null | LocalRefusal {
  const links: Record<string, string | null> = {}
  for (const [key, prefix, fact, owns] of OFFICE_TICKET_LINKS) {
    const was = typed(before, key) ?? NO_ONE
    const is = typed(after, key) ?? NO_ONE
    if (was === is) continue
    const serverId = linkOf(after, key, prefix, fact, owns, context)
    if (isLocalRefusal(serverId)) return serverId
    links[key] = serverId ?? null
  }
  if (typeof links.pickupId === "string") {
    const stopRouteId = routeOfStop(links.pickupId, context)
    const routeWebId = typed(after, "routeId")
    const routeId = routeWebId === undefined || routeWebId === NO_ONE ? undefined : referencedServerId(routeWebId, "route", context, { owns: routeAdapter.owns })
    if (routeId === undefined || (stopRouteId !== undefined && stopRouteId !== routeId)) return refusal("pickupId", "Pick a stop on the ticket's route")
  }
  return Object.keys(links).length === 0 ? null : links
}

/** `PATCH /tickets/:id`: what moved of the case's own fields, its team, its point and its links among them — never the status, the assignee or the source. */
export function toTicketPatchBody(before: BusinessRecord, after: BusinessRecord, context: MappingContext): unknown | null | LocalRefusal {
  for (const [key, tokens, sentence] of [
    ["kind", TICKET_KINDS, KIND_SENTENCE],
    ["priority", TICKET_PRIORITIES, PRIORITY_SENTENCE],
  ] as const) {
    const token = tokenIn(after, key, tokens, sentence)
    if (isLocalRefusal(token)) return token
  }
  if (typed(after, "subject") === undefined) return refusal("subject", "A ticket needs a subject")
  if (typed(after, "description") === undefined) return refusal("description", "Say what the case is about")
  const timezone = projectTimezoneOf(after, context)
  const due = instantIn(after, "dueAt", timezone, A_TIME)
  if (isLocalRefusal(due)) return due
  if (dueBeforeOccurred(typed(after, "dueAt"), typed(after, "occurredAt"))) return refusal("dueAt", DUE_BEFORE_OCCURRED)
  const team = teamOf(typed(after, "teamId"), context)
  if (isLocalRefusal(team)) return team
  // The type by the id its web id carries: the patch names no fields of it, so it never waits on the types being read.
  const type = ticketTypeIdOf(after, context)
  if (isLocalRefusal(type)) return type
  const location = locationOf(after)
  if (isLocalRefusal(location)) return location
  const fields = patchOf(before, after, (record) => {
    const named = ticketTypeIdOf(record, context)
    return {
      subject: typed(record, "subject"),
      description: typed(record, "description"),
      kind: typed(record, "kind") === undefined ? undefined : statusToken(typed(record, "kind") as string),
      // Moved to another type, its kind following (#545 of #544); refused above where the type is not one the API holds.
      ticketTypeId: named === undefined || isLocalRefusal(named) ? undefined : named,
      priority: typed(record, "priority") === undefined ? undefined : statusToken(typed(record, "priority") as string),
      // A cleared due is null, which clears it; the instant is compared, not the spelling.
      dueAt: typed(record, "dueAt") === undefined ? null : instantOn(typed(record, "dueAt") as string, timezone),
      // Handed to another team, or to none with the picker's None; refused above where the team is not one the API holds.
      teamId: teamRead(record, context),
      // Moved, or cleared with null; refused above where the text is no point.
      location: ((point) => (isLocalRefusal(point) ? undefined : point))(locationOf(record)),
    }
  })
  // The values the edit moved, merged by the API into the ones the ticket holds.
  const fieldValues = fieldValuesPatch(before, after)
  const links = linksPatch(before, after, context)
  if (isLocalRefusal(links)) return links
  if (fields === null && fieldValues === null && links === null) return null
  return { ...(fields ?? {}), ...(fieldValues === null ? {} : { fieldValues }), ...(links === null ? {} : { links }) }
}

// Each command answers the ticket as it now stands, which replaces the row;
// each body is the contracts' (`TicketAssign` … `TicketReopen`), always an
// object, since the API reads every one as JSON. A note the command needs is
// refused here before the API sees a blank.

const RESOLUTION_SENTENCE = `Pick what the ticket ended in: ${TICKET_RESOLUTIONS.join(", ")}`

const needed = (input: CommandInput, key: string, sentence: string): string | LocalRefusal => said(input, key) ?? refusal(key, sentence)

const onTicket = (verb: string, past: string, toBody: NonNullable<RecordCommand<Ticket>["toBody"]>): RecordCommand<Ticket> => ({
  toBody,
  run: (client, serverId, body) => command<Ticket>(client, `/tickets/${serverId}/${verb}`, body),
  refused: (record) => `${record.name} was not ${past}`,
})

const withNote = (note: string | LocalRefusal, field = "note") => (isLocalRefusal(note) ? note : { [field]: note })

/** The product a completion names its work charged at (#291 C3), by server id: with a resolution Finance charges for alone, picked from the products module and never typed; nothing for None. */
function chargeOf(input: CommandInput, resolution: TicketResolution, context: MappingContext): { productId?: string } | LocalRefusal {
  const webId = said(input, "productId")
  if (!isBillableResolution(resolution) || webId === undefined || webId === NO_ONE) return {}
  const productId = referencedServerId(webId, "product", context, { owns: productAdapter.owns })
  return productId === undefined ? refusal("productId", "Pick a product the API holds") : { productId }
}

export const TICKET_COMMANDS_BY_NAME = {
  [ASSIGN_TICKET]: onTicket("assign", "assigned", (input, _record, context) => {
    const assignee = assigneeOf(said(input, "assigneeUserAccountId"), "assigneeUserAccountId", context)
    if (isLocalRefusal(assignee)) return assignee
    const note = said(input, "note")
    return { assigneeUserAccountId: assignee, ...(note === undefined ? {} : { note }) }
  }),
  start: onTicket("start", "started", (input) => {
    const note = said(input, "note")
    return note === undefined ? {} : { note }
  }),
  wait: onTicket("wait", "set waiting for the customer", (input) => withNote(needed(input, "note", "Say what the ticket waits for from the customer"))),
  hold: onTicket("hold", "put on hold", (input) => withNote(needed(input, "note", "Say what the ticket is held for"))),
  complete: onTicket("complete", "completed", (input, _record, context) => {
    const text = said(input, "resolution")
    if (text === undefined) return refusal("resolution", "Pick what the ticket ended in")
    const resolution = statusToken(text)
    if (!(TICKET_RESOLUTIONS as readonly string[]).includes(resolution)) return refusal("resolution", RESOLUTION_SENTENCE)
    const note = needed(input, "note", "Say how the case was resolved")
    if (isLocalRefusal(note)) return note
    // The product the work is charged at, with a re-collection or a service alone (#291 C3); None leaves the project's charge for the ticket's type, else its kind, to stand in.
    const charge = chargeOf(input, resolution as TicketResolution, context)
    if (isLocalRefusal(charge)) return charge
    if (resolution !== "recollected") return { resolution, note, ...charge }
    // A re-collection rides on a real Route, picked from the Routes module: never a typed label (#126).
    const routeWebId = said(input, "recollectionRouteId")
    if (routeWebId === undefined) return refusal("recollectionRouteId", "Pick the route the re-collection rides on")
    const recollectionRouteId = referencedServerId(routeWebId, "route", context, { owns: routeAdapter.owns })
    if (recollectionRouteId === undefined) return refusal("recollectionRouteId", "Pick a route the API holds")
    // And, where the office added one for it, the stop of that route the re-collection is (#111); None names the route alone.
    const stopWebId = said(input, "recollectionPickupId")
    if (stopWebId === undefined || stopWebId === NO_ONE) return { resolution, note, recollectionRouteId, ...charge }
    const recollectionPickupId = referencedServerId(stopWebId, "pickup", context, { owns: pickupAdapter.owns })
    if (recollectionPickupId === undefined) return refusal("recollectionPickupId", "Pick a stop the API holds")
    // A stop picked before the route was changed is another route's, where its row is loaded to say so: refused here as the API would (400, Not a pickup of this route).
    const stopRouteId = routeOfStop(recollectionPickupId, context)
    if (stopRouteId !== undefined && stopRouteId !== recollectionRouteId) return refusal("recollectionPickupId", "Pick a stop on the re-collection route")
    return { resolution, note, recollectionRouteId, recollectionPickupId, ...charge }
  }),
  reject: onTicket("reject", "rejected", (input) => withNote(needed(input, "reason", "Say why the ticket is rejected"), "reason")),
  reopen: onTicket("reopen", "reopened", (input) => withNote(needed(input, "note", "Say why the ticket is reopened"))),
} satisfies Record<TicketCommandName, RecordCommand<Ticket>>

/**
 * Whether the dialog offers a machine command on a ticket in this status:
 * where the domain's machine moves it, and nowhere else — not where it
 * refuses (a closed ticket takes `reopen` alone), nor where it stays: a
 * `stay` is the API's idempotent answer to a retry, which writes nothing and
 * would drop the note a person was asked for (coordinator's decision on
 * #182). `assign` moves no status and is offered while the ticket is open,
 * as the API takes it.
 */
export function offersTicketCommand(status: TicketStatus, name: TicketCommandName, label: string): boolean {
  if (name === ASSIGN_TICKET) return isOpenTicketStatus(status)
  return ticketTransition(status, name, label).kind === "move"
}

/** The machine's six, in the order the dialog offers them. */
export const TICKET_MACHINE_COMMANDS: readonly TicketCommand[] = TICKET_COMMANDS

const COMMENT: RecordAction<TicketEvent> = {
  toBody: (input) => {
    const body = said(input, "body")
    if (body === undefined) return refusal("body", "Write the comment")
    const visibility = said(input, "visibility") ?? "internal"
    if (!(TICKET_VISIBILITIES as readonly string[]).includes(visibility)) return refusal("visibility", `A comment is ${TICKET_VISIBILITIES.slice(0, -1).join(", ")} or ${TICKET_VISIBILITIES.at(-1)}`)
    return { body, visibility }
  },
  run: (client, serverId, body) => command<TicketEvent>(client, `/tickets/${serverId}/comments`, body),
  refused: (record) => `The comment on ${record.name} was not added`,
}

/** Appends a comment to a ticket's history — internal unless said to be the customer's — through the store's `sendAction`; the row stays as it is. */
export function commentOnTicket(sendAction: SendAction, recordId: string, input: { body: string; visibility: string }, options?: { report?: boolean }): Promise<ActionOutcome<TicketEvent>> {
  return sendAction(TICKETS_MODULE.workspaceId, TICKETS_MODULE.moduleId, recordId, COMMENT_ON_TICKET, input, options) as Promise<ActionOutcome<TicketEvent>>
}

/** What an edit's row names each field it moved by (#767): the details' and the forms' words; a custom field by its label, which the caller knows. */
const EDITED_FIELD_LABELS: Readonly<Record<string, string>> = {
  subject: "Subject",
  description: "Description",
  kind: "Kind",
  ticketTypeId: "Type",
  priority: "Priority",
  dueAt: "Due",
  teamId: "Team",
  location: "Location",
  ...Object.fromEntries(TICKET_LINKS.map(([key, , fact]) => [key, fact])),
}

/** The fields an edit's row names a row by its id: each one's name is the API's, by id, in the read's `names`. */
const EDITED_IDS = new Set(["ticketTypeId", "teamId", ...TICKET_LINKS.map(([key]) => key)])

/** How an edit's row is read: the name of a row by id, an instant on the project's clock, a custom field's label by its key. */
export type EditedReading = { nameOf: (serverId: string) => string | undefined; at: (iso: string) => string; fieldLabel: (key: string) => string | undefined }

/** One value an edit moved, as a person reads it: none as "None", a row by its name, a token in words, an instant on the project's clock, a point latitude first. */
function editedValue(field: string, value: unknown, reading: EditedReading): string {
  if (value === null || value === undefined || value === "") return "None"
  if (typeof value === "string") {
    if (EDITED_IDS.has(field)) return reading.nameOf(value) ?? "—"
    if (field === "dueAt") return reading.at(value)
    if (field === "kind" || field === "priority") return statusLabel(value)
    return value
  }
  if (field === "location" && typeof value === "object") return pointText(value as FlatPoint)
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return typeof value === "number" ? String(value) : JSON.stringify(value)
}

/**
 * What an edit moved (#767), a line a field, in the order the row names them: `Priority: None → High`, a row by its
 * name, the due on the project's clock. The description's words are long, so it is said to have changed.
 */
export function editedLines(changes: TicketEvent["changes"], reading: EditedReading): string[] {
  return Object.entries(changes ?? {}).map(([field, [before, after]]) => {
    const custom = field.startsWith("fieldValues.") ? field.slice("fieldValues.".length) : undefined
    const label = custom === undefined ? (EDITED_FIELD_LABELS[field] ?? field) : (reading.fieldLabel(custom) ?? custom)
    if (field === "description") return `${label} changed`
    return `${label}: ${editedValue(field, before, reading)} → ${editedValue(field, after, reading)}`
  })
}

/** The ticket as its own read gives it: its history in recording order and the alerts naming it. */
export function ticketDetail(client: Client, serverId: string): Promise<TicketDetail> {
  return get<TicketDetail>(client, `/tickets/${serverId}`)
}

/**
 * The reply quoting the stop's record (M6 of #293): the office's note after
 * it where one is said, and the case completed `answered` where asked. The
 * API answers the ticket with its history, a ticket still, which replaces
 * the row.
 */
const REPLY: RecordCommand<Ticket> = {
  toBody: (input) => {
    const note = said(input, "note")
    return { ...(note === undefined ? {} : { note }), complete: input.complete === true }
  },
  run: (client, serverId, body) => command<Ticket>(client, `/tickets/${serverId}/reply-with-evidence`, body),
  refused: (record) => `The reply on ${record.name} was not recorded`,
}

/** What the stop a ticket names recorded, and the reply that quotes it: null for a ticket about no stop. */
export async function ticketEvidence(client: Client, serverId: string): Promise<TicketEvidence["stop"]> {
  return (await get<TicketEvidence>(client, `/tickets/${serverId}/evidence`)).stop
}

/** The stop's outcome as the details read it: `Failed · Not presented`, and `· corrected by the office` where the office's correction set it. */
export const evidenceOutcome = (stop: Pick<StopEvidence, "outcome" | "reason" | "corrected">): string =>
  [statusLabel(stop.outcome), stop.reason === null ? undefined : statusLabel(stop.reason), stop.corrected ? "corrected by the office" : undefined].filter(Boolean).join(" · ")

/** One proof of the evidence as a line on the project's clock: when, what and by which door, then the outcome a correction moved the stop to or the reason it gave. */
export function evidenceProofLine(proof: EvidenceProof, timezone: string | undefined): string {
  return [shownOn(proof.occurredAt, timezone), statusLabel(proof.kind), statusLabel(proof.source), proof.outcome === null ? undefined : statusLabel(proof.outcome), proof.reason === null ? undefined : statusLabel(proof.reason)].filter(Boolean).join(" · ")
}

/**
 * The photos the driver recorded at the ticket's stop (#781), in recording
 * order: what a problem was reported with, shown beside the ticket's own
 * words, since the person handling it reads those first. A signature is the
 * stop's evidence, never an attachment; a proof naming no object has none to
 * show.
 */
export const stopPhotos = (evidence: Pick<StopEvidence, "proofs">): EvidenceProof[] => evidence.proofs.filter((proof) => proof.kind === "photo" && proof.objectKey !== null)

/** Where the device stood for the outcome, latitude first as a person reads a place: `55.67610, 12.56830`. */
export const evidencePlace = (location: StopEvidence["location"]): string => (location === null ? "Not recorded" : `${location.coordinates[1].toFixed(5)}, ${location.coordinates[0].toFixed(5)}`)

export const ticketAdapter: ResourceAdapter<TicketAnswered> = {
  prefix: TICKET_PREFIX,
  // A refusal names the form's field (#767): `Occurred: …`, a link by its picker's label.
  labels: TICKET_LABELS,
  owns: isTicketRecord,
  // Open, in progress, pending, on hold, completed and rejected move by the commands alone.
  statuses: undefined,
  list: (client) => listAll<TicketAnswered>(client, "/tickets"),
  // One ticket read back, for a row a command elsewhere changed: a stop booked from it (O3c of #290).
  read: (client, serverId) => ticketDetail(client, serverId),
  toRecord: toTicketRecord,
  toCreateBody: toTicketCreateBody,
  toPatchBody: toTicketPatchBody,
  create: (client, body) => create<TicketAnswered>(client, "/tickets", body).then((created) => created.body),
  update: (client, serverId, body) => patch<TicketAnswered>(client, `/tickets/${serverId}`, body),
  commands: { ...TICKET_COMMANDS_BY_NAME, [REPLY_WITH_EVIDENCE]: REPLY },
  actions: { [COMMENT_ON_TICKET]: COMMENT },
}

/** Operate › Tickets: the cases the office and the consumer open, worked through their commands and their history. */
export const ticketsModule = {
  ...TICKETS_MODULE,
  resources: [ticketAdapter],
} satisfies ServerModule
