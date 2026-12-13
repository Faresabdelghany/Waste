// A container moved to another subscription where it stands (#771): the
// placement it serves ends on the day and the same container's placement
// under the new subscription begins there, at the same place, with no stock
// movement and one change in its history; refused, with nothing written, when
// the new subscription is at another place, is the one it serves, takes
// another container type or another fraction or is full, or the day does not
// fit; and the bulk
// move from a subscription or an agreement, all or none.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { Agreement, Subscription } from "@waste/contracts/agreements"
import { AuditEvent } from "@waste/contracts/audit"
import { ContainerType, Product, WasteFraction } from "@waste/contracts/catalogue"
import { Container, ContainerServicePlacement, SubscriptionMoved } from "@waste/contracts/containers"
import { Customer, Property } from "@waste/contracts/customers"
import { Page } from "@waste/contracts/pagination"
import { StockMovement } from "@waste/contracts/stock"
import { createDb, type Database } from "@waste/db/client"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { stocked, warehouseIn } from "./stock-fixtures"
import { dropTenant, seedTenant, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the ledger rows the stocked containers write, which `wms_api` may not delete. */
const owner = ownerUnderTest()

const NOON = new Date("2026-12-10T12:00:00Z")
const JANUARY = "2026-01-01"
/** The first day under the new subscription; the old placement's last is the 13th. */
const ON = "2026-12-14"

const PlacementPage = Page(ContainerServicePlacement)
const MovementPage = Page(StockMovement)
const AuditPage = Page(AuditEvent)

describe("a move to another subscription where the container stands (#771)", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  let olivia: Call
  let residual: WasteFraction
  let bin: ContainerType
  let customer: Customer
  let collection: Product
  let warehouse: string
  let labels = 0

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    olivia = callingAs(createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON }), keys, a.users.olivia, a.companyId)
    residual = await create("/waste-fractions", { key: "residual", name: "Residual waste" }, WasteFraction)
    bin = await create("/container-types", { name: "240 L bin", volumeLitres: 240 }, ContainerType)
    customer = await create("/customers", { kind: "organisation", name: "Cairo Housing" }, Customer)
    collection = await create("/products", { projectId: a.projects.copenhagen.id, name: "Residual collection", kind: "container-collection", unit: "pickup", status: "active" }, Product)
    warehouse = await warehouseIn(pool, a.companyId, a.projects.copenhagen.id, "WH-MOVE")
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

  const property = (name: string) => create("/properties", { projectId: a.projects.copenhagen.id, name, address: `${name} 1, 2100 København Ø`, kind: "residential" }, Property)
  const agreement = (number: string, validFrom = JANUARY) =>
    create("/agreements", { projectId: a.projects.copenhagen.id, number, customerId: customer.id, payerCustomerId: customer.id, billingCadence: "monthly", currency: "DKK", validFrom }, Agreement)
  const subscribe = (held: Agreement, at: Property, values: Record<string, unknown> = {}) =>
    create(`/agreements/${held.id}/subscriptions`, { productId: collection.id, propertyId: at.id, validFrom: held.validFrom, quantity: 10, ...values }, Subscription)
  /** A container in service under the subscription from January. */
  const placed = async (under: Subscription, containerTypeId = bin.id) => {
    labels += 1
    const container = await stocked(olivia, { projectId: a.projects.copenhagen.id, label: `CAI-BIN-${String(labels).padStart(4, "0")}`, containerTypeId }, warehouse)
    await create(`/containers/${container.id}/placements`, { subscriptionId: under.id, wasteFractionId: residual.id, validFrom: under.validFrom }, ContainerServicePlacement)
    return container
  }
  const placementsOf = async (container: Container, query = "") => PlacementPage.parse(await (await olivia(`/placements?containerId=${container.id}${query}`)).json()).items
  const move = (container: Container, body: unknown) => olivia(`/containers/${container.id}/subscription-move`, { method: "POST", body })
  const refusal = async (response: Response, status: number) => {
    assert.equal(response.status, status)
    return readProblem(response)
  }

  /** The case that found it: an agreement replaced by another for the same customer and property. */
  const replaced = async (number: string, values: Record<string, unknown> = {}) => {
    const at = await property(`${number} Street`)
    const old = await subscribe(await agreement(`${number}-OLD`), at)
    const renewed = await subscribe(await agreement(`${number}-NEW`, ON), at, values)
    return { at, old, renewed }
  }

  test("keeps the container where it stands and in service: its placement ends on the day and goes on under the new subscription, with no movement and one change in its history", async () => {
    const { old, renewed } = await replaced("CAI-AGR-001")
    const container = await placed(old)
    const movementsBefore = MovementPage.parse(await (await olivia(`/containers/${container.id}/movements`)).json()).items

    const response = await move(container, { subscriptionId: renewed.id, on: ON })
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()))
    const moved = ContainerServicePlacement.parse(await response.json())
    assert.equal(response.headers.get("location"), `/placements/${moved.id}`)
    assert.deepEqual([moved.subscriptionId, moved.validFrom, moved.validTo, moved.wasteFractionId], [renewed.id, ON, null, residual.id])

    const [ended, begun] = await placementsOf(container)
    assert.deepEqual([ended.subscriptionId, ended.validTo], [old.id, ON], "the old placement's last day is the day before")
    assert.equal(begun.id, moved.id)
    assert.deepEqual((await placementsOf(container, "&validOn=2026-12-13")).map((row) => row.subscriptionId), [old.id], "generation reads the old subscription up to the day before")
    assert.deepEqual((await placementsOf(container, `&validOn=${ON}`)).map((row) => row.subscriptionId), [renewed.id], "and the new one from the day, one placement a day")

    const movementsAfter = MovementPage.parse(await (await olivia(`/containers/${container.id}/movements`)).json()).items
    assert.equal(movementsAfter.length, movementsBefore.length, "no warehouse movement")
    assert.equal(Container.parse(await (await olivia(`/containers/${container.id}`)).json()).assetState?.status, "in-service")

    const history = AuditPage.parse(await (await olivia(`/audit-events?table=container&rowId=${container.id}`)).json()).items
    const latest = history.filter((event) => event.transactionId === history[0].transactionId)
    assert.deepEqual(latest.map((event) => [event.table, event.action]).sort(), [["container_service_placement", "insert"], ["container_service_placement", "update"]], "one request, the two placement rows")
  })

  test("is refused, with nothing written, when the new subscription is at another place, is the one it serves, or the day does not fit", async () => {
    const { old } = await replaced("CAI-AGR-002")
    const elsewhere = await subscribe(await agreement("CAI-AGR-002-ELSE"), await property("Elsewhere Street"))
    const container = await placed(old)

    const otherPlace = await refusal(await move(container, { subscriptionId: elsewhere.id, on: ON }), 400)
    assert.deepEqual(otherPlace.errors, [{ path: "subscriptionId", message: `Not at the place ${container.label} serves; a container that changes place is returned and issued again` }])
    const same = await refusal(await move(container, { subscriptionId: old.id, on: ON }), 400)
    assert.deepEqual(same.errors, [{ path: "subscriptionId", message: "The container already serves that subscription" }])
    const { renewed } = await replaced("CAI-AGR-003")
    const unknown = await refusal(await move(container, { subscriptionId: renewed.id, on: ON }), 400)
    assert.deepEqual(unknown.errors?.map((error) => error.path), ["subscriptionId"], "another property's subscription is at another place")

    const sameStreet = await subscribe(await agreement("CAI-AGR-002-LATE", "2027-01-01"), await propertyOf(old))
    const tooEarly = await refusal(await move(container, { subscriptionId: sameStreet.id, on: ON }), 400)
    assert.deepEqual(tooEarly.errors, [{ path: "on", message: "Outside the subscription's period" }])
    const onItsFirstDay = await refusal(await move(container, { subscriptionId: sameStreet.id, on: JANUARY }), 400)
    assert.deepEqual(onItsFirstDay.errors, [{ path: "on", message: `${container.label} serves there from ${JANUARY}: it moves to another subscription on a later day` }])

    const [only] = await placementsOf(container)
    assert.deepEqual([only.subscriptionId, only.validTo], [old.id, null], "nothing was written")
  })

  async function propertyOf(subscription: Subscription): Promise<Property> {
    return Property.parse(await (await olivia(`/properties/${subscription.propertyId}`)).json())
  }

  test("holds the container to the new subscription's product type and quantity, as an issue is (#754)", async () => {
    const big = await create("/container-types", { name: "1,100 L bin", volumeLitres: 1100 }, ContainerType)
    const typed = await create("/products", { projectId: a.projects.copenhagen.id, name: "Residual 1100L collection", kind: "container-collection", unit: "pickup", containerTypeId: big.id, status: "active" }, Product)
    const { at, old } = await replaced("CAI-AGR-004")
    const wrongType = await subscribe(await agreement("CAI-AGR-004-BIG", ON), at, { productId: typed.id })
    const container = await placed(old)
    const wrong = await refusal(await move(container, { subscriptionId: wrongType.id, on: ON }), 400)
    assert.deepEqual(wrong.errors, [{ path: "subscriptionId", message: `Residual 1100L collection collects 1,100 L bin; ${container.label} is a 240 L bin` }])

    const one = await subscribe(await agreement("CAI-AGR-004-ONE", ON), at, { quantity: 1 })
    const first = await placed(old)
    assert.equal((await move(first, { subscriptionId: one.id, on: ON })).status, 201)
    const full = await refusal(await move(container, { subscriptionId: one.id, on: ON }), 409)
    assert.equal(full.detail, "The subscription is for 1 container and 1 is already in service from that day; end a placement or raise the quantity first")
  })

  test("holds the container to the new subscription's product fraction, since the move keeps the placement's (#779)", async () => {
    const paper = await create("/waste-fractions", { key: "paper", name: "Paper" }, WasteFraction)
    const paperCollection = await create("/products", { projectId: a.projects.copenhagen.id, name: "Paper collection", kind: "container-collection", unit: "pickup", wasteFractionId: paper.id, status: "active" }, Product)
    const residualCollection = await create("/products", { projectId: a.projects.copenhagen.id, name: "Residual waste collection", kind: "container-collection", unit: "pickup", wasteFractionId: residual.id, status: "active" }, Product)
    const { at, old } = await replaced("CAI-AGR-020")
    const forPaper = await subscribe(await agreement("CAI-AGR-020-PAPER", ON), at, { productId: paperCollection.id })
    const container = await placed(old)
    const wrong = await refusal(await move(container, { subscriptionId: forPaper.id, on: ON }), 400)
    assert.deepEqual(wrong.errors, [{ path: "subscriptionId", message: `Paper collection collects Paper; ${container.label} is placed for Residual waste` }])
    const [only] = await placementsOf(container)
    assert.deepEqual([only.subscriptionId, only.validTo], [old.id, null], "nothing was written")

    const forResidual = await subscribe(await agreement("CAI-AGR-020-RESIDUAL", ON), at, { productId: residualCollection.id })
    assert.equal((await move(container, { subscriptionId: forResidual.id, on: ON })).status, 201, "a product of the placement's fraction takes it")
  })

  test("is refused for a container not in service, and for one placed again from a later day", async () => {
    const { old, renewed } = await replaced("CAI-AGR-005")
    labels += 1
    const inStock = await stocked(olivia, { projectId: a.projects.copenhagen.id, label: `CAI-BIN-${String(labels).padStart(4, "0")}`, containerTypeId: bin.id }, warehouse)
    const notInService = await refusal(await move(inStock, { subscriptionId: renewed.id, on: ON }), 409)
    assert.equal(notInService.detail, `Container ${inStock.label} is not in service`)

    const container = await placed(old)
    assert.equal((await move(container, { subscriptionId: renewed.id, on: "2026-12-20" })).status, 201)
    const earlier = await refusal(await move(container, { subscriptionId: renewed.id, on: ON }), 409)
    assert.equal(earlier.detail, `${container.label} is placed again from 2026-12-20; end that placement before moving it earlier`)
  })

  test("a terminated agreement's bin, which stayed, goes on under the new subscription from the day", async () => {
    const { old, renewed } = await replaced("CAI-AGR-006")
    const container = await placed(old)
    assert.equal((await olivia(`/agreements/${old.agreementId}/terminate`, { method: "POST", body: { on: ON } })).status, 200)
    const response = await move(container, { subscriptionId: renewed.id, on: ON })
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()))
    assert.deepEqual((await placementsOf(container)).map((row) => [row.subscriptionId, row.validFrom, row.validTo]), [[old.id, JANUARY, ON], [renewed.id, ON, null]])
  })

  describe("in bulk, from a subscription or an agreement", () => {
    const moveFrom = (family: "subscriptions" | "agreements", id: string, body: unknown) => olivia(`/${family}/${id}/move-containers`, { method: "POST", body })

    test("moves every container serving the agreement on the day before to the new subscription, in id order, leaving one already moved there", async () => {
      const { old, renewed } = await replaced("CAI-AGR-007", { quantity: 3 })
      const first = await placed(old)
      const second = await placed(old)
      const ahead = await placed(old)
      assert.equal((await move(ahead, { subscriptionId: renewed.id, on: ON })).status, 201)
      const response = await moveFrom("agreements", old.agreementId, { subscriptionId: renewed.id, on: ON })
      assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
      const { placements } = SubscriptionMoved.parse(await response.json())
      assert.deepEqual(placements.map((row) => [row.containerId, row.subscriptionId, row.validFrom]), [[first.id, renewed.id, ON], [second.id, renewed.id, ON]])
      for (const container of [first, second]) assert.deepEqual((await placementsOf(container)).map((row) => row.validTo), [ON, null])
    })

    test("is all or none: one container the new subscription has no room for moves none, naming it", async () => {
      const { old, renewed } = await replaced("CAI-AGR-008", { quantity: 1 })
      const first = await placed(old)
      const second = await placed(old)
      const full = await refusal(await moveFrom("subscriptions", old.id, { subscriptionId: renewed.id, on: ON }), 409)
      assert.equal(full.detail, "The subscription is for 1 container and 1 is already in service from that day; end a placement or raise the quantity first")
      for (const container of [first, second]) assert.deepEqual((await placementsOf(container)).map((row) => [row.subscriptionId, row.validTo]), [[old.id, null]], "none moved")
    })

    test("of a subscription no container serves is a conflict, and of one outside the caller's reach is a 404", async () => {
      const { old, renewed } = await replaced("CAI-AGR-009")
      const nothing = await refusal(await moveFrom("subscriptions", old.id, { subscriptionId: renewed.id, on: ON }), 409)
      assert.equal(nothing.detail, "No container serves it on the day before; there is nothing to move")
      assert.equal((await moveFrom("agreements", "01a0d2a4-a280-7012-8000-00000000dead", { subscriptionId: renewed.id, on: ON })).status, 404)
      assert.equal((await moveFrom("subscriptions", "01a0d2a4-a280-7013-8000-00000000dead", { subscriptionId: renewed.id, on: ON })).status, 404)
    })
  })
})
