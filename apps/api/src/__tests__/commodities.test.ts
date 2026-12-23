// Commodity sales at a sorting facility, part a (M25 of #293, #413), through
// the API: the company's Grades; Bales pressed at a transfer station from
// what our Unloads tipped there, counted out of M17's loose stock and into
// the station's Commodity Stock, re-weighed, moved and voided; Sales
// Contracts selling a grade to a Customer with their price chains; and the
// fences: a station that holds nothing presses nothing, a retired grade and
// an inactive buyer take no new reference, another company's rows are absent,
// and a role without the grants reads none.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { Bale, CommodityGrade, CommodityStock, SalesContract } from "@waste/contracts/commodities"
import { Customer } from "@waste/contracts/customers"
import { MaterialStock } from "@waste/contracts/haul-out"
import { Page } from "@waste/contracts/pagination"
import { UnloadingStation } from "@waste/contracts/places"
import { Unload } from "@waste/contracts/unloads"
import { createDb, type Database } from "@waste/db/client"
import { BALE_VOIDED, CONTRACT_CANCELLED, gradeRetired, laterPriceSet, notASortingFacility, PRICE_OUTSIDE_CONTRACT, priceStartsAfterEnd } from "@waste/domain/commodities/rules"

import { createApp } from "../app"
import { NOT_A_GRADE } from "../routes/commodity-grades"
import { INACTIVE_BUYER } from "../routes/sales-contracts"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { at, seedExecution, type ExecutionFixtures } from "./execution-fixtures"
import { readProblem } from "./read-problem"
import { setStatus } from "./registry"
import { seedFleet, seedPlanning } from "./scheme-fixtures"
import { dropTenant, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the unloads this suite appends, which `wms_api` may not delete. */
const owner = ownerUnderTest()

const AFTERNOON = new Date("2026-10-05T15:00:00Z")

describe("commodity sales at a sorting facility", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  let b: Tenant
  let ex: ExecutionFixtures
  let olivia: Call
  let viewer: Call
  let other: Call
  let buyer: Customer
  /** Cardboard sorted from the residual fraction, the grade most tests press. */
  let occ: CommodityGrade

  const BalePage = Page(Bale)
  const GradePage = Page(CommodityGrade)
  const ContractPage = Page(SalesContract)
  const unique = (name: string) => `${name}-${testId().slice(-8)}`

  const answered = async <T>(response: Response, schema: { parse: (value: unknown) => T }, status = 200): Promise<T> => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return schema.parse(await response.json())
  }
  const read = async <T>(call: Call, path: string, schema: { parse: (value: unknown) => T }): Promise<T> => answered(await call(path), schema)
  const refused = async (response: Response, status: number): Promise<string> => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return (await readProblem(response)).detail ?? ""
  }
  const paths = async (response: Response): Promise<string[] | undefined> => {
    assert.equal(response.status, 400)
    return (await readProblem(response)).errors?.map((error) => error.path)
  }

  const grade = async (values: Record<string, unknown> = {}): Promise<CommodityGrade> => {
    const code = unique("occ")
    const body = { code, name: code.toUpperCase(), wasteFractionId: ex.fractions.residual.id, ...values }
    return await created(olivia, "/commodity-grades", await olivia("/commodity-grades", { method: "POST", body }), CommodityGrade)
  }
  const station = async (values: Record<string, unknown> = {}): Promise<UnloadingStation> => {
    const code = unique("MRF")
    const body = { code, name: code, address: "Havnevej 2", location: { type: "Point", coordinates: [12.6, 55.7] }, ownership: "company", transfer: true, wasteFractionIds: [ex.fractions.residual.id], ...values }
    return await created(olivia, "/unloading-stations", await olivia("/unloading-stations", { method: "POST", body }), UnloadingStation)
  }
  const tip = async (stationId: string, netKg: number): Promise<Unload> => {
    const body = { unloadingStationId: stationId, wasteFractionId: ex.fractions.residual.id, netKg, occurredAt: at(ex.day, "12:40").toISOString() }
    return await created(olivia, `/routes/${ex.routes.completed.id}/unloads`, await olivia(`/routes/${ex.routes.completed.id}/unloads`, { method: "POST", body }), Unload, "/unloads")
  }
  const baleBody = (unloadingStationId: string, values: Record<string, unknown> = {}) => ({
    projectId: a.projects.copenhagen.id,
    unloadingStationId,
    gradeId: occ.id,
    netKg: 450,
    baledAt: at(ex.day, "14:00").toISOString(),
    ...values,
  })
  const press = async (unloadingStationId: string, values: Record<string, unknown> = {}): Promise<Bale> =>
    created(olivia, "/bales", await olivia("/bales", { method: "POST", body: baleBody(unloadingStationId, values) }), Bale)
  const looseOf = async (stationId: string) => (await read(olivia, `/unloading-stations/${stationId}/stock?projectId=${a.projects.copenhagen.id}`, MaterialStock)).rows
  const baledOf = async (stationId: string) => (await read(olivia, `/unloading-stations/${stationId}/commodity-stock`, CommodityStock)).rows

  const contractBody = (values: Record<string, unknown> = {}) => ({
    projectId: a.projects.copenhagen.id,
    customerId: buyer.id,
    gradeId: occ.id,
    quantityKg: 120_000,
    pricePerTonneMinor: 85_000,
    validFrom: "2026-10-01",
    validTo: "2027-01-01",
    ...values,
  })
  const contract = async (values: Record<string, unknown> = {}): Promise<SalesContract> =>
    created(olivia, "/sales-contracts", await olivia("/sales-contracts", { method: "POST", body: contractBody(values) }), SalesContract)
  const reprice = (id: string, validFrom: string, pricePerTonneMinor: number) => olivia(`/sales-contracts/${id}/prices`, { method: "POST", body: { validFrom, pricePerTonneMinor } })
  const chain = (found: SalesContract) => found.prices.map(({ validFrom, validTo, pricePerTonneMinor }) => [validFrom, validTo, pricePerTonneMinor])

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    ex = await seedExecution(pool, a, await seedFleet(pool, a, await seedPlanning(pool, a)))
    const app = createApp({ probe: pool, pool, verifier: keys.verifier, now: () => AFTERNOON })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    other = callingAs(app, keys, b.users.olivia, b.companyId)
    buyer = await created(olivia, "/customers", await olivia("/customers", { method: "POST", body: { kind: "organisation", name: "Nordic Fibre Mills" } }), Customer)
    occ = await grade()
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    if (b) await dropTenant(pool, b.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  describe("a grade", () => {
    test("names the fraction it is sorted from; its code and name are the company's alone, and the code and fraction are set once", async () => {
      const pet = await grade({ code: "pet-clear", name: "PET clear", wasteFractionId: ex.fractions.glass.id })
      assert.deepEqual([pet.code, pet.wasteFractionId, pet.status], ["pet-clear", ex.fractions.glass.id, "active"])
      assert.match(await refused(await olivia("/commodity-grades", { method: "POST", body: { code: "pet-clear", name: "Another", wasteFractionId: ex.fractions.glass.id } }), 409), /already has a grade "pet-clear"/)
      assert.deepEqual(await paths(await olivia("/commodity-grades", { method: "POST", body: { code: "pet-x", name: "PET x", wasteFractionId: testId() } })), ["wasteFractionId"])
      assert.equal((await olivia(`/commodity-grades/${pet.id}`, { method: "PATCH", body: { code: "pet-2" } })).status, 400)
      assert.equal((await olivia(`/commodity-grades/${pet.id}`, { method: "PATCH", body: { wasteFractionId: ex.fractions.residual.id } })).status, 400)
      const renamed = await answered(await olivia(`/commodity-grades/${pet.id}`, { method: "PATCH", body: { name: "PET clear, baled" } }), CommodityGrade)
      assert.equal(renamed.name, "PET clear, baled")
      const glassOnly = await read(olivia, `/commodity-grades?wasteFractionId=${ex.fractions.glass.id}`, GradePage)
      assert.deepEqual(glassOnly.items.map((item) => item.id), [pet.id])
      assert.equal((await other(`/commodity-grades/${pet.id}`)).status, 404)
    })
  })

  describe("a bale", () => {
    test("is pressed at a transfer station, numbered in the company's series, and leaves the loose stock for the commodity stock", async () => {
      const mrf = await station()
      await tip(mrf.id, 10_000)
      const first = await press(mrf.id, { location: "Bay 3" })
      const second = await press(mrf.id, { netKg: 520 })
      assert.equal(second.number, first.number + 1)
      assert.deepEqual([first.status, first.location, first.wasteFractionId, first.voidedAt], ["in-stock", "Bay 3", ex.fractions.residual.id, null])
      assert.deepEqual(await looseOf(mrf.id), [
        { projectId: a.projects.copenhagen.id, wasteFractionId: ex.fractions.residual.id, inKg: 10_000, rejectedKg: 0, outKg: 0, baledKg: 970, adjustedKg: 0, onHandKg: 9_030 },
      ])
      assert.deepEqual(await baledOf(mrf.id), [{ projectId: a.projects.copenhagen.id, gradeId: occ.id, wasteFractionId: ex.fractions.residual.id, bales: 2, netKg: 970 }])
      const page = await read(olivia, `/bales?unloadingStationId=${mrf.id}`, BalePage)
      assert.deepEqual(page.items.map((item) => item.id), [first.id, second.id])
    })

    test("is re-weighed and moved while it stands, and voided saying why, its kilograms back in the loose stock", async () => {
      const mrf = await station()
      await tip(mrf.id, 2_000)
      const pressed = await press(mrf.id)
      const moved = await answered(await olivia(`/bales/${pressed.id}`, { method: "PATCH", body: { netKg: 430, location: "Dock 1" } }), Bale)
      assert.deepEqual([moved.netKg, moved.location], [430, "Dock 1"])
      assert.equal((await olivia(`/bales/${pressed.id}`, { method: "PATCH", body: { gradeId: occ.id } })).status, 400, "the grade is the bale's")
      assert.equal((await olivia(`/bales/${pressed.id}/void`, { method: "POST", body: {} })).status, 400, "a void says why")
      const voided = await answered(await olivia(`/bales/${pressed.id}/void`, { method: "POST", body: { reason: "Pressed on the wrong grade" } }), Bale)
      assert.deepEqual([voided.status, voided.voidReason, voided.voidedAt], ["voided", "Pressed on the wrong grade", AFTERNOON.toISOString()])
      assert.equal((await olivia(`/bales/${pressed.id}/void`, { method: "POST", body: { reason: "Again" } })).status, 200, "voided already")
      assert.equal(await refused(await olivia(`/bales/${pressed.id}`, { method: "PATCH", body: { netKg: 400 } }), 409), BALE_VOIDED)
      assert.deepEqual((await looseOf(mrf.id)).map((row) => [row.baledKg, row.onHandKg]), [[0, 2_000]])
      assert.deepEqual(await baledOf(mrf.id), [])
    })

    test("is pressed only where material is held, of an active grade of the company, and not ahead of the clock", async () => {
      const plant = await station({ transfer: false, ownership: "external" })
      assert.equal(await refused(await olivia("/bales", { method: "POST", body: baleBody(plant.id) }), 409), notASortingFacility(plant.name))
      const mrf = await station()
      assert.deepEqual((await readProblem(await olivia("/bales", { method: "POST", body: baleBody(mrf.id, { gradeId: testId() }) }))).errors, [{ path: "gradeId", message: NOT_A_GRADE }])
      const tomorrow = new Date(AFTERNOON.getTime() + 86_400_000).toISOString()
      assert.deepEqual(await paths(await olivia("/bales", { method: "POST", body: baleBody(mrf.id, { baledAt: tomorrow }) })), ["baledAt"])
      assert.deepEqual(await paths(await olivia("/bales", { method: "POST", body: baleBody(mrf.id, { netKg: 0 }) })), ["netKg"])
      const retired = await grade()
      await setStatus(olivia, `/commodity-grades/${retired.id}`, "inactive")
      assert.equal(await refused(await olivia("/bales", { method: "POST", body: baleBody(mrf.id, { gradeId: retired.id }) }), 409), gradeRetired(retired.name))
    })
  })

  describe("a sales contract", () => {
    test("sells a grade to a customer over a period, its first price over the whole of it, in the project's currency", async () => {
      const made = await contract({ reference: "PO-7781" })
      assert.deepEqual([made.status, made.currency, made.reference, made.customerId, made.gradeId], ["open", "DKK", "PO-7781", buyer.id, occ.id])
      assert.deepEqual(chain(made), [["2026-10-01", "2027-01-01", 85_000]])
      const next = await contract()
      assert.equal(next.number, made.number + 1)
      const mine = await read(olivia, `/sales-contracts?customerId=${buyer.id}&status=open`, ContractPage)
      assert.ok(mine.items.some((item) => item.id === made.id))
    })

    test("changes its price from a day by cutting the price in force, only after the last change and inside its period", async () => {
      const made = await contract()
      const cut = await answered(await reprice(made.id, "2026-11-15", 92_000), SalesContract)
      assert.deepEqual(chain(cut), [
        ["2026-10-01", "2026-11-15", 85_000],
        ["2026-11-15", "2027-01-01", 92_000],
      ])
      assert.equal(await refused(await reprice(made.id, "2026-11-01", 90_000), 409), laterPriceSet("2026-11-15"))
      assert.equal(await refused(await reprice(made.id, "2026-11-15", 90_000), 409), laterPriceSet("2026-11-15"))
      assert.deepEqual((await readProblem(await reprice(made.id, "2027-01-01", 90_000))).errors, [{ path: "validFrom", message: PRICE_OUTSIDE_CONTRACT }])
      assert.deepEqual((await readProblem(await reprice(made.id, "2026-09-30", 90_000))).errors, [{ path: "validFrom", message: PRICE_OUTSIDE_CONTRACT }])
      const again = await answered(await reprice(made.id, "2026-12-01", 0), SalesContract)
      assert.deepEqual(chain(again).map(([from, , price]) => [from, price]), [["2026-10-01", 85_000], ["2026-11-15", 92_000], ["2026-12-01", 0]])
    })

    test("moves its end with its last price's, never to or before the day that price starts", async () => {
      const made = await contract()
      await answered(await reprice(made.id, "2026-11-15", 92_000), SalesContract)
      const shorter = await answered(await olivia(`/sales-contracts/${made.id}`, { method: "PATCH", body: { validTo: "2026-12-01", quantityKg: 80_000 } }), SalesContract)
      assert.deepEqual([shorter.validTo, shorter.quantityKg, chain(shorter).at(-1)], ["2026-12-01", 80_000, ["2026-11-15", "2026-12-01", 92_000]])
      assert.equal(await refused(await olivia(`/sales-contracts/${made.id}`, { method: "PATCH", body: { validTo: "2026-11-15" } }), 409), priceStartsAfterEnd("2026-11-15"))
      assert.equal((await olivia(`/sales-contracts/${made.id}`, { method: "PATCH", body: { validTo: "2026-09-01" } })).status, 400, "ends before it starts")
      assert.equal((await olivia(`/sales-contracts/${made.id}`, { method: "PATCH", body: { validFrom: "2026-10-02" } })).status, 400, "the start is the contract's")
      const open = await answered(await olivia(`/sales-contracts/${made.id}`, { method: "PATCH", body: { validTo: null } }), SalesContract)
      assert.deepEqual(chain(open).at(-1), ["2026-11-15", null, 92_000])
    })

    test("is cancelled saying why and then does not change; an inactive buyer and a retired grade take no new contract", async () => {
      const made = await contract()
      const cancelled = await answered(await olivia(`/sales-contracts/${made.id}/cancel`, { method: "POST", body: { reason: "Entered for the wrong buyer" } }), SalesContract)
      assert.deepEqual([cancelled.status, cancelled.cancelReason], ["cancelled", "Entered for the wrong buyer"])
      assert.equal((await olivia(`/sales-contracts/${made.id}/cancel`, { method: "POST", body: { reason: "Again" } })).status, 200)
      assert.equal(await refused(await olivia(`/sales-contracts/${made.id}`, { method: "PATCH", body: { terms: "FOT" } }), 409), CONTRACT_CANCELLED)
      assert.equal(await refused(await reprice(made.id, "2026-11-01", 1), 409), CONTRACT_CANCELLED)
      const gone = await created(olivia, "/customers", await olivia("/customers", { method: "POST", body: { kind: "organisation", name: unique("Closed Mill") } }), Customer)
      await setStatus(olivia, `/customers/${gone.id}`, "inactive")
      assert.equal(await refused(await olivia("/sales-contracts", { method: "POST", body: contractBody({ customerId: gone.id }) }), 409), INACTIVE_BUYER)
      const retired = await grade()
      await setStatus(olivia, `/commodity-grades/${retired.id}`, "inactive")
      assert.equal(await refused(await olivia("/sales-contracts", { method: "POST", body: contractBody({ gradeId: retired.id }) }), 409), gradeRetired(retired.name))
      assert.deepEqual(await paths(await olivia("/sales-contracts", { method: "POST", body: contractBody({ customerId: testId() }) })), ["customerId"])
      assert.equal((await olivia("/sales-contracts", { method: "POST", body: contractBody({ currency: "EUR" }) })).status, 400, "the currency is the project's")
    })
  })

  test("another company reads none of it, and the role without the grants reads nothing", async () => {
    const mrf = await station()
    const pressed = await press(mrf.id)
    const made = await contract()
    assert.equal((await other(`/bales/${pressed.id}`)).status, 404)
    assert.equal((await other(`/sales-contracts/${made.id}`)).status, 404)
    assert.equal((await other(`/unloading-stations/${mrf.id}/commodity-stock`)).status, 404)
    assert.equal((await viewer("/bales")).status, 403)
    assert.equal((await viewer("/sales-contracts")).status, 403)
    assert.equal((await viewer("/commodity-grades")).status, 403)
  })
})
