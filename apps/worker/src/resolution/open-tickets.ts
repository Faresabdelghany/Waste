// The outbox's first consumer (Issue #109 part B, §3, ADR-0004): the five
// `outbox.<kind>` queues of the kinds Resolution reads — `pickup-failed`,
// `pickup-skipped`, `pickup-problem-reported`, `route-problem-reported` and
// `command-rejected` — taken through `defineOutboxConsumer`
// (../runtime/outbox.ts), one registry entry per kind, whose handler turns an
// execution event into a Ticket, or into nothing. `route-cancelled` is not among them on purpose (§7.10): a
// cancellation makes no ticket of its own, since each stop it closed arrives
// as its own `pickup-skipped · route-cancelled`. The relay (#104 part C)
// sends each `outbox_event` row to its kind's queue and stamps `published_at`
// in the same transaction; this consumer works those queues and never reads
// the outbox table.
//
// Per job, in order. The event is parsed with the contracts — the job by the
// seam before the handler is called, then the payload through `payloadOf`
// as its kind's resource: a `Pickup` with the proof the command made
// (the proofs optional since the office's cancellation writes
// a bare `Pickup`), a `Route` with its `proofs` for a problem reported on the
// route, a `DriverCommandReceipt` for a rejection — and a payload that
// does not parse is thrown, so pg-boss retries and, after its retries, fails
// the job for `/readyz` to count: a contract drift between the API and the
// worker is a bug and not a fact to swallow. Then one transaction as
// `wms_api` under `withCompany(event.companyId)`, the job's tenant, in which
// the worker's cross-tenant role reads nothing, since the job carries its
// company: the container's label, the place's address, the route's two
// drivers and the agreement and customer the container served under on the
// route's service date are read beside the payload in one statement each —
// and, for a stop the office's cancellation closed, the route's days and
// cancel code and the project's clock, since a cancellation ahead of the
// route's day, or as a duplicate or a merge, missed nothing (#672) — the plain facts
// go to the domain's `ticketFor`, and where it answers a draft the ticket is
// opened through the same `openTicket` the office's create runs
// (`@waste/db/commands/open-ticket`) with `createdBy` null and
// `sourceEventId` the event's id, which `ticket_origin_shape` ties together
// and `ticket_source_event_id_idx` makes the idempotency key; `ticket-opened`
// is emitted inside it, as for the office's. `occurredAt` is the event's
// instant, `dueAt` the project's SLA target of the kind and priority counted
// from that instant (`BY_SLA`, O4 of #290), and the draft's links are what the
// event named — a problem on the route names no stop and so no container and
// no place, and reads only the route's driver. An address-only stop the office
// added (#111) names no container either: it reads no label and no
// placement, so its ticket names the stop and its place, and no agreement.
//
// Which case an event's ticket belongs to is the domain's (`caseRuleOf`,
// `@waste/domain/resolution/cases`, #258): one case per driver's device and
// one per stop. A `command-rejected` folds (§7.9) into the driver's open
// `rejected-command` ticket: a `comment` appended to it — the draft's
// description as the body, the words a ticket of its own would have carried,
// `source_event_id` the event's id under `ticket_event_source_event_id_idx`,
// the second key — so a device back after three days uploading a hundred and
// fifty rejections is one case with a hundred and fifty lines and not a
// hundred and fifty cases. A problem reported on a stop folds the same way
// into the stop's open missed collection or earlier problem, and a missed
// collection into the stop's open missed collection; where there is none the
// ticket is opened as above. A missed collection that opens leads the stop's
// case whatever order its events arrived in: the stop's open reported problem
// is completed as its `duplicate` — a `status-changed` with `recordedBy`
// null, the row's `resolution` and `closedAt`, and `ticket-completed`
// emitted, as the office's `complete` shapes them — while nobody has touched
// it, `open` and unassigned, and the problem's words are copied onto the
// missed collection; a problem the office works stays as the office left it,
// and each case gets a comment naming the other. A comment moves nothing of
// the case it lands on: a pending or on-hold case stays so.
//
// A stop the office booked to answer a ticket (O3c of #290) — a container
// request's delivery, an overflow's emptying, a defect's repair or swap — is
// that ticket's to hear of when it is missed, however it was: the driver's
// failure or skip, the route's end or cancellation, the office's removal.
// The miss is a comment on the ticket saying what happened and why
// (`stopMissed`), keyed by the event's id like any fold, for the office to
// book another stop, and no case of its own; its completion reaches the
// ticket in the completing request instead, since that event is Finance's.
//
// The events of one driver or one stop meet their case one at a time: each
// takes a transaction advisory lock on the rule's key, the driver's or the
// stop's, and reads the case under the case's own row lock (`for no key
// update`, which the office's commands wait on and a foreign key's check
// does not), so two rejections of one driver, or a failure and a problem on
// one stop, arriving together under two workers are one case — the second
// waits on the first's key and reads what it committed — and a case the
// office closes meanwhile is not one written on. An advisory lock and not the
// driver's or the pickup's row, which the API's commands take after the
// route's and before rows that check a key to them, the other way round.
//
// pg-boss delivers at least once, so every job is idempotent by the event's
// id: before the write, the event is looked for among the tickets and the
// comments already made from it (`handled`, after the lock where there is
// one, so a redelivery racing its own first delivery reads what that one
// committed and does not comment on its own ticket), and a job whose event
// was handled completes with `replayed` and writes nothing; and where two
// workers pass that read together, the loser meets one of the two partial
// indexes with 23505, its transaction rolls back, and the ticket the winner
// made is read in a transaction of its own — a duplicate read back and the
// job completed, never a failure. The output is what happened, for the
// job's row: `opened`, `commented`, `replayed` or `nothing`, with the
// ticket's id where there is one.
//
// The retry policy: three retries with a short backoff, since what fails a
// handler here is the database not answering or a payload that will never
// parse — the first is over in seconds and the second is a failed job after
// a minute, which is what the readiness count is for. Each queue's jobs are
// worked one at a time — a batch would put two events in one handler and
// their failures together — and each of the five queues has a loop of its
// own, so events of one stop on two queues can meet: the key above is for
// that.
import { routeLabel } from "@waste/domain/numbering"
import type { Database, Tx } from "@waste/db/client"
import { appendTicketEvent, BY_SLA, openTicket, ticketRefOf, type TicketDraft, type TicketEventDraft } from "@waste/db/commands/open-ticket"
import { moveTicket } from "@waste/db/commands/ticket-automation"
import { bookedTicket } from "@waste/db/commands/ticket-stops"
import { newId } from "@waste/db/ids"
import type { Send } from "@waste/db/jobs"
import { tableObjectName } from "@waste/db/names"
import { container } from "@waste/db/schema/containers"
import { property, sharedCollectionPoint } from "@waste/db/schema/customers"
import { route } from "@waste/db/schema/execution"
import { ticket, ticketEvent } from "@waste/db/schema/resolution"
import { uniqueConstraintOf } from "@waste/db/sqlstate"
import { withCompany } from "@waste/db/tenant"
import { dayInTimezone } from "@waste/domain/clock"
import { stopMissed } from "@waste/domain/resolution/ticket-stops"
import { caseRuleOf, copiedNote, superseding, supersededNote, supersedingNote, type CaseRule, type ProblemAsFound, type Superseding } from "@waste/domain/resolution/cases"
import { ticketTransition } from "@waste/domain/resolution/transitions"
import { RESOLUTION_EVENT_KINDS, skipMisses, ticketFor, type EventFacts, type ResolutionEventKind, type RouteCancellationFacts, type TicketDraft as DomainDraft } from "@waste/domain/resolution/from-event"
import { OPEN_TICKET_STATUSES, type TicketKind } from "@waste/domain/resolution/vocabulary"
import { advisoryLock } from "@waste/db/commands/shared"
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import { labelOf, ticketColumns, type TicketRow } from "@waste/db/shapes/tickets"
import { subscribedPlacementOn } from "@waste/db/query/placement-in-force"
import { projectTimezone } from "@waste/db/query/project-clock"

import { defineOutboxConsumer, payloadOf, type RelayedEvent } from "../runtime/outbox"
import type { JobContext } from "../runtime/definition"

/** The two partial unique indexes that are the consumer's idempotency keys; a 23505 on either is an event handled before. */
const TICKET_SOURCE_INDEX = tableObjectName(ticket, "source_event_id_idx", "openTickets")
const EVENT_SOURCE_INDEX = tableObjectName(ticketEvent, "source_event_id_idx", "openTickets")

export type OpenTicketsOutcome =
  | { outcome: "opened"; ticketId: string; superseded?: { ticketId: string; as: Superseding } }
  | { outcome: "commented" | "replayed"; ticketId: string }
  | { outcome: "nothing" }

async function handled(tx: Tx, companyId: string, eventId: string): Promise<string | undefined> {
  const [own] = await tx
    .select({ id: ticket.id })
    .from(ticket)
    .where(and(eq(ticket.companyId, companyId), eq(ticket.sourceEventId, eventId)))
    .limit(1)
  if (own !== undefined) return own.id
  const [comment] = await tx
    .select({ ticketId: ticketEvent.ticketId })
    .from(ticketEvent)
    .where(and(eq(ticketEvent.companyId, companyId), eq(ticketEvent.sourceEventId, eventId)))
    .limit(1)
  return comment?.ticketId
}

/** The container's label, where the pickup names a container the company has; none for an address-only stop (#111). */
async function containerLabel(tx: Tx, companyId: string, containerId: string | null): Promise<string | null> {
  if (containerId === null) return null
  const [found] = await tx.select({ label: container.label }).from(container).where(and(eq(container.companyId, companyId), eq(container.id, containerId))).limit(1)
  return found?.label ?? null
}

async function addressOf(tx: Tx, companyId: string, place: { propertyId: string | null; sharedCollectionPointId: string | null }): Promise<string | null> {
  if (place.propertyId !== null) {
    const [found] = await tx.select({ address: property.address }).from(property).where(and(eq(property.companyId, companyId), eq(property.id, place.propertyId))).limit(1)
    return found?.address ?? null
  }
  if (place.sharedCollectionPointId !== null) {
    const [found] = await tx
      .select({ address: sharedCollectionPoint.address })
      .from(sharedCollectionPoint)
      .where(and(eq(sharedCollectionPoint.companyId, companyId), eq(sharedCollectionPoint.id, place.sharedCollectionPointId)))
      .limit(1)
    return found?.address ?? null
  }
  return null
}

/**
 * The route's cancellation beside a stop it closed (#672): the day the stop
 * was closed — the event's instant, the cancel's — on the project's clock, the
 * route's service date and operating date, and the cancel's reason code. A
 * cancelled route never moves again, so what is read now is what the cancel
 * left; undefined where the route is not there, which the domain takes as due.
 */
async function cancellationOf(tx: Tx, event: RelayedEvent<ResolutionEventKind>, routeId: string): Promise<RouteCancellationFacts | undefined> {
  const { companyId, projectId } = event
  const [found] = await tx
    .select({ serviceDate: route.serviceDate, operatingDate: route.operatingDate, reasonCode: route.cancelReasonCode })
    .from(route)
    .where(and(eq(route.companyId, companyId), eq(route.id, routeId)))
    .limit(1)
  if (found === undefined) return undefined
  return { cancelledOn: dayInTimezone(new Date(event.occurredAt), await projectTimezone(tx, companyId, projectId)), ...found }
}

/** The route's Actual Assignment driver — null while nobody started it — its Planned one, and its service date; nulls where the route is not there. */
async function routeOf(tx: Tx, companyId: string, routeId: string): Promise<{ actualDriverId: string | null; plannedDriverId: string | null; serviceDate: string | null }> {
  const [found] = await tx.select({ actualDriverId: route.actualDriverId, plannedDriverId: route.plannedDriverId, serviceDate: route.serviceDate }).from(route).where(and(eq(route.companyId, companyId), eq(route.id, routeId))).limit(1)
  return found ?? { actualDriverId: null, plannedDriverId: null, serviceDate: null }
}

const NOBODY = { agreementId: null, customerId: null }

/**
 * What a stop's event reads beside its payload: the container's label, the
 * place's address, the route's two drivers, and — where the event can open a
 * case — the agreement the container served under on the route's service
 * date and its customer, through the container's placement in force that
 * day (`subscribedPlacementOn`), the one generation named the stop's place from.
 */
async function stopReads(tx: Tx, event: RelayedEvent<ResolutionEventKind>, pickup: { routeId: string; containerId: string | null; propertyId: string | null; sharedCollectionPointId: string | null }, opensCase: boolean) {
  const { companyId, projectId } = event
  const [label, address, onRoute] = [await containerLabel(tx, companyId, pickup.containerId), await addressOf(tx, companyId, pickup), await routeOf(tx, companyId, pickup.routeId)]
  const placement = opensCase && onRoute.serviceDate !== null && pickup.containerId !== null ? await subscribedPlacementOn(tx, { companyId, projectId }, pickup.containerId, onRoute.serviceDate) : undefined
  return {
    containerLabel: label,
    address,
    actualDriverId: onRoute.actualDriverId,
    plannedDriverId: onRoute.plannedDriverId,
    ...(placement === undefined ? NOBODY : { agreementId: placement.agreement.id, customerId: placement.agreement.customerId }),
  }
}

/**
 * The plain facts of the event, for `ticketFor`: the payload parsed with its
 * kind's contract, and what was read beside it. A pickup's reason is the
 * pickup's and the note the pickup's or, where the pickup carries none, the
 * proof's the command made, which is where a device's note lands; a problem's
 * reason and note are the problem proof's, on the stop or on the route, and a
 * problem on the route reads the route's driver beside it and nothing else.
 */
async function factsOf(tx: Tx, event: RelayedEvent<ResolutionEventKind>): Promise<EventFacts> {
  const { companyId } = event
  switch (event.kind) {
    case "pickup-failed":
    case "pickup-skipped": {
      const pickup = payloadOf(event)
      const proof = pickup.proofs?.[0]
      const reason = pickup.reason ?? proof?.reason ?? null
      const cancellation = event.kind === "pickup-skipped" && reason === "route-cancelled" ? await cancellationOf(tx, event, pickup.routeId) : undefined
      // A skip opens a case only where the route's end, or a cancellation that lost the stop, closed it: the driver's own skip, and a cancel ahead of the day, read no agreement for nothing.
      const opensCase = event.kind === "pickup-failed" || skipMisses(reason, cancellation)
      return {
        kind: event.kind,
        routeId: pickup.routeId,
        pickupId: pickup.id,
        containerId: pickup.containerId,
        propertyId: pickup.propertyId,
        sharedCollectionPointId: pickup.sharedCollectionPointId,
        service: pickup.service,
        reason,
        note: pickup.note ?? proof?.note ?? null,
        ...(await stopReads(tx, event, pickup, opensCase)),
        ...(cancellation === undefined ? {} : { cancellation }),
      }
    }
    case "route-problem-reported": {
      const found = payloadOf(event)
      const problem = found.proofs[0]
      const { actualDriverId } = await routeOf(tx, companyId, found.id)
      return { kind: event.kind, routeId: found.id, reason: problem?.reason ?? null, note: problem?.note ?? null, actualDriverId }
    }
    case "pickup-problem-reported": {
      const pickup = payloadOf(event)
      const problem = pickup.proofs?.[0]
      return {
        kind: event.kind,
        routeId: pickup.routeId,
        pickupId: pickup.id,
        containerId: pickup.containerId,
        propertyId: pickup.propertyId,
        sharedCollectionPointId: pickup.sharedCollectionPointId,
        reason: problem?.reason ?? null,
        note: problem?.note ?? null,
        ...(await stopReads(tx, event, pickup, true)),
      }
    }
    case "command-rejected": {
      const receipt = payloadOf(event)
      return { kind: event.kind, command: receipt.kind, routeId: receipt.routeId, pickupId: receipt.pickupId, driverId: receipt.driverId, detail: receipt.problem?.detail ?? receipt.problem?.title ?? "The command was refused" }
    }
  }
}

const asTicketDraft = (event: RelayedEvent<ResolutionEventKind>, draft: DomainDraft): TicketDraft => ({
  projectId: event.projectId,
  kind: draft.kind,
  priority: draft.priority,
  source: draft.source,
  subject: draft.subject,
  description: draft.description,
  occurredAt: new Date(event.occurredAt),
  dueAt: BY_SLA,
  assigneeUserAccountId: null,
  links: { ...draft.links, parentTicketId: null },
  alertId: null,
})

/** The rule's key, held to the end of the transaction: the events of one driver or one stop meet their case one at a time. */
async function serialise(tx: Tx, rule: CaseRule): Promise<void> {
  await advisoryLock(tx, `resolution.open-tickets:${rule.by}:${rule.id}`)
}

/** The open case of `kinds` that is the rule's — the driver's, or the stop's — in the event's project, the first kind listed first and then the oldest, under its row lock. */
async function openCaseOf(tx: Tx, companyId: string, projectId: string, rule: CaseRule, kinds: readonly TicketKind[]): Promise<TicketRow | undefined> {
  if (kinds.length === 0) return undefined
  const [found] = await tx
    .select(ticketColumns)
    .from(ticket)
    .where(and(eq(ticket.companyId, companyId), eq(ticket.projectId, projectId), eq(rule.by === "driver" ? ticket.driverId : ticket.pickupId, rule.id), inArray(ticket.kind, [...kinds]), inArray(ticket.status, [...OPEN_TICKET_STATUSES])))
    .orderBy(sql`array_position(array[${sql.join(
      kinds.map((kind) => sql`${kind}`),
      sql`, `,
    )}]::text[], ${ticket.kind})`, asc(ticket.id))
    .limit(1)
    .for("no key update")
  return found
}

/** The problem as the guard reads it: its row, and whether a person recorded anything in its history — a comment, an assignment, a status change. */
async function asFound(tx: Tx, companyId: string, problem: TicketRow): Promise<ProblemAsFound> {
  const [person] = await tx
    .select({ id: ticketEvent.id })
    .from(ticketEvent)
    .where(and(eq(ticketEvent.companyId, companyId), eq(ticketEvent.ticketId, problem.id), isNotNull(ticketEvent.recordedBy)))
    .limit(1)
  return {
    status: problem.status,
    assigneeUserAccountId: problem.assigneeUserAccountId,
    createdBy: problem.createdBy,
    edited: problem.updatedAt.getTime() !== problem.createdAt.getTime(),
    personInHistory: person !== undefined,
  }
}

/** A comment on a case, nobody's, as the history's snapshot of the case. */
const commentOn = (row: TicketRow, body: string, sourceEventId: string | null): TicketEventDraft => ({
  kind: "comment",
  status: row.status,
  assigneeUserAccountId: row.assigneeUserAccountId,
  resolution: null,
  body,
  visibility: "internal",
  objectKey: null,
  recordedBy: null,
  sourceEventId,
})

/**
 * A stop's new missed collection over the stop's open reported problem: the
 * problem completed as its duplicate while nobody has touched it — the row,
 * with the missed collection as its parent, a `status-changed` nobody
 * recorded and `ticket-completed`, as the office's `complete` writes them —
 * and its words, and the problems folded into it since, copied onto the
 * missed collection; otherwise each case names the other in a comment.
 */
async function supersede(tx: Tx, companyId: string, problem: TicketRow, missed: TicketRow, at: Date, send: Send): Promise<Superseding> {
  const found = superseding(await asFound(tx, companyId, problem))
  const how = found === "duplicate" && ticketTransition(problem.status, "complete", labelOf(problem)).kind === "move" ? "duplicate" : "named"
  if (how === "duplicate") {
    const folded = await tx
      .select({ body: ticketEvent.body })
      .from(ticketEvent)
      .where(and(eq(ticketEvent.companyId, companyId), eq(ticketEvent.ticketId, problem.id), eq(ticketEvent.kind, "comment"), isNotNull(ticketEvent.sourceEventId)))
      .orderBy(asc(ticketEvent.id))
    // A completion as the system's own: the duplicate's type's completion actions run (#546 of #544).
    await moveTicket(tx, { send, by: null, companyId, newId, now: () => at }, problem, { to: "completed", set: { resolution: "duplicate", parentTicketId: missed.id }, note: supersededNote(how, labelOf(missed)), recordedBy: null, at })
    await appendTicketEvent(tx, ticketRefOf(companyId, missed), commentOn(missed, supersedingNote(how, { label: labelOf(problem), description: problem.description }), null), newId)
    for (const { body } of folded) if (body !== null) await appendTicketEvent(tx, ticketRefOf(companyId, missed), commentOn(missed, copiedNote(labelOf(problem), body), null), newId)
    return how
  }
  await appendTicketEvent(tx, ticketRefOf(companyId, problem), commentOn(problem, supersededNote(how, labelOf(missed)), null), newId)
  await appendTicketEvent(tx, ticketRefOf(companyId, missed), commentOn(missed, supersedingNote(how, { label: labelOf(problem), description: problem.description }), null), newId)
  return how
}

/**
 * The ticket a missed stop was booked to answer (O3c of #290), under its row
 * lock, with the comment its miss is; undefined for an event of another kind
 * or a stop booked for no ticket. Found through the booking ledger (#422), so
 * a miss heard after the office booked the ticket again still finds it.
 */
async function bookedTicketOf(tx: Tx, event: RelayedEvent<ResolutionEventKind>): Promise<{ row: TicketRow; missed: string } | undefined> {
  if (event.kind !== "pickup-failed" && event.kind !== "pickup-skipped") return undefined
  const stop = payloadOf(event)
  const [row] = await tx
    .select(ticketColumns)
    .from(ticket)
    .where(bookedTicket(tx, event.companyId, stop.id))
    .for("update")
    .limit(1)
  if (row === undefined) return undefined
  const [onRoute] = await tx.select({ number: route.number }).from(route).where(and(eq(route.companyId, event.companyId), eq(route.id, stop.routeId))).limit(1)
  const reason = stop.reason ?? stop.proofs?.[0]?.reason ?? "other"
  const outcome = event.kind === "pickup-failed" ? "failed" : "skipped"
  // Told to book another only while the ticket is open and still waits on this stop: one booked since (#422) answers it already.
  const open = (OPEN_TICKET_STATUSES as readonly string[]).includes(row.status) && row.bookedPickupId === stop.id
  return { row, missed: stopMissed({ position: stop.position, route: onRoute === undefined ? stop.routeId : routeLabel(onRoute.number), service: stop.service ?? "empty", outcome, reason, open }) }
}

async function consume(api: Database, event: RelayedEvent<ResolutionEventKind>, now: () => Date, send: Send): Promise<OpenTicketsOutcome> {
  return await withCompany(api.db, event.companyId, async (tx) => {
    const { companyId, projectId } = event
    // A stop booked to answer a ticket: its miss is that ticket's news, and no case of its own.
    const booked = await bookedTicketOf(tx, event)
    if (booked !== undefined) {
      const before = await handled(tx, companyId, event.id)
      if (before !== undefined) return { outcome: "replayed", ticketId: before }
      await appendTicketEvent(tx, ticketRefOf(companyId, booked.row), commentOn(booked.row, booked.missed, event.id), newId)
      return { outcome: "commented", ticketId: booked.row.id }
    }
    const facts = await factsOf(tx, event)
    const draft = ticketFor(facts)
    if (draft === undefined) return { outcome: "nothing" }
    const rule = caseRuleOf(facts, draft)
    if (rule !== undefined) await serialise(tx, rule)
    const before = await handled(tx, companyId, event.id)
    if (before !== undefined) return { outcome: "replayed", ticketId: before }
    if (rule !== undefined) {
      const open = await openCaseOf(tx, companyId, projectId, rule, rule.foldsInto)
      if (open !== undefined) {
        await appendTicketEvent(tx, ticketRefOf(companyId, open), commentOn(open, draft.description, event.id), newId)
        return { outcome: "commented", ticketId: open.id }
      }
    }
    // The case it supersedes locked before the counter, so a wait on the office's hold of that case holds no company row the company's numbering waits on.
    const superseded = rule === undefined ? undefined : await openCaseOf(tx, companyId, projectId, rule, rule.supersedes)
    const { row } = await openTicket(tx, { companyId, draft: asTicketDraft(event, draft), createdBy: null, sourceEventId: event.id, newId, now, automation: { send, by: null } })
    if (superseded === undefined) return { outcome: "opened", ticketId: row.id }
    return { outcome: "opened", ticketId: row.id, superseded: { ticketId: superseded.id, as: await supersede(tx, companyId, superseded, row, now(), send) } }
  })
}

/** The event read back after a 23505 on one of the two keys: the ticket another delivery made from it, in a transaction of its own since the loser's rolled back. */
async function readBack(api: Database, event: RelayedEvent<ResolutionEventKind>): Promise<string | undefined> {
  return await withCompany(api.db, event.companyId, (tx) => handled(tx, event.companyId, event.id))
}

export async function openTicketFor(event: RelayedEvent<ResolutionEventKind>, { api, now, log, send }: Pick<JobContext, "api" | "now" | "log" | "send">): Promise<OpenTicketsOutcome> {
  try {
    const outcome = await consume(api, event, now, send)
    const superseded = outcome.outcome === "opened" && outcome.superseded !== undefined ? `, ticket ${outcome.superseded.ticketId} ${outcome.superseded.as === "duplicate" ? "its duplicate" : "named"}` : ""
    log(`resolution.open-tickets: ${event.kind} ${event.id} → ${outcome.outcome}${"ticketId" in outcome ? ` (ticket ${outcome.ticketId}${superseded})` : ""}`)
    return outcome
  } catch (error) {
    const constraint = uniqueConstraintOf(error)
    if (constraint !== TICKET_SOURCE_INDEX && constraint !== EVENT_SOURCE_INDEX) throw error
    const ticketId = await readBack(api, event)
    if (ticketId === undefined) throw error
    log(`resolution.open-tickets: ${event.kind} ${event.id} → replayed (ticket ${ticketId}, met at ${constraint})`)
    return { outcome: "replayed", ticketId }
  }
}

/** The consumer's queue options: three retries with a short backoff, written over the relay's defaults on the five queues at every start. */
export const OPEN_TICKETS_QUEUE_OPTIONS = { retryLimit: 3, retryDelay: 5, retryBackoff: true } as const

export const openTickets = defineOutboxConsumer({
  name: "resolution",
  kinds: RESOLUTION_EVENT_KINDS,
  description: "Opens a Ticket from each execution event that is a case — a failed stop, a stop closed unserved, a reported problem, a rejected command — one case per stop and per driver's device: a rejection folds into the driver's open one, a stop's event into the stop's, and a missed collection supersedes the stop's open problem.",
  queueOptions: OPEN_TICKETS_QUEUE_OPTIONS,
  handler: (event, context) => openTicketFor(event, context),
})
