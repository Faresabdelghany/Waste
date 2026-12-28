// What placing and returning a container ask of the routes: a run of each
// scheme whose planned routes stop at the container, from the day it leaves a
// property, and from the day it stands at the next — the routes written by
// hand as generation would write them.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { ContainerType, WasteFraction } from "@waste/contracts/catalogue"
import { ContainerServicePlacement } from "@waste/contracts/containers"
import { GenerationRun } from "@waste/contracts/generation"
import { Page } from "@waste/contracts/pagination"
import { Property } from "@waste/contracts/properties"
import { RouteScheme } from "@waste/contracts/route-schemes"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { GENERATE_ROUTES_QUEUE } from "@waste/db/commands/generation"
import type { Send } from "@waste/db/jobs"
import { pickup, route } from "@waste/db/schema/execution"
import { company } from "@waste/db/schema/organisation"
import { withCompany } from "@waste/db/tenant"
import { eq, sql } from "drizzle-orm"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { seedFleet, seedPlanning, type FleetFixtures, type PlanningFixtures } from "./scheme-fixtures"
import { stocked, warehouseIn } from "./stock-fixtures"
import { dropTenant, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the ledger rows the stocked containers write, which `wms_api` may not delete. */
const owner = ownerUnderTest()

/** The request's clock: Monday 5 October 2026, noon. */
const NOON = new Date("2026-10-05T12:00:00Z")
const MONDAYS = ["2026-10-12", "2026-10-19"] as const

describe("the runs a placement asks for", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  let planning: PlanningFixtures
  let fleet: FleetFixtures
  let olivia: Call
  let residual: WasteFraction
  let bin: ContainerType
  let warehouse: string

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    planning = await seedPlanning(pool, a)
    fleet = await seedFleet(pool, a, planning)
    olivia = callingAs(createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON }), keys, a.users.olivia, a.companyId)
    residual = await create("/waste-fractions", { key: "residual", name: "Residual waste" }, WasteFraction)
    bin = await create("/container-types", { name: "240 L bin", volumeLitres: 240 }, ContainerType)
    warehouse = await warehouseIn(pool, a.companyId, a.projects.copenhagen.id, "WH-RUNS")
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  async function create<T>(path: string, values: unknown, schema: { parse: (value: unknown) => T }): Promise<T> {
    const response = await olivia(path, { method: "POST", body: values })
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()))
    return schema.parse(await response.json())
  }
  const propertyAt = (name: string) => create("/properties", { projectId: a.projects.copenhagen.id, name, address: `${name}, 2100 København Ø`, kind: "residential" }, Property)
  type Sent = { name: string; singletonKey: unknown }
  const callerWith = (send: () => Promise<string | null>) => {
    const sent: Sent[] = []
    const jobs: { send: Send } = { send: (name, _data, options) => send().then((answer) => (sent.push({ name, singletonKey: options?.singletonKey }), answer)) }
    return { sent, call: callingAs(createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON, jobs }), keys, a.users.olivia, a.companyId) }
  }
  const runsOf = async (schemeId: string) => Page(GenerationRun).parse(await (await olivia(`/route-schemes/${schemeId}/generation-runs?limit=200`)).json()).items
  const scheme = (name: string): Promise<RouteScheme> =>
    create(
      "/route-schemes",
      {
        projectId: a.projects.copenhagen.id,
        name,
        serviceType: "container-collection",
        frequency: "weekly",
        serviceDays: ["monday"],
        status: "validated",
        planningAreaId: planning.areas.centrum.id,
        validFrom: "2026-01-01",
        plannedStartTime: "06:00",
        depotId: fleet.depots.nordhavn.id,
        unloadingStationId: fleet.stations.amager.id,
        collectionGroups: [{ name: "Round 1", days: ["monday"], stopSource: "rule", rule: { wasteFractionIds: [residual.id], containerTypeIds: [], vehicleTypeId: null } }],
      },
      RouteScheme,
    )
  /** A planned route of the scheme on a day, stopping at the container — written as generation would write it. */
  const routeAt = (of: RouteScheme, day: string, at: { containerId: string; propertyId: string }) =>
    withCompany(pool.db, a.companyId, async (tx: Tx) => {
      const id = testId()
      const [{ next }] = await tx.update(company).set({ nextRouteNumber: sql`${company.nextRouteNumber} + 1` }).where(eq(company.id, a.companyId)).returning({ next: company.nextRouteNumber })
      await tx.insert(route).values({
        id,
        companyId: a.companyId,
        projectId: of.projectId,
        routeSchemeId: of.id,
        collectionGroupId: of.collectionGroups[0].id,
        serviceDate: day,
        operatingDate: day,
        status: "planned",
        number: next - 1,
        plannedStartTime: "06:00",
        depotId: of.depotId,
        unloadingStationId: of.unloadingStationId,
      })
      await tx.insert(pickup).values({ id: testId(), companyId: a.companyId, projectId: of.projectId, routeId: id, ...at, position: 1, wasteFractionId: residual.id })
    })

  test("a bin returned at one property and issued at another asks a run from each day, so its stops follow it without a Generate by hand", async () => {
    const mondays = await scheme("Move Mondays")
    const from = await propertyAt("Fra Allé 1")
    const to = await propertyAt("Til Allé 1")
    const container = await stocked(olivia, { projectId: a.projects.copenhagen.id, label: "BIN-RUNS", containerTypeId: bin.id }, warehouse)
    await create(`/containers/${container.id}/placements`, { propertyId: from.id, wasteFractionId: residual.id, validFrom: "2026-01-01" }, ContainerServicePlacement)
    const at = { containerId: container.id, propertyId: from.id }
    await routeAt(mondays, MONDAYS[0], at)
    await routeAt(mondays, MONDAYS[1], at)

    const returning = callerWith(async () => testId())
    const before = await runsOf(mondays.id)
    const returned = await returning.call(`/containers/${container.id}/return`, { method: "POST", body: { warehouseId: warehouse, validTo: MONDAYS[0] } })
    assert.equal(returned.status, 201, JSON.stringify(await returned.clone().json()))
    assert.deepEqual(returning.sent, [{ name: GENERATE_ROUTES_QUEUE, singletonKey: mondays.id }])
    const asked = (await runsOf(mondays.id)).filter((run) => !before.some((earlier) => earlier.id === run.id))
    assert.deepEqual(asked.map((run) => [run.windowFrom, run.windowTo]), [[MONDAYS[0], MONDAYS[1]]], "from the first day it no longer serves there through the last planned route that stops at it")

    const issuing = callerWith(async () => testId())
    const issued = await issuing.call(`/containers/${container.id}/placements`, { method: "POST", body: { propertyId: to.id, wasteFractionId: residual.id, validFrom: MONDAYS[0] } })
    assert.equal(issued.status, 201, JSON.stringify(await issued.clone().json()))
    assert.deepEqual(issuing.sent, [{ name: GENERATE_ROUTES_QUEUE, singletonKey: mondays.id }], "the planned routes from its first day at the new place are run again")
  })
})
