// What the Execution route modules share (Issue #104) beside the rows on the
// wire, which are `@waste/db/shapes/`' (routes, pickups, proofs, unloads,
// driver commands), since the commands and the outbox answer them too: the
// scopes every route statement is bounded by — the office's, the tenant and
// `inProjects`, which every command carries; the reach of the routes' and the
// pickups' reads, the tenant and `reachesRoute`, which is the office's fence
// for an office account and `servesRoute` for a Service Provider's
// (auth/provider.ts, #291 slice 23); the driver door's, the tenant and the
// assignment — the session on the wire, the open session of every route on a
// page in one statement, over the partial unique index that holds one live
// session per route, and the route's detail (`detailOf`, and
// `routeWithSessions` underneath it, which the driver's read adds its own
// pickups to), so routes/routes.ts, routes/pickups.ts, routes/live.ts,
// routes/unloads.ts and routes/driver.ts each say only which route does what.
import type { FlatPoint } from "@waste/contracts/geojson"
import type { NamedPickup } from "@waste/contracts/pickups"
import type { RouteDetail, RoutePlaceNames } from "@waste/contracts/routes"
import type { Session } from "@waste/contracts/sessions"
import type { Tx } from "@waste/db/client"
import { receiptColumns } from "@waste/db/shapes/driver-commands"
import { wasteFraction } from "@waste/db/schema/catalogue"
import { container } from "@waste/db/schema/containers"
import { property, sharedCollectionPoint } from "@waste/db/schema/customers"
import { depot, unloadingStation } from "@waste/db/schema/places"
import { project } from "@waste/db/schema/organisation"
import { planningArea } from "@waste/db/schema/planning-areas"
import { routeScheme } from "@waste/db/schema/route-schemes"
import { pickupColumns, pickupOf, pickupsOfRoute, type PickupRow } from "@waste/db/shapes/pickups"
import { routeColumns, routeWithProgress, type RouteRow } from "@waste/db/shapes/routes"
import { instantOf, stampsOf } from "@waste/db/shapes/times"
import { unloadsAnswered, unloadsFrom, unloadsOfRoute } from "@waste/db/shapes/unloads"
import { driverCommand, pickup, route, session, unload } from "@waste/db/schema/execution"
import { noRouteAssigned } from "@waste/domain/execution/commands"
import { and, asc, eq, inArray, isNull, type SQL } from "drizzle-orm"

import { assignedTo, type DriverProfile } from "../auth/driver"
import type { Principal } from "../auth/principal"
import { reachesRoute, reachesThroughRoute, type ReachedRouteColumns } from "../auth/provider"
import { problem } from "../problem"
import { scoped } from "../scoped"
import { planContextOf, sequencedPickups } from "./plan-shapes"
import { NO_SHIFT, NO_WORKLOAD, shiftsByRoute, workloadsByRoute } from "./workload"
import { NOT_A_ROUTE, requireRow } from "./references"

/** The routes of this company the caller reads: its projects' for an office account, the ones its provider serves for a Service Provider's (`reachesRoute`). What the routes' and the pickups' reads are bounded by, and nothing that writes. */
export const routeReach = (tx: Tx, principal: Principal): SQL | undefined => and(eq(route.companyId, principal.companyId), reachesRoute(tx, principal))

/**
 * The routes: a read reads what `routeReach` reaches (`findReachedRoute`,
 * `getReachedRoute`, the page), a command what the office's projects hold —
 * `findRoute` where its lock is held already or it takes none, and
 * `lockedRoute`, the route the path names locked and read, since every
 * command holds a rule the API rather than the database holds (the status,
 * the licence, the order) and so takes the row lock first and reads
 * afterwards (`@waste/db/commands/shared`).
 */
export const {
  scope: routeScope,
  noSuch: noSuchRoute,
  find: findReachedRoute,
  get: getReachedRoute,
  commanded: findRoute,
  locked: lockedRoute,
  list: listRoutes,
} = scoped(route, { noun: "route", reach: "projects", columns: routeColumns, reads: routeReach })

/**
 * A route a query names, as a read takes it: one the caller reads, and of the
 * project the query names beside it where it names one, or a 400 at the
 * field in the references' sentence. A Service Provider's account names a
 * route its provider serves; an office account a route of its projects.
 */
export async function requireReachedRoute(tx: Tx, principal: Principal, id: string, projectId: string | undefined, path = "routeId"): Promise<void> {
  await requireRow(tx, route, { companyId: principal.companyId, id, also: and(reachesRoute(tx, principal), projectId === undefined ? undefined : eq(route.projectId, projectId)) }, { path, message: NOT_A_ROUTE }, "query")
}

/**
 * The pickups of this company the caller reads: its projects' for an office
 * account, the stops of the routes its provider serves for a Service
 * Provider's (`reachesThroughRoute`). A statement that joins the stop's
 * route already hands it as `joined`, so a provider's fence is the predicate
 * over that join rather than a second read of the same route.
 */
export const pickupReach = (tx: Tx, principal: Principal, joined?: ReachedRouteColumns): SQL | undefined => and(eq(pickup.companyId, principal.companyId), reachesThroughRoute(tx, principal, pickup, joined))

/** The pickups: a read reads what `pickupReach` reaches, a command (`pickupScope`, `findPickup`) what the caller's projects hold. */
export const {
  scope: pickupScope,
  noSuch: noSuchPickup,
  get: getReachedPickup,
  commanded: findPickup,
} = scoped(pickup, { noun: "pickup", reach: "projects", columns: pickupColumns, reads: (tx, principal) => pickupReach(tx, principal) })

export const sessionColumns = {
  id: session.id,
  projectId: session.projectId,
  routeId: session.routeId,
  driverId: session.driverId,
  vehicleId: session.vehicleId,
  trailerId: session.trailerId,
  deviceId: session.deviceId,
  appVersion: session.appVersion,
  startedAt: session.startedAt,
  endedAt: session.endedAt,
  pausedAt: session.pausedAt,
  lastSeenAt: session.lastSeenAt,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
}

export type SessionRow = Pick<typeof session.$inferSelect, keyof typeof sessionColumns>

export function sessionOf(row: SessionRow): Session {
  return {
    id: row.id,
    projectId: row.projectId,
    routeId: row.routeId,
    driverId: row.driverId,
    vehicleId: row.vehicleId,
    trailerId: row.trailerId,
    deviceId: row.deviceId,
    appVersion: row.appVersion,
    startedAt: row.startedAt.toISOString(),
    endedAt: instantOf(row.endedAt),
    pausedAt: instantOf(row.pausedAt),
    lastSeenAt: row.lastSeenAt.toISOString(),
    ...stampsOf(row),
  }
}

export const { get: getSession, list: listSessions } = scoped(session, { noun: "session", reach: "projects", columns: sessionColumns })

export async function sessionsOfRoute(tx: Tx, companyId: string, routeId: string): Promise<SessionRow[]> {
  return await tx
    .select(sessionColumns)
    .from(session)
    .where(and(eq(session.companyId, companyId), eq(session.routeId, routeId)))
    .orderBy(asc(session.id))
}

/** The open session of every route asked for, by route, in one statement: the rows the partial unique index holds to one per route. */
export async function openSessionsByRoute(tx: Tx, companyId: string, routeIds: readonly string[]): Promise<Map<string, SessionRow>> {
  if (routeIds.length === 0) return new Map()
  const rows = await tx
    .select(sessionColumns)
    .from(session)
    .where(and(eq(session.companyId, companyId), inArray(session.routeId, [...routeIds]), isNull(session.endedAt)))
  return new Map(rows.map((row) => [row.routeId, row] as const))
}

/** The unloads of this company, in the projects the caller works in, each with its reading. */
export const { get: getUnload, list: listUnloads } = scoped(unload, { noun: "unload", reach: "projects", read: (tx, principal) => unloadsFrom(tx, principal.companyId).query })

/**
 * What hangs off a route beside its stops: the route with its progress, the
 * open session or null, every session oldest first, its unloads oldest
 * first — the pieces the office's `RouteDetail` and the driver's
 * `DriverRouteDetail` share, each adding pickups of its own shape (the
 * office's bare, the driver's with their places joined, routes/driver.ts) and
 * the active Plan's reading with the `sequence` it gives them (#170,
 * routes/plan-shapes.ts).
 */
export async function routeWithSessions(tx: Tx, companyId: string, row: RouteRow): Promise<Omit<RouteDetail, "pickups" | "activePlan" | "workload" | "shift" | keyof RoutePlaceNames>> {
  const [answered, sessions, unloads] = await Promise.all([routeWithProgress(tx, companyId, row), sessionsOfRoute(tx, companyId, row.id), unloadsOfRoute(tx, companyId, row.id)])
  const open = sessions.find((candidate) => candidate.endedAt === null)
  return { ...answered, session: open === undefined ? null : sessionOf(open), sessions: sessions.map(sessionOf), unloads: await unloadsAnswered(tx, companyId, unloads) }
}

/** What a stop is called (#700): the contracts' `stopNames`. */
export type StopNames = Pick<NamedPickup, "containerLabel" | "wasteFractionName" | "address">

/**
 * The names of the stops a read answers (#700), by pickup id: the
 * container's label, the waste fraction's name and the address of the place
 * the stop is collected at on the service date — what the driver door joins
 * for its own route (`driverPickupsOfRoute`), read here for every reader of
 * the routes and pickups families. One statement over the stops already
 * fenced by the read that loaded them, so it reaches nothing those did not:
 * a Service Provider's account learns the names of the stops of the routes
 * it runs, never a container, a fraction or a place beside them.
 * `pickup_place_exactly_one` holds every stop to one place that is there —
 * a clearance (M12 of #293) to its point, which it is addressed by — so a
 * stop with no address and no point is a broken invariant, and thrown.
 */
export async function stopNamesOf(tx: Tx, companyId: string, stops: readonly Pick<PickupRow, "id">[]): Promise<Map<string, StopNames>> {
  if (stops.length === 0) return new Map()
  const rows = await tx
    .select({
      id: pickup.id,
      containerLabel: container.label,
      wasteFractionName: wasteFraction.name,
      propertyAddress: property.address,
      pointAddress: sharedCollectionPoint.address,
      location: pickup.location,
    })
    .from(pickup)
    .leftJoin(container, and(eq(container.companyId, pickup.companyId), eq(container.id, pickup.containerId)))
    .innerJoin(wasteFraction, and(eq(wasteFraction.companyId, pickup.companyId), eq(wasteFraction.id, pickup.wasteFractionId)))
    .leftJoin(property, and(eq(property.companyId, pickup.companyId), eq(property.id, pickup.propertyId)))
    .leftJoin(sharedCollectionPoint, and(eq(sharedCollectionPoint.companyId, pickup.companyId), eq(sharedCollectionPoint.id, pickup.sharedCollectionPointId)))
    .where(
      and(
        eq(pickup.companyId, companyId),
        inArray(
          pickup.id,
          stops.map((stop) => stop.id),
        ),
      ),
    )
  return new Map(
    rows.map(({ id, containerLabel, wasteFractionName, propertyAddress, pointAddress, location }) => {
      const address = propertyAddress ?? pointAddress ?? (location === null ? null : pointAddressOf(location as FlatPoint))
      if (address === null) throw new Error(`pickup ${id} names no place that is there`)
      return [id, { containerLabel, wasteFractionName, address }]
    }),
  )
}

/** A point as a stop is addressed by in place of a street (M12 of #293): latitude then longitude, five decimals (about a metre), as a map's search box takes it. */
export const pointAddressOf = (point: FlatPoint): string => `${point.coordinates[1].toFixed(5)}, ${point.coordinates[0].toFixed(5)}`

/** A stop with its names (#700), which `stopNamesOf` read for it. */
export function named<Stop extends { id: string }>(stop: Stop, names: ReadonlyMap<string, StopNames>): Stop & StopNames {
  const found = names.get(stop.id)
  if (found === undefined) throw new Error(`pickup ${stop.id} was read without its names`)
  return { ...stop, ...found }
}

/**
 * What the routes a read answers call their places (#760), by route id: the
 * depot's name and the unloading station's, each null where the route names
 * none, and where the route is — its project's name, and its scheme's
 * planning area's, null on the office's ad-hoc route and on a scheme naming
 * no area. Statements over the ids of the routes already fenced by the read
 * that loaded them, so a reader learns the names of the places its routes
 * name and of no other — the Dispatcher's role, which reads no places, the
 * depot it starts at and the station it unloads at; a Service Provider's
 * account, which reads neither projects nor planning areas, the project and
 * the area of each route it runs, and nothing else of either.
 */
export async function placeNamesOf(tx: Tx, companyId: string, rows: readonly Pick<RouteRow, "id" | "projectId" | "routeSchemeId" | "depotId" | "unloadingStationId">[]): Promise<Map<string, RoutePlaceNames>> {
  const depotIds = [...new Set(rows.flatMap((row) => (row.depotId === null ? [] : [row.depotId])))]
  const stationIds = [...new Set(rows.flatMap((row) => (row.unloadingStationId === null ? [] : [row.unloadingStationId])))]
  const projectIds = [...new Set(rows.map((row) => row.projectId))]
  const schemeIds = [...new Set(rows.flatMap((row) => (row.routeSchemeId === null ? [] : [row.routeSchemeId])))]
  const [depots, stations, projects, areas] = await Promise.all([
    depotIds.length === 0 ? [] : tx.select({ id: depot.id, name: depot.name }).from(depot).where(and(eq(depot.companyId, companyId), inArray(depot.id, depotIds))),
    stationIds.length === 0 ? [] : tx.select({ id: unloadingStation.id, name: unloadingStation.name }).from(unloadingStation).where(and(eq(unloadingStation.companyId, companyId), inArray(unloadingStation.id, stationIds))),
    projectIds.length === 0 ? [] : tx.select({ id: project.id, name: project.name }).from(project).where(and(eq(project.companyId, companyId), inArray(project.id, projectIds))),
    schemeIds.length === 0
      ? []
      : tx
          .select({ id: routeScheme.id, name: planningArea.name })
          .from(routeScheme)
          .innerJoin(planningArea, and(eq(planningArea.companyId, routeScheme.companyId), eq(planningArea.id, routeScheme.planningAreaId)))
          .where(and(eq(routeScheme.companyId, companyId), inArray(routeScheme.id, schemeIds))),
  ])
  const depotNames = new Map(depots.map(({ id, name }) => [id, name]))
  const stationNames = new Map(stations.map(({ id, name }) => [id, name]))
  const projectNames = new Map(projects.map(({ id, name }) => [id, name]))
  const areaNames = new Map(areas.map(({ id, name }) => [id, name]))
  return new Map(
    rows.map((row) => [
      row.id,
      {
        depotName: row.depotId === null ? null : (depotNames.get(row.depotId) ?? null),
        unloadingStationName: row.unloadingStationId === null ? null : (stationNames.get(row.unloadingStationId) ?? null),
        projectName: projectNames.get(row.projectId) ?? null,
        planningAreaName: row.routeSchemeId === null ? null : (areaNames.get(row.routeSchemeId) ?? null),
      },
    ]),
  )
}

/** The names a route's places are called by (#760), which `placeNamesOf` read for it. */
export function placeNamesFor(names: ReadonlyMap<string, RoutePlaceNames>, routeId: string): RoutePlaceNames {
  return names.get(routeId) ?? { depotName: null, unloadingStationName: null, projectName: null, planningAreaName: null }
}

/**
 * The route with everything that hangs off it, as the office reads and every
 * office command answers it: the pickups by `sequence` — the active Plan's
 * order where there is one, the baseline's otherwise (#170), each stop
 * carrying its ordinal — and the active Plan's reading beside them.
 */
export async function detailOf(tx: Tx, companyId: string, row: RouteRow): Promise<RouteDetail> {
  const [answered, pickups, workloads] = await Promise.all([routeWithSessions(tx, companyId, row), pickupsOfRoute(tx, companyId, row.id), workloadsByRoute(tx, companyId, [row])])
  const [context, shifts, names, places] = await Promise.all([planContextOf(tx, companyId, row, pickups), shiftsByRoute(tx, companyId, [row], workloads), stopNamesOf(tx, companyId, pickups), placeNamesOf(tx, companyId, [row])])
  return { ...answered, ...placeNamesFor(places, row.id), pickups: sequencedPickups(pickups.map((stop) => named(pickupOf(stop), names)), context), activePlan: context.activePlan, workload: workloads.get(row.id) ?? NO_WORKLOAD, shift: shifts.get(row.id) ?? NO_SHIFT }
}

/** The receipts of the driver's commands, a ledger read once what it hangs off is the caller's: a route the office reads, or the driver's own. */
export const { list: listReceipts } = scoped(driverCommand, { noun: "command receipt", reach: "company", columns: receiptColumns })

// The driver door's scope (routes/driver.ts): the tenant and the assignment,
// never `inProjects`. A route reaches a device because the dispatcher assigned
// it to that driver (auth/driver.ts), and a route outside that is a route that
// is not there, in the domain's own sentence, so the device learns nothing
// about routes it was not given.

/** The routes of this company assigned to this driver — planned for them, or started by them: what every driver route statement is bounded by. */
export const driverRouteScope = (principal: Principal, profile: DriverProfile): SQL | undefined => and(eq(route.companyId, principal.companyId), assignedTo(profile))

/** A route that is not assigned to this driver, or not there: the domain's one sentence. */
export const noSuchAssignedRoute = (id: string) => problem(404, { detail: noRouteAssigned(id) })

export async function findAssignedRoute(tx: Tx, principal: Principal, profile: DriverProfile, id: string): Promise<RouteRow | undefined> {
  const [row] = await tx
    .select(routeColumns)
    .from(route)
    .where(and(driverRouteScope(principal, profile), eq(route.id, id)))
    .limit(1)
  return row
}
