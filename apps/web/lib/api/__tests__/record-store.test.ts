// The record store's controller (lib/api/records/record-store.ts), driven
// without React: a session reads the modules its role views and marks the
// rest not granted, two saves of one row take turns, and a write the session
// outlives leaves the next session's store alone.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Agreement, Subscription } from "@waste/contracts/agreements"
import type { Product } from "@waste/contracts/catalogue"
import type { Customer } from "@waste/contracts/customers"
import type { Driver } from "@waste/contracts/fleet"
import type { Me } from "@waste/contracts/me"
import type { Depot } from "@waste/contracts/places"

import type { BusinessRecord } from "../../data/business-modules"
import { UNREACHABLE_STATUS } from "../client"
import { ApiProblem, failureSentence, SERVER_UNREACHED, unansweredProblem } from "../problem"
import { NOTHING_RESOLVED, recordFrom } from "../records/adapter"
import { ME_PROJECTS } from "../records/me-projects"
import { SERVER_MODULES } from "../records/modules"
import { createRecordStore, LOAD_READS_IN_FLIGHT, modulesByPrefix, readFirst, type RecordStore, type RecordStoreNotices } from "../records/record-store"
import { customerAdapter } from "../records/registry"
import { IDLE, readsChanged, type ModuleState } from "../records/server-records"
import { bodyOf, clientOver, json, problem, type Call } from "./scripted-fetch"
import { NAME_AWAITED } from "@/lib/records/fields"

const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }
const osterbro: Customer = { id: "01a0d2a4-a280-700b-8000-000000000002", ...STAMPS, kind: "organisation", name: "Østerbro Housing", registrationNumber: "38112009", email: null, phone: null, billingAddress: null, serviceMessagesAllowed: true, paymentTermsDays: null, status: "active" }
const CUSTOMERS = "customers.contacts"

const me = (grants: Me["role"]["grants"]): Me => ({
  user: { id: "01a0d2a4-a280-7005-8000-000000000001", email: "olivia.larsen@kystbyen.example", fullName: "Olivia Larsen", status: "active", allProjects: false, primaryAdministrator: false, platformOperator: false },
  company: { id: "01a0d2a4-a280-7001-8000-000000000001", name: "Kystbyen Renovation" },
  role: { id: "01a0d2a4-a280-7004-8000-000000000001", key: null, name: "Customer desk", scope: "Company", system: false, grants },
  projects: [{ id: "01a0d2a4-a280-7002-8000-000000000001", name: "Copenhagen Central", timezone: "Europe/Copenhagen", currency: "DKK", weekend: ["saturday", "sunday"], holidayList: null }],
  serviceProvider: null,
  driver: null,
})

/** An API that answers each request through `answer`, keeping what it was asked. */
function apiAnswering(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init }
    calls.push(call)
    return answer(call)
  }) as typeof fetch
  return { calls, client: clientOver(fetchImpl) }
}

/** Nobody told anything: these tests read the store. */
const QUIET: RecordStoreNotices = { refused: () => {}, landed: () => {}, landedCommand: () => {}, unsent: () => {} }

/** A controller whose session has read the customers, as a role viewing and editing them alone. */
async function sessionReading(answer: (call: Call) => Response | Promise<Response>): Promise<{ store: RecordStore; calls: Call[] }> {
  const { calls, client } = apiAnswering(answer)
  const store = createRecordStore(QUIET)
  store.client.set(client)
  store.startSession(true, async () => me([{ moduleKey: CUSTOMERS, actions: ["view", "edit", "create"] }]))
  while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
  return { store, calls }
}

const path = (call: Call) => `${call.init.method ?? "GET"} ${new URL(call.url).pathname}`

describe("the record store's controller", () => {
  test("a session reads the modules its role views, marks the rest not granted, and files /me's projects where the organisation is not one of them", async () => {
    const { store, calls } = await sessionReading(() => json({ items: [osterbro], nextCursor: null }))
    const state = store.server.getSnapshot()
    assert.deepEqual(calls.map(path), ["GET /customers"])
    assert.equal(state.get(CUSTOMERS)?.status, "ready")
    assert.equal(state.get(CUSTOMERS)?.records[0].name, "Østerbro Housing")
    assert.equal(state.get("configure.organization")?.status, "not-granted")
    assert.equal(state.get(ME_PROJECTS)?.records[0].submittedValues?.timezone, "Europe/Copenhagen")
    assert.equal(store.loading.getSnapshot(), false, "the load is done")
  })

  test("two saves of a new row take their turns: the second is a patch of the row the first made, never a second create", async () => {
    const made: Customer = { ...osterbro, id: "01a0d2a4-a280-700b-8000-000000000009", name: "Nørrebro Boligselskab", registrationNumber: null }
    const { store, calls } = await sessionReading((call) => {
      if ((call.init.method ?? "GET") === "GET") return json({ items: [], nextCursor: null })
      if (call.init.method === "POST") return json(made, 201, { location: `/customers/${made.id}` })
      return json({ ...made, name: (bodyOf(call) as { name: string }).name })
    })
    const typed = (name: string): BusinessRecord => ({ ...recordFrom(customerAdapter, made, { resolve: NOTHING_RESOLVED }), id: "contacts-company-1700000000000", name, submittedValues: { partyType: "company", displayName: name } })
    const route = { apiConfigured: true, label: "Customers" }
    const first = store.write("customers", "contacts", typed("Nørrebro Boligselskab"), route)
    const second = store.write("customers", "contacts", typed("Nørrebro Bolig"), route)
    assert.deepEqual([(await first)?.kind, (await second)?.kind], ["created", "updated"])
    assert.deepEqual(calls.slice(1).map(path), ["POST /customers", `PATCH /customers/${made.id}`])
    assert.deepEqual(store.server.getSnapshot().get(CUSTOMERS)?.records.map((row) => [row.id, row.name]), [["contacts-company-1700000000000", "Nørrebro Bolig"]])
  })

  test("a write the session outlives answers its caller and leaves the next session's store alone", async () => {
    const asked: ((response: Response) => void)[] = []
    const { store } = await sessionReading((call) => ((call.init.method ?? "GET") === "GET" ? json({ items: [osterbro], nextCursor: null }) : new Promise<Response>((resolve) => asked.push(resolve))))
    const held = store.server.getSnapshot().get(CUSTOMERS)?.records[0] as BusinessRecord
    const written = store.write("customers", "contacts", { ...held, submittedValues: { ...held.submittedValues, displayName: "Østerbro Housing A/S" } }, { apiConfigured: true, label: "Customers" })
    while (asked.length === 0) await new Promise((resolve) => setImmediate(resolve))
    store.startSession(false, async () => me([]))
    asked[0](json({ ...osterbro, name: "Østerbro Housing A/S" }))
    assert.equal((await written)?.kind, "updated", "the API answered, and its caller is told")
    assert.equal(store.server.getSnapshot().size, 0, "the signed-out store holds nothing of it")
  })
})

// A save's own answer says nothing of what it changed in another module: a
// customer's billing address saved releases the billing run's holds on the
// billable events (`alsoRereads`), which are read again after a plain save.
describe("a write that changes another module on the server", () => {
  const EVENTS = "commercial.events"
  const reads = (calls: Call[], pathname: string) => calls.filter((call) => path(call) === `GET ${pathname}`).length

  async function sessionOver(grants: Me["role"]["grants"], answer: (call: Call) => Response | Promise<Response>) {
    const { calls, client } = apiAnswering(answer)
    const store = createRecordStore(QUIET)
    store.client.set(client)
    store.startSession(true, async () => me(grants))
    while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
    return { store, calls }
  }
  const answer = (call: Call) => {
    if ((call.init.method ?? "GET") !== "GET") return json({ ...osterbro, billingAddress: "Østerbrogade 1, 2100 København Ø" })
    return json({ items: new URL(call.url).pathname === "/customers" ? [osterbro] : [], nextCursor: null })
  }
  const saved = (store: RecordStore) => {
    const held = store.server.getSnapshot().get(CUSTOMERS)?.records[0] as BusinessRecord
    return store.write("customers", "contacts", { ...held, submittedValues: { ...held.submittedValues, billingAddress: "Østerbrogade 1, 2100 København Ø" } }, { apiConfigured: true, label: "Customers" })
  }

  test("a customer's plain save reads the billable events again", async () => {
    const { store, calls } = await sessionOver([{ moduleKey: CUSTOMERS, actions: ["view", "edit"] }, { moduleKey: EVENTS, actions: ["view"] }], answer)
    assert.equal(store.server.getSnapshot().get(EVENTS)?.status, "ready")
    assert.equal(reads(calls, "/billable-events"), 1)
    assert.equal((await saved(store))?.kind, "updated")
    while (reads(calls, "/billable-events") < 2) await new Promise((resolve) => setImmediate(resolve))
    assert.equal(reads(calls, "/customers"), 1, "the customers themselves are not read again: the save's answer is the row")
  })

  test("a session that does not view the billable events reads nothing more", async () => {
    const { store, calls } = await sessionOver([{ moduleKey: CUSTOMERS, actions: ["view", "edit"] }], answer)
    assert.equal((await saved(store))?.kind, "updated")
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve))
    assert.equal(reads(calls, "/billable-events"), 0)
  })
})

// #649: the session's reads were sent one after the other, so a page waited
// for every module ahead of its own. They now go out a few at a time and land
// in SERVER_MODULES' order, so a module still maps against those before it.
describe("the session's load (#649)", () => {
  const VIEWED: Me["role"]["grants"][number]["moduleKey"][] = ["customers.contacts", "resources.warehouses", "fleet.vehicles", "fleet.drivers", "commercial.products"]
  const LISTS: Record<string, string> = { "/customers": "customers.contacts", "/warehouses": "resources.warehouses", "/vehicles": "fleet.vehicles", "/drivers": "fleet.drivers", "/products": "commercial.products", "/price-lists": "commercial.products" }

  /** A session whose every read waits until the test answers it; `loadFirst` names the page's modules, as the workspace does (#707). */
  function heldSession(loadFirst: readonly string[] = []) {
    const held = new Map<string, () => void>()
    const { calls, client } = apiAnswering((call) => new Promise<Response>((resolve) => held.set(new URL(call.url).pathname, () => resolve(json({ items: [], nextCursor: null })))))
    const store = createRecordStore(QUIET)
    store.client.set(client)
    store.loadFirst?.set(loadFirst)
    const landed: string[] = []
    store.server.subscribe(() => {
      for (const [key, state] of store.server.getSnapshot()) if (state.status === "ready" && (VIEWED as string[]).includes(key) && !landed.includes(key)) landed.push(key)
    })
    store.startSession(true, async () => me(VIEWED.map((moduleKey) => ({ moduleKey, actions: ["view"] }))))
    const settle = async () => {
      for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => setImmediate(resolve))
    }
    const answer = async (pathname: string) => {
      held.get(pathname)?.()
      held.delete(pathname)
      await settle()
    }
    return { store, calls, held, landed, settle, answer }
  }

  const modulesOut = (held: Map<string, () => void>) => new Set([...held.keys()].map((pathname) => LISTS[pathname]))

  test("a few modules are read at once, never more than LOAD_READS_IN_FLIGHT, the next sent as one answers", async () => {
    const { held, settle, answer } = heldSession()
    await settle()
    assert.deepEqual([...modulesOut(held)], VIEWED.slice(0, LOAD_READS_IN_FLIGHT), "the first three, in order, at once")
    await answer("/warehouses")
    assert.deepEqual([...modulesOut(held)].sort(), ["customers.contacts", "fleet.drivers", "fleet.vehicles"], "the fourth sent as the second answered")
  })

  test("a module answered before one ahead of it lands after it, in SERVER_MODULES' order", async () => {
    const { store, held, landed, settle, answer } = heldSession()
    await settle()
    await answer("/vehicles")
    await answer("/warehouses")
    assert.deepEqual(landed, [], "nothing lands before the customers")
    await answer("/customers")
    assert.deepEqual(landed, ["customers.contacts", "resources.warehouses", "fleet.vehicles"])
    while (held.size > 0) await answer([...held.keys()][0])
    while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(landed, VIEWED)
  })
})

// #707: on the Pilot a page whose module came late in SERVER_MODULES waited
// for every module ahead of it, 10 to 27 s. The page's module now takes the
// first slot after the organisation, and the next free one when the page is
// opened while the load is under way.
type ModuleKeyGranted = Me["role"]["grants"][number]["moduleKey"]
const LOAD_LISTS: Record<string, string> = {
  "/company": "configure.organization",
  "/projects": "configure.organization",
  "/customers": "customers.contacts",
  "/properties": "customers.properties",
  "/planning-areas": "configure.areas",
  "/planning-area-boundaries": "configure.areas",
  "/collection-calendars": "configure.calendars",
  "/holiday-lists": "configure.calendars",
  "/depots": "resources.depots",
  "/unloading-stations": "resources.depots",
  "/warehouses": "resources.warehouses",
  "/vehicles": "fleet.vehicles",
  "/drivers": "fleet.drivers",
  "/products": "commercial.products",
  "/price-lists": "commercial.products",
  ...Object.fromEntries(["/waste-fractions", "/container-types", "/service-frequencies", "/vehicle-types", "/contaminant-codes", "/decommission-reasons", "/commodity-grades"].map((path) => [path, "configure.master"])),
}
const company = { id: "01a0d2a4-a280-7001-8000-000000000001", ...STAMPS, name: "Kystbyen Renovation", legalName: "Kystbyen Renovation A/S", registrationNumber: "12345678", vatNumber: null, country: "DK", timezone: "Europe/Copenhagen", currency: "DKK", status: "active", postalAddress: null }

/** A session viewing `viewed` whose every read waits until the test answers it, a list with `rows`' items for its path; `loadFirst` names the page's modules, as the workspace does (#707). */
function heldLoad(viewed: readonly ModuleKeyGranted[], loadFirst: readonly string[], rows: Record<string, readonly unknown[]> = {}) {
  const held = new Map<string, () => void>()
  const order: string[] = []
  const { client } = apiAnswering((call) => {
    const pathname = new URL(call.url).pathname
    order.push(LOAD_LISTS[pathname] ?? pathname)
    return new Promise<Response>((resolve) => held.set(pathname, () => resolve(pathname === "/company" ? json(company) : json({ items: rows[pathname] ?? [], nextCursor: null }))))
  })
  const store = createRecordStore(QUIET)
  store.client.set(client)
  store.loadFirst?.set(loadFirst)
  const landed: string[] = []
  store.server.subscribe(() => {
    for (const [key, state] of store.server.getSnapshot()) if (state.status === "ready" && !landed.includes(key) && (viewed as string[]).includes(key)) landed.push(key)
  })
  store.startSession(true, async () => me(viewed.map((moduleKey) => ({ moduleKey, actions: ["view"] }))))
  const settle = async () => {
    for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => setImmediate(resolve))
  }
  const answer = async (pathname: string) => {
    held.get(pathname)?.()
    held.delete(pathname)
    await settle()
  }
  const answerAll = async () => {
    while (held.size > 0) await answer([...held.keys()][0])
    while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
  }
  /** The modules whose lists are out, in the order they went out. */
  const modulesOut = () => [...new Set([...held.keys()].map((pathname) => LOAD_LISTS[pathname]))]
  return { store, order, held, landed, settle, answer, answerAll, modulesOut }
}

describe("the session's load reads the page's module first (#707)", () => {
  const VIEWED: ModuleKeyGranted[] = ["configure.organization", "customers.contacts", "resources.warehouses", "fleet.vehicles", "fleet.drivers", "commercial.products"]
  const heldSession = (loadFirst: readonly string[]) => heldLoad(VIEWED, loadFirst)
  const modulesOut = (held: Map<string, () => void>) => [...new Set([...held.keys()].map((pathname) => LOAD_LISTS[pathname]))]

  test("the page's module goes out with the organisation, ahead of the modules before it, and lands right after it", async () => {
    const { store, order, held, landed, settle, answer, answerAll } = heldSession(["fleet.drivers"])
    await settle()
    assert.deepEqual(modulesOut(held), ["configure.organization", "fleet.drivers", "customers.contacts"], "the organisation, the page's module, then SERVER_MODULES' order")
    await answer("/drivers")
    assert.deepEqual(landed, [], "the page's module maps after the organisation")
    await answer("/company")
    await answer("/projects")
    assert.deepEqual(landed, ["configure.organization", "fleet.drivers"])
    assert.equal(store.server.getSnapshot().get("fleet.drivers")?.reads?.seen.get("fleet.vehicles"), null, "mapped before the vehicles had landed")
    await answerAll()
    assert.deepEqual(landed, ["configure.organization", "fleet.drivers", "customers.contacts", "resources.warehouses", "fleet.vehicles", "commercial.products"])
    // Mapped again from the same lists once the modules it went out ahead of had landed: no second request, and nothing for the watcher to read again.
    const state = store.server.getSnapshot()
    assert.notEqual(state.get("fleet.drivers")?.reads?.seen.get("fleet.vehicles"), null, "mapped again against the vehicles")
    assert.deepEqual(readsChanged(state, "fleet.drivers"), [])
    assert.equal(order.filter((module) => module === "fleet.drivers").length, 1, "the drivers were asked for once")
  })

  test("a module that names rows of one read after it is mapped again as the load ends, never read a second time", { timeout: 10_000 }, async (t) => {
    const { store, order, settle, answerAll } = heldLoad(["configure.organization", "customers.contacts", "customers.properties"], [], { "/customers": [osterbro] })
    t.after(store.watch({ onReturn: () => () => {} }))
    await settle()
    await answerAll()
    const state = store.server.getSnapshot()
    assert.ok(state.get("customers.contacts")?.reads?.scanned.has("customers.properties"), "a customer's mapping reads the properties, which land after it")
    assert.notEqual(state.get("customers.contacts")?.reads?.seen.get("customers.properties"), null, "mapped again once they had")
    for (const key of ["customers.contacts", "customers.properties"]) assert.deepEqual(readsChanged(state, key), [], `${key}: nothing left for the watcher`)
    assert.equal(order.filter((module) => module === "customers.contacts").length, 1, "the customers were asked for once")
  })

  test("a page opened while the load is under way takes the next free slot", async () => {
    const { store, order, settle, answer, answerAll } = heldSession([])
    await settle()
    assert.deepEqual([...new Set(order)], ["configure.organization", "customers.contacts", "resources.warehouses"], "no page named: SERVER_MODULES' order")
    store.loadFirst?.set(["commercial.products"])
    await answer("/customers")
    assert.equal(order.at(-1), "commercial.products", "the products went out next, ahead of the vehicles and the drivers")
    await answerAll()
    assert.deepEqual([...new Set(order)], ["configure.organization", "customers.contacts", "resources.warehouses", "commercial.products", "fleet.vehicles", "fleet.drivers"])
  })

  test("a page drawn from several modules names them in its order: the organisation first, then each of them still waiting, then the rest in SERVER_MODULES' order", async () => {
    // As Map Planning names the modules it draws from; one the role does not view is passed over.
    const { store, order, held, landed, settle, answer, answerAll } = heldSession(["resources.containers", "commercial.products", "fleet.drivers", "resources.warehouses"])
    await settle()
    assert.deepEqual(modulesOut(held), ["configure.organization", "commercial.products", "fleet.drivers"], "the organisation, then the page's first two the role views")
    await answer("/drivers")
    assert.equal(order.at(-1), "resources.warehouses", "the page's third next, ahead of the customers before it")
    await answer("/company")
    await answer("/projects")
    assert.equal(order.at(-1), "customers.contacts", "the page's modules all out: SERVER_MODULES' order")
    await answer("/products")
    await answer("/price-lists")
    assert.deepEqual(landed, ["configure.organization", "commercial.products", "fleet.drivers"], "the page's modules land in its order, after the organisation")
    await answerAll()
    assert.deepEqual([...new Set(order)], ["configure.organization", "commercial.products", "fleet.drivers", "resources.warehouses", "customers.contacts", "fleet.vehicles"])
    assert.deepEqual(landed, ["configure.organization", "commercial.products", "fleet.drivers", "resources.warehouses", "customers.contacts", "fleet.vehicles"])
    const state = store.server.getSnapshot()
    for (const key of ["commercial.products", "fleet.drivers", "resources.warehouses"]) assert.deepEqual(readsChanged(state, key), [], `${key}: mapped again once the modules it went out ahead of had landed`)
    for (const key of ["fleet.drivers", "resources.warehouses"]) assert.equal(order.filter((module) => module === key).length, 1, `${key}: asked for once`)
  })

  test("several modules named while the load is under way take the free slots in the page's order", async () => {
    const { store, order, settle, answer, answerAll } = heldSession([])
    await settle()
    store.loadFirst?.set(["fleet.drivers", "commercial.products"])
    await answer("/customers")
    assert.equal(order.at(-1), "fleet.drivers", "the page's first")
    await answer("/warehouses")
    assert.equal(order.at(-1), "commercial.products", "then its second, ahead of the vehicles")
    await answerAll()
    assert.deepEqual([...new Set(order)], ["configure.organization", "customers.contacts", "resources.warehouses", "fleet.drivers", "commercial.products", "fleet.vehicles"])
  })
})

// #707, second symptom: on the Pilot the routes listed at 1.6 s, but their
// Vehicle and Driver read as id chips and their Area as nothing for 15 s more:
// the routes were mapped before the vehicles, the drivers and the schemes had
// landed, those were read in SERVER_MODULES' order, and the routes were mapped
// again only once every module ahead of them had landed. The modules a page's
// mapping looked up and missed are now read next, and the page's module is
// mapped again as each of them lands.
describe("the session's load reads what the page's module waits on next, and maps it again as that lands (#707)", () => {
  const VIEWED: ModuleKeyGranted[] = ["configure.organization", "customers.contacts", "configure.areas", "configure.calendars", "configure.master", "resources.depots", "resources.warehouses", "fleet.vehicles", "fleet.drivers", "commercial.products"]
  const nordhavn: Depot = { id: "01a0d2a4-a280-7010-8000-000000000001", ...STAMPS, projectId: "01a0d2a4-a280-7002-8000-000000000001", code: "DEPOT-NORDHAVN", name: "Nordhavn Depot", address: "Kaj 14, Nordhavn", location: { type: "Point", coordinates: [12.5958, 55.7091] }, ownership: "company", serviceProviderId: null, opensAt: "05:00", closesAt: "22:00", vehicleCapacity: null, status: "active", notes: null }
  const mads: Driver = { id: "01a0d2a4-a280-7014-8000-000000000001", ...STAMPS, projectId: nordhavn.projectId, name: "Mads Jensen", workforceReference: null, employment: "employee", serviceProviderId: null, homeDepotId: nordhavn.id, homeDepotName: null, licenceClass: "ce", licenceNumber: null, licenceExpiry: "2028-12-31", userAccountId: null, status: "active", notes: null, shift: null }
  const ROWS = { "/drivers": [mads], "/depots": [nordhavn] }

  /** The drivers' page: what the load has asked for and landed, and the driver's home depot as the store holds it. */
  function driversPage() {
    const session = heldLoad(VIEWED, ["fleet.drivers"], ROWS)
    const homeDepot = () => session.store.server.getSnapshot().get("fleet.drivers")?.records[0]?.facts["Home depot"]
    /** The organisation and the drivers answered: the drivers mapped, before the depots. */
    const driversMapped = async () => {
      await session.settle()
      await session.answer("/drivers")
      await session.answer("/company")
      await session.answer("/projects")
    }
    return { ...session, homeDepot, driversMapped }
  }

  test("the modules each mapping looked up and missed follow the page's, theirs in turn: a route's vehicle, driver and scheme, then the scheme's planning area", () => {
    const missing = (...prefixes: string[]): ModuleState => ({ ...IDLE, status: "ready", reads: { rows: new Map(), scanned: new Set(), missed: { serverIds: new Set(), webIds: new Set(), prefixes: new Set(prefixes) }, seen: new Map(), days: new Map() } })
    const state = new Map([
      ["route-studio.routes", missing("project", "vehicle", "driver", "scheme")],
      ["route-studio.schemes", missing("area")],
    ])
    assert.deepEqual(readFirst(["route-studio.routes"], state, modulesByPrefix(SERVER_MODULES)), ["route-studio.routes", "configure.organization", "fleet.vehicles", "fleet.drivers", "route-studio.schemes", "configure.areas"])
    assert.deepEqual(readFirst(["route-studio.routes"], new Map(), modulesByPrefix(SERVER_MODULES)), ["route-studio.routes"], "nothing mapped yet: the page's alone")
  })

  test("the depot a driver names goes out next once the drivers have mapped, ahead of the modules before it in SERVER_MODULES", async () => {
    const { store, order, landed, answer, answerAll, modulesOut, homeDepot, driversMapped } = driversPage()
    await driversMapped()
    assert.deepEqual(landed, ["configure.organization", "fleet.drivers"])
    assert.equal(homeDepot(), NAME_AWAITED, "mapped before the depots: … while they load, never the depot's id chip (#720)")
    assert.ok(store.server.getSnapshot().get("fleet.drivers")?.reads?.missed.prefixes.has("depot"), "the mapping looked a depot up and missed it")
    await answer("/customers")
    assert.ok(modulesOut().includes("resources.depots"), "the depots went out as the next slot freed")
    assert.ok(!order.includes("configure.master"), "ahead of the master data before them")
    await answerAll()
    assert.ok(order.indexOf("resources.depots") < order.indexOf("configure.master"))
    assert.ok(order.indexOf("resources.depots") < order.indexOf("resources.warehouses"))
  })

  test("the page's module is mapped again as soon as the module it named lands, not once every module ahead of it has, and once more at the end", async () => {
    const { store, order, landed, answer, answerAll, homeDepot, driversMapped } = driversPage()
    await driversMapped()
    await answer("/customers")
    for (const path of ["/planning-areas", "/planning-area-boundaries", "/collection-calendars", "/holiday-lists", "/depots", "/unloading-stations"]) await answer(path)
    assert.ok(landed.includes("resources.depots"), "the depots have landed")
    for (const key of ["configure.master", "resources.warehouses", "fleet.vehicles"]) assert.ok(!landed.includes(key), `${key}, ahead of the drivers, has not`)
    assert.equal(homeDepot(), "Nordhavn Depot", "named from the depots as they landed")
    assert.deepEqual(readsChanged(store.server.getSnapshot(), "fleet.drivers"), [], "nothing it read has moved under it")
    await answerAll()
    const state = store.server.getSnapshot()
    assert.equal(homeDepot(), "Nordhavn Depot")
    assert.notEqual(state.get("fleet.drivers")?.reads?.seen.get("fleet.vehicles"), null, "mapped once more once every module ahead of it had landed")
    assert.deepEqual(readsChanged(state, "fleet.drivers"), [])
    assert.equal(order.filter((module) => module === "fleet.drivers").length, 1, "the drivers were asked for once")
  })

  test("a page's module the store has moved since its read landed is not mapped again: the store's own rules read it again", async () => {
    const { store, answerAll, homeDepot, driversMapped } = driversPage()
    await driversMapped()
    // A write or a command has replaced the module since the load mapped it.
    store.server.set((state) => new Map(state).set("fleet.drivers", { ...(state.get("fleet.drivers") as ModuleState) }))
    await answerAll()
    assert.equal(homeDepot(), NAME_AWAITED, "left as the store holds it")
    assert.deepEqual(readsChanged(store.server.getSnapshot(), "fleet.drivers"), ["resources.depots"], "for the watcher to read again")
  })
})

// #724: on the Pilot (at fe8d282a) an agreement opened on its own page named
// its customer, product and price list by id past 25 s and after a reload,
// seeded and new rows alike: the agreements went out ahead of the modules they
// name (#707) and were mapped again only once every module ahead of them had
// landed. Since #718 they are mapped again as each module they name lands;
// this holds that for an agreement and a subscription made after the seed.
describe("the page's module reads its names as their modules land (#724)", () => {
  const VIEWED: Me["role"]["grants"][number]["moduleKey"][] = ["configure.organization", "customers.contacts", "resources.warehouses", "commercial.products", "customers.agreements"]
  const company = { id: "01a0d2a4-a280-7001-8000-000000000001", ...STAMPS, name: "Kystbyen Renovation", legalName: "Kystbyen Renovation A/S", registrationNumber: "12345678", vatNumber: null, country: "DK", timezone: "Europe/Copenhagen", currency: "DKK", status: "active", postalAddress: null }
  const PROJECT = "01a0d2a4-a280-7002-8000-000000000001"
  // A customer, an agreement and a subscription made after the seed, on a seeded product.
  const customer: Customer = { ...osterbro, id: "01a26991-aef0-734b-bcd2-d069ed3ab842", name: "QA-TEST Customer 1", registrationNumber: null }
  const product: Product = { id: "01a0d2a4-a280-700a-8000-000000000001", ...STAMPS, projectId: PROJECT, name: "Residual waste · 240L bin", kind: "container-collection", status: "active", unit: "pickup", containerTypeId: null, wasteFractionId: null, serviceFrequencyId: null, invoiceName: null, invoiceCode: null, vatPercent: 25, freeDays: null }
  const agreement: Agreement = { id: "01a26991-b000-7000-8000-000000000001", ...STAMPS, projectId: PROJECT, number: "QA-TEST-AGR-1", customerId: customer.id, payerCustomerId: customer.id, status: "draft", billingCadence: "monthly", currency: "DKK", notes: null, priceListId: null, serviceWindow: null, validFrom: "2027-01-01", validTo: "2028-01-01" }
  const subscription: Subscription = { id: "01a26991-b000-7000-8000-000000000002", ...STAMPS, projectId: PROJECT, agreementId: agreement.id, productId: product.id, propertyId: "01a0d2a4-a280-700c-8000-000000000001", sharedCollectionPointId: null, quantity: 1, validFrom: "2027-01-01", validTo: "2028-01-01" }
  const ANSWERS: Record<string, () => Response> = {
    "/company": () => json(company),
    "/customers": () => json({ items: [customer], nextCursor: null }),
    "/products": () => json({ items: [product], nextCursor: null }),
    "/agreements": () => json({ items: [agreement], nextCursor: null }),
    "/subscriptions": () => json({ items: [subscription], nextCursor: null }),
  }

  test("an agreement names its customer once the customers land, and its subscription its product once the products do, with no second read", async () => {
    const held = new Map<string, () => void>()
    const asked: string[] = []
    const { client } = apiAnswering((call) => {
      const pathname = new URL(call.url).pathname
      asked.push(pathname)
      return new Promise<Response>((resolve) => held.set(pathname, () => resolve((ANSWERS[pathname] ?? (() => json({ items: [], nextCursor: null })))())))
    })
    const store = createRecordStore(QUIET)
    store.client.set(client)
    store.loadFirst?.set(["customers.agreements"])
    store.startSession(true, async () => me(VIEWED.map((moduleKey) => ({ moduleKey, actions: ["view"] }))))
    const settle = async () => {
      for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => setImmediate(resolve))
    }
    const answer = async (...pathnames: string[]) => {
      for (const pathname of pathnames) {
        held.get(pathname)?.()
        held.delete(pathname)
      }
      await settle()
    }
    const names = () => (store.server.getSnapshot().get("customers.agreements")?.records ?? []).map((record) => record.name)
    await settle()
    await answer("/agreements", "/subscriptions", "/company", "/projects")
    await answer("/customers")
    assert.equal(store.server.getSnapshot().get("commercial.products")?.status, "loading", "the products are still out")
    assert.deepEqual(names(), ["QA-TEST-AGR-1 · QA-TEST Customer 1", `QA-TEST-AGR-1 · product-${product.id}`], "the customer's name as soon as the customers are in")
    while (held.size > 0) await answer([...held.keys()][0])
    while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(names(), ["QA-TEST-AGR-1 · QA-TEST Customer 1", "QA-TEST-AGR-1 · Residual waste · 240L bin"])
    assert.deepEqual(readsChanged(store.server.getSnapshot(), "customers.agreements"), [], "nothing left for the watcher to read again")
    assert.equal(asked.filter((pathname) => pathname === "/agreements").length, 1, "the agreements were asked for once")
  })
})

// #679: while the API refused connections, /me could not be read, every module
// an office account might view was tried blind, and an administrator was told
// "route-studio.weighbridge could not be read from the API / This account's
// role does not allow view on route-studio.weighbridge".
describe("a session whose /me the API does not answer (#679)", () => {
  const unanswered = () => new ApiProblem(unansweredProblem(UNREACHABLE_STATUS))
  const rows = () => json({ items: [osterbro], nextCursor: null })
  const viewRefused = () => problem(403, "This account's role does not allow view on this module")

  /** A session over `answer` whose /me is `loadMe`, retried at once; what it told a person is in `told`. */
  async function session(answer: (call: Call) => Response, loadMe: () => Promise<Me>) {
    const { calls, client } = apiAnswering(answer)
    const told: { what: string; detail: string | undefined }[] = []
    const store = createRecordStore({ ...QUIET, refused: (what, refusal) => told.push({ what, detail: refusal.detail }) })
    store.client.set(client)
    store.startSession(true, loadMe, { retryDelaysMs: [0] })
    while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
    return { store, calls, told }
  }

  test("/me failed on the way is read again, and the modules are read by its grants, none blind", async () => {
    let asked = 0
    const { store, calls, told } = await session(rows, async () => {
      asked += 1
      if (asked === 1) throw unanswered()
      return me([{ moduleKey: CUSTOMERS, actions: ["view"] }])
    })
    assert.equal(asked, 2)
    assert.deepEqual(calls.map(path), ["GET /customers"])
    assert.equal(store.server.getSnapshot().get(CUSTOMERS)?.status, "ready")
    assert.equal(store.server.getSnapshot().get("route-studio.weighbridge")?.status, "not-granted")
    assert.deepEqual(told, [])
  })

  test("a /me that never answers leaves the modules tried blind: one whose view the API refuses the role is not granted, and nobody is told", async () => {
    let asked = 0
    const { store, calls, told } = await session(
      (call) => (new URL(call.url).pathname === "/customers" ? rows() : viewRefused()),
      async () => {
        asked += 1
        throw unanswered()
      },
    )
    assert.equal(asked, 2, "asked again once, then the grants are unknown")
    assert.ok(calls.length > 1, "every module an office account may view is tried")
    const state = store.server.getSnapshot()
    assert.equal(state.get(CUSTOMERS)?.status, "ready")
    assert.equal(state.get("route-studio.weighbridge")?.status, "not-granted")
    assert.equal(state.get("operate.scale-house")?.status, "not-granted")
    assert.deepEqual(told, [])
  })

  test("a module that fails blind for any other reason is told under its name, never its key", async () => {
    const { store, told } = await session(
      (call) => (new URL(call.url).pathname === "/customers" ? new Response("upstream connect error or disconnect/reset before headers", { status: 503 }) : viewRefused()),
      async () => {
        throw unanswered()
      },
    )
    assert.equal(store.server.getSnapshot().get(CUSTOMERS)?.status, "failed")
    assert.deepEqual(told, [{ what: "Customers could not be read from the API", detail: "The API could not be reached" }])
  })

  test("with /me read, a refusal of a module the grants said it views is still a failed read, told", async () => {
    const { store, told } = await session(viewRefused, async () => me([{ moduleKey: CUSTOMERS, actions: ["view"] }]))
    assert.equal(store.server.getSnapshot().get(CUSTOMERS)?.status, "failed")
    assert.deepEqual(told, [{ what: "Customers could not be read from the API", detail: "This account's role does not allow view on this module" }])
  })
})

// #727: a save the server failed — a 503 whose body a proxy wrote, no answer
// at all — was told in nothing a person could read off the dialog. Every
// failed save is told, a refusal in the API's sentence and the server's
// failure as one it could not reach, and the outcome hands the dialog the same.
describe("a save that fails (#727)", () => {
  async function saving(failure: (call: Call) => Response | Promise<Response>) {
    const { calls, client } = apiAnswering((call) => ((call.init.method ?? "GET") === "GET" ? json({ items: [osterbro], nextCursor: null }) : failure(call)))
    const told: { what: string; sentence: string }[] = []
    const store = createRecordStore({ ...QUIET, refused: (what, refusal) => told.push({ what, sentence: failureSentence(refusal) }) })
    store.client.set(client)
    store.startSession(true, async () => me([{ moduleKey: CUSTOMERS, actions: ["view", "edit"] }]))
    while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
    const held = store.server.getSnapshot().get(CUSTOMERS)?.records[0] as BusinessRecord
    const outcome = await store.write("customers", "contacts", { ...held, name: "Østerbro Housing A/S", submittedValues: { ...held.submittedValues, displayName: "Østerbro Housing A/S" } }, { apiConfigured: true, label: "Customers" })
    return { outcome, told, calls }
  }

  test("a 503 whose body is a proxy's plain text is refused and told as the server not reached, never the proxy's words", async () => {
    const { outcome, told, calls } = await saving(() => new Response("upstream connect error or disconnect/reset before headers. reset reason: connection termination", { status: 503 }))
    assert.equal(calls.filter((call) => call.init.method === "PATCH").length, 1)
    assert.equal(outcome?.kind, "refused")
    assert.equal(outcome?.kind === "refused" ? failureSentence(outcome.problem) : undefined, SERVER_UNREACHED)
    assert.deepEqual(told, [{ what: "Østerbro Housing A/S was not saved", sentence: "The server could not be reached; try again" }])
  })

  test("a fetch that fails on the way is told the same", async () => {
    const { outcome, told } = await saving(() => Promise.reject(new TypeError("Failed to fetch")))
    assert.equal(outcome?.kind, "refused")
    assert.deepEqual(told, [{ what: "Østerbro Housing A/S was not saved", sentence: SERVER_UNREACHED }])
  })

  test("a 500 problem the API wrote is the server's failure too", async () => {
    const { told } = await saving(() => problem(500, "Something went wrong"))
    assert.deepEqual(told, [{ what: "Østerbro Housing A/S was not saved", sentence: SERVER_UNREACHED }])
  })

  test("a refusal the API wrote is told in its own sentence", async () => {
    const { outcome, told } = await saving(() => problem(409, "A customer with this registration number already exists"))
    assert.equal(outcome?.kind, "refused")
    assert.deepEqual(told, [{ what: "Østerbro Housing A/S was not saved", sentence: "A customer with this registration number already exists" }])
  })
})
