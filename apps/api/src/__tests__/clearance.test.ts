// Fly-tipping cleared as a stop on a route (M12 of #293, part 2 of #400): a
// ticket carries a point, a fly-tipping ticket is answered by a clearance,
// the office's stop with no container that stands at the ticket's point, and
// the driver's completion of it — or the office's correction to completed —
// services the ticket in the same request. The Driver App reads the point as
// the stop's place. Finance records nothing for it; that is the worker's
// consumer, tested there and in the domain.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { DriverCommandBatchOutcome, DriverRouteDetail, type CommandOutcomeRow } from "@waste/contracts/driver-commands"
import { PickupDetail } from "@waste/contracts/pickups"
import { RouteDetail } from "@waste/contracts/routes"
import { Ticket } from "@waste/contracts/tickets"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { outboxEvent } from "@waste/db/schema/execution"
import { withCompany } from "@waste/db/tenant"
import { A_CLEARANCE_WITH_ITS_FRACTION, A_FLY_TIPPING_TICKET, THE_TICKET_ALONE } from "@waste/domain/execution/office-stops"
import type { OutboxKind } from "@waste/domain/outbox/vocabulary"
import { aPointToClear, notAnsweredBy } from "@waste/domain/resolution/ticket-stops"
import { and, asc, eq } from "drizzle-orm"

import { createApp } from "../app"
import { pointAddressOf } from "../routes/driver"
import { CLEARS_NO_OPEN_TICKET } from "../routes/stop-moves"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { seedExecution, type ExecutionFixtures } from "./execution-fixtures"
import { readProblem } from "./read-problem"
import { seedFleet, seedPlanning, type FleetFixtures } from "./scheme-fixtures"
import { dropTenant, grantRole, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
const owner = ownerUnderTest()

const DAY = "2026-10-05"
const NOON = new Date(`${DAY}T12:00:00Z`)
const at = (time: string) => `${DAY}T${time}:00.000+02:00`
/** Where the mattress lies: by the bus stop on Nørrebrogade. */
const POINT = { type: "Point" as const, coordinates: [12.5531, 55.6889] as [number, number] }
const MOVED = { type: "Point" as const, coordinates: [12.5602, 55.6921] as [number, number] }

describe("a clearance of fly-tipping", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  let fleet: FleetFixtures
  let ex: ExecutionFixtures
  let olivia: Call
  let mads: Call

  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response)
  }
  const running = async (): Promise<RouteDetail> =>
    await created(olivia, "/routes", await olivia("/routes", { method: "POST", body: { projectId: a.projects.copenhagen.id, operatingDate: DAY, driverId: fleet.drivers.mads.id, vehicleId: fleet.vehicles.wh24.id, acceptSameDay: true } }), RouteDetail)
  const add = (routeId: string, values: Record<string, unknown>) => olivia(`/routes/${routeId}/pickups`, { method: "POST", body: values })
  const added = async (routeId: string, values: Record<string, unknown>): Promise<PickupDetail> => await created(olivia, `/routes/${routeId}/pickups`, await add(routeId, values), PickupDetail, "/pickups")
  const open = (body: Record<string, unknown>) => olivia("/tickets", { method: "POST", body: { projectId: a.projects.copenhagen.id, kind: "fly-tipping", subject: "Mattress by the bus stop", description: "Dumped overnight", ...body } })
  const opened = async (location: typeof POINT | null = POINT, kind = "fly-tipping"): Promise<Ticket> => await created(olivia, "/tickets", await open({ kind, ...(location === null ? {} : { location }) }), Ticket)
  const ticketOf = async (id: string) => Ticket.parse(await (await olivia(`/tickets/${id}`)).json())
  const clearing = (ticketId: string, more: Record<string, unknown> = {}) => ({ service: "clear", ticketId, wasteFractionId: ex.fractions.residual.id, note: "A mattress and two bags", ...more })
  const eventsOf = (aggregateId: string, kind: OutboxKind) =>
    withCompany(pool.db, a.companyId, (tx: Tx) =>
      tx
        .select({ payload: outboxEvent.payload })
        .from(outboxEvent)
        .where(and(eq(outboxEvent.companyId, a.companyId), eq(outboxEvent.aggregateId, aggregateId), eq(outboxEvent.kind, kind)))
        .orderBy(asc(outboxEvent.id)),
    )
  const commands = async (routeId: string, list: { kind: string; body: unknown; time: string }[]): Promise<CommandOutcomeRow[]> => {
    const response = await mads("/driver/commands", {
      method: "POST",
      body: { commands: list.map((command) => ({ id: testId(), kind: command.kind, routeId, occurredAt: at(command.time), deviceId: "device-mads-01", body: command.body })) },
    })
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return DriverCommandBatchOutcome.parse(await response.json()).outcomes
  }
  /** Dispatches the route, starts it on Mads's phone, decides the stop and ends the day. */
  const driven = async (routeId: string, pickupId: string, decision: "complete-pickup" | "skip-pickup" | "fail-pickup") => {
    assert.equal((await olivia(`/routes/${routeId}/dispatch`, { method: "POST" })).status, 200)
    const outcomes = await commands(routeId, [
      { kind: "start-route", body: { vehicleId: fleet.vehicles.wh24.id }, time: "07:00" },
      { kind: decision, body: decision === "complete-pickup" ? { pickupId } : { pickupId, reason: "inaccessible" }, time: "10:12" },
      { kind: "end-route", body: {}, time: "10:30" },
    ])
    for (const outcome of outcomes) assert.equal(outcome.outcome, "applied", JSON.stringify(outcome))
  }

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    fleet = await seedFleet(pool, a, await seedPlanning(pool, a))
    ex = await seedExecution(pool, a, fleet)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: "operate.driver-app", actions: ["view", "edit"] }])
    const app = createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    mads = callingAs(app, keys, ex.logins.mads, a.companyId)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  describe("the ticket's point", () => {
    test("is opened with the ticket, read back, moved and cleared by a patch; none where the body names none", async () => {
      const ticket = await opened()
      assert.deepEqual([ticket.kind, ticket.location], ["fly-tipping", POINT])
      assert.deepEqual((await ticketOf(ticket.id)).location, POINT)
      assert.equal((await opened(null)).location, null)
      const moved = Ticket.parse(await (await olivia(`/tickets/${ticket.id}`, { method: "PATCH", body: { location: MOVED } })).json())
      assert.deepEqual(moved.location, MOVED)
      const untouched = Ticket.parse(await (await olivia(`/tickets/${ticket.id}`, { method: "PATCH", body: { subject: "Mattress and bags by the bus stop" } })).json())
      assert.deepEqual(untouched.location, MOVED, "a patch that names no location keeps it")
      const cleared = Ticket.parse(await (await olivia(`/tickets/${ticket.id}`, { method: "PATCH", body: { location: null } })).json())
      assert.equal(cleared.location, null)
    })

    test("is a flat point within the world, or a 400 at location", async () => {
      for (const location of [{ type: "Point", coordinates: [12.55, 55.68, 10] }, { type: "Point", coordinates: [12.55, 95] }, { type: "LineString", coordinates: [[12.55, 55.68]] }]) {
        const problem = await refused(await open({ location }), 400)
        assert.ok(problem.errors?.some((error) => error.path.startsWith("location")), JSON.stringify(problem.errors))
      }
    })
  })

  describe("booking", () => {
    test("stands at the ticket's point with no container and no address, the fraction the body names, and the ticket names it", async () => {
      const ticket = await opened()
      const route = await running()
      const stop = await added(route.id, clearing(ticket.id))
      assert.deepEqual(
        [stop.service, stop.origin, stop.status, stop.containerId, stop.propertyId, stop.sharedCollectionPointId, stop.location, stop.wasteFractionId, stop.note],
        ["clear", "office", "planned", null, null, null, POINT, ex.fractions.residual.id, "A mattress and two bags"],
      )
      const booked = await ticketOf(ticket.id)
      assert.deepEqual([booked.bookedRouteId, booked.bookedPickupId, booked.status], [route.id, stop.id, "open"])
      const listed = RouteDetail.parse(await (await olivia(`/routes/${route.id}`)).json())
      assert.deepEqual(listed.pickups.find((pickup) => pickup.id === stop.id)?.location, POINT, "the route's read carries the point")
    })

    test("keeps the point it was booked at when the ticket's point moves later", async () => {
      const ticket = await opened()
      const route = await running()
      const stop = await added(route.id, clearing(ticket.id))
      assert.equal((await olivia(`/tickets/${ticket.id}`, { method: "PATCH", body: { location: MOVED } })).status, 200)
      assert.deepEqual(PickupDetail.parse(await (await olivia(`/pickups/${stop.id}`)).json()).location, POINT)
    })

    test("is refused for a ticket with no point, naming it (409)", async () => {
      const ticket = await opened(null)
      const route = await running()
      const problem = await refused(await add(route.id, clearing(ticket.id)), 409)
      assert.equal(problem.detail, aPointToClear(ticket.label))
      assert.equal((await ticketOf(ticket.id)).bookedPickupId, null)
    })

    test("is the ticket and the fraction alone: no ticket, no fraction, a container or a place beside them is a 400 at the field", async () => {
      const ticket = await opened()
      const route = await running()
      assert.deepEqual((await refused(await add(route.id, { service: "clear", wasteFractionId: ex.fractions.residual.id }), 400)).errors, [{ path: "ticketId", message: A_FLY_TIPPING_TICKET }])
      assert.deepEqual((await refused(await add(route.id, { service: "clear", ticketId: ticket.id }), 400)).errors, [{ path: "wasteFractionId", message: A_CLEARANCE_WITH_ITS_FRACTION }])
      assert.deepEqual((await refused(await add(route.id, clearing(ticket.id, { containerId: ex.containers.bin1.id })), 400)).errors, [{ path: "containerId", message: THE_TICKET_ALONE }])
      assert.deepEqual((await refused(await add(route.id, clearing(ticket.id, { propertyId: ex.properties.parkvej.id })), 400)).errors, [{ path: "propertyId", message: THE_TICKET_ALONE }])
      assert.equal((await refused(await add(route.id, clearing(ticket.id, { wasteFractionId: testId() })), 400)).errors?.[0]?.path, "wasteFractionId")
    })

    test("answers a fly-tipping ticket alone, and a fly-tipping ticket is answered by a clearance alone", async () => {
      const route = await running()
      const complaint = await opened(POINT, "complaint")
      assert.deepEqual((await refused(await add(route.id, clearing(complaint.id)), 400)).errors, [{ path: "service", message: notAnsweredBy("complaint", "clear") }])
      const flyTipping = await opened()
      assert.deepEqual((await refused(await add(route.id, { containerId: ex.containers.bin1.id, ticketId: flyTipping.id }), 400)).errors, [{ path: "service", message: notAnsweredBy("fly-tipping", "empty") }])
    })
  })

  describe("the driver", () => {
    test("reads the clearance at its point: the point as its address and its location, the fraction, no container", async () => {
      const ticket = await opened()
      const route = await running()
      const stop = await added(route.id, clearing(ticket.id))
      assert.equal((await olivia(`/routes/${route.id}/dispatch`, { method: "POST" })).status, 200)
      const read = DriverRouteDetail.parse(await (await mads(`/driver/routes/${route.id}`)).json())
      const shown = read.pickups.find((pickup) => pickup.id === stop.id)
      assert.deepEqual([shown?.service, shown?.location, shown?.address, shown?.containerId, shown?.containerLabel], ["clear", POINT, pointAddressOf(POINT), null, null])
      assert.equal(pointAddressOf(POINT), "55.68890, 12.55310", "latitude first, as a map reads it")
    })

    test("completing it services the ticket in the same request, ticket-completed emitted once, the stop's completion carrying its point", async () => {
      const ticket = await opened()
      const route = await running()
      const stop = await added(route.id, clearing(ticket.id))
      await driven(route.id, stop.id, "complete-pickup")
      const served = await ticketOf(ticket.id)
      assert.deepEqual([served.status, served.resolution, served.bookedPickupId], ["completed", "serviced", stop.id])
      assert.equal((await eventsOf(ticket.id, "ticket-completed")).length, 1)
      const [completion] = await eventsOf(stop.id, "pickup-completed")
      const payload = completion?.payload as { service?: string; location?: unknown; containerId?: unknown }
      assert.deepEqual([payload.service, payload.location, payload.containerId], ["clear", POINT, null])
    })

    test("skipping it leaves the ticket open for the office; the office's correction to completed services it then", async () => {
      const ticket = await opened()
      const route = await running()
      const stop = await added(route.id, clearing(ticket.id))
      await driven(route.id, stop.id, "skip-pickup")
      assert.equal((await ticketOf(ticket.id)).status, "open", "a miss reaches the ticket through Resolution's consumer, not here")
      assert.equal((await olivia(`/pickups/${stop.id}/correct-outcome`, { method: "POST", body: { outcome: "completed", note: "Cleared after all" } })).status, 200)
      const served = await ticketOf(ticket.id)
      assert.deepEqual([served.status, served.resolution], ["completed", "serviced"])
    })

    test("failing it leaves the ticket open, booked on the failed stop", async () => {
      const ticket = await opened()
      const route = await running()
      const stop = await added(route.id, clearing(ticket.id))
      await driven(route.id, stop.id, "fail-pickup")
      const still = await ticketOf(ticket.id)
      assert.deepEqual([still.status, still.bookedPickupId], ["open", stop.id])
    })
  })

  describe("moved", () => {
    test("to another route, it carries its open ticket and its point", async () => {
      const ticket = await opened()
      const from = await running()
      const to = await running()
      const stop = await added(from.id, clearing(ticket.id))
      assert.equal((await olivia(`/routes/${from.id}/move-stops`, { method: "POST", body: { pickupIds: [stop.id], toRouteId: to.id } })).status, 200)
      const joined = RouteDetail.parse(await (await olivia(`/routes/${to.id}`)).json())
      const moved = joined.pickups.find((pickup) => pickup.service === "clear")
      assert.deepEqual([moved?.location, moved?.movedFromPickupId], [POINT, stop.id])
      assert.equal((await ticketOf(ticket.id)).bookedPickupId, moved?.id)
    })

    test("is refused once its ticket has closed: there is nothing left to clear", async () => {
      const ticket = await opened()
      const from = await running()
      const to = await running()
      const stop = await added(from.id, clearing(ticket.id))
      assert.equal((await olivia(`/tickets/${ticket.id}/reject`, { method: "POST", body: { reason: "Cleared by the council" } })).status, 200)
      const problem = await refused(await olivia(`/routes/${from.id}/move-stops`, { method: "POST", body: { pickupIds: [stop.id], toRouteId: to.id } }), 409)
      assert.equal(problem.detail, CLEARS_NO_OPEN_TICKET)
    })
  })
})
