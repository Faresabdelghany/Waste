// Settlements (Issue #112, §3 "Settlements", §5): "the period calculation
// and record of amounts due to or from a service provider" (CONTEXT.md). The
// record is a row of `settlement` — an assignment's, over a period whose end
// is given, the `validity` set being the period, so `settlement_no_overlap`
// over the assignment holds one settlement of an assignment at a time — with
// a status its period cannot say (open, calculated, closed) and the stamps
// the status carries; the calculation is `settlement_line`, replaced whole on
// every `calculate`; and the history is `settlement_event`, a ledger row per
// `calculate`, `close` and `reopen` carrying the snapshot after it — the
// Vehicle Allocation's pattern (routes/vehicle-allocations.ts): the row is
// what the database holds, the events the ledger nobody rewrites, and every
// command that changes the row appends one in the same transaction, so the
// history is complete by construction.
//
// Seven routes over six paths under `commercial.settlements`: the list and
// the create, the read, the three commands, the history. `POST /settlements`
// (`create`) opens one on an assignment of a project the caller works in over
// a period — both days given, the end the first day out (the contracts'
// `A_PERIOD_ENDS`, `ENDS_AFTER_IT_STARTS`) — and `refuseOverlap` turns the
// constraint into "This assignment already has a settlement over part of
// that period". The period is not held inside the assignment's (#112 §7.16):
// a correction that lands in the month after an award ended is settled then.
//
// The calculation (`calculate`, `edit`), on `open` or `calculated`, replaces
// the lines whole: it selects every Billable Event of the project with a
// `service_date` in the period that is priced and not cancelled — reversals
// included, at their negative amounts, reaching their route through the event
// they undo — whose route's scheme's planning area is one of the assignment's
// area's and whose service date the assignment and the area were both valid
// on (§3's predicate as a join, the settlement's own assignment in place of
// the caller's provider), prices each with the provider price of the
// assignment for the event's product valid on the service date (`validOn`;
// the resolver is not needed, a provider price having no conditions) or
// leaves it unpriced, writes the lines, the row's `line_count`, `net_minor`
// and `calculated_at`, and appends a `calculated` event. A line's net is the
// fee times the quantity, negated on a reversal, the way the event's own
// amount is (`billable_event_amounts_shape`). `close` (`edit`), on
// `calculated`, is refused while any line is unpriced (409, "3 lines have no
// service provider price for their product; add the prices and calculate
// again", `refuseStranded` over them), while any event of the period served
// under the assignment is not on a line (409, "2 events of the period are
// not in this calculation; calculate again" — an event recorded after the
// last calculation) and while any line names an event no longer served —
// one cancelled since the last calculation, which would otherwise stay on
// its line and be paid (409, "1 line names an event no longer served in the
// period; calculate again") — then stamps `closed_at` and `closed_by`, appends a
// `closed` event with the snapshot, and emits `settlement-closed` with the
// `SettlementDetail` — the e-conomic export's door for a provider's
// accounting; the lines stand still from here, since nothing writes them on a
// closed settlement, which is the frozen snapshot the provider is told.
// `reopen` (`edit`) with a reason: `closed → open`, both stamps cleared, the
// lines kept until the next calculation, a `reopened` event carrying the
// reason — "Reopening requires permission, reason, and audit history".
//
// The machine is the domain's (`settlementTransition`,
// @waste/domain/finance/transitions): `stay` answers 200 without a write and
// without an event — `close` on a closed settlement, `reopen` on an open or a
// calculated one — and `refuse` its sentence as the 409, "Settlement NordRen
// ApS · 2026-07-01–2026-07-31 has not been calculated; calculate it first",
// "… is closed; reopen it first". The machine reads the period on the
// project's day (`projectToday` over the app's clock, #260): `calculate` is
// refused while the period has not begun, "… has not begun; calculate it from
// its first day", and `close` until it has ended, "… has not ended; close it
// after its last day" — a closed settlement prices nothing more, so the rest
// of its period would be settled nowhere. A settlement is named by its
// provider and its period as a person reads one, the last day inside it and
// not the first day out. Every command takes `lockRow(settlement)` before it
// reads, so two commands on one settlement take turns and a calculation and a
// close never interleave.
//
// Who reaches what (#112 §3 "Who a provider is", §7.22). Two scopes, as
// routes/service-areas.ts has them. An office account reads and commands the
// settlements of the projects it works in, the tenant and `inProjects` like
// every project-scoped family. A Service Provider's account — Lars, the
// manager at NordRen, no projects — reads its own: every read is bounded by
// `reachesThroughAssignments` (auth/provider.ts, the one spelling for the
// three families whose rows hang off an assignment), `exists` one assignment
// naming its provider that the settlement is made under, so the manager
// reads NordRen's settlements with their lines, totals and history — a line
// carries the provider price alone, never a customer's — and CityHaul's are a
// 404. It commands nothing: the settlement is what the company tells the
// provider, so `calculate`, `close` and `reopen` read through the office's
// scope alone (`lockedSettlement`), and a provider's account with `edit` granted
// finds no row — the family's 404, not a 403, since which settlements exist
// outside its reach is not its to learn.
//
// A closed settlement's statements (#291 C25, #386). The worker's consumer of
// `settlement-closed` issues one per close (`@waste/db/commands/settlement-
// statements`): the settlement frozen as the self-billing document the
// provider is told, numbered `SB-<n>`. Two reads answer them, under the
// settlement's reach above, so the provider's account reads its own
// statements and another provider's are the family's 404: `GET
// /settlements/:id/statements`, a page of one settlement's, each `superseded`
// once the settlement is reopened or closed again; and `GET
// /settlement-statements/:id/document`, one as its PDF, made of the frozen
// row, so the same statement answers the same bytes, their sha256 the ETag.
import { createHash } from "node:crypto"

import { Page, PageRequest } from "@waste/contracts/pagination"
import { SettlementCalculate, SettlementClose, SettlementCreate, SettlementDetail, SettlementEvent, SettlementEventListQuery, SettlementListQuery, SettlementReopen, SettlementStatement, SettlementWork, type SettlementWorkLine } from "@waste/contracts/settlements"
import type { Tx } from "@waste/db/client"
import { validOn } from "@waste/db/query/valid-on"
import { route } from "@waste/db/schema/execution"
import { billableEvent, serviceArea, serviceAreaAssignment, serviceAreaPlanningArea, serviceProviderPrice, settlement, settlementEvent, settlementLine, settlementStatement } from "@waste/db/schema/finance"
import { routeScheme } from "@waste/db/schema/route-schemes"
import { product } from "@waste/db/schema/catalogue"
import { settlementStatementDocumentOf } from "@waste/domain/finance/settlement-statement"
import { tonnesAt } from "@waste/domain/finance/tonnage"
import { routeLabel, settlementStatementLabel } from "@waste/domain/numbering"
import { settlementTransition, type SettlementCommand } from "@waste/domain/finance/transitions"
import type { SettlementEventKind, SettlementStatus } from "@waste/domain/finance/vocabulary"
import { fitsInt4, INT4_MAX } from "@waste/domain/requests"
import { count } from "@waste/domain/text"
import { and, asc, eq, gte, isNull, lt, sql, type SQL } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { newId } from "@waste/db/ids"
import { emit } from "@waste/db/commands/outbox"
import { refuseOverlap } from "@waste/db/commands/shared"
import { labelOf, lastDayOf, linesBySettlement, lineOf, linesOf, periodEnd, settlementColumns, settlementDetailOf, settlementOf, settlementsFrom, type SettlementRow } from "@waste/db/shapes/settlements"
import { projectCurrency, projectToday } from "@waste/db/query/project-clock"
import { standingOf, statementColumns, statementDocumentInputOf, statementOf, supersededOf } from "@waste/db/shapes/settlement-statements"
import { refuseStranded } from "@waste/db/commands/periods"

import type { Principal } from "../auth/principal"
import { projectIdsOf, requireProject } from "../auth/projects"
import { reachesThroughAssignments } from "../auth/provider"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem, problem } from "../problem"
import { scoped } from "../scoped"
import { requireServiceAreaAssignment } from "./references"

const MODULE = "commercial.settlements"

const SettlementPage = Page(SettlementDetail)
const EventPage = Page(SettlementEvent)
const StatementPage = Page(SettlementStatement)

/** `EXCLUDE USING gist (company_id, service_area_assignment_id, daterange)`: one settlement of an assignment is in force at a time. */
const SETTLEMENT_RUNNING = "settlement_no_overlap"
export const ONE_SETTLEMENT_AT_A_TIME = "This assignment already has a settlement over part of that period"

/** A close over a calculation with lines no provider price covers. */
export const unpricedLines = (rows: number): string =>
  `${count(rows, "line")} ${rows === 1 ? "has" : "have"} no service provider price for ${rows === 1 ? "its" : "their"} product; add the ${rows === 1 ? "price" : "prices"} and calculate again`

/** A close over a calculation the period has outgrown: events served under the assignment that are on no line. */
export const eventsMissed = (rows: number): string => `${count(rows, "event")} of the period ${rows === 1 ? "is" : "are"} not in this calculation; calculate again`

/** The other way the calculation goes stale: lines whose event is no longer served — cancelled since the calculation — which would otherwise be paid. */
export const linesStale = (rows: number): string => `${count(rows, "line")} ${rows === 1 ? "names an event" : "name events"} no longer served in the period; calculate again`

/** The settlements the caller reads: the office's projects', or a provider account's own through the assignment they are made under (auth/provider.ts). */
const readable = (tx: Tx, principal: Principal): SQL | undefined =>
  and(eq(settlement.companyId, principal.companyId), reachesThroughAssignments(tx, principal, settlement, eq(serviceAreaAssignment.id, settlement.serviceAreaAssignmentId)))

/**
 * The settlements: read as `readable` reaches them, commanded in the
 * office's projects and no other, since the settlement is what the company
 * tells the provider. The path's settlement is locked and read under the
 * office's scope (`lockedSettlement`): the three commands hold rules the API
 * holds — the machine, the three counts of `close` — so they take the row
 * lock first and read afterwards (`@waste/db/commands/shared`), and a
 * provider's account, which commands nothing, finds no row. A settlement
 * outside what the account reaches, or none, is one sentence for the
 * office's projects and the provider's own assignments alike.
 */
const {
  noSuch: noSuchSettlement,
  find: findSettlement,
  get: getSettlement,
  locked: lockedSettlement,
  list: listSettlements,
} = scoped(settlement, { noun: "settlement", reach: "projects", reads: readable, place: "this account reaches", read: (tx) => settlementsFrom(tx) })

const eventColumns = {
  id: settlementEvent.id,
  recordedAt: settlementEvent.recordedAt,
  settlementId: settlementEvent.settlementId,
  kind: settlementEvent.kind,
  status: settlementEvent.status,
  lineCount: settlementEvent.lineCount,
  netMinor: settlementEvent.netMinor,
  reason: settlementEvent.reason,
  recordedBy: settlementEvent.recordedBy,
}

type EventRow = Pick<typeof settlementEvent.$inferSelect, keyof typeof eventColumns>

/** A settlement's history, read once the settlement is the caller's. */
const { list: listEvents } = scoped(settlementEvent, { noun: "settlement event", reach: "company", columns: eventColumns })

/** A settlement's statements, read once the settlement is the caller's; one statement by id is the caller's when its settlement is (`statementReached`). */
const { list: listStatements, find: findStatement, noSuch: noSuchStatement } = scoped(settlementStatement, { noun: "settlement statement", reach: "company", columns: statementColumns, place: "this account reaches" })

const eventOf = (row: EventRow): SettlementEvent => ({
  id: row.id,
  recordedAt: row.recordedAt.toISOString(),
  settlementId: row.settlementId,
  kind: row.kind,
  status: row.status,
  lineCount: row.lineCount,
  netMinor: row.netMinor,
  reason: row.reason,
  recordedBy: row.recordedBy,
})

async function appendEvent(tx: Tx, principal: Principal, row: SettlementRow, kind: SettlementEventKind, reason: string | null): Promise<void> {
  await tx.insert(settlementEvent).values({
    id: newId(),
    companyId: principal.companyId,
    projectId: row.projectId,
    settlementId: row.id,
    kind,
    status: row.status,
    lineCount: row.lineCount,
    netMinor: row.netMinor,
    reason,
    recordedBy: principal.user.id,
  })
}

type Stamped = Partial<Pick<typeof settlement.$inferInsert, "calculatedAt" | "closedAt" | "closedBy" | "lineCount" | "netMinor">>

/** Moves the row to a status with what the command carries beside it, and answers it as written — the provider carried over from the read, since the assignment does not move. */
async function setStatus(tx: Tx, principal: Principal, current: SettlementRow, status: SettlementStatus, beside: Stamped): Promise<SettlementRow> {
  const [row] = await tx
    .update(settlement)
    .set({ status, ...beside })
    .where(and(eq(settlement.companyId, principal.companyId), eq(settlement.id, current.id)))
    .returning(settlementColumns)
  if (row === undefined) throw noSuchSettlement(current.id)
  return { ...row, serviceProviderId: current.serviceProviderId, providerLegalName: current.providerLegalName }
}

async function transitionOf(tx: Tx, principal: Principal, current: SettlementRow, command: SettlementCommand, now: () => Date): Promise<{ kind: "stay" } | { kind: "move"; to: SettlementStatus }> {
  const today = await projectToday(tx, { companyId: principal.companyId, projectId: current.projectId }, now)()
  const state = { status: current.status, label: labelOf(current), firstDay: current.validFrom, lastDay: lastDayOf(current) }
  const transition = settlementTransition(state, command, today)
  if (transition.kind === "refuse") throw problem(409, { detail: transition.sentence })
  return transition
}

/** One event served under the settlement's assignment, with the provider price valid on its service date or none. */
type Served = { eventId: string; kind: string; quantity: number; priceId: string | null; unitPriceMinor: number | null; weightKg: number | null }

/**
 * §3's predicate as a join, the settlement's own assignment in place of the
 * caller's provider: every Billable Event of the project with a service date
 * in the period, priced and not cancelled — a reversal included, reaching its
 * route through the event it undoes, since it names no pickup of its own —
 * whose route's scheme's planning area is one of the assignment's area's,
 * and whose service date the assignment and the area were both valid on. A
 * route whose scheme has no planning area serves nobody's award. Each event
 * comes with the one provider price of the assignment for its product valid
 * on the day (`service_provider_price_no_overlap` holds it to one), or none.
 * A weight charge (O28 of #290) comes with its share's kilograms, a reversal
 * with those of the charge it undoes, so the provider is paid its price per
 * tonne for the same weight the customer is charged for. In id order, so the
 * lines are minted in the order the events were.
 */
async function servedEvents(tx: Tx, companyId: string, current: SettlementRow): Promise<Served[]> {
  const original = alias(billableEvent, "original")
  const servedRouteId = sql`coalesce(${billableEvent.routeId}, ${original.routeId})`
  return await tx
    .select({
      eventId: billableEvent.id,
      kind: billableEvent.kind,
      quantity: billableEvent.quantity,
      priceId: serviceProviderPrice.id,
      unitPriceMinor: serviceProviderPrice.unitPriceMinor,
      weightKg: sql<number | null>`coalesce(${billableEvent.weightKg}, ${original.weightKg})`,
    })
    .from(billableEvent)
    .leftJoin(original, and(eq(original.companyId, billableEvent.companyId), eq(original.id, billableEvent.reversesEventId)))
    .innerJoin(route, and(eq(route.companyId, billableEvent.companyId), eq(route.id, servedRouteId)))
    .innerJoin(routeScheme, and(eq(routeScheme.companyId, route.companyId), eq(routeScheme.id, route.routeSchemeId)))
    .innerJoin(serviceAreaAssignment, and(eq(serviceAreaAssignment.companyId, billableEvent.companyId), eq(serviceAreaAssignment.id, current.serviceAreaAssignmentId)))
    .innerJoin(serviceArea, and(eq(serviceArea.companyId, serviceAreaAssignment.companyId), eq(serviceArea.id, serviceAreaAssignment.serviceAreaId)))
    .innerJoin(
      serviceAreaPlanningArea,
      and(eq(serviceAreaPlanningArea.companyId, serviceArea.companyId), eq(serviceAreaPlanningArea.serviceAreaId, serviceArea.id), eq(serviceAreaPlanningArea.planningAreaId, routeScheme.planningAreaId)),
    )
    .leftJoin(
      serviceProviderPrice,
      and(
        eq(serviceProviderPrice.companyId, billableEvent.companyId),
        eq(serviceProviderPrice.serviceAreaAssignmentId, serviceAreaAssignment.id),
        eq(serviceProviderPrice.productId, billableEvent.productId),
        validOn(serviceProviderPrice, billableEvent.serviceDate),
      ),
    )
    .where(
      and(
        eq(billableEvent.companyId, companyId),
        eq(billableEvent.projectId, current.projectId),
        gte(billableEvent.serviceDate, current.validFrom),
        lt(billableEvent.serviceDate, periodEnd(current)),
        isNull(billableEvent.blockReason),
        isNull(billableEvent.cancelledAt),
        validOn(serviceAreaAssignment, billableEvent.serviceDate),
        validOn(serviceArea, billableEvent.serviceDate),
      ),
    )
    .orderBy(asc(billableEvent.id))
}

/**
 * A line's unit price: the provider's fee, or for a weight charge (O28 of
 * #290) the weighed load's amount at the fee per tonne, as the customer's
 * event is priced; null where no price covers the product on the day.
 */
const lineUnitPrice = (event: Served): number | null => (event.unitPriceMinor === null ? null : event.weightKg === null ? event.unitPriceMinor : tonnesAt(event.unitPriceMinor, event.weightKg))

/** A line's amount: the unit price times the quantity, negated on a reversal, the way the event's own is; null where no price covers the product on the day. */
const lineNet = (event: Served): number | null => {
  const unit = lineUnitPrice(event)
  return unit === null ? null : (event.kind === "reversal" ? -1 : 1) * unit * event.quantity
}

/** What a calculation whose line comes to more than its column holds is told: the fee times the quantity is an `integer` in the database. */
export const LINE_TOO_LARGE = (eventId: string) => `The line for billable event ${eventId} comes to more than ${INT4_MAX} minor units, the most a line holds; correct the event's quantity or the provider's fee`

/** How many lines one insert carries: nine parameters a line, well under Postgres's ceiling of 65 535. */
const LINES_PER_INSERT = 1000

/**
 * The calculation: the lines replaced whole — delete-then-insert inside the
 * request's transaction, never a diff, the set mechanism — and the totals
 * summed over the priced lines.
 */
async function calculate(tx: Tx, principal: Principal, current: SettlementRow, at: Date): Promise<SettlementRow> {
  const served = await servedEvents(tx, principal.companyId, current)
  const lines = served.map((event) => ({
    id: newId(),
    companyId: principal.companyId,
    projectId: current.projectId,
    settlementId: current.id,
    billableEventId: event.eventId,
    serviceProviderPriceId: event.priceId,
    quantity: event.quantity,
    unitPriceMinor: lineUnitPrice(event),
    netMinor: lineNet(event),
  }))
  // A line past its column is the settlement's 409, judged before the lines are replaced, never the database's 22003.
  const tooLarge = lines.find((line) => line.netMinor !== null && !fitsInt4(line.netMinor))
  if (tooLarge !== undefined) throw problem(409, { detail: LINE_TOO_LARGE(tooLarge.billableEventId) })
  await tx.delete(settlementLine).where(and(eq(settlementLine.companyId, principal.companyId), eq(settlementLine.settlementId, current.id)))
  for (let start = 0; start < lines.length; start += LINES_PER_INSERT) {
    await tx.insert(settlementLine).values(lines.slice(start, start + LINES_PER_INSERT))
  }
  const netMinor = lines.reduce((sum, line) => sum + (line.netMinor ?? 0), 0)
  return await setStatus(tx, principal, current, "calculated", { calculatedAt: at, lineCount: lines.length, netMinor })
}

/**
 * A settlement's lines as the work they pay for (`GET /settlements/:id/work`):
 * each line's event's day, the route it was served on and its product's name,
 * a reversal's route and product read through the event it undoes, as the
 * calculation reached them. Only these three facts of the event are read, so
 * nothing of its customer, its customer price or its invoice reaches the
 * answer: a provider's account reads the lines of its own settlements and no
 * billable event.
 */
async function workOf(tx: Tx, companyId: string, settlementId: string): Promise<SettlementWorkLine[]> {
  const original = alias(billableEvent, "original")
  const servedRoute = alias(route, "served_route")
  const rows = await tx
    .select({
      id: settlementLine.id,
      billableEventId: settlementLine.billableEventId,
      serviceDate: billableEvent.serviceDate,
      kind: billableEvent.kind,
      routeId: servedRoute.id,
      routeNumber: servedRoute.number,
      productName: product.name,
      quantity: settlementLine.quantity,
      weightKg: sql<number | null>`coalesce(${billableEvent.weightKg}, ${original.weightKg})`,
      serviceProviderPriceId: settlementLine.serviceProviderPriceId,
      unitPriceMinor: settlementLine.unitPriceMinor,
      netMinor: settlementLine.netMinor,
    })
    .from(settlementLine)
    .innerJoin(billableEvent, and(eq(billableEvent.companyId, settlementLine.companyId), eq(billableEvent.id, settlementLine.billableEventId)))
    .leftJoin(original, and(eq(original.companyId, billableEvent.companyId), eq(original.id, billableEvent.reversesEventId)))
    .leftJoin(servedRoute, and(eq(servedRoute.companyId, billableEvent.companyId), eq(servedRoute.id, sql`coalesce(${billableEvent.routeId}, ${original.routeId})`)))
    .leftJoin(product, and(eq(product.companyId, billableEvent.companyId), eq(product.id, sql`coalesce(${billableEvent.productId}, ${original.productId})`)))
    .where(and(eq(settlementLine.companyId, companyId), eq(settlementLine.settlementId, settlementId)))
    .orderBy(asc(settlementLine.billableEventId))
  return rows.map((row) => ({
    id: row.id,
    billableEventId: row.billableEventId,
    serviceDate: row.serviceDate,
    routeId: row.routeId,
    routeLabel: row.routeNumber === null ? null : routeLabel(row.routeNumber),
    productName: row.productName,
    quantity: row.quantity,
    weightKg: row.weightKg === null ? null : Number(row.weightKg),
    serviceProviderPriceId: row.serviceProviderPriceId,
    unitPriceMinor: row.unitPriceMinor,
    netMinor: row.netMinor,
    reversal: row.kind === "reversal",
  }))
}

const commandProblems = {
  404: describeProblem("No settlement with that id among those this account reaches."),
}

const REACH = "An office account reaches the settlements of the projects it works in; a service provider's account reaches the settlements of its own assignments and nothing else, so a settlement of another provider is one that does not exist here."
const LABEL = "A settlement is named by its provider and its period, the last day inside it: `Settlement NordRen ApS · 2026-07-01–2026-07-31`."

export function settlementRoutes(deps: RouteDeps) {
  const { now } = deps
  return routes(deps)
    .get(
      "/settlements",
      {
        operationId: "listSettlements",
        summary: "The settlements the caller reaches",
        description:
          "One page of settlements with their lines, oldest first (ids are time-ordered). " +
          REACH +
          " `projectId` narrows the page to one project the caller works in, naming another being refused (400 on the query, and always for a provider's account, which works in none); `serviceAreaAssignmentId` to one assignment's, `serviceProviderId` to every assignment naming that provider, `status` to open, calculated or closed, and `validOn` to the settlements whose period covers that day. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: SettlementListQuery,
        invalid: ["a filter is malformed", "`projectId` is not a project this account works in"],
        responses: {
          200: describeJson("One page of settlements, each with its lines.", SettlementPage),
        },
      },
      async (c) => {
        const { limit, cursor, projectId, serviceAreaAssignmentId, serviceProviderId, status, validOn: day } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const { items, nextCursor } = await listSettlements(
          tx,
          principal,
          at,
          projectId === undefined ? undefined : eq(settlement.projectId, projectId),
          serviceAreaAssignmentId === undefined ? undefined : eq(settlement.serviceAreaAssignmentId, serviceAreaAssignmentId),
          serviceProviderId === undefined ? undefined : eq(serviceAreaAssignment.serviceProviderId, serviceProviderId),
          status === undefined ? undefined : eq(settlement.status, status),
          day === undefined ? undefined : validOn(settlement, day),
        )
        const lines = await linesBySettlement(
          tx,
          principal.companyId,
          items.map((row) => row.id),
        )
        return c.json({ items: items.map((row) => ({ ...settlementOf(row), lines: (lines.get(row.id) ?? []).map(lineOf) })), nextCursor })
      },
    )
    .post(
      "/settlements",
      {
        operationId: "createSettlement",
        summary: "Open a settlement",
        description:
          "Opens a settlement for a service area assignment over a period: `serviceAreaAssignmentId` an assignment of a project this account works in (400, `Not an assignment of this project`; a provider's account works in none and opens nothing), `validFrom` the first day of the period and `validTo` the first day after it, both given — a settlement settles a period, so its end is required (400 at `validTo`) and comes after its start. The settlement is the assignment's project's, in that project's currency, `open`, with no lines and no history yet; `calculate` writes both. The database holds one settlement of an assignment at a time, so a period touching another settlement of the same assignment is refused (409, `This assignment already has a settlement over part of that period`). The period is not held inside the assignment's: a correction that lands in the month after an award ended is settled then. The server mints the id.",
        module: MODULE,
        action: "create",
        body: SettlementCreate,
        invalid: ["the body is missing a field, names a member the server owns, has no end or an end on or before its start, or names an assignment that is not one of a project this account works in"],
        responses: {
          201: describeCreated("The settlement as it was opened, with no lines.", SettlementDetail),
          409: describeProblem("This assignment already has a settlement over part of that period."),
        },
      },
      async (c) => {
        const { serviceAreaAssignmentId, validFrom, validTo } = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const assignment = await requireServiceAreaAssignment(tx, { companyId: principal.companyId, projectId: projectIdsOf(principal) }, serviceAreaAssignmentId)
        const currency = await projectCurrency(tx, principal.companyId, assignment.projectId)
        const [row] = await refuseOverlap({ [SETTLEMENT_RUNNING]: ONE_SETTLEMENT_AT_A_TIME }, () =>
          tx
            .insert(settlement)
            .values({
              id: newId(),
              companyId: principal.companyId,
              projectId: assignment.projectId,
              serviceAreaAssignmentId: assignment.id,
              status: "open",
              currency,
              validFrom,
              validTo,
            })
            .returning(settlementColumns),
        )
        const written = await findSettlement(tx, principal, row.id)
        if (written === undefined) throw new Error(`settlement ${row.id} was written and cannot be read back`)
        return created(c, "/settlements", { ...settlementOf(written), lines: [] })
      },
    )
    .get(
      "/settlements/:id",
      {
        operationId: "getSettlement",
        summary: "One settlement with its lines",
        description:
          "One settlement the caller reaches, with its calculation: the lines by event, each the billable event settled, the provider price that priced it — null with the unit price and the net where none of the assignment's prices covered the product on the event's service date, which blocks `close` — the quantity and the net, negative on a reversal. " +
          REACH,
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The settlement with its lines.", SettlementDetail),
          404: commandProblems[404],
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getSettlement(tx, principal, id)
        return c.json(await settlementDetailOf(tx, principal.companyId, row))
      },
    )
    .get(
      "/settlements/:id/work",
      {
        operationId: "getSettlementWork",
        summary: "One settlement's lines as the work they pay for",
        description:
          "The settlement's lines, in the order its read lists them, each with the work it pays for: the event's service date, the route it was served on (`RC-<n>`; a reversal's through the event it undoes) and the product's name, beside the line's quantity, kilograms for a weight charge, the provider price, the unit price and the net — null together where no price covered the product on the day — and whether it is a reversal. Nothing else of the event is read: not its customer, its customer price or its invoice. What a service provider's account, which reads no billable event, route list or product, is shown its own settlement's work by. " +
          REACH,
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The settlement's lines as the work they pay for.", SettlementWork),
          404: commandProblems[404],
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getSettlement(tx, principal, id)
        return c.json({ settlementId: row.id, lines: await workOf(tx, principal.companyId, row.id) })
      },
    )
    .post(
      "/settlements/:id/calculate",
      {
        operationId: "calculateSettlement",
        summary: "Calculate a settlement's lines",
        description:
          "The `calculate` command, on an open or a calculated settlement: replaces the lines whole. Selects every billable event of the project whose service date lies in the period, priced and not cancelled — reversals included, at their negative amounts — whose route's scheme's planning area is one of the assignment's service area's, and whose service date the assignment and the area were both valid on; prices each with the assignment's provider price for the event's product valid on that service date, or leaves it unpriced when none covers it — a weight charge (O28 of #290) at that price per tonne over its kilograms, a reversal over those of the charge it undoes; writes one line per event, the settlement's `lineCount`, `netMinor` (the priced lines summed) and `calculatedAt`, and appends a `calculated` event with the snapshot. A recalculation is a move like the first: the lines change and the history gets its row; one asked before the period has ended is a partial one. The body is empty; a member in it is refused. A closed settlement is refused (409, `Settlement NordRen ApS · 2026-07-01–2026-07-31 is closed; reopen it first`), and so is one whose period has not begun on the project's day (409, `Settlement NordRen ApS · 2026-07-01–2026-07-31 has not begun; calculate it from its first day`). Runs under the settlement's row lock. " +
          LABEL,
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: SettlementCalculate,
        invalid: ["the body carries a member"],
        responses: {
          200: describeJson("The settlement, calculated, with its lines.", SettlementDetail),
          ...commandProblems,
          409: describeProblem("The settlement is closed, or its period has not begun, or a line comes to more than 2147483647 minor units; the detail says which."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await lockedSettlement(tx, principal, id)
        // `calculate` never stays: a recalculation is a move (the domain's machine).
        await transitionOf(tx, principal, current, "calculate", now)
        const row = await calculate(tx, principal, current, now())
        await appendEvent(tx, principal, row, "calculated", null)
        return c.json(await settlementDetailOf(tx, principal.companyId, row))
      },
    )
    .post(
      "/settlements/:id/close",
      {
        operationId: "closeSettlement",
        summary: "Close a settlement",
        description:
          "The `close` command, on a calculated settlement whose period has ended on the project's day (409 while its last day is today or ahead, `Settlement NordRen ApS · 2026-07-01–2026-07-31 has not ended; close it after its last day`): refused while any line has no provider price (409, `3 lines have no service provider price for their product; add the prices and calculate again`), while any event of the period served under the assignment is on no line — one recorded after the last calculation (409, `2 events of the period are not in this calculation; calculate again`) — and while any line names an event no longer served in the period — one cancelled since the last calculation, which would otherwise be paid (409, `1 line names an event no longer served in the period; calculate again`); then `closedAt` and `closedBy` are stamped, a `closed` event appended with the snapshot, and `settlement-closed` written to the outbox in the same transaction, carrying the settlement with its lines as answered. The lines stand still from here: nothing writes them on a closed settlement, and its totals are what the provider is told. An open settlement is refused (409, `Settlement NordRen ApS · 2026-07-01–2026-07-31 has not been calculated; calculate it first`); a closed one answers 200 as it stands, without a write, an event or an outbox row. The body is empty; a member in it is refused. Runs under the settlement's row lock. " +
          LABEL,
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: SettlementClose,
        invalid: ["the body carries a member"],
        responses: {
          200: describeJson("The settlement, closed, with its lines.", SettlementDetail),
          ...commandProblems,
          409: describeProblem("The settlement has not been calculated, its period has not ended, a line has no provider price, an event of the period is not in the calculation, or a line names an event no longer served; the detail says which."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await lockedSettlement(tx, principal, id)
        const transition = await transitionOf(tx, principal, current, "close", now)
        if (transition.kind === "stay") return c.json(await settlementDetailOf(tx, principal.companyId, current))
        // The calculation's three gaps, the unpriced first: a price is what the office adds, a recalculation what it then runs. Then the served events against the lines, both ways — an event on no line, and a line whose event is no longer served.
        await refuseStranded(tx, settlementLine, and(eq(settlementLine.companyId, principal.companyId), eq(settlementLine.settlementId, current.id), isNull(settlementLine.serviceProviderPriceId)), unpricedLines)
        const [served, lines] = await Promise.all([servedEvents(tx, principal.companyId, current), linesOf(tx, principal.companyId, current.id)])
        const servedIds = new Set(served.map((event) => event.eventId))
        const onALine = new Set(lines.map((line) => line.billableEventId))
        const missed = served.filter((event) => !onALine.has(event.eventId)).length
        if (missed > 0) throw problem(409, { detail: eventsMissed(missed) })
        const stale = lines.filter((line) => !servedIds.has(line.billableEventId)).length
        if (stale > 0) throw problem(409, { detail: linesStale(stale) })
        const at = now()
        const row = await setStatus(tx, principal, current, "closed", { closedAt: at, closedBy: principal.user.id })
        await appendEvent(tx, principal, row, "closed", null)
        const answered = await settlementDetailOf(tx, principal.companyId, row)
        await emit(tx, principal, { aggregateId: row.id, kind: "settlement-closed", payload: answered, projectId: row.projectId, occurredAt: at })
        return c.json(answered)
      },
    )
    .post(
      "/settlements/:id/reopen",
      {
        operationId: "reopenSettlement",
        summary: "Reopen a closed settlement",
        description:
          "The `reopen` command, with a reason: a closed settlement becomes `open`, both stamps cleared, its lines kept until the next calculation, and a `reopened` event appended carrying the reason — reopening requires permission, a reason and an audit history, and a later correction to a period the provider was told is this and then a recalculation. An open or a calculated settlement answers 200 as it stands, without a write or an event. Runs under the settlement's row lock. " +
          LABEL,
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: SettlementReopen,
        invalid: ["the body has no reason or carries a member the command does not take"],
        responses: {
          200: describeJson("The settlement, open, with the lines it kept.", SettlementDetail),
          ...commandProblems,
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { reason } = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await lockedSettlement(tx, principal, id)
        const transition = await transitionOf(tx, principal, current, "reopen", now)
        if (transition.kind === "stay") return c.json(await settlementDetailOf(tx, principal.companyId, current))
        const row = await setStatus(tx, principal, current, "open", { calculatedAt: null, closedAt: null, closedBy: null })
        await appendEvent(tx, principal, row, "reopened", reason)
        return c.json(await settlementDetailOf(tx, principal.companyId, row))
      },
    )
    .get(
      "/settlements/:id/events",
      {
        operationId: "listSettlementEvents",
        summary: "One settlement's history",
        description:
          "One page of the settlement's events, oldest first — a cursor over time-ordered ids is a cursor over recording order — each carrying what was done (`calculated`, `closed`, `reopened`), the status and the totals after it, the reason of a reopening, and who did it; `kind` narrows the page to one. The ledger is append-only: nothing here is ever updated or removed. " +
          REACH +
          " Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        params: IdParam,
        query: SettlementEventListQuery,
        invalid: ["`kind` is not one of the three"],
        responses: {
          200: describeJson("One page of the settlement's events, oldest first.", EventPage),
          404: commandProblems[404],
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { limit, cursor, kind } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const principal = c.get("principal")
        await getSettlement(tx, principal, id)
        const page = await listEvents(tx, principal, at, eq(settlementEvent.settlementId, id), kind === undefined ? undefined : eq(settlementEvent.kind, kind))
        return c.json(mapPage(page, eventOf))
      },
    )
    .get(
      "/settlements/:id/statements",
      {
        operationId: "listSettlementStatements",
        summary: "One settlement's statements",
        description:
          "One page of the statements issued for the settlement, oldest first (ids are time-ordered, so a cursor over them is a cursor over numbering order) (#291 C25). A statement is the settlement as it was closed — its lines, its total and both parties frozen — issued once per close by the worker as the self-billing document the provider is told, numbered in the company's series (`SB-<n>`) and dated the day of the close on the project's clock. It is never changed: a reopening does not withdraw it but marks it `superseded`, as does the statement of a later close; the one standing is the latest while the settlement is closed. The amounts exclude VAT. " +
          REACH +
          " Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        params: IdParam,
        query: PageRequest,
        responses: {
          200: describeJson("One page of the settlement's statements, oldest first.", StatementPage),
          404: commandProblems[404],
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { limit, cursor } = c.req.valid("query")
        const tx = c.get("tx")
        const principal = c.get("principal")
        await getSettlement(tx, principal, id)
        const [page, standing] = await Promise.all([listStatements(tx, principal, pageAt({ cursor, limit }), eq(settlementStatement.settlementId, id)), standingOf(tx, principal.companyId, id)])
        return c.json(mapPage(page, (row) => statementOf(row, supersededOf(row, standing))))
      },
    )
    .get(
      "/settlement-statements/:id/document",
      {
        operationId: "getSettlementStatementDocument",
        summary: "One settlement statement as its PDF",
        description:
          "The statement as the file the provider is sent (#291 C25): A4, the provider as the seller and the company as the buyer, as they stood when it was issued; its number, date, period and service area; the settled events, a reversal and a weight charge marked; the total; and the self-billing note that the company issued it on the provider's behalf, the amounts excluding VAT. In Danish for a Danish project, in English otherwise. Made of the frozen row, so the same statement answers the same bytes, whose sha256 is the ETag; `If-None-Match` with it answers 304. Inline, named by the statement's label (`SB-<n>`). " +
          REACH,
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: { description: "The PDF.", content: { "application/pdf": { schema: { type: "string" as const, format: "binary" } } } },
          304: { description: "The ETag named is the statement's: nothing has changed, since nothing can." },
          404: describeProblem("No settlement statement with that id among those this account reaches."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await statementReached(tx, principal, id)
        const model = settlementStatementDocumentOf(await statementDocumentInputOf(tx, principal.companyId, row))
        const { renderSettlementStatement } = await import("@waste/documents/settlement-statement")
        const bytes = await renderSettlementStatement(model)
        const etag = `"${createHash("sha256").update(bytes).digest("hex")}"`
        if (c.req.header("If-None-Match") === etag) return c.body(null, 304, { etag })
        return c.body(bytes, 200, {
          "content-type": "application/pdf",
          "content-disposition": `inline; filename="${settlementStatementLabel(row.number)}.pdf"`,
          etag,
          "cache-control": "private, no-cache",
        })
      },
    )
}

/** One statement, the caller's when its settlement is: a statement of a settlement outside the caller's reach is one that does not exist here. */
async function statementReached(tx: Tx, principal: Principal, id: string) {
  const row = await findStatement(tx, principal, id)
  if (row === undefined || (await findSettlement(tx, principal, row.settlementId)) === undefined) throw noSuchStatement(id)
  return row
}
