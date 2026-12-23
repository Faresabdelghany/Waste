// What the routing reads and the two Plan-creating commands share (#170,
// decided on #124 and #132): the `plan` row on the wire, its legs, the
// `ActivePlan` reading a route's detail carries with the `sequence` each of
// its pickups gains — both computed on read, never stored — and `ensurePlan`,
// the door `POST /routes/:id/optimise` and the reorder go through: the one
// every sender shares (@waste/db/commands/plans, since #172 has generation
// and the horizon sweep ask through it too) — the fingerprint over the
// request's inputs, the cache that re-activates a `ready` match instead of
// asking the provider again (#124 §4), the Plan written `calculating` with a
// known sequence's stops, activation on creation for `manual` and `baseline`
// (#124 §2), the job sent in the request's transaction under the Plan-id
// singleton (#132 §3) — asked `interactive`, since a dispatcher waits on it
// (#132 §1), at the priority that class gives it.
import type { DriverRoutePath } from "@waste/contracts/driver-commands"
import type { ActivePlan, Plan, PlanLeg } from "@waste/contracts/plans"
import type { Tx } from "@waste/db/client"
import { ensurePlan as ensureCompanyPlan, type EnsuredPlan, type PlanRoute } from "@waste/db/commands/plans"
import type { JobSender } from "@waste/db/jobs"
import { property, sharedCollectionPoint } from "@waste/db/schema/customers"
import { pickup, route } from "@waste/db/schema/execution"
import { unloadingStation } from "@waste/db/schema/places"
import { plan, planLeg, planStop } from "@waste/db/schema/routing"
import { type LegEnd, legEnds } from "@waste/domain/routing/path"
import type { PlanSolver, PlanStopWarning } from "@waste/domain/routing/vocabulary"
import { executionOrder, planIsStale } from "@waste/domain/routing/plans"
import { DEFAULT_PROFILE, type RoutingIdentity } from "@waste/routing/provider"
import { and, asc, eq, inArray, isNotNull, type SQL } from "drizzle-orm"
import { stampsOf } from "@waste/db/shapes/times"

import type { Principal } from "../auth/principal"
import { reachesThroughRoute } from "../auth/provider"
import { scoped } from "../scoped"

export const planColumns = {
  id: plan.id,
  projectId: plan.projectId,
  routeId: plan.routeId,
  solver: plan.solver,
  status: plan.status,
  trip: plan.trip,
  distanceMetres: plan.distanceMetres,
  durationSeconds: plan.durationSeconds,
  deferredUntil: plan.deferredUntil,
  failureReason: plan.failureReason,
  provider: plan.provider,
  engineVersion: plan.engineVersion,
  graphDate: plan.graphDate,
  createdAt: plan.createdAt,
  updatedAt: plan.updatedAt,
}

export type PlanRow = Pick<typeof plan.$inferSelect, keyof typeof planColumns>

/** The plan on the wire. The fingerprint stays the server's key and is not answered. */
export function planOf(row: PlanRow): Plan {
  return {
    id: row.id,
    projectId: row.projectId,
    routeId: row.routeId,
    solver: row.solver,
    status: row.status,
    trip: row.trip,
    distanceMetres: row.distanceMetres,
    durationSeconds: row.durationSeconds,
    deferredUntil: row.deferredUntil === null ? null : row.deferredUntil.toISOString(),
    failureReason: row.failureReason,
    provider: row.provider,
    engineVersion: row.engineVersion,
    graphDate: row.graphDate,
    ...stampsOf(row),
  }
}

/** The plans of this company the caller reads: its projects' for an office account, the Plans of the routes its provider serves for a Service Provider's (`reachesThroughRoute`, #291 slice 23). */
export const planReach = (tx: Tx, principal: Principal): SQL | undefined => and(eq(plan.companyId, principal.companyId), reachesThroughRoute(tx, principal, plan))

/** The plans: a read reads what `planReach` reaches, a command (`findPlan`) what the office's projects hold. */
export const {
  noSuch: noSuchPlan,
  get: getReachedPlan,
  commanded: findPlan,
  list: listPlans,
} = scoped(plan, { noun: "plan", reach: "projects", columns: planColumns, reads: planReach })

/** One plan's legs in driving order, as the wire carries them. */
export async function legsOfPlan(tx: Tx, companyId: string, planId: string): Promise<PlanLeg[]> {
  const rows = await tx
    .select({ position: planLeg.position, path: planLeg.path, metres: planLeg.metres, seconds: planLeg.seconds })
    .from(planLeg)
    .where(and(eq(planLeg.companyId, companyId), eq(planLeg.planId, planId)))
    .orderBy(asc(planLeg.position))
  return rows
}

/**
 * The road of a route's active Plan for its driver's map: each leg with where
 * it leads (`legEnds`), over the visits' places as they stand today. A visit
 * whose stop is off the route is a visit all the same: its leg was measured.
 */
export async function roadOfPlan(tx: Tx, companyId: string, planId: string | null): Promise<DriverRoutePath> {
  if (planId === null) return { planId: null, legs: [] }
  const [[row], legs, visits] = await Promise.all([
    tx
      .select({ trip: plan.trip })
      .from(plan)
      .where(and(eq(plan.companyId, companyId), eq(plan.id, planId)))
      .limit(1),
    legsOfPlan(tx, companyId, planId),
    tx
      .select({ kind: planStop.kind, pickupId: planStop.pickupId, own: pickup.location, property: property.location, point: sharedCollectionPoint.location, station: unloadingStation.location })
      .from(planStop)
      .leftJoin(pickup, and(eq(pickup.companyId, planStop.companyId), eq(pickup.id, planStop.pickupId)))
      .leftJoin(property, and(eq(property.companyId, pickup.companyId), eq(property.id, pickup.propertyId)))
      .leftJoin(sharedCollectionPoint, and(eq(sharedCollectionPoint.companyId, pickup.companyId), eq(sharedCollectionPoint.id, pickup.sharedCollectionPointId)))
      .leftJoin(unloadingStation, and(eq(unloadingStation.companyId, planStop.companyId), eq(unloadingStation.id, planStop.unloadingStationId)))
      .where(and(eq(planStop.companyId, companyId), eq(planStop.planId, planId)))
      .orderBy(asc(planStop.position)),
  ])
  if (row === undefined) return { planId: null, legs: [] }
  const at = ({ own, property: placed, point, station }: (typeof visits)[number]): [number, number] | null => {
    const location = own ?? placed ?? point ?? station
    return location === null ? null : [location.coordinates[0], location.coordinates[1]]
  }
  const ends = legEnds(
    row.trip,
    visits.map((visit) => ({ at: at(visit) })),
    legs.length,
  )
  const leadsTo = (end: LegEnd): DriverRoutePath["legs"][number]["to"] => {
    if (end === "home") return { kind: "home" }
    const { pickupId } = visits[end]
    if (pickupId !== null) return { kind: "pickup", pickupId }
    return { kind: "unload", afterPickupId: visits.slice(0, end).findLast((visit) => visit.pickupId !== null)?.pickupId ?? null }
  }
  return { planId, legs: legs.map(({ path }, index) => ({ path, to: ends === null ? null : leadsTo(ends[index]) })) }
}

/** What the sequence and the staleness are read from: a stop's id, baseline place and state, however a caller spells the rest of it. */
export type SequencedStop = { id: string; position: number; status: string; reason: string | null }

/** A Plan's stops held outside their window (O14 of #290), in its order. */
type StopWarnings = ActivePlan["stopWarnings"]

/** A Plan's stop as its readings take it: a pickup, or an unload visit on the way (O15 of #290). */
export type PlanStopRow = { planId: string; kind: string; pickupId: string | null; unloadingStationId: string | null; position: number; warning: string | null }

export async function planStopsByPlan(tx: Tx, companyId: string, planIds: readonly string[]): Promise<Map<string, PlanStopRow[]>> {
  if (planIds.length === 0) return new Map()
  const rows = await tx
    .select({ planId: planStop.planId, kind: planStop.kind, pickupId: planStop.pickupId, unloadingStationId: planStop.unloadingStationId, position: planStop.position, warning: planStop.windowWarning })
    .from(planStop)
    .where(and(eq(planStop.companyId, companyId), inArray(planStop.planId, [...planIds])))
    .orderBy(asc(planStop.position))
  return Map.groupBy(rows, (row) => row.planId)
}

/** What a Plan's stops say over the route's stops today. */
type PlanStopsReading = { named: string[]; stopWarnings: StopWarnings; unloads: ActivePlan["unloads"] }

/**
 * A Plan's pickups in its order; the ones it holds outside their window, each
 * at its place among the Plan's pickups; and the unload visits it makes on
 * the way, each after the last of the route's stops the Plan visits before it.
 * A visit with none of the route's stops before it says nothing, and is left.
 */
function planStopsReading(rows: readonly PlanStopRow[], present: ReadonlySet<string>): PlanStopsReading {
  const reading: PlanStopsReading = { named: [], stopWarnings: [], unloads: [] }
  let after: string | null = null
  for (const row of rows) {
    if (row.kind === "unload") {
      if (after !== null && row.unloadingStationId !== null) reading.unloads.push({ afterPickupId: after, unloadingStationId: row.unloadingStationId })
      continue
    }
    if (row.pickupId === null) continue
    reading.named.push(row.pickupId)
    if (row.warning !== null) reading.stopWarnings.push({ pickupId: row.pickupId, position: reading.named.length, warning: row.warning as PlanStopWarning })
    if (present.has(row.pickupId)) after = row.pickupId
  }
  return reading
}

/** The `ActivePlan` reading over its row and the route's stops today: `stale` is a reading, never a status (#124 §2). */
const activePlanOf = (row: PlanRow, stops: readonly SequencedStop[], { named, stopWarnings, unloads }: PlanStopsReading): ActivePlan => ({
  id: row.id,
  solver: row.solver,
  status: row.status,
  trip: row.trip,
  distanceMetres: row.distanceMetres,
  durationSeconds: row.durationSeconds,
  stale: planIsStale({
    named,
    open: stops.filter((stop) => stop.status === "planned").map((stop) => stop.id),
    removed: stops.filter((stop) => stop.status === "skipped" && stop.reason === "regeneration").map((stop) => stop.id),
  }),
  deferredUntil: row.deferredUntil === null ? null : row.deferredUntil.toISOString(),
  stopWarnings,
  unloads,
})

export type PlanContext = {
  activePlan: ActivePlan | null
  /** Each stop's place in the current execution order, 1..n: the active Plan's where there is one, the baseline's otherwise. */
  sequence: Map<string, number>
}

/** By position, ties by id in Postgres's order (`pickupsOfRoute`'s `position, id`): a lowercase id compares by its bytes, as pagination.ts says, and never by the locale's collation. */
const baselineIds = (stops: readonly Pick<SequencedStop, "id" | "position">[]): string[] =>
  [...stops].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((stop) => stop.id)

const sequenceOver = (ordered: readonly string[]): Map<string, number> => new Map(ordered.map((id, index) => [id, index + 1]))

/** The stops in execution order, each carrying its ordinal: the one spelling the office's detail and the driver's read share. */
export function sequencedPickups<Stop extends { id: string }>(stops: readonly Stop[], context: PlanContext): (Stop & { sequence: number })[] {
  return stops.map((stop) => ({ ...stop, sequence: context.sequence.get(stop.id) as number })).sort((a, b) => a.sequence - b.sequence)
}

/** The reading one route's detail needs, over stops the caller already loaded. */
export async function planContextOf(tx: Tx, companyId: string, routeRef: { activePlanId: string | null }, stops: readonly SequencedStop[]): Promise<PlanContext> {
  const baseline = baselineIds(stops)
  if (routeRef.activePlanId === null) return { activePlan: null, sequence: sequenceOver(baseline) }
  const [row] = await tx
    .select(planColumns)
    .from(plan)
    .where(and(eq(plan.companyId, companyId), eq(plan.id, routeRef.activePlanId)))
    .limit(1)
  if (row === undefined) return { activePlan: null, sequence: sequenceOver(baseline) }
  const rows = (await planStopsByPlan(tx, companyId, [row.id])).get(row.id) ?? []
  const reading = planStopsReading(rows, new Set(stops.map((stop) => stop.id)))
  return { activePlan: activePlanOf(row, stops, reading), sequence: sequenceOver(executionOrder(baseline, reading.named)) }
}

/**
 * Each stop's `sequence` by pickup id, for every stop of the routes named
 * (#219): the ordinal a route's detail gives it (`planContextOf`), read in
 * two statements over the routes rather than one per route — every stop of
 * each, since the ordinal counts through the whole route and not only the
 * stops a page holds, and the stops the route's active Plan names, in its
 * order, through the route's own `active_plan_id` in the same statement. A
 * route without a Plan, or whose Plan names nothing, keeps its baseline.
 * Both statements carry the reach (`reachesThroughRoute`), the office's
 * projects or the routes a provider serves, so a stop a provider reads
 * carries the sequence the office reads for it.
 */
export async function sequencesOfRoutes(tx: Tx, principal: Principal, routeIds: readonly string[]): Promise<Map<string, number>> {
  const sequences = new Map<string, number>()
  const ids = [...new Set(routeIds)]
  if (ids.length === 0) return sequences
  const [stops, named] = await Promise.all([
    tx
      .select({ id: pickup.id, routeId: pickup.routeId, position: pickup.position })
      .from(pickup)
      .where(and(eq(pickup.companyId, principal.companyId), reachesThroughRoute(tx, principal, pickup), inArray(pickup.routeId, ids))),
    tx
      .select({ routeId: planStop.routeId, pickupId: planStop.pickupId })
      .from(planStop)
      .innerJoin(route, and(eq(route.companyId, planStop.companyId), eq(route.activePlanId, planStop.planId)))
      .where(and(eq(planStop.companyId, principal.companyId), reachesThroughRoute(tx, principal, planStop), inArray(route.id, ids), isNotNull(planStop.pickupId)))
      .orderBy(asc(planStop.position)),
  ])
  const stopsByRoute = Map.groupBy(stops, (stop) => stop.routeId)
  const namedByRoute = Map.groupBy(named, (stop) => stop.routeId)
  for (const routeId of ids) {
    const order = (namedByRoute.get(routeId) ?? []).flatMap((stop) => (stop.pickupId === null ? [] : [stop.pickupId]))
    for (const [id, ordinal] of sequenceOver(executionOrder(baselineIds(stopsByRoute.get(routeId) ?? []), order))) sequences.set(id, ordinal)
  }
  return sequences
}

/** A stop's ordinal out of `sequencesOfRoutes`, which read every stop of its route: one missing is a bug, never an answer without it. */
export function sequenceIn(sequences: ReadonlyMap<string, number>, stop: { id: string; routeId: string }): number {
  const sequence = sequences.get(stop.id)
  if (sequence === undefined) throw new Error(`pickup ${stop.id} has no place in route ${stop.routeId}'s order`)
  return sequence
}

/** The `ActivePlan` of every route asked for, by route, in three statements over the page's ids: what the live list carries beside each row. */
export async function activePlansByRoute(tx: Tx, companyId: string, rows: readonly { id: string; activePlanId: string | null }[]): Promise<Map<string, ActivePlan>> {
  const withPlans = rows.filter((row) => row.activePlanId !== null)
  if (withPlans.length === 0) return new Map()
  const planIds = withPlans.map((row) => row.activePlanId as string)
  const [plans, planStops, stops] = await Promise.all([
    tx.select(planColumns).from(plan).where(and(eq(plan.companyId, companyId), inArray(plan.id, planIds))),
    planStopsByPlan(tx, companyId, planIds),
    tx
      .select({ id: pickup.id, routeId: pickup.routeId, position: pickup.position, status: pickup.status, reason: pickup.reason })
      .from(pickup)
      .where(
        and(
          eq(pickup.companyId, companyId),
          inArray(
            pickup.routeId,
            withPlans.map((row) => row.id),
          ),
        ),
      ),
  ])
  const planById = new Map(plans.map((row) => [row.id, row] as const))
  const stopsByRoute = new Map<string, SequencedStop[]>()
  for (const stop of stops) {
    const bucket = stopsByRoute.get(stop.routeId) ?? []
    bucket.push(stop)
    stopsByRoute.set(stop.routeId, bucket)
  }
  const readings = new Map<string, ActivePlan>()
  for (const row of withPlans) {
    const planRow = planById.get(row.activePlanId as string)
    if (planRow === undefined) continue
    const routeStops = stopsByRoute.get(row.id) ?? []
    const reading = planStopsReading(planStops.get(planRow.id) ?? [], new Set(routeStops.map((stop) => stop.id)))
    readings.set(row.id, activePlanOf(planRow, routeStops, reading))
  }
  return readings
}

/**
 * The office's door to a Plan (#170): `ensurePlan` of @waste/db/commands/plans
 * asked `interactive` — a dispatcher waits on it (#132 §1) — with a queue no
 * worker has made answered by the error handler as the 503 it is.
 */
export async function ensurePlan(
  tx: Tx,
  principal: Principal,
  routeRow: PlanRoute & { projectId: string },
  request: { solver: PlanSolver; orderedPickupIds: readonly string[] },
  { routing, jobs }: { routing: RoutingIdentity; jobs: JobSender },
): Promise<EnsuredPlan> {
  return await ensureCompanyPlan(tx, principal.companyId, routeRow, { ...request, class: "interactive" }, { routing: { name: routing.name, profile: DEFAULT_PROFILE }, send: jobs.send })
}
