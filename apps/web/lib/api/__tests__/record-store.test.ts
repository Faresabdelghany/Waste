// The record store's controller (lib/api/records/record-store.ts), driven
// without React: a session reads the modules its role views and marks the
// rest not granted, two saves of one row take turns, and a write the session
// outlives leaves the next session's store alone.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ContainerType } from "@waste/contracts/catalogue"
import type { Container, ContainerServicePlacement } from "@waste/contracts/containers"
import type { Driver } from "@waste/contracts/fleet"
import type { Me } from "@waste/contracts/me"
import type { Depot } from "@waste/contracts/places"
import type { Property } from "@waste/contracts/properties"

import type { BusinessRecord } from "../../data/business-modules"
import { UNREACHABLE_STATUS } from "../client"
import { ApiProblem, failureSentence, SERVER_UNREACHED, unansweredProblem } from "../problem"
import { NOTHING_RESOLVED, recordFrom } from "../records/adapter"
import { ME_PROJECTS } from "../records/me-projects"
import { SERVER_MODULES } from "../records/modules"
import { propertyAdapter } from "../records/properties"
import { createRecordStore, LOAD_READS_IN_FLIGHT, modulesByPrefix, readFirst, type RecordStore, type RecordStoreNotices } from "../records/record-store"
import { IDLE, readsChanged, type ModuleState } from "../records/server-records"
import { bodyOf, clientOver, json, problem, type Call } from "./scripted-fetch"
import { NAME_AWAITED } from "@/lib/records/fields"

const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }
const parkvej: Property = { id: "01a0d2a4-a280-700c-8000-000000000001", ...STAMPS, projectId: "01a0d2a4-a280-7002-8000-000000000001", name: "Parkvej 18", address: "Parkvej 18, 2100 København Ø", addressId: null, addressParts: null, registryId: "CPH-001882", kind: "residential", location: null, notes: null, driverInstructions: null, serviceWindow: null, status: "active" }
const PROPERTIES = "customers.properties"

const me = (grants: Me["role"]["grants"]): Me => ({
  user: { id: "01a0d2a4-a280-7005-8000-000000000001", email: "olivia.larsen@kystbyen.example", fullName: "Olivia Larsen", status: "active", allProjects: false, primaryAdministrator: false, platformOperator: false },
  company: { id: "01a0d2a4-a280-7001-8000-000000000001", name: "Kystbyen Renovation" },
  role: { id: "01a0d2a4-a280-7004-8000-000000000001", key: null, name: "Property desk", scope: "Company", system: false, grants },
  projects: [{ id: "01a0d2a4-a280-7002-8000-000000000001", name: "Copenhagen Central", timezone: "Europe/Copenhagen", weekend: ["saturday", "sunday"], holidayList: null }],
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

/** A controller whose session has read the properties, as a role viewing and editing them alone. */
async function sessionReading(answer: (call: Call) => Response | Promise<Response>): Promise<{ store: RecordStore; calls: Call[] }> {
  const { calls, client } = apiAnswering(answer)
  const store = createRecordStore(QUIET)
  store.client.set(client)
  store.startSession(true, async () => me([{ moduleKey: PROPERTIES, actions: ["view", "edit", "create"] }]))
  while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
  return { store, calls }
}

const path = (call: Call) => `${call.init.method ?? "GET"} ${new URL(call.url).pathname}`

describe("the record store's controller", () => {
  test("a session reads the modules its role views, marks the rest not granted, and files /me's projects where the organisation is not one of them", async () => {
    const { store, calls } = await sessionReading(() => json({ items: [parkvej], nextCursor: null }))
    const state = store.server.getSnapshot()
    assert.deepEqual(calls.map(path), ["GET /properties"])
    assert.equal(state.get(PROPERTIES)?.status, "ready")
    assert.equal(state.get(PROPERTIES)?.records[0].name, "Parkvej 18")
    assert.equal(state.get("configure.organization")?.status, "not-granted")
    assert.equal(state.get(ME_PROJECTS)?.records[0].submittedValues?.timezone, "Europe/Copenhagen")
    assert.equal(store.loading.getSnapshot(), false, "the load is done")
  })

  test("two saves of a new row take their turns: the second is a patch of the row the first made, never a second create", async () => {
    const made: Property = { ...parkvej, id: "01a0d2a4-a280-700c-8000-000000000009", name: "Jagtvej 17", registryId: null }
    const { store, calls } = await sessionReading((call) => {
      if ((call.init.method ?? "GET") === "GET") return json({ items: [], nextCursor: null })
      if (call.init.method === "POST") return json(made, 201, { location: `/properties/${made.id}` })
      return json({ ...made, name: (bodyOf(call) as { name: string }).name })
    })
    const madeRecord = recordFrom(propertyAdapter, made, { resolve: NOTHING_RESOLVED })
    const typed = (name: string): BusinessRecord => ({ ...madeRecord, id: "properties-property-1700000000000", name, submittedValues: { ...madeRecord.submittedValues, displayName: name } })
    const route = { apiConfigured: true, label: "Properties" }
    const first = store.write("customers", "properties", typed("Jagtvej 17"), route)
    const second = store.write("customers", "properties", typed("Jagtvej 17A"), route)
    assert.deepEqual([(await first)?.kind, (await second)?.kind], ["created", "updated"])
    assert.deepEqual(calls.slice(1).map(path), ["POST /properties", `PATCH /properties/${made.id}`])
    assert.deepEqual(store.server.getSnapshot().get(PROPERTIES)?.records.map((row) => [row.id, row.name]), [["properties-property-1700000000000", "Jagtvej 17A"]])
  })

  test("a write the session outlives answers its caller and leaves the next session's store alone", async () => {
    const asked: ((response: Response) => void)[] = []
    const { store } = await sessionReading((call) => ((call.init.method ?? "GET") === "GET" ? json({ items: [parkvej], nextCursor: null }) : new Promise<Response>((resolve) => asked.push(resolve))))
    const held = store.server.getSnapshot().get(PROPERTIES)?.records[0] as BusinessRecord
    const written = store.write("customers", "properties", { ...held, submittedValues: { ...held.submittedValues, displayName: "Parkvej 18A" } }, { apiConfigured: true, label: "Properties" })
    while (asked.length === 0) await new Promise((resolve) => setImmediate(resolve))
    store.startSession(false, async () => me([]))
    asked[0](json({ ...parkvej, name: "Parkvej 18A" }))
    assert.equal((await written)?.kind, "updated", "the API answered, and its caller is told")
    assert.equal(store.server.getSnapshot().size, 0, "the signed-out store holds nothing of it")
  })
})

// #649: the session's reads were sent one after the other, so a page waited
// for every module ahead of its own. They now go out a few at a time and land
// in SERVER_MODULES' order, so a module still maps against those before it.
describe("the session's load (#649)", () => {
  const VIEWED: Me["role"]["grants"][number]["moduleKey"][] = ["service-providers.service-providers", "resources.warehouses", "fleet.vehicles", "fleet.drivers", "customers.properties"]
  const LISTS: Record<string, string> = { "/service-providers": "service-providers.service-providers", "/warehouses": "resources.warehouses", "/vehicles": "fleet.vehicles", "/drivers": "fleet.drivers", "/properties": "customers.properties" }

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
    assert.deepEqual([...modulesOut(held)].sort(), ["fleet.drivers", "fleet.vehicles", "service-providers.service-providers"], "the fourth sent as the second answered")
  })

  test("a module answered before one ahead of it lands after it, in SERVER_MODULES' order", async () => {
    const { store, held, landed, settle, answer } = heldSession()
    await settle()
    await answer("/vehicles")
    await answer("/warehouses")
    assert.deepEqual(landed, [], "nothing lands before the service providers")
    await answer("/service-providers")
    assert.deepEqual(landed, ["service-providers.service-providers", "resources.warehouses", "fleet.vehicles"])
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
  "/service-providers": "service-providers.service-providers",
  "/containers": "resources.containers",
  "/placements": "resources.containers",
  "/planning-areas": "configure.areas",
  "/planning-area-boundaries": "configure.areas",
  "/holiday-lists": "configure.calendars",
  "/depots": "resources.depots",
  "/unloading-stations": "resources.depots",
  "/warehouses": "resources.warehouses",
  "/vehicles": "fleet.vehicles",
  "/drivers": "fleet.drivers",
  "/properties": "customers.properties",
  ...Object.fromEntries(["/waste-fractions", "/container-types", "/service-frequencies", "/vehicle-types", "/contaminant-codes", "/decommission-reasons"].map((path) => [path, "configure.master"])),
}
const company = { id: "01a0d2a4-a280-7001-8000-000000000001", ...STAMPS, name: "Kystbyen Renovation", legalName: "Kystbyen Renovation A/S", registrationNumber: "12345678", country: "DK", timezone: "Europe/Copenhagen", status: "active", postalAddress: null }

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
  const VIEWED: ModuleKeyGranted[] = ["configure.organization", "service-providers.service-providers", "resources.warehouses", "fleet.vehicles", "fleet.drivers", "customers.properties"]
  const heldSession = (loadFirst: readonly string[]) => heldLoad(VIEWED, loadFirst)
  const modulesOut = (held: Map<string, () => void>) => [...new Set([...held.keys()].map((pathname) => LOAD_LISTS[pathname]))]

  test("the page's module goes out with the organisation, ahead of the modules before it, and lands right after it", async () => {
    const { store, order, held, landed, settle, answer, answerAll } = heldSession(["fleet.drivers"])
    await settle()
    assert.deepEqual(modulesOut(held), ["configure.organization", "fleet.drivers", "service-providers.service-providers"], "the organisation, the page's module, then SERVER_MODULES' order")
    await answer("/drivers")
    assert.deepEqual(landed, [], "the page's module maps after the organisation")
    await answer("/company")
    await answer("/projects")
    assert.deepEqual(landed, ["configure.organization", "fleet.drivers"])
    assert.equal(store.server.getSnapshot().get("fleet.drivers")?.reads?.seen.get("fleet.vehicles"), null, "mapped before the vehicles had landed")
    await answerAll()
    assert.deepEqual(landed, ["configure.organization", "fleet.drivers", "service-providers.service-providers", "resources.warehouses", "fleet.vehicles", "customers.properties"])
    // Mapped again from the same lists once the modules it went out ahead of had landed: no second request, and nothing for the watcher to read again.
    const state = store.server.getSnapshot()
    assert.notEqual(state.get("fleet.drivers")?.reads?.seen.get("fleet.vehicles"), null, "mapped again against the vehicles")
    assert.deepEqual(readsChanged(state, "fleet.drivers"), [])
    assert.equal(order.filter((module) => module === "fleet.drivers").length, 1, "the drivers were asked for once")
  })

  test("a module that names rows of one read after it is mapped again as the load ends, never read a second time", { timeout: 10_000 }, async (t) => {
    const { store, order, settle, answerAll } = heldLoad(["configure.organization", "customers.properties", "resources.containers"], [], { "/properties": [parkvej] })
    t.after(store.watch({ onReturn: () => () => {} }))
    await settle()
    await answerAll()
    const state = store.server.getSnapshot()
    assert.ok(state.get("customers.properties")?.reads?.scanned.has("resources.containers"), "a property's mapping reads the containers, which land after it")
    assert.notEqual(state.get("customers.properties")?.reads?.seen.get("resources.containers"), null, "mapped again once they had")
    for (const key of ["customers.properties", "resources.containers"]) assert.deepEqual(readsChanged(state, key), [], `${key}: nothing left for the watcher`)
    assert.equal(order.filter((module) => module === "customers.properties").length, 1, "the properties were asked for once")
  })

  test("a page opened while the load is under way takes the next free slot", async () => {
    const { store, order, settle, answer, answerAll } = heldSession([])
    await settle()
    assert.deepEqual([...new Set(order)], ["configure.organization", "service-providers.service-providers", "resources.warehouses"], "no page named: SERVER_MODULES' order")
    store.loadFirst?.set(["customers.properties"])
    await answer("/service-providers")
    assert.equal(order.at(-1), "customers.properties", "the properties went out next, ahead of the vehicles and the drivers")
    await answerAll()
    assert.deepEqual([...new Set(order)], ["configure.organization", "service-providers.service-providers", "resources.warehouses", "customers.properties", "fleet.vehicles", "fleet.drivers"])
  })

  test("a page drawn from several modules names them in its order: the organisation first, then each of them still waiting, then the rest in SERVER_MODULES' order", async () => {
    // As Map Planning names the modules it draws from; one the role does not view is passed over.
    const { store, order, held, landed, settle, answer, answerAll } = heldSession(["resources.containers", "customers.properties", "fleet.drivers", "resources.warehouses"])
    await settle()
    assert.deepEqual(modulesOut(held), ["configure.organization", "customers.properties", "fleet.drivers"], "the organisation, then the page's first two the role views")
    await answer("/drivers")
    assert.equal(order.at(-1), "resources.warehouses", "the page's third next, ahead of the service providers before it")
    await answer("/company")
    await answer("/projects")
    assert.equal(order.at(-1), "service-providers.service-providers", "the page's modules all out: SERVER_MODULES' order")
    await answer("/properties")
    assert.deepEqual(landed, ["configure.organization", "customers.properties", "fleet.drivers"], "the page's modules land in its order, after the organisation")
    await answerAll()
    assert.deepEqual([...new Set(order)], ["configure.organization", "customers.properties", "fleet.drivers", "resources.warehouses", "service-providers.service-providers", "fleet.vehicles"])
    assert.deepEqual(landed, ["configure.organization", "customers.properties", "fleet.drivers", "resources.warehouses", "service-providers.service-providers", "fleet.vehicles"])
    const state = store.server.getSnapshot()
    for (const key of ["customers.properties", "fleet.drivers", "resources.warehouses"]) assert.deepEqual(readsChanged(state, key), [], `${key}: mapped again once the modules it went out ahead of had landed`)
    for (const key of ["fleet.drivers", "resources.warehouses"]) assert.equal(order.filter((module) => module === key).length, 1, `${key}: asked for once`)
  })

  test("several modules named while the load is under way take the free slots in the page's order", async () => {
    const { store, order, settle, answer, answerAll } = heldSession([])
    await settle()
    store.loadFirst?.set(["fleet.drivers", "customers.properties"])
    await answer("/service-providers")
    assert.equal(order.at(-1), "fleet.drivers", "the page's first")
    await answer("/warehouses")
    assert.equal(order.at(-1), "customers.properties", "then its second, ahead of the vehicles")
    await answerAll()
    assert.deepEqual([...new Set(order)], ["configure.organization", "service-providers.service-providers", "resources.warehouses", "fleet.drivers", "customers.properties", "fleet.vehicles"])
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
  const VIEWED: ModuleKeyGranted[] = ["configure.organization", "service-providers.service-providers", "configure.areas", "configure.calendars", "configure.master", "resources.depots", "resources.warehouses", "fleet.vehicles", "fleet.drivers", "customers.properties"]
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
    await answer("/service-providers")
    assert.ok(modulesOut().includes("resources.depots"), "the depots went out as the next slot freed")
    assert.ok(!order.includes("configure.master"), "ahead of the master data before them")
    await answerAll()
    assert.ok(order.indexOf("resources.depots") < order.indexOf("configure.master"))
    assert.ok(order.indexOf("resources.depots") < order.indexOf("resources.warehouses"))
  })

  test("the page's module is mapped again as soon as the module it named lands, not once every module ahead of it has, and once more at the end", async () => {
    const { store, order, landed, answer, answerAll, homeDepot, driversMapped } = driversPage()
    await driversMapped()
    await answer("/service-providers")
    for (const path of ["/planning-areas", "/planning-area-boundaries", "/holiday-lists", "/depots", "/unloading-stations"]) await answer(path)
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

// #724: a record opened on its own page named the rows it refers to by id past
// 25 s: its module went out ahead of the modules it names (#707) and was mapped
// again only once every module ahead of it had landed. It is mapped again as
// each module it names lands; this holds that for a placed container.
describe("the page's module reads its names as their modules land (#724)", () => {
  const VIEWED: ModuleKeyGranted[] = ["configure.organization", "configure.master", "resources.warehouses", "customers.properties", "resources.containers"]
  const bin240: ContainerType = { id: "01a0d2a4-a280-7008-8000-000000000002", ...STAMPS, name: "Two-wheel bin · 240 L", volumeLitres: 240, serviceSeconds: null }
  const bin: Container = { id: "01a26991-b000-7000-8000-000000000001", ...STAMPS, projectId: parkvej.projectId, label: "BIN-91007", containerTypeId: bin240.id, barcode: null, rfid: null, serialNumber: null, ownership: "company", notes: null, assetState: null }
  const placement: ContainerServicePlacement = { id: "01a26991-b000-7000-8000-000000000002", ...STAMPS, projectId: parkvej.projectId, containerId: bin.id, propertyId: parkvej.id, wasteFractionId: "01a0d2a4-a280-7007-8000-000000000001", serviceFrequencyId: null, validFrom: "2026-01-01", validTo: null }
  const MASTER = Object.keys(LOAD_LISTS).filter((path) => LOAD_LISTS[path] === "configure.master")

  test("a container names its type once the master data lands, and its property once the properties do, with no second read", async () => {
    const { store, order, settle, answer, answerAll } = heldLoad(VIEWED, ["resources.containers"], { "/containers": [bin], "/placements": [placement], "/container-types": [bin240], "/properties": [parkvej] })
    const named = () => {
      const facts = store.server.getSnapshot().get("resources.containers")?.records[0]?.facts
      return [facts?.["Container type"], facts?.["Serves at"]]
    }
    await settle()
    for (const path of ["/containers", "/placements", "/company", "/projects"]) await answer(path)
    for (const path of MASTER) await answer(path)
    assert.equal(store.server.getSnapshot().get("customers.properties")?.status, "loading", "the properties are still out")
    assert.deepEqual(named(), ["Two-wheel bin · 240 L", undefined], "the type's name as soon as the master data is in")
    await answerAll()
    assert.deepEqual(named(), ["Two-wheel bin · 240 L", "Parkvej 18, not located yet"])
    assert.deepEqual(readsChanged(store.server.getSnapshot(), "resources.containers"), [], "nothing left for the watcher to read again")
    assert.equal(order.filter((module) => module === "resources.containers").length, 2, "its two lists were asked for once each")
  })
})

// #679: while the API refused connections, /me could not be read, every module
// an office account might view was tried blind, and an administrator was told
// "route-studio.weighbridge could not be loaded / This account's
// role does not allow view on route-studio.weighbridge".
describe("a session whose /me the API does not answer (#679)", () => {
  const unanswered = () => new ApiProblem(unansweredProblem(UNREACHABLE_STATUS))
  const rows = () => json({ items: [parkvej], nextCursor: null })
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
      return me([{ moduleKey: PROPERTIES, actions: ["view"] }])
    })
    assert.equal(asked, 2)
    assert.deepEqual(calls.map(path), ["GET /properties"])
    assert.equal(store.server.getSnapshot().get(PROPERTIES)?.status, "ready")
    assert.equal(store.server.getSnapshot().get("route-studio.weighbridge")?.status, "not-granted")
    assert.deepEqual(told, [])
  })

  test("a /me that never answers leaves the modules tried blind: one whose view the API refuses the role is not granted, and nobody is told", async () => {
    let asked = 0
    const { store, calls, told } = await session(
      (call) => (new URL(call.url).pathname === "/properties" ? rows() : viewRefused()),
      async () => {
        asked += 1
        throw unanswered()
      },
    )
    assert.equal(asked, 2, "asked again once, then the grants are unknown")
    assert.ok(calls.length > 1, "every module an office account may view is tried")
    const state = store.server.getSnapshot()
    assert.equal(state.get(PROPERTIES)?.status, "ready")
    assert.equal(state.get("route-studio.weighbridge")?.status, "not-granted")
    assert.equal(state.get("operate.scale-house")?.status, "not-granted")
    assert.deepEqual(told, [])
  })

  test("a module that fails blind for any other reason is told under its name, never its key", async () => {
    const { store, told } = await session(
      (call) => (new URL(call.url).pathname === "/properties" ? new Response("upstream connect error or disconnect/reset before headers", { status: 503 }) : viewRefused()),
      async () => {
        throw unanswered()
      },
    )
    assert.equal(store.server.getSnapshot().get(PROPERTIES)?.status, "failed")
    assert.deepEqual(told, [{ what: "Properties could not be loaded", detail: "The API could not be reached" }])
  })

  test("with /me read, a refusal of a module the grants said it views is still a failed read, told", async () => {
    const { store, told } = await session(viewRefused, async () => me([{ moduleKey: PROPERTIES, actions: ["view"] }]))
    assert.equal(store.server.getSnapshot().get(PROPERTIES)?.status, "failed")
    assert.deepEqual(told, [{ what: "Properties could not be loaded", detail: "This account's role does not allow view on this module" }])
  })
})

// #727: a save the server failed — a 503 whose body a proxy wrote, no answer
// at all — was told in nothing a person could read off the dialog. Every
// failed save is told, a refusal in the API's sentence and the server's
// failure as one it could not reach, and the outcome hands the dialog the same.
describe("a save that fails (#727)", () => {
  async function saving(failure: (call: Call) => Response | Promise<Response>) {
    const { calls, client } = apiAnswering((call) => ((call.init.method ?? "GET") === "GET" ? json({ items: [parkvej], nextCursor: null }) : failure(call)))
    const told: { what: string; sentence: string }[] = []
    const store = createRecordStore({ ...QUIET, refused: (what, refusal) => told.push({ what, sentence: failureSentence(refusal) }) })
    store.client.set(client)
    store.startSession(true, async () => me([{ moduleKey: PROPERTIES, actions: ["view", "edit"] }]))
    while (store.loading.getSnapshot()) await new Promise((resolve) => setImmediate(resolve))
    const held = store.server.getSnapshot().get(PROPERTIES)?.records[0] as BusinessRecord
    const outcome = await store.write("customers", "properties", { ...held, name: "Parkvej 18A", submittedValues: { ...held.submittedValues, displayName: "Parkvej 18A" } }, { apiConfigured: true, label: "Properties" })
    return { outcome, told, calls }
  }

  test("a 503 whose body is a proxy's plain text is refused and told as the server not reached, never the proxy's words", async () => {
    const { outcome, told, calls } = await saving(() => new Response("upstream connect error or disconnect/reset before headers. reset reason: connection termination", { status: 503 }))
    assert.equal(calls.filter((call) => call.init.method === "PATCH").length, 1)
    assert.equal(outcome?.kind, "refused")
    assert.equal(outcome?.kind === "refused" ? failureSentence(outcome.problem) : undefined, SERVER_UNREACHED)
    assert.deepEqual(told, [{ what: "Parkvej 18A was not saved", sentence: "The server could not be reached; try again" }])
  })

  test("a fetch that fails on the way is told the same", async () => {
    const { outcome, told } = await saving(() => Promise.reject(new TypeError("Failed to fetch")))
    assert.equal(outcome?.kind, "refused")
    assert.deepEqual(told, [{ what: "Parkvej 18A was not saved", sentence: SERVER_UNREACHED }])
  })

  test("a 500 problem the API wrote is the server's failure too", async () => {
    const { told } = await saving(() => problem(500, "Something went wrong"))
    assert.deepEqual(told, [{ what: "Parkvej 18A was not saved", sentence: SERVER_UNREACHED }])
  })

  test("a refusal the API wrote is told in its own sentence", async () => {
    const { outcome, told } = await saving(() => problem(409, "This project already has a property with this registry identifier"))
    assert.equal(outcome?.kind, "refused")
    assert.deepEqual(told, [{ what: "Parkvej 18A was not saved", sentence: "This project already has a property with this registry identifier" }])
  })
})
