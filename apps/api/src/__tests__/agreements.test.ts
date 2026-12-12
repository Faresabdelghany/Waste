import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { Agreement, AgreementTerminated, Subscription } from "@waste/contracts/agreements"
import { ContainerType, Product, WasteFraction } from "@waste/contracts/catalogue"
import { ContainerServicePlacement } from "@waste/contracts/containers"
import { Customer, Property, SharedCollectionPoint } from "@waste/contracts/customers"
import { Id } from "@waste/contracts/ids"
import { Project } from "@waste/contracts/organisation"
import { Page } from "@waste/contracts/pagination"
import { PriceList } from "@waste/contracts/price-lists"
import { StockMovement } from "@waste/contracts/stock"
import { createDb, type Database } from "@waste/db/client"
import { placementsBeginLater, subscriptionsBeginLater } from "@waste/db/commands/agreement-periods"
import { CHANGE_NAMES_SOMETHING } from "@waste/domain/registry/agreements"

import { createApp } from "../app"
import { CHANGES_NOTHING, defaultListCurrencyDiffers, INSIDE_AGREEMENT, INSIDE_SUBSCRIPTION, projectCurrencyDiffers } from "../routes/agreements"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { pointBody, setStatus } from "./registry"
import { stocked, warehouseIn } from "./stock-fixtures"
import { dropTenant, grantRole, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the ledger rows this suite writes — the movements behind its placements — which `wms_api` may not delete (#101 §6.24). */
const owner = ownerUnderTest()
const AgreementPage = Page(Agreement)
const SubscriptionPage = Page(Subscription)

const MODULE = "customers.agreements"

const JANUARY = "2026-01-01"
const APRIL = "2026-04-01"
const JULY = "2026-07-01"
const OCTOBER = "2026-10-01"
const NEXT_YEAR = "2027-01-01"

describe("the agreement and subscription endpoints", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  /** The other company, written to once below and never again. */
  let b: Tenant
  let app: ReturnType<typeof createApp>
  let olivia: Call
  /** The custom role, granted view, create and edit, with Project Access to Copenhagen Central only. */
  let viewer: Call
  /** The Service Provider Manager, granted view: a role that reaches no project of the company. */
  let lars: Call
  let other: Call
  /** A role with `configure.access` and nothing else: the 403s. */
  let ungranted: Call

  /** Who the agreements of this company are with, and who pays for them. */
  let acme: Customer
  let boligforening: Customer
  /** Where a subscription is delivered: a property and an open point of Copenhagen Central, and a property of Harbor Commercial. */
  let parkvej: Property
  let harborProperty: Property
  let bank: SharedCollectionPoint
  /** What a subscription subscribes to, in each project: an active product, since a draft one cannot be subscribed to (Issue #79). */
  let residual: Product
  let harborResidual: Product
  /** What the placements of this file need: a container's type and the fraction it takes. */
  let bin: ContainerType
  let residualWaste: WasteFraction
  let theirCustomer: Customer
  let theirAgreement: Agreement

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: MODULE, actions: ["view", "create", "edit"] }])
    await grantRole(pool, a.companyId, a.roles.providerManager.id, [{ moduleKey: MODULE, actions: ["view"] }])
    app = createApp({ probe: pool, pool, verifier: keys.verifier })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    lars = callingAs(app, keys, a.users.lars, a.companyId)
    other = callingAs(app, keys, b.users.olivia, b.companyId)
    ungranted = callingAs(app, keys, b.users.viewer, b.companyId)

    acme = await create(olivia, "/customers", { kind: "organisation", name: "Acme Housing" }, Customer)
    boligforening = await create(olivia, "/customers", { kind: "organisation", name: "Kystbyen Boligforening" }, Customer)
    parkvej = await create(
      olivia,
      "/properties",
      { projectId: a.projects.copenhagen.id, name: "Parkvej 18", address: "Parkvej 18, 2100 København Ø", kind: "residential" },
      Property,
    )
    harborProperty = await create(
      olivia,
      "/properties",
      { projectId: a.projects.harbor.id, name: "Havnegade 4", address: "Havnegade 4, 1058 København K", kind: "commercial" },
      Property,
    )
    bank = await pointIn("open", "Parkvej bank")
    residual = await create(
      olivia,
      "/products",
      { projectId: a.projects.copenhagen.id, name: "Residual collection", kind: "container-collection", unit: "pickup", status: "active" },
      Product,
    )
    harborResidual = await create(
      olivia,
      "/products",
      { projectId: a.projects.harbor.id, name: "Residual collection", kind: "container-collection", unit: "pickup", status: "active" },
      Product,
    )
    bin = await create(olivia, "/container-types", { name: "240 L bin", volumeLitres: 240 }, ContainerType)
    residualWaste = await create(olivia, "/waste-fractions", { key: "residual", name: "Residual waste" }, WasteFraction)
    theirCustomer = await create(other, "/customers", { kind: "organisation", name: "Their Housing" }, Customer)
    theirAgreement = await create(
      other,
      "/agreements",
      {
        projectId: b.projects.copenhagen.id,
        number: "THEIRS-1",
        customerId: theirCustomer.id,
        payerCustomerId: theirCustomer.id,
        billingCadence: "monthly",
        currency: "DKK",
        validFrom: JANUARY,
      },
      Agreement,
    )
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    if (b) await dropTenant(pool, b.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  type Schema<T> = { parse: (value: unknown) => T }

  /** An agreement body a caller may send: the fields with no default, on Copenhagen Central and Acme unless a test says otherwise. */
  const body = (number: string, values: Record<string, unknown> = {}) => ({
    projectId: a.projects.copenhagen.id,
    number,
    customerId: acme.id,
    payerCustomerId: boligforening.id,
    billingCadence: "monthly",
    currency: "DKK",
    validFrom: JANUARY,
    ...values,
  })

  /** A row a test stands on: its 201, parsed. Each read back is a request, and this file makes over a hundred of these rows, so the Location is followed (`located`) only where the create is what a test is about. */
  const create = async <T>(call: Call, path: string, values: unknown, schema: Schema<T>): Promise<T> => {
    const response = await call(path, { method: "POST", body: values })
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()))
    return schema.parse(await response.json())
  }
  /** A create a test is about: its 201, and its Location read back as the row it made (`created`). */
  const located = async <T extends { id: string }>(call: Call, path: string, values: unknown, schema: Schema<T>): Promise<T> =>
    created(call, path, await call(path, { method: "POST", body: values }), schema)
  const agreement = (number: string, values: Record<string, unknown> = {}) => create(olivia, "/agreements", body(number, values), Agreement)
  const one = async (call: Call, id: string): Promise<Agreement> => {
    const response = await call(`/agreements/${id}`)
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return Agreement.parse(await response.json())
  }
  const oneSubscription = async (call: Call, id: string): Promise<Subscription> => {
    const response = await call(`/subscriptions/${id}`)
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return Subscription.parse(await response.json())
  }
  const patch = async (call: Call, id: string, values: unknown): Promise<Agreement> => {
    const response = await call(`/agreements/${id}`, { method: "PATCH", body: values })
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return Agreement.parse(await response.json())
  }
  const patchSubscription = async (id: string, values: unknown): Promise<Subscription> => {
    const response = await olivia(`/subscriptions/${id}`, { method: "PATCH", body: values })
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return Subscription.parse(await response.json())
  }
  const page = async (call: Call, query = "") => AgreementPage.parse(await (await call(`/agreements${query}`)).json())
  const subscriptions = async (call: Call, agreementId: string, query = "") =>
    SubscriptionPage.parse(await (await call(`/agreements/${agreementId}/subscriptions${query}`)).json())
  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response)
  }

  /** One product at one place under an agreement; the place is Parkvej 18 unless a test names another. */
  const subscribe = (agreementId: string, values: Record<string, unknown> = {}) =>
    create(olivia, `/agreements/${agreementId}/subscriptions`, { productId: residual.id, propertyId: parkvej.id, validFrom: JANUARY, ...values }, Subscription)
  const inactiveCustomer = async (name: string): Promise<Customer> => {
    const created = await create(olivia, "/customers", { kind: "organisation", name }, Customer)
    await setStatus(olivia, `/customers/${created.id}`, "inactive")
    return created
  }
  /** A product of Copenhagen Central in the status a test names. */
  const productIn = (status: string, name: string) =>
    create(olivia, "/products", { projectId: a.projects.copenhagen.id, name, kind: "container-collection", unit: "pickup", status }, Product)
  /** A point of Copenhagen Central in the status a test names. */
  const pointIn = (status: string, name: string) => create(olivia, "/shared-collection-points", pointBody(a.projects.copenhagen.id, name, status), SharedCollectionPoint)

  describe("POST /agreements", () => {
    test("mints the id, defaults the status to draft, and keeps the period it was given", async () => {
      const created = await located(olivia, "/agreements", body("AGR-2401", { notes: "Signed at the counter", validTo: NEXT_YEAR }), Agreement)
      assert.equal(Id.parse(created.id), created.id, "a version 7 id the server minted")
      assert.equal(created.projectId, a.projects.copenhagen.id)
      assert.equal(created.status, "draft", "an agreement is written before it is signed")
      assert.deepEqual([created.validFrom, created.validTo], [JANUARY, NEXT_YEAR])
      assert.equal(created.payerCustomerId, boligforening.id, "the payer is a customer of its own")
      assert.deepEqual(await one(olivia, created.id), created)

      const running = await agreement("AGR-2402")
      assert.equal(running.validTo, null, "an agreement with no end is one that is still running")
    })

    test("keeps the window it promises its stops are served in, written whole and cleared with null (O14 of #290)", async () => {
      const created = await agreement("AGR-2914", { serviceWindow: { from: "06:00", to: "10:00" } })
      assert.deepEqual(created.serviceWindow, { from: "06:00", to: "10:00" })
      assert.deepEqual(await one(olivia, created.id), created)
      assert.deepEqual((await patch(olivia, created.id, { serviceWindow: { from: "06:00", to: "09:00" } })).serviceWindow, { from: "06:00", to: "09:00" })
      const cleared = await patch(olivia, created.id, { serviceWindow: null })
      assert.deepEqual([cleared.serviceWindow, cleared.number], [null, "AGR-2914"])
      assert.equal((await agreement("AGR-2915")).serviceWindow, null, "any time unless told")
    })

    test("holds the customer and the payer to this company, naming the field", async () => {
      const foreign = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2403", { customerId: theirCustomer.id }) }), 400)
      assert.deepEqual(foreign.errors, [{ path: "customerId", message: "Not a customer of this company" }])
      const payer = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2404", { payerCustomerId: testId() }) }), 400)
      assert.deepEqual(payer.errors, [{ path: "payerCustomerId", message: "Not a customer of this company" }])
    })

    test("refuses a project the caller does not work in, and a member the server owns", async () => {
      const foreign = await refused(
        await olivia("/agreements", { method: "POST", body: body("AGR-2405", { projectId: b.projects.copenhagen.id }) }),
        400,
      )
      assert.deepEqual(foreign.errors, [{ path: "projectId", message: "Not a project this account works in" }])
      const owned = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2406", { id: testId() }) }), 400)
      assert.ok(owned.errors?.some((error) => /id/.test(error.message)), JSON.stringify(owned.errors))
    })

    test("refuses a period that ends where it starts: an empty period is in force on no day at all", async () => {
      const problem = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2407", { validTo: JANUARY }) }), 400)
      assert.deepEqual(problem.errors?.map((error) => error.path), ["validTo"])
      assert.match(problem.errors?.[0].message ?? "", /comes after validFrom/)
    })

    test("lets one number name a later agreement once the earlier one has ended, and refuses an overlap", async () => {
      const first = await agreement("AGR-2410", { validFrom: JANUARY, validTo: JULY })
      const second = await agreement("AGR-2410", { validFrom: JULY, validTo: NEXT_YEAR })
      assert.notEqual(first.id, second.id, "the same number names one agreement at a time, and the next one after it")

      const problem = await refused(
        await olivia("/agreements", { method: "POST", body: body("AGR-2410", { validFrom: APRIL, validTo: OCTOBER }) }),
        409,
      )
      assert.equal(problem.detail, "An agreement numbered AGR-2410 is already valid over part of that period")
    })

    test("refuses a role that may view but not create", async () => {
      const problem = await refused(await lars("/agreements", { method: "POST", body: body("AGR-2411") }), 403)
      assert.match(problem.detail ?? "", /create on customers\.agreements/)
    })

    test("refuses an inactive customer as holder and as payer, each in a sentence saying which", async () => {
      const dormant = await inactiveCustomer("Dormant Housing")
      const asHolder = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2412", { customerId: dormant.id }) }), 409)
      assert.equal(asHolder.detail, "The customer is inactive; an agreement needs an active customer")
      const asPayer = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2413", { payerCustomerId: dormant.id }) }), 409)
      assert.equal(asPayer.detail, "The customer named as payer is inactive; an agreement needs an active one")
      assert.deepEqual((await page(olivia, "?limit=200&number=AGR-2412")).items, [], "and nothing was written")

      const both = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2914", { customerId: dormant.id, payerCustomerId: dormant.id }) }), 409)
      assert.equal(both.detail, "The customer is inactive; an agreement needs an active customer", "the same customer in both fields is one lookup, told as the holder first")
      const missing = await refused(await olivia("/agreements", { method: "POST", body: body("AGR-2914", { customerId: dormant.id, payerCustomerId: testId() }) }), 400)
      assert.deepEqual(missing.errors, [{ path: "payerCustomerId", message: "Not a customer of this company" }], "an id that is not there is a 400 before any state is a 409")
    })

    test("accepts a project that is still onboarding: a project's status is informational here", async () => {
      const response = await olivia(`/projects/${a.projects.harbor.id}`)
      assert.equal(response.status, 200)
      assert.equal(Project.parse(await response.json()).status, "onboarding", "Harbor Commercial is seeded onboarding")
      const created = await agreement("AGR-2415", { projectId: a.projects.harbor.id })
      assert.equal(created.projectId, a.projects.harbor.id, "setting a project up is writing its records")
    })
  })

  describe("GET /agreements", () => {
    test("answers the company's agreements in id order and holds nothing of another company's", async () => {
      const mine = await agreement("AGR-2420")
      const ids = (await page(olivia, "?limit=200")).items.map((row) => row.id)
      assert.ok(ids.includes(mine.id))
      assert.deepEqual(ids, [...ids].sort(), "ascending by id")
      assert.ok(!ids.includes(theirAgreement.id))
      assert.deepEqual((await page(other, "?limit=200")).items.map((row) => row.number), ["THEIRS-1"])
    })

    test("filters by project, by the customer or the payer, by the number and by the day the period covers", async () => {
      const harbor = await agreement("AGR-2421", { projectId: a.projects.harbor.id })
      const ended = await agreement("AGR-2422", { validFrom: JANUARY, validTo: APRIL })

      const byProject = await page(olivia, `?limit=200&projectId=${a.projects.harbor.id}`)
      assert.ok(byProject.items.some((row) => row.id === harbor.id))
      for (const row of byProject.items) assert.equal(row.projectId, a.projects.harbor.id)

      const byNumber = await page(olivia, "?limit=200&number=AGR-2422")
      assert.deepEqual(byNumber.items.map((row) => row.id), [ended.id])

      const byCustomer = (await page(olivia, `?limit=200&customerId=${acme.id}`)).items
      assert.ok(byCustomer.some((row) => row.id === ended.id))
      const byPayer = (await page(olivia, `?limit=200&customerId=${boligforening.id}`)).items
      assert.ok(byPayer.some((row) => row.id === ended.id), "the payer's agreements are found by the same filter")
      assert.deepEqual((await page(olivia, `?limit=200&customerId=${theirCustomer.id}`)).items, [])

      const onJuly = (await page(olivia, `?limit=200&validOn=${JULY}&number=AGR-2422`)).items
      assert.deepEqual(onJuly, [], "an agreement that ended in April is in force on no day in July")
      const inFebruary = (await page(olivia, "?limit=200&validOn=2026-02-01&number=AGR-2422")).items
      assert.deepEqual(inFebruary.map((row) => row.id), [ended.id])
      const onTheLastDay = (await page(olivia, `?limit=200&validOn=${APRIL}&number=AGR-2422`)).items
      assert.deepEqual(onTheLastDay, [], "validTo is the first day out of force")
    })

    test("shows an account only the projects it works in, and answers an empty page to one that works in none", async () => {
      const here = await agreement("AGR-2423")
      const elsewhere = await agreement("AGR-2424", { projectId: a.projects.harbor.id })
      const seen = (await page(viewer, "?limit=200")).items
      assert.ok(seen.some((row) => row.id === here.id))
      assert.ok(!seen.some((row) => row.id === elsewhere.id))
      for (const row of seen) assert.equal(row.projectId, a.projects.copenhagen.id)

      const { items, nextCursor } = await page(lars, "?limit=200")
      assert.deepEqual(items, [])
      assert.equal(nextCursor, null)

      const problem = await refused(await viewer(`/agreements?projectId=${a.projects.harbor.id}`), 400)
      assert.deepEqual(problem.errors, [{ path: "projectId", message: "Not a project this account works in" }])
    })

    test("refuses a role without customers.agreements view, and a caller with no token", async () => {
      assert.match((await refused(await ungranted("/agreements"), 403)).detail ?? "", /view on customers\.agreements/)
      assert.equal((await app.request("/agreements")).status, 401)
    })
  })

  describe("GET /agreements/:id", () => {
    test("answers 404 for another company's, for one in a project the caller does not work in, and for an id nobody minted", async () => {
      const foreign = await refused(await olivia(`/agreements/${theirAgreement.id}`), 404)
      assert.match(foreign.detail ?? "", /agreement/i)
      assert.equal((await one(other, theirAgreement.id)).number, "THEIRS-1", "still there for its own company")

      const elsewhere = await agreement("AGR-2430", { projectId: a.projects.harbor.id })
      await refused(await viewer(`/agreements/${elsewhere.id}`), 404)
      assert.equal((await one(olivia, elsewhere.id)).number, "AGR-2430")
      await refused(await olivia(`/agreements/${testId()}`), 404)
      assert.deepEqual((await refused(await olivia("/agreements/not-a-uuid"), 400)).errors?.map((error) => error.path), ["id"])
    })
  })

  describe("PATCH /agreements/:id", () => {
    test("changes what the body names and leaves the rest", async () => {
      const created = await agreement("AGR-2440")
      const changed = await patch(olivia, created.id, { status: "active", validTo: NEXT_YEAR })
      assert.equal(changed.status, "active")
      assert.equal(changed.validTo, NEXT_YEAR)
      assert.equal(changed.number, "AGR-2440", "what the patch did not name it did not touch")
      assert.ok(changed.updatedAt > created.updatedAt)
      assert.deepEqual(await one(olivia, created.id), changed)

      const reopened = await patch(olivia, created.id, { validTo: null })
      assert.equal(reopened.validTo, null, "a null takes the end off again")
    })

    test("refuses an end before the stored start, which the body alone cannot see", async () => {
      const created = await agreement("AGR-2441", { validFrom: JULY })
      const problem = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { validTo: APRIL } }), 400)
      assert.deepEqual(problem.errors?.map((error) => error.path), ["validTo"])
      assert.equal((await one(olivia, created.id)).validTo, null)
    })

    test("refuses a shortening that would leave its subscriptions outside, and writes nothing", async () => {
      const created = await agreement("AGR-2442")
      const running = await subscribe(created.id, { validFrom: JULY })

      const anyEnd = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { validTo: NEXT_YEAR } }), 409)
      assert.equal(anyEnd.detail, "1 subscription would fall outside the agreement's period; end it first")
      assert.equal((await one(olivia, created.id)).updatedAt, created.updatedAt, "a refused patch does not move the stamp")

      await patchSubscription(running.id, { validTo: OCTOBER })
      const ended = await patch(olivia, created.id, { validTo: NEXT_YEAR })
      assert.equal(ended.validTo, NEXT_YEAR, "an end the subscription now fits inside is taken")

      const shortened = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { validTo: APRIL } }), 409)
      assert.equal(shortened.detail, "1 subscription would fall outside the agreement's period; end it first")
      const moved = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { validFrom: OCTOBER } }), 409)
      assert.equal(moved.detail, "1 subscription would fall outside the agreement's period; end it first")

      const stored = await one(olivia, created.id)
      assert.deepEqual([stored.validFrom, stored.validTo], [JANUARY, NEXT_YEAR])
      assert.equal(stored.updatedAt, ended.updatedAt)
    })

    test("counts the subscriptions in the way, and the sentence reads as a plural once there is more than one", async () => {
      const created = await agreement("AGR-2445")
      await subscribe(created.id, { validFrom: JULY })
      await subscribe(created.id, { sharedCollectionPointId: bank.id, propertyId: null, validFrom: JULY })
      const problem = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { validTo: NEXT_YEAR } }), 409)
      assert.equal(problem.detail, "2 subscriptions would fall outside the agreement's period; end them first")
    })

    test("refuses a period that overlaps another agreement of the same number", async () => {
      await agreement("AGR-2443", { validFrom: JANUARY, validTo: JULY })
      const later = await agreement("AGR-2443", { validFrom: JULY, validTo: NEXT_YEAR })
      const problem = await refused(await olivia(`/agreements/${later.id}`, { method: "PATCH", body: { validFrom: APRIL } }), 409)
      assert.equal(problem.detail, "An agreement numbered AGR-2443 is already valid over part of that period")
      assert.equal((await one(olivia, later.id)).validFrom, JULY)
    })

    test("refuses another company's agreement, an empty patch, and a role that may view but not edit", async () => {
      await refused(await olivia(`/agreements/${theirAgreement.id}`, { method: "PATCH", body: { status: "active" } }), 404)
      assert.equal((await one(other, theirAgreement.id)).status, "draft")
      const created = await agreement("AGR-2444")
      assert.deepEqual(
        (await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: {} }), 400)).errors?.map((error) => error.path),
        [""],
      )
      assert.match((await refused(await lars(`/agreements/${created.id}`, { method: "PATCH", body: { status: "active" } }), 403)).detail ?? "", /edit on customers\.agreements/)
    })

    test("refuses a patch newly naming an inactive customer, and takes one re-stating the agreement's own customer after it has gone inactive", async () => {
      const holder = await create(olivia, "/customers", { kind: "organisation", name: "Holder Housing" }, Customer)
      const created = await agreement("AGR-2446", { customerId: holder.id, payerCustomerId: holder.id })
      const dormant = await inactiveCustomer("Dormant Payer")

      const asHolder = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { customerId: dormant.id } }), 409)
      assert.equal(asHolder.detail, "The customer is inactive; an agreement needs an active customer")
      const asPayer = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { payerCustomerId: dormant.id } }), 409)
      assert.equal(asPayer.detail, "The customer named as payer is inactive; an agreement needs an active one")
      assert.deepEqual(await one(olivia, created.id), created, "a refused patch writes nothing")

      await setStatus(olivia, `/customers/${holder.id}`, "inactive")
      const whole = await patch(olivia, created.id, { customerId: holder.id, payerCustomerId: holder.id, status: "active" })
      assert.equal(whole.status, "active", "the record sent whole re-states its customer, which names nothing new")
      assert.equal(whole.customerId, holder.id)
      const ended = await patch(olivia, created.id, { validTo: NEXT_YEAR })
      assert.equal(ended.validTo, NEXT_YEAR, "and a patch naming no customer is not held to the one it has")
      const another = await refused(await olivia(`/agreements/${created.id}`, { method: "PATCH", body: { customerId: dormant.id } }), 409)
      assert.equal(another.detail, "The customer is inactive; an agreement needs an active customer", "a different inactive customer is still a new reference")
      const renamed = await patch(olivia, created.id, { payerCustomerId: acme.id })
      assert.equal(renamed.payerCustomerId, acme.id, "an active customer may still be named as payer beside an inactive holder")
    })
  })

  describe("POST /agreements/:id/subscriptions", () => {
    test("writes one product at one place, taking the agreement and the project from the path", async () => {
      const created = await agreement("AGR-2450")
      const written = await located(olivia, `/agreements/${created.id}/subscriptions`, { productId: residual.id, propertyId: parkvej.id, validFrom: JANUARY, quantity: 2, validTo: NEXT_YEAR }, Subscription)
      assert.equal(Id.parse(written.id), written.id)
      assert.equal(written.agreementId, created.id)
      assert.equal(written.projectId, created.projectId, "the project is the agreement's; a body cannot name a second one")
      assert.deepEqual([written.propertyId, written.sharedCollectionPointId], [parkvej.id, null])
      assert.equal(written.quantity, 2)
      assert.deepEqual(await oneSubscription(olivia, written.id), written)

      const atThePoint = await subscribe(created.id, { sharedCollectionPointId: bank.id, propertyId: null })
      assert.deepEqual([atThePoint.propertyId, atThePoint.sharedCollectionPointId], [null, bank.id])
      assert.equal(atThePoint.quantity, 1, "one of the product at the place unless a body says otherwise")
    })

    test("answers 404 for an agreement outside the caller's projects", async () => {
      const elsewhere = await agreement("AGR-2451", { projectId: a.projects.harbor.id })
      const problem = await refused(
        await viewer(`/agreements/${elsewhere.id}/subscriptions`, { method: "POST", body: { productId: harborResidual.id, propertyId: harborProperty.id, validFrom: JANUARY } }),
        404,
      )
      assert.match(problem.detail ?? "", /agreement/i)
      await refused(
        await olivia(`/agreements/${theirAgreement.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: parkvej.id, validFrom: JANUARY } }),
        404,
      )
    })

    test("holds the product and the place to the agreement's project, naming the field", async () => {
      const created = await agreement("AGR-2452")
      const product = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: harborResidual.id, propertyId: parkvej.id, validFrom: JANUARY } }),
        400,
      )
      assert.deepEqual(product.errors, [{ path: "productId", message: "Not a product of this project" }])
      const property = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: harborProperty.id, validFrom: JANUARY } }),
        400,
      )
      assert.deepEqual(property.errors, [{ path: "propertyId", message: "Not a property of this project" }])
      const point = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, sharedCollectionPointId: testId(), validFrom: JANUARY } }),
        400,
      )
      assert.deepEqual(point.errors, [{ path: "sharedCollectionPointId", message: "Not a shared collection point of this project" }])
      const nowhere = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, validFrom: JANUARY } }),
        400,
      )
      assert.match(nowhere.errors?.[0].message ?? "", /exactly one of propertyId and sharedCollectionPointId/)
    })

    test("refuses a period outside the agreement's, naming the bound", async () => {
      const created = await agreement("AGR-2453", { validFrom: APRIL, validTo: OCTOBER })
      const early = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: parkvej.id, validFrom: JANUARY, validTo: JULY } }),
        400,
      )
      assert.deepEqual(early.errors, [{ path: "validFrom", message: "Outside the agreement's period" }])
      const open = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: parkvej.id, validFrom: APRIL } }),
        400,
      )
      assert.deepEqual(open.errors, [{ path: "validTo", message: "Outside the agreement's period" }])
      const both = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: parkvej.id, validFrom: JANUARY, validTo: NEXT_YEAR } }),
        400,
      )
      assert.deepEqual(both.errors?.map((error) => error.path), ["validFrom", "validTo"])
      const inside = await subscribe(created.id, { validFrom: APRIL, validTo: OCTOBER })
      assert.deepEqual([inside.validFrom, inside.validTo], [APRIL, OCTOBER], "the agreement's own period is inside itself")
    })

    test("refuses a second subscription of the same product at the same place over part of the period, and takes one back to back", async () => {
      const created = await agreement("AGR-2454")
      await subscribe(created.id, { validFrom: JANUARY, validTo: JULY })
      const next = await subscribe(created.id, { validFrom: JULY, validTo: NEXT_YEAR })
      assert.equal(next.validFrom, JULY, "the day one ends is the day the next may begin")

      const problem = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: parkvej.id, validFrom: APRIL, validTo: OCTOBER } }),
        409,
      )
      assert.equal(problem.detail, "The agreement already subscribes to that product at that place over part of that period")

      const elsewhere = await subscribe(created.id, { sharedCollectionPointId: bank.id, propertyId: null, validFrom: APRIL, validTo: OCTOBER })
      assert.equal(elsewhere.sharedCollectionPointId, bank.id, "the same product at another place is another subscription")
    })

    test("holds the product to active, naming the status it has instead", async () => {
      const created = await agreement("AGR-2455")
      const draft = await productIn("draft", "Draft collection")
      const drafted = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: draft.id, propertyId: parkvej.id, validFrom: JANUARY } }),
        409,
      )
      assert.equal(drafted.detail, "The product is draft; only an active product can be subscribed to")
      const inactive = await productIn("inactive", "Withdrawn collection")
      const withdrawn = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: inactive.id, propertyId: parkvej.id, validFrom: JANUARY } }),
        409,
      )
      assert.equal(withdrawn.detail, "The product is inactive; only an active product can be subscribed to")
      assert.deepEqual((await subscriptions(olivia, created.id)).items, [], "and nothing was written")

      const nowhere = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: draft.id, propertyId: testId(), validFrom: JANUARY } }),
        400,
      )
      assert.deepEqual(nowhere.errors, [{ path: "propertyId", message: "Not a property of this project" }], "a body that is wrong is told so before a state it did not choose: 400 before any 409")
      const outside = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: draft.id, propertyId: parkvej.id, validFrom: JANUARY, validTo: JANUARY } }),
        400,
      )
      assert.deepEqual(outside.errors?.map((error) => error.path), ["validTo"], "the period too")

      await setStatus(olivia, `/products/${draft.id}`, "active")
      assert.equal((await subscribe(created.id, { productId: draft.id })).productId, draft.id, "offered, it can be subscribed to")
    })

    test("holds the place to one that is served: an active property, an open or restricted point", async () => {
      const created = await agreement("AGR-2456")
      const demolished = await create(
        olivia,
        "/properties",
        { projectId: a.projects.copenhagen.id, name: "Demolished 1", address: "Demolished 1, 2100 København Ø", kind: "residential", status: "inactive" },
        Property,
      )
      const atTheProperty = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: demolished.id, validFrom: JANUARY } }),
        409,
      )
      assert.equal(atTheProperty.detail, "The property is inactive; a subscription needs an active property")

      const planned = await pointIn("draft", "Planned bank")
      const atThePlanned = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, sharedCollectionPointId: planned.id, validFrom: JANUARY } }),
        409,
      )
      assert.equal(atThePlanned.detail, "The shared collection point is draft; a subscription needs an open or restricted point")
      const closed = await pointIn("closed", "Closed bank")
      const atTheClosed = await refused(
        await olivia(`/agreements/${created.id}/subscriptions`, { method: "POST", body: { productId: residual.id, sharedCollectionPointId: closed.id, validFrom: JANUARY } }),
        409,
      )
      assert.equal(atTheClosed.detail, "The shared collection point is closed; a subscription needs an open or restricted point")
      assert.deepEqual((await subscriptions(olivia, created.id)).items, [], "and nothing was written")

      const restricted = await pointIn("restricted", "Members' bank")
      const atTheRestricted = await subscribe(created.id, { sharedCollectionPointId: restricted.id, propertyId: null })
      assert.equal(atTheRestricted.sharedCollectionPointId, restricted.id, "a restricted point takes waste from its members, so it is served")
      await setStatus(olivia, `/properties/${demolished.id}`, "active")
      assert.equal((await subscribe(created.id, { propertyId: demolished.id })).propertyId, demolished.id, "served again, it can be subscribed to")
    })
  })

  describe("GET /agreements/:id/subscriptions", () => {
    test("answers the agreement's subscriptions, and only the one in force on the day asked", async () => {
      const created = await agreement("AGR-2460")
      const first = await subscribe(created.id, { validFrom: JANUARY, validTo: JULY })
      const second = await subscribe(created.id, { validFrom: OCTOBER })
      const elsewhere = await agreement("AGR-2461")
      const outside = await subscribe(elsewhere.id, { validFrom: JANUARY })

      const all = await subscriptions(olivia, created.id, "?limit=200")
      assert.deepEqual(all.items.map((row) => row.id).sort(), [first.id, second.id].sort())
      assert.ok(!all.items.some((row) => row.id === outside.id), "another agreement's subscriptions are not this one's")

      assert.deepEqual((await subscriptions(olivia, created.id, `?validOn=${APRIL}`)).items.map((row) => row.id), [first.id])
      assert.deepEqual((await subscriptions(olivia, created.id, `?validOn=${NEXT_YEAR}`)).items.map((row) => row.id), [second.id])
      assert.deepEqual((await subscriptions(olivia, created.id, `?validOn=${JULY}`)).items, [], "no subscription covers the gap between them")

      await refused(await viewer(`/agreements/${theirAgreement.id}/subscriptions`), 404)
    })
  })

  describe("GET /subscriptions", () => {
    const across = async (call: Call, query = "") => SubscriptionPage.parse(await (await call(`/subscriptions${query}`)).json())

    test("answers the subscriptions of every agreement in the caller's projects in one page, in id order, and none of a project the caller does not work in", async () => {
      const first = await agreement("AGR-2480")
      const second = await agreement("AGR-2481")
      const harbor = await agreement("AGR-2482", { projectId: a.projects.harbor.id })
      const one = await subscribe(first.id)
      const two = await subscribe(second.id, { propertyId: null, sharedCollectionPointId: bank.id })
      const afloat = await create(olivia, `/agreements/${harbor.id}/subscriptions`, { productId: harborResidual.id, propertyId: harborProperty.id, validFrom: JANUARY }, Subscription)

      const everything = (await across(olivia, "?limit=200")).items.map((row) => row.id)
      for (const id of [one.id, two.id, afloat.id]) assert.ok(everything.includes(id), `${id} is listed`)
      assert.deepEqual(everything, [...everything].sort(), "ascending by id")

      const copenhagenOnly = (await across(viewer, "?limit=200")).items
      assert.ok(copenhagenOnly.some((row) => row.id === one.id))
      assert.ok(copenhagenOnly.some((row) => row.id === two.id))
      assert.ok(!copenhagenOnly.some((row) => row.id === afloat.id), "a subscription of a project the account does not work in is not here")
      for (const row of copenhagenOnly) assert.equal(row.projectId, a.projects.copenhagen.id)

      assert.ok(!(await across(other, "?limit=200")).items.some((row) => everything.includes(row.id)), "another company's page holds none of ours")
      const { items, nextCursor } = await across(lars, "?limit=200")
      assert.deepEqual(items, [])
      assert.equal(nextCursor, null)
    })

    test("narrows to one agreement, to one project and to the day the period covers", async () => {
      const created = await agreement("AGR-2483")
      const early = await subscribe(created.id, { validFrom: JANUARY, validTo: JULY })
      const late = await subscribe(created.id, { validFrom: OCTOBER })
      const elsewhere = await agreement("AGR-2484", { projectId: a.projects.harbor.id })
      const afloat = await create(olivia, `/agreements/${elsewhere.id}/subscriptions`, { productId: harborResidual.id, propertyId: harborProperty.id, validFrom: JANUARY }, Subscription)

      assert.deepEqual((await across(olivia, `?limit=200&agreementId=${created.id}`)).items.map((row) => row.id).sort(), [early.id, late.id].sort())
      const inHarbor = (await across(olivia, `?limit=200&projectId=${a.projects.harbor.id}`)).items
      assert.ok(inHarbor.some((row) => row.id === afloat.id))
      for (const row of inHarbor) assert.equal(row.projectId, a.projects.harbor.id)
      assert.deepEqual((await across(olivia, `?limit=200&agreementId=${created.id}&validOn=${APRIL}`)).items.map((row) => row.id), [early.id])
      assert.deepEqual((await across(olivia, `?limit=200&agreementId=${created.id}&validOn=${NEXT_YEAR}`)).items.map((row) => row.id), [late.id])
      assert.deepEqual((await across(olivia, `?limit=200&agreementId=${created.id}&validOn=${JULY}`)).items, [], "no subscription covers the gap between them")
      assert.deepEqual((await across(olivia, `?limit=200&agreementId=${theirAgreement.id}`)).items, [], "another company's agreement has no subscriptions here")
    })

    test("refuses a malformed filter and a project the caller does not work in, each as a 400 naming the query member", async () => {
      const day = await refused(await olivia("/subscriptions?validOn=yesterday"), 400)
      assert.deepEqual(day.errors?.map((error) => error.path), ["validOn"])
      const id = await refused(await olivia("/subscriptions?agreementId=AGR-2408"), 400)
      assert.deepEqual(id.errors?.map((error) => error.path), ["agreementId"])
      const project = await refused(await viewer(`/subscriptions?projectId=${a.projects.harbor.id}`), 400)
      assert.deepEqual(project.errors, [{ path: "projectId", message: "Not a project this account works in" }])
      const size = await refused(await olivia("/subscriptions?limit=0"), 400)
      assert.deepEqual(size.errors?.map((error) => error.path), ["limit"])
    })

    test("walks the cursor: two pages of one row each are the two rows in id order, and the last page says there is no more", async () => {
      const created = await agreement("AGR-2485")
      const one = await subscribe(created.id, { validFrom: JANUARY, validTo: APRIL })
      const two = await subscribe(created.id, { validFrom: APRIL })
      const firstPage = await across(olivia, `?limit=1&agreementId=${created.id}`)
      assert.equal(firstPage.items.length, 1)
      assert.ok(firstPage.nextCursor !== null, "a second row is left")
      const secondPage = await across(olivia, `?limit=1&agreementId=${created.id}&cursor=${encodeURIComponent(firstPage.nextCursor ?? "")}`)
      assert.equal(secondPage.items.length, 1)
      assert.equal(secondPage.nextCursor, null)
      assert.deepEqual([...firstPage.items, ...secondPage.items].map((row) => row.id), [one.id, two.id].sort())
    })

    test("refuses a role without customers.agreements view", async () => {
      assert.match((await refused(await ungranted("/subscriptions"), 403)).detail ?? "", /view on customers\.agreements/)
    })
  })

  describe("GET and PATCH /subscriptions/:id", () => {
    test("answers 404 for another company's subscription and for an id nobody minted", async () => {
      const theirs = await create(
        other,
        `/agreements/${theirAgreement.id}/subscriptions`,
        { productId: (await create(other, "/products", { projectId: b.projects.copenhagen.id, name: "Residual collection", kind: "container-collection", unit: "pickup", status: "active" }, Product)).id,
          propertyId: (await create(other, "/properties", { projectId: b.projects.copenhagen.id, name: "Their Parkvej", address: "Parkvej 1", kind: "residential" }, Property)).id,
          validFrom: JANUARY },
        Subscription,
      )
      await refused(await olivia(`/subscriptions/${theirs.id}`), 404)
      await refused(await olivia(`/subscriptions/${testId()}`), 404)
      assert.equal((await oneSubscription(other, theirs.id)).agreementId, theirAgreement.id)
    })

    test("changes the quantity and the period, and refuses a period outside the agreement's", async () => {
      const created = await agreement("AGR-2470", { validFrom: APRIL, validTo: OCTOBER })
      const written = await subscribe(created.id, { validFrom: APRIL, validTo: OCTOBER })

      const changed = await patchSubscription(written.id, { quantity: 3 })
      assert.equal(changed.quantity, 3)
      assert.equal(changed.validTo, OCTOBER, "what the patch did not name it did not touch")
      assert.ok(changed.updatedAt > written.updatedAt)

      const early = await refused(await olivia(`/subscriptions/${written.id}`, { method: "PATCH", body: { validFrom: JANUARY } }), 400)
      assert.deepEqual(early.errors, [{ path: "validFrom", message: "Outside the agreement's period" }])
      const open = await refused(await olivia(`/subscriptions/${written.id}`, { method: "PATCH", body: { validTo: null } }), 400)
      assert.deepEqual(open.errors, [{ path: "validTo", message: "Outside the agreement's period" }])
      const backwards = await refused(await olivia(`/subscriptions/${written.id}`, { method: "PATCH", body: { validTo: APRIL } }), 400)
      assert.deepEqual(backwards.errors?.map((error) => error.path), ["validTo"])
      assert.equal((await oneSubscription(olivia, written.id)).validFrom, APRIL)
    })

    test("refuses an end that would leave its placements outside, and writes nothing", async () => {
      const created = await agreement("AGR-2471")
      const written = await subscribe(created.id, { validFrom: JANUARY })
      // A container is issued out of stock (Issue #101): received into a
      // warehouse of the project through the ledger's command (stock-fixtures.ts).
      const container = await stocked(
        olivia,
        { projectId: a.projects.copenhagen.id, label: "BIN-2471", containerTypeId: bin.id },
        await warehouseIn(pool, a.companyId, a.projects.copenhagen.id, "WH-2471"),
      )
      await create(
        olivia,
        `/containers/${container.id}/placements`,
        { subscriptionId: written.id, wasteFractionId: residualWaste.id, validFrom: JULY },
        ContainerServicePlacement,
      )

      const problem = await refused(await olivia(`/subscriptions/${written.id}`, { method: "PATCH", body: { validTo: APRIL } }), 409)
      assert.equal(problem.detail, "1 placement would fall outside the subscription's period; end it first through the container's return or decommission")
      const anyEnd = await refused(await olivia(`/subscriptions/${written.id}`, { method: "PATCH", body: { validTo: NEXT_YEAR } }), 409)
      assert.equal(anyEnd.detail, problem.detail, "an open placement is outside any end: the container comes back through the ledger first")
      const stored = await oneSubscription(olivia, written.id)
      assert.deepEqual([stored.validFrom, stored.validTo], [JANUARY, null])
      assert.equal(stored.updatedAt, written.updatedAt, "a refused patch does not move the stamp")
    })

    test("refuses a role that may view but not edit", async () => {
      const created = await agreement("AGR-2472")
      const written = await subscribe(created.id)
      const problem = await refused(await lars(`/subscriptions/${written.id}`, { method: "PATCH", body: { quantity: 2 } }), 403)
      assert.match(problem.detail ?? "", /edit on customers\.agreements/)
    })
  })

  describe("the currency of an agreement priced under the project's default list (#755)", () => {
    /** A price list of the project a test names, through the API, so the default list's own rules hold it. */
    const priceListIn = async (projectId: string, code: string, values: Record<string, unknown> = {}): Promise<PriceList> =>
      create(olivia, "/price-lists", { projectId, code, name: `List ${code}`, validFrom: JANUARY, ...values }, PriceList)
    const currencyRefusal = async (response: Response, message: string) => {
      const problem = await refused(response, 400)
      assert.deepEqual(problem.errors, [{ path: "currency", message }])
    }

    test("a create naming no list is held to the project's currency where it has no default list, and takes the project's own", async () => {
      const cairo = a.projects.cairo.id
      await currencyRefusal(await olivia("/agreements", { method: "POST", body: body("AGR-755-1", { projectId: cairo }) }), projectCurrencyDiffers("EGP", "DKK"))
      await currencyRefusal(
        await olivia("/agreements", { method: "POST", body: body("AGR-755-1", { projectId: cairo, priceListId: null }) }),
        projectCurrencyDiffers("EGP", "DKK"),
      )
      const taken = await agreement("AGR-755-1", { projectId: cairo, currency: "EGP" })
      assert.deepEqual([taken.currency, taken.priceListId], ["EGP", null])
    })

    test("a create naming no list is held to the default list's currency, which is what prices it, even after the project's currency has moved", async () => {
      const harbor = a.projects.harbor.id
      await priceListIn(harbor, "pl-755-harbor-default", { isDefault: true, currency: "DKK" })
      const moved = await olivia(`/projects/${harbor}`, { method: "PATCH", body: { currency: "EUR" } })
      assert.equal(moved.status, 200, JSON.stringify(await moved.clone().json()))
      try {
        await currencyRefusal(
          await olivia("/agreements", { method: "POST", body: body("AGR-755-2", { projectId: harbor, currency: "EUR" }) }),
          defaultListCurrencyDiffers("DKK", "EUR"),
        )
        const taken = await agreement("AGR-755-2", { projectId: harbor })
        assert.equal(taken.currency, "DKK", "the default list's currency is taken whatever the project's now reads")
      } finally {
        const back = await olivia(`/projects/${harbor}`, { method: "PATCH", body: { currency: "DKK" } })
        assert.equal(back.status, 200, JSON.stringify(await back.clone().json()))
      }
    })

    test("a patch moving the currency under the project's default list, or dropping a named list for it, is refused and writes nothing; one that agrees is taken", async () => {
      const cairo = a.projects.cairo.id
      const held = await agreement("AGR-755-3", { projectId: cairo, currency: "EGP" })
      await currencyRefusal(await olivia(`/agreements/${held.id}`, { method: "PATCH", body: { currency: "DKK" } }), projectCurrencyDiffers("EGP", "DKK"))
      assert.equal((await one(olivia, held.id)).currency, "EGP", "the refused patch wrote nothing")

      const euros = await priceListIn(a.projects.copenhagen.id, "pl-755-eur", { currency: "EUR" })
      const named = await agreement("AGR-755-4", { currency: "EUR", priceListId: euros.id })
      await currencyRefusal(await olivia(`/agreements/${named.id}`, { method: "PATCH", body: { priceListId: null } }), projectCurrencyDiffers("DKK", "EUR"))
      assert.equal((await one(olivia, named.id)).priceListId, euros.id, "the refused patch wrote nothing")

      const back = await patch(olivia, named.id, { priceListId: null, currency: "DKK" })
      assert.deepEqual([back.priceListId, back.currency], [null, "DKK"])
      const notes = await patch(olivia, held.id, { notes: "Signed in Cairo" })
      assert.equal(notes.notes, "Signed in Cairo", "a patch moving neither the list nor the currency is not asked about them")
    })
  })

  describe("a number past an integer (#291)", () => {
    test("is the 400 at its field, on a create and on a patch, and never the database's 22003", async () => {
      const held = await agreement("AGR-INT4")
      const asked = await olivia(`/agreements/${held.id}/subscriptions`, { method: "POST", body: { productId: residual.id, propertyId: parkvej.id, quantity: 2 ** 31, validFrom: JANUARY } })
      assert.equal(asked.status, 400)
      assert.deepEqual((await readProblem(asked)).errors?.map((error) => error.path), ["quantity"])
      const line = await create(olivia, `/agreements/${held.id}/subscriptions`, { productId: residual.id, propertyId: parkvej.id, quantity: 2_147_483_647, validFrom: JANUARY }, Subscription)
      assert.equal(line.quantity, 2_147_483_647, "the largest an integer holds is taken")
      const patched = await olivia(`/subscriptions/${line.id}`, { method: "PATCH", body: { quantity: 2 ** 31 } })
      assert.equal(patched.status, 400)
      assert.deepEqual((await readProblem(patched)).errors?.map((error) => error.path), ["quantity"])
    })
  })

  describe("POST /subscriptions/:id/change (#291, slice 10)", () => {
    const placedUnder = async (subscription: Subscription, label: string, validFrom = JANUARY) => {
      const container = await stocked(olivia, { projectId: a.projects.copenhagen.id, label, containerTypeId: bin.id }, await warehouseIn(pool, a.companyId, a.projects.copenhagen.id, `WH-${label}`))
      const placement = await create(olivia, `/containers/${container.id}/placements`, { subscriptionId: subscription.id, wasteFractionId: residualWaste.id, validFrom }, ContainerServicePlacement)
      return { container, placement }
    }
    const placementsOf = async (containerId: string) =>
      Page(ContainerServicePlacement)
        .parse(await (await olivia(`/placements?containerId=${containerId}`)).json())
        .items.map((placement) => [placement.subscriptionId, placement.wasteFractionId, placement.validFrom, placement.validTo])
    const change = (call: Call, id: string, values: unknown) => call(`/subscriptions/${id}/change`, { method: "POST", body: values })

    test("ends the subscription on the day and writes its replacement there — the product and the quantity named, the place, the agreement and the end its own — and hands its containers on without a movement", async () => {
      const signed = await agreement("AGR-2580")
      const written = await subscribe(signed.id)
      const { container } = await placedUnder(written, "BIN-2580")
      const bulky = await productIn("active", "Bulky collection 2580")

      const response = await change(olivia, written.id, { on: APRIL, productId: bulky.id, quantity: 2 })
      // Read where a subscription is read, not under the command's path.
      const replacement = await created(olivia, `/subscriptions/${written.id}/change`, response, Subscription, "/subscriptions")
      assert.deepEqual(
        [replacement.agreementId, replacement.projectId, replacement.productId, replacement.propertyId, replacement.sharedCollectionPointId, replacement.quantity, replacement.validFrom, replacement.validTo],
        [signed.id, signed.projectId, bulky.id, parkvej.id, null, 2, APRIL, null],
      )
      const replaced = await oneSubscription(olivia, written.id)
      assert.deepEqual([replaced.validTo, replaced.productId], [APRIL, residual.id], "the one it replaces ends on the day, as it was")
      assert.deepEqual(await placementsOf(container.id), [[written.id, residualWaste.id, JANUARY, APRIL], [replacement.id, residualWaste.id, APRIL, null]], "the same container, the same fraction, from the day")
      const movements = Page(StockMovement).parse(await (await olivia(`/containers/${container.id}/movements`)).json()).items
      assert.deepEqual(movements.map((movement) => movement.kind), ["receipt", "issue"], "nothing moved physically, so the ledger is as it was")

      const strandvej = await create(olivia, "/properties", { projectId: a.projects.copenhagen.id, name: "Strandvej 2580", address: "Strandvej 2580, 2100 København Ø", kind: "residential" }, Property)
      const bounded = await subscribe(signed.id, { productId: bulky.id, propertyId: strandvej.id, validFrom: JANUARY, validTo: OCTOBER })
      const quantityOnly = await created(olivia, `/subscriptions/${bounded.id}/change`, await change(olivia, bounded.id, { on: JULY, quantity: 4 }), Subscription, "/subscriptions")
      assert.deepEqual([quantityOnly.productId, quantityOnly.quantity, quantityOnly.validFrom, quantityOnly.validTo], [bulky.id, 4, JULY, OCTOBER], "the quantity alone, until the subscription's own end")
    })

    test("holds the day after the subscription's first day and before its end, the product to the project, and refuses a change that changes nothing (400)", async () => {
      const created = await agreement("AGR-2581")
      const written = await subscribe(created.id, { validTo: OCTOBER })
      for (const on of [JANUARY, "2025-12-01", OCTOBER, NEXT_YEAR]) {
        const problem = await refused(await change(olivia, written.id, { on, quantity: 2 }), 400)
        assert.deepEqual(problem.errors, [{ path: "on", message: INSIDE_SUBSCRIPTION }], on)
      }
      const elsewhere = await refused(await change(olivia, written.id, { on: APRIL, productId: harborResidual.id }), 400)
      assert.deepEqual(elsewhere.errors?.map((error) => error.path), ["productId"])
      for (const same of [{ quantity: 1 }, { productId: residual.id }, { productId: residual.id, quantity: 1 }]) {
        const problem = await refused(await change(olivia, written.id, { on: APRIL, ...same }), 400)
        assert.deepEqual(problem.errors, [{ path: "", message: CHANGES_NOTHING }], JSON.stringify(same))
      }
      assert.deepEqual((await refused(await change(olivia, written.id, { on: APRIL }), 400)).errors, [{ path: "", message: CHANGE_NAMES_SOMETHING }])
      const stored = await oneSubscription(olivia, written.id)
      assert.deepEqual([stored.validTo, stored.updatedAt], [OCTOBER, written.updatedAt], "nothing written")
    })

    test("refuses a draft product, a placement that begins on or after the day, and a product the agreement already subscribes to there (409)", async () => {
      const created = await agreement("AGR-2582")
      const written = await subscribe(created.id)
      const draft = await productIn("draft", "Draft collection 2582")
      assert.match((await refused(await change(olivia, written.id, { on: APRIL, productId: draft.id }), 409)).detail ?? "", /draft/)

      await placedUnder(written, "BIN-2582", JULY)
      assert.equal((await refused(await change(olivia, written.id, { on: APRIL, quantity: 2 }), 409)).detail, placementsBeginLater(1))
      assert.equal(placementsBeginLater(1), "1 placement begins on or after that day; end it first")

      const bulky = await productIn("active", "Bulky collection 2582")
      const crowded = await agreement("AGR-2583")
      const first = await subscribe(crowded.id)
      await subscribe(crowded.id, { productId: bulky.id })
      assert.equal((await refused(await change(olivia, first.id, { on: APRIL, productId: bulky.id }), 409)).detail, "The agreement already subscribes to that product at that place over part of that period")
      assert.equal((await oneSubscription(olivia, first.id)).validTo, null, "the refusal rolled the end back with it")
    })

    test("answers 404 outside the caller's reach and 403 to a role that may not edit", async () => {
      const created = await agreement("AGR-2584")
      const written = await subscribe(created.id)
      await refused(await change(olivia, testId(), { on: APRIL, quantity: 2 }), 404)
      assert.match((await refused(await change(lars, written.id, { on: APRIL, quantity: 2 }), 403)).detail ?? "", /edit on customers\.agreements/)
    })
  })

  describe("POST /agreements/:id/terminate (#291, slice 10)", () => {
    const terminate = (call: Call, id: string, values: unknown) => call(`/agreements/${id}/terminate`, { method: "POST", body: values })

    test("ends the agreement, every subscription in force past the day and the placements serving them on the day; one that ended before stays as it was, and the containers stay in service", async () => {
      const created = await agreement("AGR-2590")
      const open = await subscribe(created.id)
      const ended = await subscribe(created.id, { productId: (await productIn("active", "Garden collection 2590")).id, validTo: APRIL })
      const container = await stocked(olivia, { projectId: a.projects.copenhagen.id, label: "BIN-2590", containerTypeId: bin.id }, await warehouseIn(pool, a.companyId, a.projects.copenhagen.id, "WH-2590"))
      const placement = await create(olivia, `/containers/${container.id}/placements`, { subscriptionId: open.id, wasteFractionId: residualWaste.id, validFrom: JANUARY }, ContainerServicePlacement)

      const response = await terminate(olivia, created.id, { on: JULY })
      assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
      const answer = AgreementTerminated.parse(await response.json())
      assert.deepEqual([answer.agreement.id, answer.agreement.validTo, answer.agreement.status], [created.id, JULY, created.status], "the period says it ended; the status is not a reading of it")
      assert.deepEqual(answer.stopsToRemove, [], "no route stops at its containers")
      assert.equal((await one(olivia, created.id)).validTo, JULY)
      assert.equal((await oneSubscription(olivia, open.id)).validTo, JULY)
      assert.equal((await oneSubscription(olivia, ended.id)).validTo, APRIL, "already ended before the day")
      const placed = ContainerServicePlacement.parse(await (await olivia(`/placements/${placement.id}`)).json())
      assert.equal(placed.validTo, JULY)
      const reading = (await (await olivia(`/containers/${container.id}`)).json()) as { assetState: { status: string } | null }
      assert.equal(reading.assetState?.status, "in-service", "the bin stays until someone removes it")
    })

    test("holds the day after the agreement's first day and before its end (400), and refuses a subscription or a placement that begins on or after it (409), writing nothing", async () => {
      const bounded = await agreement("AGR-2591", { validTo: OCTOBER })
      for (const on of [JANUARY, OCTOBER, NEXT_YEAR]) {
        assert.deepEqual((await refused(await terminate(olivia, bounded.id, { on }), 400)).errors, [{ path: "on", message: INSIDE_AGREEMENT }], on)
      }
      assert.equal((await refused(await terminate(olivia, bounded.id, {}), 400)).errors?.[0]?.path, "on")

      const later = await agreement("AGR-2592")
      await subscribe(later.id, { validFrom: JULY })
      assert.equal((await refused(await terminate(olivia, later.id, { on: APRIL }), 409)).detail, subscriptionsBeginLater(1))
      assert.equal(subscriptionsBeginLater(2), "2 subscriptions begin on or after that day; end them first")

      const placedLater = await agreement("AGR-2593")
      const written = await subscribe(placedLater.id)
      const container = await stocked(olivia, { projectId: a.projects.copenhagen.id, label: "BIN-2593", containerTypeId: bin.id }, await warehouseIn(pool, a.companyId, a.projects.copenhagen.id, "WH-2593"))
      await create(olivia, `/containers/${container.id}/placements`, { subscriptionId: written.id, wasteFractionId: residualWaste.id, validFrom: JULY }, ContainerServicePlacement)
      assert.equal((await refused(await terminate(olivia, placedLater.id, { on: APRIL }), 409)).detail, placementsBeginLater(1))
      assert.deepEqual([(await one(olivia, placedLater.id)).validTo, (await oneSubscription(olivia, written.id)).validTo], [null, null], "nothing written")
    })

    test("answers 404 outside the caller's reach and 403 to a role that may not edit", async () => {
      const created = await agreement("AGR-2594")
      await refused(await terminate(olivia, testId(), { on: APRIL }), 404)
      await refused(await terminate(other, created.id, { on: APRIL }), 404)
      assert.match((await refused(await terminate(lars, created.id, { on: APRIL }), 403)).detail ?? "", /edit on customers\.agreements/)
    })
  })

})
