import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { DriverCommandReceipt } from "@waste/contracts/driver-commands"
import { Page } from "@waste/contracts/pagination"
import { Route, RouteDetail, RouteDispatchResults, RouteListItem } from "@waste/contracts/routes"
import { containerType, wasteFraction } from "@waste/db/schema/catalogue"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { driverCommand, outboxEvent, route as routeTable, session } from "@waste/db/schema/execution"
import { plan, planStop } from "@waste/db/schema/routing"
import { unloadingStation, unloadingStationFraction, unloadingStationProject } from "@waste/db/schema/places"
import { driver, vehicle } from "@waste/db/schema/fleet"
import { withCompany } from "@waste/db/tenant"
import { ROUTING_MEASURE_QUEUE } from "@waste/db/commands/plans"
import { Refused } from "@waste/domain/refusal"
import { UNLOAD_SECONDS } from "@waste/domain/execution/workload"
import { PGBOSS_SCHEMA } from "@waste/db/sql/pgboss"
import { and, asc, eq, sql } from "drizzle-orm"
import { PgBoss } from "pg-boss"

import { createApp } from "../app"
import { problem } from "../problem"
import { dispatchRefusalOf } from "../routes/routes"
import { callingAs, type Call } from "./calls"
import { nextMillisecond } from "./clock"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { at, seedExecution, seedRoute, TOWN_HALL, type ExecutionFixtures, type SeededRoute } from "./execution-fixtures"
import { readProblem } from "./read-problem"
import { COPENHAGEN_HOLIDAYS, seedFleet, seedPlanning, SOFIE_LICENCE_EXPIRY, type FleetFixtures } from "./scheme-fixtures"
import { dropTenant, grantRole, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the proofs the fixtures append and the receipt this suite writes, which `wms_api` may not delete. */
const owner = ownerUnderTest()
const RoutePage = Page(Route)
const ReceiptPage = Page(DriverCommandReceipt)

const MODULE = "route-studio.routes"

/** The request's clock, pinned: noon on the fixtures' Monday, so a command's stamp is known. */
const NOON = new Date("2026-10-05T12:00:00Z")

describe("the route endpoints", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  /** The other company, seeded once and read from never again but to prove it is invisible. */
  let b: Tenant
  let fleet: FleetFixtures
  let ex: ExecutionFixtures
  let theirs: ExecutionFixtures
  let app: ReturnType<typeof createApp>
  let olivia: Call
  /** The custom role, granted view and edit, with Project Access to Copenhagen Central only. */
  let viewer: Call
  /** The Service Provider Manager, whose charter grants route-studio view: a role that reaches no project of the company — the foreman. */
  let lars: Call
  let other: Call
  /** A role with `configure.access` and nothing else: the 403s. */
  let ungranted: Call
  /** A route of Harbor Commercial, which the viewer does not work in. */
  let harbors: SeededRoute

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    // The reorder sends a measurement (#170); the queue is the worker's to create at boot, so this suite stands in
    // for it, the way generation.test.ts and plans.test.ts do — never relying on another file's before() in a
    // parallel run.
    const boss = new PgBoss({ connectionString: owner.url, schema: PGBOSS_SCHEMA, migrate: false, supervise: false, schedule: false })
    boss.on("error", () => undefined)
    await boss.start()
    await boss.createQueue(ROUTING_MEASURE_QUEUE, { policy: "exclusive" })
    await boss.stop({ graceful: false, close: true })
    keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    fleet = await seedFleet(pool, a, await seedPlanning(pool, a))
    ex = await seedExecution(pool, a, fleet)
    const theirFleet = await seedFleet(pool, b, await seedPlanning(pool, b))
    theirs = await seedExecution(pool, b, theirFleet)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: MODULE, actions: ["view", "edit"] }])
    app = createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    lars = callingAs(app, keys, a.users.lars, a.companyId)
    other = callingAs(app, keys, b.users.olivia, b.companyId)
    ungranted = callingAs(app, keys, b.users.viewer, b.companyId)
    harbors = await seedRoute(pool, a, fleet, ex, { project: "harbor", plannedDriverId: fleet.drivers.henrik.id, plannedVehicleId: fleet.vehicles.harborTruck.id })
  })
  after(async () => {
    // Jobs first: nobody works the queue here, and a job names its company only in its data.
    for (const companyId of [a?.companyId, b?.companyId]) {
      if (companyId === undefined || !ownerPool) continue
      await ownerPool.db.execute(sql`delete from ${sql.raw(PGBOSS_SCHEMA)}.job where name = ${ROUTING_MEASURE_QUEUE} and data ->> 'companyId' = ${companyId}`)
    }
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    if (b) await dropTenant(pool, b.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response)
  }
  const read = async (id: string, call = olivia): Promise<RouteDetail> => {
    const response = await call(`/routes/${id}`)
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return RouteDetail.parse(await response.json())
  }
  const page = async (call: Call, query = "?limit=200") => RoutePage.parse(await (await call(`/routes${query}`)).json())
  // The fixture Monday's routes share its crew without times; the same-day rule (O7 of #290) is crew-day.test.ts's, so the crew commands here say `acceptSameDay`.
  const sameDay = (action: string, values: unknown) => (["assign", "reschedule", "split"].includes(action) && typeof values === "object" && values !== null && Object.keys(values).length > 0 ? { ...values, acceptSameDay: true } : values)
  const command = (id: string, action: string, values?: unknown, call = olivia) => call(`/routes/${id}/${action}`, { method: "POST", body: sameDay(action, values) })
  const commanded = async (id: string, action: string, values?: unknown, call = olivia): Promise<RouteDetail> => {
    const response = await command(id, action, values, call)
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return RouteDetail.parse(await response.json())
  }
  /** The `Route` inside a detail: what an outbox payload carries. */
  const routeOf = ({ pickups: _pickups, session: _session, sessions: _sessions, unloads: _unloads, activePlan: _activePlan, workload: _workload, shift: _shift, depotName: _depotName, unloadingStationName: _unloadingStationName, projectName: _projectName, planningAreaName: _planningAreaName, ...rest }: RouteDetail): Route => rest
  /** The outbox rows about one aggregate, oldest first, read as `wms_api` under the fence. */
  const eventsAbout = async (aggregateId: string, companyId = a.companyId) =>
    await withCompany(pool.db, companyId, async (tx: Tx) =>
      tx
        .select({ kind: outboxEvent.kind, aggregateKind: outboxEvent.aggregateKind, projectId: outboxEvent.projectId, occurredAt: outboxEvent.occurredAt, payload: outboxEvent.payload, publishedAt: outboxEvent.publishedAt })
        .from(outboxEvent)
        .where(and(eq(outboxEvent.companyId, companyId), eq(outboxEvent.aggregateId, aggregateId)))
        .orderBy(asc(outboxEvent.id)),
    )
  const fresh = (seed: Parameters<typeof seedRoute>[4] = {}) => seedRoute(pool, a, fleet, ex, seed)
  const mads = () => ({ plannedDriverId: fleet.drivers.mads.id, plannedVehicleId: fleet.vehicles.wh24.id })

  describe("GET /routes", () => {
    test("lists the caller's projects' routes in id order with their progress, filters them, and shows nothing to a foreman or across companies", async () => {
      const everything = await page(olivia)
      const ids = everything.items.map((row) => row.id)
      assert.deepEqual(ids.slice(0, 3), [ex.routes.ready.id, ex.routes.planned.id, ex.routes.completed.id], "the order they were made in")
      assert.ok(ids.includes(harbors.id), "Olivia works in every project")
      assert.ok(!ids.includes(theirs.routes.ready.id), "and sees no other company's")
      const ready = everything.items.find((row) => row.id === ex.routes.ready.id)
      assert.deepEqual(ready?.progress, { planned: 3, completed: 0, skipped: 0, failed: 0, total: 3, fraction: 0 })
      assert.deepEqual([ready?.label, ready?.status, ready?.planned.driverId, ready?.planned.vehicleId, ready?.plannedStartTime], [ex.routes.ready.label, "ready", fleet.drivers.mads.id, fleet.vehicles.wh24.id, "06:00"])
      const completed = everything.items.find((row) => row.id === ex.routes.completed.id)
      assert.deepEqual(completed?.progress, { planned: 0, completed: 1, skipped: 1, failed: 1, total: 3, fraction: 1 }, "done is every pickup with an outcome, the skipped counted")
      assert.deepEqual([completed?.actual.driverId, completed?.actual.vehicleId, completed?.actual.trailerId], [fleet.drivers.mads.id, fleet.vehicles.wh24.id, null], "the session's crew is the actual assignment")

      const filtered = async (query: string) => (await page(olivia, `?limit=200${query}`)).items.map((row) => row.id)
      assert.deepEqual(await filtered(`&projectId=${a.projects.harbor.id}`), [harbors.id])
      assert.deepEqual(await filtered(`&routeSchemeId=${ex.schemes.harbor.id}`), [harbors.id])
      assert.deepEqual(await filtered(`&collectionGroupId=${harbors.collectionGroupId}`), [harbors.id])
      assert.deepEqual(await filtered(`&collectionGroupId=${ex.routes.ready.collectionGroupId}`), [ex.routes.ready.id], "a group generates one route a day, so its routes are that route")
      assert.deepEqual(await filtered(`&status=completed`), [ex.routes.completed.id])
      assert.deepEqual(await filtered(`&plannedDriverId=${fleet.drivers.henrik.id}`), [harbors.id])
      assert.deepEqual(await filtered(`&plannedVehicleId=${fleet.vehicles.harborTruck.id}`), [harbors.id])
      assert.ok((await filtered(`&from=${ex.day}&to=${ex.day}`)).includes(ex.routes.ready.id))
      assert.deepEqual(await filtered(`&from=2026-10-06&to=2026-10-06`), [], "no route operates the day after")
      assert.deepEqual(await filtered(`&serviceDate=2026-10-06`), [])
      assert.ok((await filtered(`&serviceDate=${ex.day}`)).includes(ex.routes.planned.id))

      const first = await page(olivia, "?limit=1")
      assert.deepEqual(first.items.map((row) => row.id), [ex.routes.ready.id])
      assert.ok(first.nextCursor !== null)
      assert.deepEqual((await page(olivia, `?limit=2&cursor=${first.nextCursor}`)).items.map((row) => row.id), [ex.routes.planned.id, ex.routes.completed.id])

      const copenhagenOnly = await page(viewer)
      assert.ok(copenhagenOnly.items.some((row) => row.id === ex.routes.ready.id))
      assert.ok(!copenhagenOnly.items.some((row) => row.id === harbors.id), "the viewer works in Copenhagen only")
      assert.deepEqual(await page(lars), { items: [], nextCursor: null }, "a provider's foreman works in no project and lists nothing")
    })

    test("refuses a backwards window, a project out of reach, a bad cursor, and a role without view", async () => {
      const backwards = await refused(await olivia("/routes?from=2026-10-06&to=2026-10-05"), 400)
      assert.deepEqual(backwards.errors?.map((error) => error.path), ["to"])
      const project = await refused(await viewer(`/routes?projectId=${a.projects.harbor.id}`), 400)
      assert.deepEqual(project.errors, [{ path: "projectId", message: "Not a project this account works in" }])
      assert.deepEqual((await refused(await olivia("/routes?cursor=nope"), 400)).errors?.map((error) => error.path), ["cursor"])
      assert.match((await refused(await ungranted("/routes"), 403)).detail ?? "", /view on route-studio\.routes/)
      assert.equal((await app.request("/routes")).status, 401)
    })
  })

  describe("the names of a route's places (#760)", () => {
    test("the list and the detail name the depot and the unloading station to a role that reads no places, and null where the route names none", async () => {
      // The viewer is granted the routes alone, as the Dispatcher is: never `resources.depots`.
      assert.equal((await viewer("/depots")).status, 403, "the viewer reads no places")
      const listed = Page(RouteListItem)
        .parse(await (await viewer("/routes?limit=200")).json())
        .items.find((row) => row.id === ex.routes.ready.id)
      assert.deepEqual([listed?.depotName, listed?.unloadingStationName], ["Nordhavn depot", "ARC Amager Bakke"])
      const detail = await read(ex.routes.ready.id, viewer)
      assert.deepEqual([detail.depotName, detail.unloadingStationName], ["Nordhavn depot", "ARC Amager Bakke"])
      const bare = await fresh({ depotId: null, unloadingStationId: null })
      const unnamed = await read(bare.id, viewer)
      assert.deepEqual([unnamed.depotName, unnamed.unloadingStationName], [null, null])
      const assigned = await commanded(bare.id, "assign", { depotId: fleet.depots.nordhavn.id, unloadingStationId: fleet.stations.amager.id })
      assert.deepEqual([assigned.depotName, assigned.unloadingStationName], ["Nordhavn depot", "ARC Amager Bakke"], "a command answers the route with its places named")
    })
  })

  describe("GET /routes/:id", () => {
    test("answers the route with its pickups by position, its sessions and its unloads", async () => {
      const detail = await read(ex.routes.completed.id)
      assert.deepEqual(detail.pickups.map((stop) => [stop.position, stop.status, stop.reason]), [[1, "completed", null], [2, "failed", "not-presented"], [3, "skipped", "route-ended"]])
      assert.deepEqual(detail.pickups.map((stop) => stop.id), ex.routes.completed.pickupIds)
      assert.equal(detail.session, null, "the session ended with the route")
      assert.equal(detail.sessions.length, 1)
      assert.deepEqual([detail.sessions[0].id, detail.sessions[0].driverId, detail.sessions[0].vehicleId, detail.sessions[0].endedAt], [ex.routes.completed.sessionId, fleet.drivers.mads.id, fleet.vehicles.wh24.id, at(ex.day, "13:00").toISOString()])
      assert.deepEqual(detail.unloads, [])
      assert.deepEqual([detail.dispatchedAt, detail.startedAt, detail.completedAt, detail.cancelledAt], [at(ex.day, "05:30").toISOString(), at(ex.day, "06:00").toISOString(), at(ex.day, "13:00").toISOString(), null])
      assert.equal(detail.generationRunId, null, "a route the fixtures wrote by hand names no run (#97 B's column, since 0012)")

      const active = await fresh({ status: "active", ...mads(), paused: true })
      const running = await read(active.id)
      assert.equal(running.session?.id, active.sessionId, "the open session")
      assert.notEqual(running.session?.pausedAt, null)
      assert.deepEqual(running.actual, { driverId: fleet.drivers.mads.id, vehicleId: fleet.vehicles.wh24.id, trailerId: null })
    })

    test("answers what its stops take and weigh against the planned vehicle's payload, as the list does (O10 of #290)", async () => {
      const set = (values: { density: number | null; seconds: number | null; capacity: number | null }) =>
        withCompany(pool.db, a.companyId, async (tx: Tx) => {
          await tx.update(wasteFraction).set({ densityKgPerCubicMetre: values.density }).where(eq(wasteFraction.id, ex.fractions.residual.id))
          await tx.update(containerType).set({ serviceSeconds: values.seconds }).where(eq(containerType.id, ex.containerTypes.bin.id))
          await tx.update(vehicle).set({ capacityKg: values.capacity }).where(eq(vehicle.id, fleet.vehicles.wh24.id))
        })
      const [before] = await withCompany(pool.db, a.companyId, (tx: Tx) => tx.select({ capacity: vehicle.capacityKg }).from(vehicle).where(eq(vehicle.id, fleet.vehicles.wh24.id)))
      // Residual at 150 kg a cubic metre, a 240 L bin 30 s at the kerb, and a truck that carries 100 kg: three bins of 36 kg each are 8 kg over.
      await set({ density: 150, seconds: 30, capacity: 100 })
      try {
        const route = await fresh({ ...mads() })
        const expected = { stopSeconds: 90, expectedKg: 108, unexpectedStops: 0, capacityKg: 100, overCapacityKg: 8 }
        assert.deepEqual((await read(route.id)).workload, expected)
        const listed = (await (await olivia(`/routes?limit=200&plannedVehicleId=${fleet.vehicles.wh24.id}`)).json()) as { items: unknown[] }
        assert.deepEqual(listed.items.map((item) => RouteListItem.parse(item)).find((item) => item.id === route.id)?.workload, expected)
        // Nothing set: each bin the unknown 60 s, no weight expected, and no payload to read against.
        await set({ density: null, seconds: null, capacity: null })
        assert.deepEqual((await read(route.id)).workload, { stopSeconds: 180, expectedKg: null, unexpectedStops: 3, capacityKg: null, overCapacityKg: null })
      } finally {
        await set({ density: null, seconds: null, capacity: before.capacity })
      }
    })

    test("answers its day against its planned driver's shift, the over-shift verdict, as the list does (O14 of #290)", async () => {
      const route = await fresh({ ...mads() })
      const setShift = (values: Partial<typeof driver.$inferInsert>) => withCompany(pool.db, a.companyId, async (tx: Tx) => tx.update(driver).set(values).where(eq(driver.id, fleet.drivers.mads.id)))
      const noShift = { shiftStart: null, shiftEnd: null, breakMinutes: null, breakWindowStart: null, breakWindowEnd: null }
      // No shift on record and no measured Plan: nothing to judge.
      assert.deepEqual((await read(route.id)).shift, { shift: null, startsAt: null, workSeconds: null, overShiftSeconds: null })
      await setShift({ shiftStart: "07:00", shiftEnd: "08:00", breakMinutes: 15, breakWindowStart: null, breakWindowEnd: null })
      try {
        const shift = { from: "07:00", to: "08:00", breakMinutes: 15, breakWindow: null }
        assert.deepEqual((await read(route.id)).shift, { shift, startsAt: "07:00", workSeconds: null, overShiftSeconds: null }, "the shift's start without a planned one, and no verdict without a measured Plan")
        // An optimiser's Plan of 40 minutes' drive that waited 10 for a window, leaving at 07:10: with the three bins' 3 minutes and the 15-minute break the route works 68 minutes and ends at 08:18.
        const planId = testId()
        await ownerPool.db.insert(plan).values({ id: planId, companyId: a.companyId, projectId: route.projectId, routeId: route.id, solver: "optimiser", status: "ready", fingerprint: "o14", trip: "stops-only", provider: "fake", distanceMetres: 9_000, durationSeconds: 2_400, waitingSeconds: 600 })
        await ownerPool.db.update(routeTable).set({ activePlanId: planId, plannedStartTime: "07:10" }).where(eq(routeTable.id, route.id))
        const verdict = { shift, startsAt: "07:10", workSeconds: 2_400 + 600 + 180 + 900, overShiftSeconds: 1_080 }
        assert.deepEqual((await read(route.id)).shift, verdict)
        const listed = (await (await olivia(`/routes?limit=200&plannedDriverId=${fleet.drivers.mads.id}`)).json()) as { items: unknown[] }
        assert.deepEqual(listed.items.map((item) => RouteListItem.parse(item)).find((item) => item.id === route.id)?.shift, verdict)
        await setShift({ shiftEnd: "09:00" })
        assert.equal((await read(route.id)).shift.overShiftSeconds, 0, "within a longer shift")
        // A stop the Plan holds outside its window is named on the active Plan's reading, by its place in the order.
        await ownerPool.db.insert(planStop).values({ companyId: a.companyId, projectId: route.projectId, routeId: route.id, planId, pickupId: route.pickupIds[0], position: 1, windowWarning: "window-unreachable" })
        assert.deepEqual((await read(route.id)).activePlan?.stopWarnings, [{ pickupId: route.pickupIds[0], position: 1, warning: "window-unreachable" }])
      } finally {
        await setShift(noShift)
      }
    })

    test("answers the unload visits its active Plan makes on the way, each after the stop it follows, a stop warning's place counting the pickups alone, and the verdict working each visit (O15 of #290)", async () => {
      const route = await fresh({ ...mads() })
      const setShift = (values: Partial<typeof driver.$inferInsert>) => withCompany(pool.db, a.companyId, async (tx: Tx) => tx.update(driver).set(values).where(eq(driver.id, fleet.drivers.mads.id)))
      await setShift({ shiftStart: "07:00", shiftEnd: "15:00", breakMinutes: null, breakWindowStart: null, breakWindowEnd: null })
      try {
        const planId = testId()
        await ownerPool.db.insert(plan).values({ id: planId, companyId: a.companyId, projectId: route.projectId, routeId: route.id, solver: "manual", status: "ready", fingerprint: "o15", trip: "full", provider: "fake", distanceMetres: 9_000, durationSeconds: 2_400 })
        const [first, second, third] = route.pickupIds
        const row = (position: number, stop: { pickupId: string; windowWarning?: "window-unreachable" } | "unload"): typeof planStop.$inferInsert => ({
          companyId: a.companyId,
          projectId: route.projectId,
          routeId: route.id,
          planId,
          position,
          ...(stop === "unload" ? { kind: "unload", unloadingStationId: fleet.stations.amager.id } : stop),
        })
        await ownerPool.db.insert(planStop).values([row(1, { pickupId: second }), row(2, "unload"), row(3, { pickupId: first, windowWarning: "window-unreachable" }), row(4, { pickupId: third })])
        await ownerPool.db.update(routeTable).set({ activePlanId: planId, plannedStartTime: null }).where(eq(routeTable.id, route.id))
        const detail = await read(route.id)
        assert.deepEqual(detail.activePlan?.unloads, [{ afterPickupId: second, unloadingStationId: fleet.stations.amager.id }])
        assert.deepEqual(detail.activePlan?.stopWarnings, [{ pickupId: first, position: 2, warning: "window-unreachable" }], "second among the Plan's pickups, the visit before it not counted")
        assert.deepEqual(
          detail.pickups.map((stop) => [stop.id, stop.sequence]),
          [
            [second, 1],
            [first, 2],
            [third, 3],
          ],
        )
        // 40 minutes' drive, three bins at the kerb and one visit to the station.
        assert.equal(detail.shift.workSeconds, 2_400 + detail.workload.stopSeconds + UNLOAD_SECONDS)
        const listed = (await (await olivia(`/routes?limit=200&plannedDriverId=${fleet.drivers.mads.id}`)).json()) as { items: unknown[] }
        const item = listed.items.map((entry) => RouteListItem.parse(entry)).find((entry) => entry.id === route.id)
        assert.deepEqual([item?.activePlan?.unloads, item?.shift.workSeconds], [detail.activePlan?.unloads, detail.shift.workSeconds], "the list reads it as the detail does")
      } finally {
        await setShift({ shiftStart: null, shiftEnd: null, breakMinutes: null, breakWindowStart: null, breakWindowEnd: null })
      }
    })

    test("answers 404 for another company's, for one in a project the caller does not work in, and for an id nobody minted", async () => {
      await refused(await olivia(`/routes/${theirs.routes.ready.id}`), 404)
      assert.equal((await read(theirs.routes.ready.id, other)).id, theirs.routes.ready.id, "still there for its own company")
      await refused(await viewer(`/routes/${harbors.id}`), 404)
      await refused(await lars(`/routes/${harbors.id}`), 404)
      await refused(await olivia(`/routes/${testId()}`), 404)
      assert.deepEqual((await refused(await olivia("/routes/not-a-uuid"), 400)).errors?.map((error) => error.path), ["id"])
      assert.match((await refused(await ungranted(`/routes/${harbors.id}`), 403)).detail ?? "", /view on route-studio\.routes/)
    })
  })

  describe("POST /routes/:id/assign", () => {
    test("moves the planned assignment, writes route-reassigned when the driver or the vehicle moved and not otherwise, and a null clears", async () => {
      const seeded = await fresh()
      await nextMillisecond()
      const assigned = await commanded(seeded.id, "assign", {
        driverId: fleet.drivers.mads.id,
        vehicleId: fleet.vehicles.wh24.id,
        trailerId: fleet.vehicles.trailer.id,
        depotId: fleet.depots.nordhavn.id,
        unloadingStationId: fleet.stations.amager.id,
      })
      assert.deepEqual(assigned.planned, {
        driverId: fleet.drivers.mads.id,
        vehicleId: fleet.vehicles.wh24.id,
        trailerId: fleet.vehicles.trailer.id,
        serviceProviderId: null,
        depotId: fleet.depots.nordhavn.id,
        unloadingStationId: fleet.stations.amager.id,
      })
      assert.equal(assigned.status, "planned", "a planned route stays planned")
      assert.deepEqual(assigned.actual, { driverId: null, vehicleId: null, trailerId: null }, "the actual assignment is the session's, not a form's")
      const [reassigned, ...more] = await eventsAbout(seeded.id)
      assert.equal(more.length, 0)
      assert.deepEqual([reassigned.kind, reassigned.aggregateKind, reassigned.projectId, reassigned.occurredAt.toISOString(), reassigned.publishedAt], ["route-reassigned", "route", seeded.projectId, NOON.toISOString(), null])
      assert.deepEqual(Route.parse(reassigned.payload), routeOf(assigned), "the payload is the route as answered")

      const towed = await commanded(seeded.id, "assign", { trailerId: null })
      assert.equal(towed.planned.trailerId, null)
      assert.equal((await eventsAbout(seeded.id)).length, 1, "a trailer moving is no reassignment")
      assert.deepEqual(await read(seeded.id), towed)

      const ready = await commanded(ex.routes.ready.id, "assign", { vehicleId: fleet.vehicles.wh25.id })
      assert.equal(ready.status, "ready", "a ready route stays ready")
      assert.equal((await eventsAbout(ex.routes.ready.id)).at(-1)?.kind, "route-reassigned")
      await commanded(ex.routes.ready.id, "assign", { vehicleId: fleet.vehicles.wh24.id })
    })

    test("holds what the body names to the route's project and its kind (400), the pair to the licence on the operating date (400), then what is named afresh to its status (409)", async () => {
      const seeded = await fresh()
      const asVehicle = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.trailer.id }), 400)
      assert.deepEqual(asVehicle.errors, [{ path: "vehicleId", message: "Not a powered vehicle of this project" }])
      const elsewhere = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.harborTruck.id }), 400)
      assert.deepEqual(elsewhere.errors, [{ path: "vehicleId", message: "Not a powered vehicle of this project" }], "Harbor Commercial's truck is not Copenhagen's")
      const asTrailer = await refused(await command(seeded.id, "assign", { trailerId: fleet.vehicles.wh25.id }), 400)
      assert.deepEqual(asTrailer.errors, [{ path: "trailerId", message: "Not a trailer of this project" }])
      const driver = await refused(await command(seeded.id, "assign", { driverId: fleet.drivers.henrik.id }), 400)
      assert.deepEqual(driver.errors, [{ path: "driverId", message: "Not a driver of this project" }])
      const depot = await refused(await command(seeded.id, "assign", { depotId: fleet.depots.harbor.id }), 400)
      assert.deepEqual(depot.errors, [{ path: "depotId", message: "Not a depot of this project" }])
      const station = await refused(await command(seeded.id, "assign", { unloadingStationId: testId() }), 400)
      assert.deepEqual(station.errors, [{ path: "unloadingStationId", message: "Not an unloading station of this company" }])

      // A station of the company that takes glass and nothing else: the route collects residual waste.
      const glassworks = testId()
      await withCompany(pool.db, a.companyId, async (tx: Tx) => {
        await tx.insert(unloadingStation).values({ id: glassworks, companyId: a.companyId, code: "GLASS", name: "Glassworks", address: "Glasvej 1", location: TOWN_HALL, ownership: "external", status: "active" })
        await tx.insert(unloadingStationFraction).values({ id: testId(), companyId: a.companyId, unloadingStationId: glassworks, wasteFractionId: ex.fractions.glass.id })
      })
      const acceptsNone = await refused(await command(seeded.id, "assign", { unloadingStationId: glassworks }), 400)
      assert.deepEqual(acceptsNone.errors, [{ path: "unloadingStationId", message: "Glassworks accepts none of this route's waste fractions" }])
      const empty = await fresh({ pickups: [] })
      assert.equal((await commanded(empty.id, "assign", { unloadingStationId: glassworks })).planned.unloadingStationId, glassworks, "a route with no pickups yet collects nothing a station could refuse")
      // A station that receives no load is a 409 naming it, after the 400s (#759); one the route already names is not asked again.
      const setGlassworks = (status: "active" | "seasonal" | "draft" | "closed") =>
        withCompany(pool.db, a.companyId, (tx: Tx) => tx.update(unloadingStation).set({ status }).where(and(eq(unloadingStation.companyId, a.companyId), eq(unloadingStation.id, glassworks))))
      const another = await fresh({ pickups: [] })
      for (const status of ["closed", "draft"] as const) {
        await setGlassworks(status)
        const closed = await refused(await command(another.id, "assign", { unloadingStationId: glassworks }), 409)
        assert.equal(closed.detail, `Glassworks is ${status}; a route empties at a station that is active or seasonal`)
      }
      assert.equal((await commanded(empty.id, "assign", { unloadingStationId: glassworks })).planned.unloadingStationId, glassworks, "the station a route already names is not a new reference")
      await setGlassworks("seasonal")
      assert.equal((await commanded(another.id, "assign", { unloadingStationId: glassworks })).planned.unloadingStationId, glassworks, "a seasonal station receives loads")
      await setGlassworks("active")
      // A station that names projects serves those alone (#759): named afresh on another project's route it is a 409 naming both, after the 400s; one naming none serves every project.
      const serves = (projectIds: string[]) =>
        withCompany(pool.db, a.companyId, async (tx: Tx) => {
          await tx.delete(unloadingStationProject).where(and(eq(unloadingStationProject.companyId, a.companyId), eq(unloadingStationProject.unloadingStationId, glassworks)))
          if (projectIds.length > 0) await tx.insert(unloadingStationProject).values(projectIds.map((projectId) => ({ id: testId(), companyId: a.companyId, unloadingStationId: glassworks, projectId })))
        })
      try {
        await serves([a.projects.harbor.id])
        const third = await fresh({ pickups: [] })
        const notServed = await refused(await command(third.id, "assign", { unloadingStationId: glassworks }), 409)
        assert.equal(notServed.detail, `Glassworks doesn't serve ${a.projects.copenhagen.name}; a route empties at a station that serves its project`)
        const adHoc = await refused(await olivia("/routes", { method: "POST", body: { projectId: a.projects.copenhagen.id, operatingDate: "2026-10-06", unloadingStationId: glassworks } }), 409)
        assert.equal(adHoc.detail, notServed.detail, "New route holds the same rule")
        assert.equal((await commanded(empty.id, "assign", { unloadingStationId: glassworks })).planned.unloadingStationId, glassworks, "the station a route already names is not asked again")
        await serves([a.projects.harbor.id, a.projects.copenhagen.id])
        assert.equal((await commanded(third.id, "assign", { unloadingStationId: glassworks })).planned.unloadingStationId, glassworks, "a station naming the route's project serves it")
      } finally {
        await serves([])
      }

      const noClass = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.wh24.id, driverId: fleet.drivers.jonas.id }), 400)
      assert.deepEqual(noClass.errors, [{ path: "driverId", message: "Jonas Lind holds no licence class on record" }])
      const tooLow = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.wh24.id, driverId: fleet.drivers.freja.id }), 400)
      assert.deepEqual(tooLow.errors, [{ path: "driverId", message: "Freja Holm needs a C licence for WH-24" }])
      const expired = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.wh24.id, driverId: fleet.drivers.sofie.id }), 400)
      assert.deepEqual(expired.errors, [{ path: "driverId", message: `Sofie Nielsen's licence expires on ${SOFIE_LICENCE_EXPIRY}, before the operating date` }], "the operating date is a day already")
      await commanded(seeded.id, "assign", { vehicleId: fleet.vehicles.wh24.id, driverId: fleet.drivers.mads.id })
      const swapped = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.wh25.id, driverId: fleet.drivers.freja.id }), 400)
      assert.deepEqual(swapped.errors, [{ path: "driverId", message: "Freja Holm needs a CE licence for WH-25" }], "judged against the vehicle the route ends up with")
      const soloTruck = await refused(await command(seeded.id, "assign", { driverId: fleet.drivers.freja.id }), 400)
      assert.deepEqual(soloTruck.errors, [{ path: "driverId", message: "Freja Holm needs a C licence for WH-24" }], "a driver moving alone is judged against the stored vehicle")

      const retired = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.retired.id }), 409)
      assert.equal(retired.detail, "WH-99 is retired; a route needs a vehicle in service")
      // A truck in the workshop today: an allocation for next month takes it (@waste/domain/status-gates), a route going out does not.
      const shop = testId()
      await withCompany(pool.db, a.companyId, async (tx: Tx) => {
        const [{ vehicleTypeId }] = await tx.select({ vehicleTypeId: vehicle.vehicleTypeId }).from(vehicle).where(eq(vehicle.id, fleet.vehicles.wh24.id))
        await tx.insert(vehicle).values({ id: shop, companyId: a.companyId, projectId: a.projects.copenhagen.id, registration: "CN 42 555", callsign: "WH-55", kind: "powered-vehicle", vehicleTypeId, ownership: "company", status: "maintenance", requiredLicenceClass: "c" })
      })
      const inTheShop = await refused(await command(seeded.id, "assign", { vehicleId: shop }), 409)
      assert.equal(inTheShop.detail, "WH-55 is maintenance; a route needs a vehicle in service", "a route goes out with a vehicle in service: the rule its start holds")
      const retiredTrailer = await refused(await command(seeded.id, "assign", { trailerId: fleet.vehicles.retiredTrailer.id }), 409)
      assert.equal(retiredTrailer.detail, "WH-T99 is retired; a route needs a trailer in service")
      const inactive = await refused(await command(seeded.id, "assign", { driverId: fleet.drivers.karen.id }), 409)
      assert.equal(inactive.detail, "Karen Holt is inactive; a route needs an active driver", "the licence, which Karen holds, passes, and the status refuses")
      const suspended = await refused(await command(seeded.id, "assign", { driverId: fleet.drivers.peter.id }), 409)
      assert.equal(suspended.detail, "Peter Lund is suspended; a route needs an active driver")
      const elsewhereFirst = await refused(await command(seeded.id, "assign", { vehicleId: fleet.vehicles.retired.id, driverId: fleet.drivers.henrik.id }), 400)
      assert.deepEqual(elsewhereFirst.errors, [{ path: "driverId", message: "Not a driver of this project" }], "every 400 comes before the status 409")
      const nothing = await refused(await command(seeded.id, "assign", {}), 400)
      assert.deepEqual(nothing.errors?.map((error) => error.path), [""], "a body must move something")
      const member = await refused(await command(seeded.id, "assign", { status: "ready" }), 400)
      assert.ok(member.errors?.some((error) => /status/.test(error.message)), "the status moves through dispatch, never a form")
      assert.deepEqual((await read(seeded.id)).planned.vehicleId, fleet.vehicles.wh24.id, "no refused body wrote anything")
      assert.equal((await eventsAbout(seeded.id)).length, 1, "one reassignment went through")
    })

    test("holds the driver to the combination's class where the route names a trailer (#756): the higher of the vehicle's and the trailer's, at the trailer when it alone moved", async () => {
      // A C driver and a trailer that needs CE, of this test's own: WH-24 (C) alone is Omar's to drive, with the trailer it is not.
      const omar = { id: testId(), name: "Omar Farouk" }
      const heavyTrailer = testId()
      await withCompany(pool.db, a.companyId, async (tx: Tx) => {
        const [{ vehicleTypeId }] = await tx.select({ vehicleTypeId: vehicle.vehicleTypeId }).from(vehicle).where(eq(vehicle.id, fleet.vehicles.trailer.id))
        await tx.insert(driver).values({ ...omar, companyId: a.companyId, projectId: a.projects.copenhagen.id, employment: "employee", licenceClass: "c", licenceExpiry: "2030-12-31", status: "active" })
        await tx.insert(vehicle).values({ id: heavyTrailer, companyId: a.companyId, projectId: a.projects.copenhagen.id, registration: "CN 90 756", callsign: "WH-T56", kind: "trailer", vehicleTypeId, ownership: "company", status: "active", requiredLicenceClass: "ce" })
      })
      const seeded = await fresh()
      await commanded(seeded.id, "assign", { vehicleId: fleet.vehicles.wh24.id, driverId: omar.id })
      const sentence = "Omar Farouk needs a CE licence for WH-24 with WH-T56"
      const towed = await refused(await command(seeded.id, "assign", { trailerId: heavyTrailer }), 400)
      assert.deepEqual(towed.errors, [{ path: "trailerId", message: sentence }], "the trailer raised the class, so the trailer is refused")
      assert.equal((await read(seeded.id)).planned.trailerId, null, "nothing was written")
      const withDriver = await refused(await command(seeded.id, "assign", { trailerId: heavyTrailer, driverId: omar.id }), 400)
      assert.deepEqual(withDriver.errors, [{ path: "driverId", message: sentence }], "a body moving the driver too is refused at the driver")
      const pair = await commanded(seeded.id, "assign", { trailerId: heavyTrailer, driverId: fleet.drivers.mads.id })
      assert.equal(pair.planned.trailerId, heavyTrailer, "Mads holds CE, which covers the pair")
      const back = await refused(await command(seeded.id, "assign", { driverId: omar.id }), 400)
      assert.deepEqual(back.errors, [{ path: "driverId", message: sentence }], "a driver moving alone is judged against the stored vehicle and trailer")
      assert.equal((await commanded(seeded.id, "assign", { trailerId: fleet.vehicles.trailer.id, driverId: omar.id })).planned.driverId, omar.id, "a B trailer behind a C truck needs C")
    })

    test("moves the planned service provider (O5 of #290): one of the company's, cleared with null, holding the planned route and telling the reassignment", async () => {
      const seeded = await fresh()
      await nextMillisecond()
      const provided = await commanded(seeded.id, "assign", { serviceProviderId: a.serviceProviders.nordren.id })
      assert.equal(provided.planned.serviceProviderId, a.serviceProviders.nordren.id)
      assert.equal(provided.heldAt, NOON.toISOString(), "the office moved who runs it: the next run keeps it")
      assert.deepEqual((await eventsAbout(seeded.id)).map((event) => event.kind), ["route-reassigned"], "who runs the route moved")
      const theirProvider = await refused(await command(seeded.id, "assign", { serviceProviderId: b.serviceProviders.nordren.id }), 400)
      assert.deepEqual(theirProvider.errors, [{ path: "serviceProviderId", message: "Not a service provider of this company" }])
      assert.equal((await commanded(seeded.id, "assign", { serviceProviderId: null })).planned.serviceProviderId, null)
      assert.equal((await eventsAbout(seeded.id)).length, 2)
    })

    test("keeps a ready route's driver: clearing it is refused (409), while moving it, and clearing a planned route's, are not", async () => {
      const kept = await refused(await command(ex.routes.ready.id, "assign", { driverId: null }), 409)
      assert.equal(kept.detail, `Route ${ex.routes.ready.label} is dispatched; assign another driver or cancel it`)
      assert.equal((await read(ex.routes.ready.id)).planned.driverId, fleet.drivers.mads.id, "the driver stands: a dispatched route without one would reach no device")
      assert.equal((await commanded(ex.routes.ready.id, "assign", { driverId: fleet.drivers.mads.id })).planned.driverId, fleet.drivers.mads.id, "moving the driver is not clearing it")
      const seeded = await fresh(mads())
      assert.equal((await commanded(seeded.id, "assign", { driverId: null })).planned.driverId, null, "a planned route may lose its driver; dispatch asks for one")
    })

    test("refuses a route that runs, one that has ended, one another company or project owns, and a role without edit", async () => {
      const active = await fresh({ status: "active" })
      const running = await refused(await command(active.id, "assign", { trailerId: fleet.vehicles.trailer.id }), 409)
      assert.equal(running.detail, `Route ${active.label} is active; the session's driver and vehicle are its actual assignment`)
      const done = await refused(await command(ex.routes.completed.id, "assign", { trailerId: fleet.vehicles.trailer.id }), 409)
      assert.equal(done.detail, `Route ${ex.routes.completed.label} is completed and does not change`)
      const cancelled = await fresh({ status: "cancelled" })
      const gone = await refused(await command(cancelled.id, "assign", { trailerId: fleet.vehicles.trailer.id }), 409)
      assert.equal(gone.detail, `Route ${cancelled.label} is cancelled and does not change`)
      await refused(await command(theirs.routes.planned.id, "assign", { driverId: fleet.drivers.mads.id }), 404)
      await refused(await command(harbors.id, "assign", { driverId: fleet.drivers.henrik.id }, viewer), 404)
      // The provider manager's charter grants the routes' `edit` to crew the routes it runs (#291 slice 23b), and NordRen runs none here: the family's 404.
      await refused(await command(harbors.id, "assign", { driverId: fleet.drivers.henrik.id }, lars), 404)
      assert.match((await refused(await command(harbors.id, "assign", { driverId: fleet.drivers.henrik.id }, ungranted), 403)).detail ?? "", /edit on route-studio\.routes/)
    })
  })

  describe("POST /routes/:id/dispatch", () => {
    test("needs a planned driver, moves planned to ready with the stamp and the event, and answers a ready route as it stands without a write", async () => {
      const seeded = await fresh()
      const nobody = await refused(await command(seeded.id, "dispatch"), 409)
      assert.equal(nobody.detail, `Route ${seeded.label} has no planned driver; assign one first`)
      assert.equal((await read(seeded.id)).status, "planned")
      await commanded(seeded.id, "assign", { driverId: fleet.drivers.mads.id, vehicleId: fleet.vehicles.wh24.id })
      await nextMillisecond()
      const dispatched = await commanded(seeded.id, "dispatch")
      assert.deepEqual([dispatched.status, dispatched.dispatchedAt], ["ready", NOON.toISOString()])
      const events = await eventsAbout(seeded.id)
      assert.deepEqual(events.map((event) => event.kind), ["route-reassigned", "route-dispatched"])
      assert.deepEqual(Route.parse(events[1].payload), routeOf(dispatched))
      assert.equal(events[1].occurredAt.toISOString(), NOON.toISOString(), "the command's instant")

      const again = await commanded(seeded.id, "dispatch")
      assert.deepEqual(again, dispatched, "idempotent: the same row, the same stamp")
      assert.equal((await eventsAbout(seeded.id)).length, 2, "and no second event")
    })

    test("refuses an active, a completed and a cancelled route in the machine's words", async () => {
      const active = await fresh({ status: "active" })
      assert.equal((await refused(await command(active.id, "dispatch"), 409)).detail, `Route ${active.label} is already active`)
      assert.equal((await refused(await command(ex.routes.completed.id, "dispatch"), 409)).detail, `Route ${ex.routes.completed.label} is completed and does not change`)
      const cancelled = await fresh({ status: "cancelled" })
      assert.equal((await refused(await command(cancelled.id, "dispatch"), 409)).detail, `Route ${cancelled.label} is cancelled and does not change`)
      await refused(await command(theirs.routes.planned.id, "dispatch"), 404)
      await refused(await command(harbors.id, "dispatch", undefined, viewer), 404)
      assert.match((await refused(await command(harbors.id, "dispatch", undefined, ungranted), 403)).detail ?? "", /edit on route-studio\.routes/)
    })
  })

  describe("POST /routes/dispatch", () => {
    const dispatchMany = (routeIds: unknown, call = olivia) => call("/routes/dispatch", { method: "POST", body: { routeIds } })

    test("dispatches a day or a selection route by route (O5 of #290): each judged as its own dispatch, answered in the body's order, a refusal leaving the others to go ahead", async () => {
      const assigned = await fresh(mads())
      const unassigned = await fresh()
      const ready = await fresh({ status: "ready", ...mads() })
      const active = await fresh({ status: "active" })
      await nextMillisecond()
      const body = [unassigned.id, assigned.id, theirs.routes.planned.id, ready.id, active.id]
      const response = await dispatchMany(body)
      assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
      const { results } = RouteDispatchResults.parse(await response.json())
      assert.deepEqual(
        results.map((result) => [result.routeId, result.outcome, result.outcome === "refused" ? result.status : result.route.status]),
        [
          [unassigned.id, "refused", 409],
          [assigned.id, "dispatched", "ready"],
          [theirs.routes.planned.id, "refused", 404],
          [ready.id, "dispatched", "ready"],
          [active.id, "refused", 409],
        ],
      )
      const refusals = results.flatMap((result) => (result.outcome === "refused" ? [result.detail] : []))
      assert.deepEqual(refusals, [`Route ${unassigned.label} has no planned driver; assign one first`, `No route ${theirs.routes.planned.id} in the projects this account works in`, `Route ${active.label} is already active`], "each in its own dispatch's words; another company's route is a route that is not here")

      // What each route now is, and the news each is worth: one route-dispatched for the one that moved, none for the one already ready.
      const dispatched = await read(assigned.id)
      assert.deepEqual([dispatched.status, dispatched.dispatchedAt], ["ready", NOON.toISOString()])
      const moved = results.find((result) => result.routeId === assigned.id)
      assert.deepEqual(moved?.outcome === "dispatched" ? moved.route : undefined, routeOf(dispatched), "the route as it now stands")
      assert.deepEqual((await eventsAbout(assigned.id)).map((event) => event.kind), ["route-dispatched"])
      assert.equal((await eventsAbout(ready.id)).length, 0, "a ready route is answered as it stands, without a write")
      assert.equal((await read(unassigned.id)).status, "planned", "a refusal rolled back its own route alone")
      assert.equal((await eventsAbout(unassigned.id)).length, 0)
    })

    test("refuses a body naming no route, one twice or more than fifty, and a role without edit", async () => {
      const seeded = await fresh(mads())
      assert.equal((await refused(await dispatchMany([]), 400)).errors?.[0]?.path, "routeIds")
      assert.equal((await refused(await dispatchMany([seeded.id, seeded.id]), 400)).errors?.[0]?.message, "Name each route once: a route is dispatched once")
      assert.equal((await refused(await dispatchMany(Array.from({ length: 51 }, () => testId())), 400)).errors?.[0]?.path, "routeIds")
      assert.match((await refused(await dispatchMany([seeded.id], ungranted), 403)).detail ?? "", /edit on route-studio\.routes/)
      assert.equal((await read(seeded.id)).status, "planned", "nothing refused was written")
    })
  })

  describe("POST /routes/:id/reschedule", () => {
    test("moves the operating date and the start and never the service date, judging the licence on the new day where both are planned", async () => {
      const seeded = await fresh({ ...mads() })
      const moved = await commanded(seeded.id, "reschedule", { operatingDate: "2026-10-06", plannedStartTime: "07:15" })
      assert.deepEqual([moved.operatingDate, moved.serviceDate, moved.plannedStartTime], ["2026-10-06", ex.day, "07:15"])
      const cleared = await commanded(seeded.id, "reschedule", { plannedStartTime: null })
      assert.deepEqual([cleared.operatingDate, cleared.plannedStartTime], ["2026-10-06", null])

      // Sofie's licence holds through 2026-09-05: a route she is planned for on the 1st may not move past it.
      const sofies = await fresh({ operatingDate: "2026-09-01", plannedDriverId: fleet.drivers.sofie.id, plannedVehicleId: fleet.vehicles.wh24.id })
      const past = await refused(await command(sofies.id, "reschedule", { operatingDate: "2026-09-10" }), 400)
      assert.deepEqual(past.errors, [{ path: "operatingDate", message: `Sofie Nielsen's licence expires on ${SOFIE_LICENCE_EXPIRY}, before the operating date` }])
      // Her last day is a Saturday, which the Monday scheme does not serve: taken knowingly (O5 of #290), and her licence holds on it.
      assert.equal((await commanded(sofies.id, "reschedule", { operatingDate: SOFIE_LICENCE_EXPIRY, acceptNonWorkingDay: true })).operatingDate, SOFIE_LICENCE_EXPIRY, "her last day holds")
      const nothing = await refused(await command(seeded.id, "reschedule", {}), 400)
      assert.deepEqual(nothing.errors?.map((error) => error.path), [""])
      const identity = await refused(await command(seeded.id, "reschedule", { serviceDate: "2026-10-06" }), 400)
      assert.ok(identity.errors?.some((error) => /serviceDate/.test(error.message)), "the service date is the identity and no body moves it")
      assert.equal((await eventsAbout(seeded.id)).length, 0, "a reschedule is nobody else's news")
    })

    test("judges the new day against the project's calendar (O5 of #290): a holiday or a weekend day the scheme does not run on is taken only knowingly, a working day as ever", async () => {
      const seeded = await fresh({ ...mads() })
      const holiday = await refused(await command(seeded.id, "reschedule", { operatingDate: COPENHAGEN_HOLIDAYS.christmasEve }), 409)
      assert.equal(holiday.detail, `Thu 24 Dec is Christmas Eve, a holiday on the project's calendar; confirm the move to run route ${seeded.label} on a non-working day`)
      const weekend = await refused(await command(seeded.id, "reschedule", { operatingDate: "2026-10-10", plannedStartTime: "08:00" }), 409)
      assert.equal(weekend.detail, `Sat 10 Oct is a Saturday of the project's weekend; confirm the move to run route ${seeded.label} on a non-working day`)
      const untouched = await read(seeded.id)
      assert.deepEqual([untouched.operatingDate, untouched.plannedStartTime], [ex.day, null], "a refused move wrote nothing, its start included")

      const knowingly = await commanded(seeded.id, "reschedule", { operatingDate: "2026-10-10", acceptNonWorkingDay: true })
      assert.equal(knowingly.operatingDate, "2026-10-10")
      assert.equal((await commanded(seeded.id, "reschedule", { operatingDate: "2026-10-07", acceptNonWorkingDay: true })).operatingDate, "2026-10-07", "the flag on a working day changes nothing about the move")
      assert.equal((await commanded(seeded.id, "reschedule", { plannedStartTime: "07:00" })).plannedStartTime, "07:00", "a start moved on the same day asks no calendar")
      const flagAlone = await refused(await command(seeded.id, "reschedule", { acceptNonWorkingDay: true }), 400)
      assert.deepEqual(flagAlone.errors?.map((error) => error.path), [""], "the flag alone moves nothing")

      // A licence the new day refuses is the body's 400, judged before the calendar's 409.
      const sofies = await fresh({ operatingDate: "2026-09-01", plannedDriverId: fleet.drivers.sofie.id, plannedVehicleId: fleet.vehicles.wh24.id })
      const licenceFirst = await refused(await command(sofies.id, "reschedule", { operatingDate: "2026-09-12" }), 400)
      assert.deepEqual(licenceFirst.errors?.map((error) => error.path), ["operatingDate"])

      // The office's ad-hoc route has no scheme to serve a weekday: every weekend day is non-working for it.
      const made = await olivia("/routes", { method: "POST", body: { projectId: a.projects.copenhagen.id, operatingDate: "2026-10-06" } })
      assert.equal(made.status, 201, JSON.stringify(await made.clone().json()))
      const adHoc = RouteDetail.parse(await made.json())
      assert.match((await refused(await command(adHoc.id, "reschedule", { operatingDate: "2026-10-11" }), 409)).detail ?? "", /^Sun 11 Oct is a Sunday of the project's weekend; /)
    })

    test("refuses a route that runs or has ended", async () => {
      const active = await fresh({ status: "active" })
      assert.equal((await refused(await command(active.id, "reschedule", { operatingDate: "2026-10-06" }), 409)).detail, `Route ${active.label} is active; the day it runs is fixed`)
      assert.equal((await refused(await command(ex.routes.completed.id, "reschedule", { operatingDate: "2026-10-06" }), 409)).detail, `Route ${ex.routes.completed.label} is completed and does not change`)
      await refused(await command(harbors.id, "reschedule", { operatingDate: "2026-10-06" }, viewer), 404)
    })
  })

  describe("POST /routes/:id/cancel", () => {
    test("cancels a ready route with the reason as its note, closes every open pickup as skipped · route-cancelled, and writes one event per row it touched", async () => {
      const seeded = await fresh({ status: "ready", ...mads() })
      await nextMillisecond()
      const cancelled = await commanded(seeded.id, "cancel", { reasonCode: "weather", reason: "Snow: no collection today" })
      assert.deepEqual([cancelled.status, cancelled.cancelReasonCode, cancelled.note, cancelled.cancelledAt, cancelled.dispatchedAt], ["cancelled", "weather", "Snow: no collection today", NOON.toISOString(), at(ex.day, "05:30").toISOString()], "cancelling keeps what the route had done; the code beside the free reason")
      assert.deepEqual(cancelled.pickups.map((stop) => [stop.status, stop.reason, stop.outcomeAt]), Array(3).fill(["skipped", "route-cancelled", NOON.toISOString()]))
      assert.deepEqual(cancelled.progress, { planned: 0, completed: 0, skipped: 3, failed: 0, total: 3, fraction: 1 })
      const events = await eventsAbout(seeded.id)
      assert.deepEqual(events.map((event) => event.kind), ["route-cancelled"])
      assert.deepEqual(Route.parse(events[0].payload), routeOf(cancelled))
      for (const stop of cancelled.pickups) {
        const [skipped, ...more] = await eventsAbout(stop.id)
        assert.equal(more.length, 0)
        assert.deepEqual([skipped.kind, skipped.aggregateKind, skipped.occurredAt.toISOString()], ["pickup-skipped", "pickup", NOON.toISOString()])
        // `sequence` is a route read's computation (#170), and its names a read's join (#700), not the event's: the payload is the stop itself.
        const { sequence: _sequence, containerLabel: _label, wasteFractionName: _fraction, address: _address, ...asEmitted } = stop
        assert.deepEqual(skipped.payload, asEmitted, "the pickup as the cancellation left it")
      }
      const again = await commanded(seeded.id, "cancel", { reasonCode: "other", reason: "Once more" })
      assert.deepEqual(again, cancelled, "idempotent, the first code and reason kept")
      assert.equal((await eventsAbout(seeded.id)).length, 1)
    })

    test("cancels an active route: ends its open session, closes the open pickups and leaves the decided ones as they are", async () => {
      const active = await fresh({
        status: "active",
        pickups: [
          { containerId: ex.containers.bin1.id, propertyId: ex.properties.parkvej.id, status: "completed", arrivedAt: at(ex.day, "06:40"), outcomeAt: at(ex.day, "06:45") },
          { containerId: ex.containers.bin2.id, propertyId: ex.properties.havnegade.id },
          { containerId: ex.containers.bin3.id, propertyId: ex.properties.norrebrogade.id },
        ],
      })
      const cancelled = await commanded(active.id, "cancel", { reasonCode: "vehicle-breakdown", reason: "Truck broke down" })
      assert.deepEqual([cancelled.status, cancelled.startedAt, cancelled.completedAt], ["cancelled", at(ex.day, "06:00").toISOString(), null])
      assert.deepEqual(cancelled.pickups.map((stop) => [stop.status, stop.reason]), [["completed", null], ["skipped", "route-cancelled"], ["skipped", "route-cancelled"]])
      assert.equal(cancelled.session, null, "no open session any more")
      assert.deepEqual([cancelled.sessions[0].id, cancelled.sessions[0].endedAt], [active.sessionId, NOON.toISOString()])
      const [row] = await withCompany(pool.db, a.companyId, async (tx: Tx) => tx.select({ endedAt: session.endedAt }).from(session).where(eq(session.id, active.sessionId ?? "")))
      assert.equal(row.endedAt?.toISOString(), NOON.toISOString())
      assert.equal((await eventsAbout(cancelled.pickups[0].id)).length, 0, "a decided pickup was not touched and is nobody's news")
      assert.equal((await eventsAbout(cancelled.pickups[1].id)).length, 1)
    })

    test("refuses a completed route, a body without a code or a reason, a run's code, and a route out of reach", async () => {
      assert.equal((await refused(await command(ex.routes.completed.id, "cancel", { reasonCode: "other", reason: "Too late" }), 409)).detail, `Route ${ex.routes.completed.label} is completed and does not change`)
      assert.deepEqual((await refused(await command(ex.routes.planned.id, "cancel", {}), 400)).errors?.map((error) => error.path), ["reasonCode", "reason"])
      assert.deepEqual((await refused(await command(ex.routes.planned.id, "cancel", { reason: "No code" }), 400)).errors?.map((error) => error.path), ["reasonCode"], "the free reason alone is not enough (O5 of #290)")
      assert.deepEqual((await refused(await command(ex.routes.planned.id, "cancel", { reasonCode: "regeneration", reason: "Not mine to say" }), 400)).errors?.map((error) => error.path), ["reasonCode"], "a run's code is a run's to write")
      await refused(await command(theirs.routes.planned.id, "cancel", { reasonCode: "other", reason: "Mine" }), 404)
      await refused(await command(harbors.id, "cancel", { reasonCode: "other", reason: "Mine" }, viewer), 404)
      assert.match((await refused(await command(harbors.id, "cancel", { reasonCode: "other", reason: "Mine" }, ungranted), 403)).detail ?? "", /edit on route-studio\.routes/)
      assert.equal((await read(ex.routes.planned.id)).status, "planned", "untouched")
    })
  })

  describe("PUT /routes/:id/pickup-order", () => {
    const put = (id: string, pickupIds: unknown, call = olivia) => call(`/routes/${id}/pickup-order`, { method: "PUT", body: { pickupIds } })

    test("the order becomes a manual Plan (#170): the read follows its sequence, the baseline positions and the stops themselves untouched", async () => {
      const seeded = await fresh()
      const [first, second, third] = seeded.pickupIds
      const before = await read(seeded.id)
      await nextMillisecond()
      const response = await put(seeded.id, [third, first, second])
      assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
      const reordered = RouteDetail.parse(await response.json())
      assert.deepEqual(reordered.pickups.map((stop) => [stop.sequence, stop.id]), [[1, third], [2, first], [3, second]], "the read orders by the Plan's sequence")
      assert.deepEqual(
        [...reordered.pickups].sort((x, y) => x.position - y.position).map((stop) => stop.id),
        [first, second, third],
        "pickup.position stays the generated baseline; the next run cannot undo the dispatcher (#124)",
      )
      assert.equal(reordered.activePlan?.solver, "manual")
      assert.equal(reordered.activePlan?.status, "calculating")
      assert.ok(reordered.updatedAt > before.updatedAt, "the order is part of the route on the wire")
      assert.ok(reordered.pickups.every((stop) => stop.updatedAt === before.pickups.find((was) => was.id === stop.id)!.updatedAt), "no stop is rewritten")
      assert.deepEqual(await read(seeded.id), reordered)

      // Remove the first stop through its own command, then reorder the two that are open: the skipped one keeps its
      // baseline position and, unnamed by the new Plan, appends at the sequence's end (#124 §2).
      const removed = await olivia(`/pickups/${first}/remove`, { method: "POST", body: { reason: "Moved out" } })
      assert.equal(removed.status, 200, JSON.stringify(await removed.clone().json()))
      const rest = RouteDetail.parse(await (await put(seeded.id, [second, third])).json())
      const byId = new Map(rest.pickups.map((stop) => [stop.id, [stop.position, stop.sequence, stop.status]] as const))
      assert.deepEqual(
        [byId.get(second), byId.get(third), byId.get(first)],
        [
          [2, 1, "planned"],
          [3, 2, "planned"],
          [1, 3, "skipped"],
        ],
        "the sequence is the new Plan's over the open stops, the skipped one appended; every position is the baseline's",
      )
    })

    test("refuses an order that is not exactly the route's open pickups, counting what is left out and what is a stranger", async () => {
      const seeded = await fresh()
      const [first, second, third] = seeded.pickupIds
      const short = await refused(await put(seeded.id, [first, second]), 400)
      assert.deepEqual(short.errors, [{ path: "pickupIds", message: "The order names every open pickup of the route once: 1 open pickup left out, 0 ids not an open pickup of this route" }])
      const stranger = await refused(await put(seeded.id, [first, second, third, ex.routes.planned.pickupIds[0]]), 400)
      assert.deepEqual(stranger.errors, [{ path: "pickupIds", message: "The order names every open pickup of the route once: 0 open pickups left out, 1 id not an open pickup of this route" }])
      const both = await refused(await put(seeded.id, [first, testId(), testId()]), 400)
      assert.deepEqual(both.errors, [{ path: "pickupIds", message: "The order names every open pickup of the route once: 2 open pickups left out, 2 ids not an open pickup of this route" }])
      const twice = await refused(await put(seeded.id, [first, first, second]), 400)
      assert.deepEqual(twice.errors?.map((error) => error.path), ["pickupIds"], "the contracts refuse a pickup named twice")
      assert.deepEqual((await refused(await put(seeded.id, []), 400)).errors?.map((error) => error.path), ["pickupIds"])
      assert.deepEqual((await read(seeded.id)).pickups.map((stop) => stop.position), [1, 2, 3], "nothing written")
    })

    test("refuses a route that runs or has ended, one out of reach, and a role without edit", async () => {
      const active = await fresh({ status: "active" })
      const [x, y, z] = active.pickupIds
      assert.equal((await refused(await put(active.id, [z, y, x]), 409)).detail, `Route ${active.label} is active; its order is frozen`)
      assert.equal((await refused(await put(ex.routes.completed.id, ex.routes.completed.pickupIds), 409)).detail, `Route ${ex.routes.completed.label} is completed and does not change`)
      await refused(await put(theirs.routes.planned.id, theirs.routes.planned.pickupIds), 404)
      await refused(await put(harbors.id, [testId()], viewer), 404)
      assert.match((await refused(await put(harbors.id, [testId()], ungranted), 403)).detail ?? "", /edit on route-studio\.routes/)
    })
  })

  describe("GET /routes/:id/commands", () => {
    test("is the route's receipts oldest first, the command as sent and what became of it, and empty for a route the device never spoke about", async () => {
      const receipts = async (id: string, query = "", call = olivia) => {
        const response = await call(`/routes/${id}/commands${query}`)
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
        return ReceiptPage.parse(await response.json())
      }
      assert.deepEqual(await receipts(ex.routes.planned.id), { items: [], nextCursor: null })
      // The receipts the driver door will write (slice 4), written here as `wms_api` the way it does: one applied, one rejected with its problem.
      // Two ids a millisecond apart, so the log's id order is the order they were received in.
      const minted = Date.now()
      const started = testId(minted)
      const rejected = testId(minted + 1)
      const problem = { type: "about:blank", title: "Conflict", status: 409, detail: `Route ${ex.routes.completed.label} is not active` }
      await withCompany(pool.db, a.companyId, async (tx: Tx) => {
        const receipt = { companyId: a.companyId, projectId: ex.routes.completed.projectId, routeId: ex.routes.completed.id, driverId: fleet.drivers.mads.id, deviceId: "device-mads-1" }
        await tx.insert(driverCommand).values([
          { ...receipt, id: started, sessionId: ex.routes.completed.sessionId, kind: "start-route", occurredAt: at(ex.day, "06:00"), body: { vehicleId: fleet.vehicles.wh24.id }, outcome: "applied", problem: null },
          { ...receipt, id: rejected, sessionId: ex.routes.completed.sessionId, pickupId: ex.routes.completed.pickupIds[0], kind: "complete-pickup", occurredAt: at(ex.day, "13:30"), body: { pickupId: ex.routes.completed.pickupIds[0] }, outcome: "rejected", problem },
        ])
      })
      const { items, nextCursor } = await receipts(ex.routes.completed.id)
      assert.equal(nextCursor, null)
      assert.deepEqual(items.map((receipt) => [receipt.id, receipt.kind, receipt.outcome, receipt.problem]), [[started, "start-route", "applied", null], [rejected, "complete-pickup", "rejected", problem]])
      assert.deepEqual(items[0].body, { vehicleId: fleet.vehicles.wh24.id }, "verbatim")
      assert.deepEqual([items[1].pickupId, items[1].sessionId, items[1].driverId, items[1].deviceId, items[1].occurredAt], [ex.routes.completed.pickupIds[0], ex.routes.completed.sessionId, fleet.drivers.mads.id, "device-mads-1", at(ex.day, "13:30").toISOString()])
      const first = await receipts(ex.routes.completed.id, "?limit=1")
      assert.deepEqual(first.items.map((receipt) => receipt.id), [started])
      assert.ok(first.nextCursor !== null)
      assert.deepEqual((await receipts(ex.routes.completed.id, `?limit=1&cursor=${first.nextCursor}`)).items.map((receipt) => receipt.id), [rejected])
      await refused(await olivia(`/routes/${theirs.routes.completed.id}/commands`), 404)
      await refused(await viewer(`/routes/${harbors.id}/commands`), 404)
      assert.match((await refused(await ungranted(`/routes/${harbors.id}/commands`), 403)).detail ?? "", /view on route-studio\.routes/)
    })
  })
})

describe("a bulk dispatch's row refusal (database-free)", () => {
  test("a Refused from a command is that route's own 409 in its sentence, as a route's own problem is", () => {
    const sentence = "Route R-12 has no planned driver; assign one before dispatching it"
    assert.deepEqual(dispatchRefusalOf(Refused.conflict(sentence)), { status: 409, detail: sentence })
    assert.deepEqual(dispatchRefusalOf(problem(409, { detail: sentence })), { status: 409, detail: sentence })
    assert.deepEqual(dispatchRefusalOf(problem(404, { detail: "No route 01 in the projects this account works in" })), { status: 404, detail: "No route 01 in the projects this account works in" })
  })

  test("anything a route's row cannot answer — an invalid value, a 400, a 503, an error — fails the request", () => {
    assert.equal(dispatchRefusalOf(Refused.invalid("routeIds", "Not a route of this project")), undefined)
    assert.equal(dispatchRefusalOf(problem(400, { detail: "The request body is invalid" })), undefined)
    assert.equal(dispatchRefusalOf(problem(503, { detail: "Storage is not there" })), undefined)
    assert.equal(dispatchRefusalOf(new Error("the database ate my query")), undefined)
  })
})
