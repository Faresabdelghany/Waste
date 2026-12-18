// The two reads a Service Provider's own Prices & settlements page is drawn
// from: `GET /service-provider-prices/standings` and `GET
// /settlements/:id/work`. Each is fenced the way the family's other reads are
// (`reachesThroughAssignments`, auth/provider.ts): the manager at NordRen
// reads NordRen's prices and settlements and nothing of CityHaul's, by his
// account's provider and never by a parameter; and each answer carries
// exactly the members its contract names, so nothing of the customer's side
// (the customer, its price, its invoice) nor the office's notes reaches him.
// The provider's foreman reads the same two, under the same fence, by its own
// charter's view on the two modules, and writes none of them.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"

import { Page } from "@waste/contracts/pagination"
import { ServiceProviderPriceStanding } from "@waste/contracts/service-provider-prices"
import { SettlementDetail, SettlementWork } from "@waste/contracts/settlements"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { role, roleGrant, serviceProviderAccess, userAccount } from "@waste/db/schema/access"
import { normaliseGrants } from "@waste/domain/access/grants"
import { SYSTEM_ROLES } from "@waste/domain/access/system-roles"
import { withCompany } from "@waste/db/tenant"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { seedExecution } from "./execution-fixtures"
import { readProblem } from "./read-problem"
import { seedFleet, seedPlanning } from "./scheme-fixtures"
import { seedSettlementFixtures, type SettlementFixtures } from "./settlement-fixtures"
import { dropTenant, seedTenant, testId, type Account, type Tenant } from "./tenant"
import { signingKeys } from "./tokens"

const database = databaseUnderTest()
const owner = ownerUnderTest()
const StandingPage = Page(ServiceProviderPriceStanding)

/** The request's clock: a morning after the period, on Copenhagen's 2026-11-03. */
const MORNING = new Date("2026-11-03T09:00:00Z")
const PERIOD = { validFrom: "2026-06-01", validTo: "2026-11-01" }

/** Every member a standing carries, and no other: the price's notes and project are the office's. */
const STANDING_KEYS = ["bidMinor", "currency", "id", "indexBase", "indexBasisPoints", "indexLabel", "indexedFromId", "productId", "productName", "productUnit", "readOn", "serviceAreaAssignmentId", "standing", "unitPriceMinor", "validFrom", "validTo"]
/** Every member a line of work carries, and no other: nothing of the event's customer, price or invoice. */
const WORK_KEYS = ["billableEventId", "id", "netMinor", "productName", "quantity", "reversal", "routeId", "routeLabel", "serviceDate", "serviceProviderPriceId", "unitPriceMinor", "weightKg"]

describe("a service provider's prices and settlements", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let a: Tenant
  let b: Tenant
  let fx: SettlementFixtures
  let olivia: Call
  let lars: Call
  /** CityHaul's manager: the same charter as Lars, another provider. */
  let mikkel: Call
  /** NordRen's foreman and CityHaul's, on the Service Provider Foreman's charter. */
  let freja: Call
  let cityForeman: Call
  let ungranted: Call
  let nordrens: SettlementDetail
  let cityhauls: SettlementDetail

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    const keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    const planning = await seedPlanning(pool, a)
    const fleet = await seedFleet(pool, a, planning)
    const ex = await seedExecution(pool, a, fleet)
    fx = await seedSettlementFixtures(pool, a, planning, fleet, ex)
    const domain = a.users.olivia.email.split("@")[1]
    const mikkelAccount: Account = { id: testId(), authUserId: randomUUID(), email: `mikkel.andersen@${domain}`, fullName: "Mikkel Andersen" }
    const frejaAccount: Account = { id: testId(), authUserId: randomUUID(), email: `freja.foreman@${domain}`, fullName: "Freja Foreman" }
    const cityForemanAccount: Account = { id: testId(), authUserId: randomUUID(), email: `city.foreman@${domain}`, fullName: "City Foreman" }
    await withCompany(pool.db, a.companyId, async (tx: Tx) => {
      await tx.insert(userAccount).values({ id: mikkelAccount.id, companyId: a.companyId, authUserId: mikkelAccount.authUserId, email: mikkelAccount.email, fullName: mikkelAccount.fullName, roleId: a.roles.providerManager.id, serviceProviderId: a.serviceProviders.cityhaul.id })
      await tx.insert(serviceProviderAccess).values({ companyId: a.companyId, userAccountId: mikkelAccount.id, serviceProviderId: a.serviceProviders.cityhaul.id })
      const foremanRole = testId()
      const charter = SYSTEM_ROLES.find((each) => each.key === "service-provider-foreman")
      assert.ok(charter)
      await tx.insert(role).values({ id: foremanRole, companyId: a.companyId, key: "service-provider-foreman", name: "Service Provider Foreman", scope: "Own service provider", description: "Service provider routes, vehicles, and drivers", system: true })
      await tx.insert(roleGrant).values(normaliseGrants(charter.grants).flatMap((grant) => grant.actions.map((action) => ({ companyId: a.companyId, roleId: foremanRole, moduleKey: grant.moduleKey, action }))))
      for (const [account, provider] of [
        [frejaAccount, a.serviceProviders.nordren.id],
        [cityForemanAccount, a.serviceProviders.cityhaul.id],
      ] as const) {
        await tx.insert(userAccount).values({ id: account.id, companyId: a.companyId, authUserId: account.authUserId, email: account.email, fullName: account.fullName, roleId: foremanRole, serviceProviderId: provider })
        await tx.insert(serviceProviderAccess).values({ companyId: a.companyId, userAccountId: account.id, serviceProviderId: provider })
      }
    })
    const app = createApp({ probe: pool, pool, verifier: keys.verifier, now: () => MORNING })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    lars = callingAs(app, keys, a.users.lars, a.companyId)
    mikkel = callingAs(app, keys, mikkelAccount, a.companyId)
    freja = callingAs(app, keys, frejaAccount, a.companyId)
    cityForeman = callingAs(app, keys, cityForemanAccount, a.companyId)
    ungranted = callingAs(app, keys, b.users.viewer, b.companyId)
    const open = async (serviceAreaAssignmentId: string) => await created(olivia, "/settlements", await olivia("/settlements", { method: "POST", body: { serviceAreaAssignmentId, ...PERIOD } }), SettlementDetail)
    nordrens = await open(fx.assignments.nordren.id)
    cityhauls = await open(fx.assignments.cityhaul.id)
    assert.equal((await olivia(`/settlements/${nordrens.id}/calculate`, { method: "POST", body: {} })).status, 200)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    if (b) await dropTenant(pool, b.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response)
  }
  const standings = async (call: Call) => {
    const response = await call("/service-provider-prices/standings?limit=200")
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    const body: unknown = await response.json()
    return { body, page: StandingPage.parse(body) }
  }
  const work = async (id: string, call: Call) => {
    const response = await call(`/settlements/${id}/work`)
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    const body: unknown = await response.json()
    return { body, work: SettlementWork.parse(body) }
  }
  const keysOf = (value: unknown): string[] => Object.keys(value as object).sort()

  describe("GET /service-provider-prices/standings", () => {
    test("names each of NordRen's prices by its product and reads its period on the project's day, for its own manager alone", async () => {
      const { body, page } = await standings(lars)
      assert.deepEqual(
        page.items.map((price) => [price.id, price.productName, price.productUnit, price.unitPriceMinor, price.bidMinor, price.validFrom, price.validTo, price.standing, price.readOn, price.indexLabel]),
        [
          [fx.prices.early.id, "Residual collection · 240 L", "pickup", 5000, 5000, "2026-07-01", "2026-10-01", "ended", "2026-11-03", null],
          [fx.prices.indexed.id, "Residual collection · 240 L", "pickup", 5500, 5000, "2026-10-01", null, "in-force", "2026-11-03", "CPI"],
        ],
        "the early fee ended on its first day out, the indexed one in force on Copenhagen's 3 November",
      )
      for (const item of (body as { items: unknown[] }).items) assert.deepEqual(keysOf(item), STANDING_KEYS, "the contract's members and no other: no notes, no project, nothing of the product but its name and unit")
      assert.deepEqual(page.items.map((price) => price.serviceAreaAssignmentId), [fx.assignments.nordren.id, fx.assignments.nordren.id])

      assert.deepEqual((await standings(olivia)).page.items.map((price) => price.id), page.items.map((price) => price.id), "the office reads the same prices of its project")
      assert.deepEqual((await standings(mikkel)).page.items, [], "CityHaul's manager reads none of NordRen's prices")
      assert.match((await refused(await ungranted("/service-provider-prices/standings"), 403)).detail ?? "", /view on commercial\.service-provider-prices/)
    })

    test("leaves a provider's manager every write of the prices refused", async () => {
      const body = { serviceAreaAssignmentId: fx.assignments.nordren.id, productId: fx.products.unpriced.id, bidMinor: 100, validFrom: "2026-11-01" }
      assert.match((await refused(await lars("/service-provider-prices", { method: "POST", body }), 403)).detail ?? "", /create on commercial\.service-provider-prices/)
      assert.match((await refused(await lars(`/service-provider-prices/${fx.prices.indexed.id}`, { method: "PATCH", body: { notes: "Lars's" } }), 403)).detail ?? "", /edit on commercial\.service-provider-prices/)
      const index = { label: "CPI", basisPoints: 500, base: "current-fee", appliedFrom: "2026-12-01" }
      assert.match((await refused(await lars(`/service-provider-prices/${fx.prices.indexed.id}/index`, { method: "POST", body: index }), 403)).detail ?? "", /edit on commercial\.service-provider-prices/)
    })
  })

  describe("GET /settlements/:id/work", () => {
    test("names each line's work — its day, its route, its product — for the settlement's own provider and the office alike, and nothing of the customer's side", async () => {
      const { body, work: his } = await work(nordrens.id, lars)
      assert.equal(his.settlementId, nordrens.id)
      const byEvent = new Map(his.lines.map((line) => [line.billableEventId, line]))
      const early = byEvent.get(fx.events.early.id)
      const late = byEvent.get(fx.events.late.id)
      const unpriced = byEvent.get(fx.events.unpriced.id)
      const reversal = byEvent.get(fx.events.reversal.id)
      assert.deepEqual(
        [early, late, unpriced, reversal].map((line) => [line?.serviceDate, line?.routeId, line?.routeLabel, line?.productName, line?.quantity, line?.unitPriceMinor, line?.netMinor, line?.reversal]),
        [
          ["2026-09-07", fx.events.early.route?.id, fx.events.early.route?.label, "Residual collection · 240 L", 1, 5000, 5000, false],
          ["2026-10-05", fx.events.late.route?.id, fx.events.late.route?.label, "Residual collection · 240 L", 1, 5500, 5500, false],
          ["2026-09-14", fx.events.unpriced.route?.id, fx.events.unpriced.route?.label, "Bulky waste collection", 1, null, null, false],
          ["2026-09-07", fx.events.early.route?.id, fx.events.early.route?.label, "Residual collection · 240 L", 1, 5000, -5000, true],
        ],
        "a reversal's route and product read through the event it undoes; an unpriced line says so",
      )
      assert.equal(his.lines.length, 4)
      assert.deepEqual(his.lines.map((line) => line.id), (await (await olivia(`/settlements/${nordrens.id}`)).json() as SettlementDetail).lines.map((line) => line.id), "in the order the settlement's read lists its lines")
      for (const line of (body as { lines: unknown[] }).lines) assert.deepEqual(keysOf(line), WORK_KEYS, "the contract's members and no other")
      assert.doesNotMatch(JSON.stringify(body), /12000|customer|agreement|invoice|vat/i, "nothing of the customer's price, agreement or invoice")
      assert.deepEqual((await work(nordrens.id, olivia)).body, body, "the office reads the same work")
    })

    test("is fenced by the account's provider: CityHaul's manager reads none of NordRen's, Lars none of CityHaul's, and neither learns that the other's exists", async () => {
      assert.equal((await refused(await mikkel(`/settlements/${nordrens.id}/work`), 404)).detail, `No settlement ${nordrens.id} this account reaches`)
      assert.equal((await refused(await lars(`/settlements/${cityhauls.id}/work`), 404)).detail, `No settlement ${cityhauls.id} this account reaches`)
      assert.equal((await refused(await lars(`/settlements/${testId()}/work`), 404)).detail?.startsWith("No settlement "), true)
      const listed = async (call: Call, query = "") => ((await (await call(`/settlements?limit=200${query}`)).json()) as { items: { id: string }[] }).items.map((row) => row.id)
      assert.deepEqual(await listed(lars), [nordrens.id])
      assert.deepEqual(await listed(mikkel), [cityhauls.id])
      assert.deepEqual(await listed(mikkel, `&serviceProviderId=${a.serviceProviders.nordren.id}`), [], "naming another provider widens nothing")
      assert.match((await refused(await ungranted(`/settlements/${nordrens.id}/work`), 403)).detail ?? "", /view on commercial\.settlements/)
      await refused(await lars("/settlements/not-a-uuid/work"), 400)
    })

    test("a provider's manager, granted view alone, is refused calculate, close and reopen on its own settlement", async () => {
      for (const [verb, body] of [
        ["calculate", {}],
        ["close", {}],
        ["reopen", { reason: "Lars's" }],
      ] as const) {
        assert.match((await refused(await lars(`/settlements/${nordrens.id}/${verb}`, { method: "POST", body }), 403)).detail ?? "", /edit on commercial\.settlements/, verb)
      }
      assert.match((await refused(await lars("/settlements", { method: "POST", body: { serviceAreaAssignmentId: fx.assignments.nordren.id, validFrom: "2026-12-01", validTo: "2027-01-01" } }), 403)).detail ?? "", /create on commercial\.settlements/)
      assert.equal(((await (await olivia(`/settlements/${nordrens.id}`)).json()) as SettlementDetail).status, "calculated", "nothing moved")
    })
  })
  describe("the provider's foreman", () => {
    test("reads its own provider's prices and a settlement's work as its manager does", async () => {
      const { body, page } = await standings(freja)
      assert.deepEqual(page.items.map((price) => price.id), [fx.prices.early.id, fx.prices.indexed.id])
      assert.deepEqual(body, (await standings(lars)).body, "the same answer as NordRen's manager")
      assert.deepEqual((await work(nordrens.id, freja)).body, (await work(nordrens.id, lars)).body)
      const listed = ((await (await freja("/settlements?limit=200")).json()) as { items: { id: string }[] }).items.map((row) => row.id)
      assert.deepEqual(listed, [nordrens.id])
    })

    test("is refused another provider's: CityHaul's foreman reads none of NordRen's, NordRen's none of CityHaul's", async () => {
      assert.deepEqual((await standings(cityForeman)).page.items, [])
      assert.equal((await refused(await cityForeman(`/settlements/${nordrens.id}/work`), 404)).detail, `No settlement ${nordrens.id} this account reaches`)
      assert.equal((await refused(await freja(`/settlements/${cityhauls.id}/work`), 404)).detail, `No settlement ${cityhauls.id} this account reaches`)
      const listed = ((await (await freja(`/settlements?limit=200&serviceProviderId=${a.serviceProviders.cityhaul.id}`)).json()) as { items: unknown[] }).items
      assert.deepEqual(listed, [], "naming another provider widens nothing")
    })

    test("writes no price and commands no settlement", async () => {
      const body = { serviceAreaAssignmentId: fx.assignments.nordren.id, productId: fx.products.unpriced.id, bidMinor: 100, validFrom: "2026-11-01" }
      assert.match((await refused(await freja("/service-provider-prices", { method: "POST", body }), 403)).detail ?? "", /create on commercial\.service-provider-prices/)
      assert.match((await refused(await freja(`/service-provider-prices/${fx.prices.indexed.id}`, { method: "PATCH", body: { notes: "Freja's" } }), 403)).detail ?? "", /edit on commercial\.service-provider-prices/)
      const index = { label: "CPI", basisPoints: 500, base: "current-fee", appliedFrom: "2026-12-01" }
      assert.match((await refused(await freja(`/service-provider-prices/${fx.prices.indexed.id}/index`, { method: "POST", body: index }), 403)).detail ?? "", /edit on commercial\.service-provider-prices/)
      for (const [verb, reason] of [
        ["calculate", {}],
        ["close", {}],
        ["reopen", { reason: "Freja's" }],
      ] as const) {
        assert.match((await refused(await freja(`/settlements/${nordrens.id}/${verb}`, { method: "POST", body: reason }), 403)).detail ?? "", /edit on commercial\.settlements/, verb)
      }
      assert.match((await refused(await freja("/settlements", { method: "POST", body: { serviceAreaAssignmentId: fx.assignments.nordren.id, validFrom: "2026-12-01", validTo: "2027-01-01" } }), 403)).detail ?? "", /create on commercial\.settlements/)
    })
  })
})
