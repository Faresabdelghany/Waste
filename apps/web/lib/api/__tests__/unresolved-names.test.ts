// A reference the store cannot name yet is never shown as its id chip (#720):
// "…" while the module its row is read in has not answered, "—" where the role
// does not read that module or the module holds no such row, and the mapping
// is read again once the awaited module lands, so the "…" turns into the name.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Driver, Vehicle } from "@waste/contracts/fleet"
import type { Project } from "@waste/contracts/organisation"
import type { BillableEvent } from "@waste/contracts/billable-events"
import type { Route } from "@waste/contracts/routes"

import type { BusinessRecord } from "../../data/business-modules"
import { dispatchDayAwaitsNames } from "../../data/routes"
import { NAME_AWAITED, NAME_UNKNOWN } from "@/lib/records/fields"
import { moduleKeyOf } from "@/lib/modules/keys"
import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "../records/adapter"
import { billableEventAdapter } from "../records/billing"
import { driverAdapter, vehicleAdapter } from "../records/fleet"
import { SERVER_MODULES } from "../records/modules"
import { projectAdapter } from "../records/organisation"
import { MODULES_OF_PREFIX } from "../records/reference-kinds"
import { routeAdapter, routesModule } from "../records/routes"
import { IDLE, loaded, loading, mapModule, notGranted, readsChanged, resolverOver, type ServerRecordsState } from "../records/server-records"

const NOW = new Date("2026-09-30T12:00:00Z")
const STAMPS = { createdAt: "2026-09-29T02:00:00.000Z", updatedAt: "2026-09-29T02:00:00.000Z" }
/** Any `<kind>-<uuid>` a person could read: the id chip a reference used to fall back to. */
const ID_CHIP = /[a-z][a-z-]*-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", currency: "DKK", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: "Danish public holidays", publicSlug: null, weightTolerancePercent: 5, paymentTermsDays: 30, paymentReferenceScheme: "none", holdForReview: false, branding: { brandColor: null, logoUrl: null, accessibilityStatementUrl: null } }
const wh24: Vehicle = { id: "01a0d2a4-a280-7013-8000-000000000001", ...STAMPS, projectId: copenhagen.id, registration: "CN 42 018", callsign: "WH-24", kind: "powered-vehicle", vehicleTypeId: "01a0d2a4-a280-7008-8000-000000000001", vehicleTypeName: "Rear loader", ownership: "company", serviceProviderId: null, status: "active", capacityKg: 18_000, requiredLicenceClass: "c", homeDepotId: null, homeDepotName: null, fuel: "hvo", telematicsDeviceId: null, notes: null, compartments: [] }
const mads: Driver = { id: "01a0d2a4-a280-7014-8000-000000000001", ...STAMPS, projectId: copenhagen.id, name: "Mads Jensen", workforceReference: null, employment: "employee", serviceProviderId: null, homeDepotId: null, homeDepotName: null, licenceClass: "ce", licenceNumber: null, licenceExpiry: "2028-12-31", userAccountId: null, status: "active", notes: null, shift: null }

const route: Route = {
  id: "01a0d2a4-a280-7030-8000-000000000001",
  ...STAMPS,
  projectId: copenhagen.id,
  routeSchemeId: "01a0d2a4-a280-7016-8000-000000000001",
  collectionGroupId: "01a0d2a4-a280-7017-8000-000000000001",
  serviceDate: "2026-10-01",
  operatingDate: "2026-10-01",
  number: 1041,
  label: "RC-1041",
  status: "planned",
  note: null,
  cancelReasonCode: null,
  cancelledByGeneration: false,
  generationRunId: null,
  plannedStartTime: "06:30",
  planned: { vehicleId: wh24.id, driverId: mads.id, trailerId: wh24.id, serviceProviderId: "01a0d2a4-a280-7003-8000-000000000001", depotId: "01a0d2a4-a280-7010-8000-000000000001", unloadingStationId: "01a0d2a4-a280-7012-8000-000000000001" },
  heldAt: null,
  actual: { vehicleId: wh24.id, driverId: mads.id, trailerId: null },
  dispatchedAt: null,
  startedAt: null,
  completedAt: null,
  cancelledAt: null,
  progress: { planned: 3, completed: 0, skipped: 0, failed: 0, total: 3, fraction: 0 },
}

const noResolve: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }
const projectRecord = recordFrom(projectAdapter, copenhagen, noResolve)
const vehicleRecord = recordFrom(vehicleAdapter, wh24, noResolve)
const driverRecord = recordFrom(driverAdapter, mads, noResolve)
const held = (records: BusinessRecord[], ids: string[]) => loaded({ records, serverIds: new Map(records.map((record, index) => [record.id, ids[index]])) }, 1)

/** The store at a Dispatcher's first seconds: the projects read, the fleet still loading, the places and the providers not granted. */
const firstSeconds: ServerRecordsState = new Map([
  ["configure.organization", held([projectRecord], [copenhagen.id])],
  ["fleet.vehicles", loading(IDLE)],
  ["fleet.drivers", loading(IDLE)],
  ["resources.depots", notGranted("resources.depots")],
  ["service-providers.service-providers", notGranted("service-providers.service-providers")],
  ["route-studio.schemes", notGranted("route-studio.schemes")],
])

/** Every string a person reads off a record: its name, context, owner, value, description and facts. */
const shownText = (record: BusinessRecord): string[] => [record.name, record.context, record.owner, record.value, record.description, ...Object.values(record.facts)].filter((text): text is string => typeof text === "string")

describe("a reference the store cannot name (#720)", () => {
  test("a route whose fleet is still loading and whose places the role does not read shows no id, only … and —", () => {
    const record = recordFrom(routeAdapter, route, { resolve: resolverOver(firstSeconds), now: NOW })
    for (const text of shownText(record)) assert.doesNotMatch(text, ID_CHIP, `no id chip in "${text}"`)
    assert.equal(record.facts.Vehicle, NAME_AWAITED, "the fleet is loading: … until it lands")
    assert.equal(record.facts.Driver, NAME_AWAITED)
    assert.equal(record.owner, NAME_AWAITED)
    assert.equal(record.facts["Actual assignment"], `${NAME_AWAITED} · ${NAME_AWAITED}`)
    assert.equal(record.facts.Depot, NAME_UNKNOWN, "a Dispatcher reads no depots: —, never the id")
    assert.equal(record.facts.Unloading, NAME_UNKNOWN)
    assert.equal(record.facts["Service provider"], NAME_UNKNOWN)
    // The ids still travel to the wire under the form's keys.
    assert.equal(record.submittedValues?.depotId, `depot-${route.planned.depotId}`)
    assert.equal(record.submittedValues?.vehicleId, `vehicle-${wh24.id}`)
  })

  test("a route with nothing read at all names nothing by its id", () => {
    const record = recordFrom(routeAdapter, route, noResolve)
    for (const text of shownText(record)) assert.doesNotMatch(text, ID_CHIP, `no id chip in "${text}"`)
  })

  test("the routes are read again once the fleet they awaited lands, and then name it", () => {
    const mapped = mapModule(routesModule, [[route]], { state: firstSeconds, now: NOW })
    const routesKey = moduleKeyOf(routesModule.workspaceId, routesModule.moduleId)
    const withRoutes = new Map(firstSeconds).set(routesKey, loaded(mapped, 2))
    assert.deepEqual(readsChanged(withRoutes, routesKey), [], "nothing has moved yet")
    const fleetLanded = new Map(withRoutes).set("fleet.vehicles", held([vehicleRecord], [wh24.id])).set("fleet.drivers", held([driverRecord], [mads.id]))
    assert.deepEqual(readsChanged(fleetLanded, routesKey).sort(), ["fleet.drivers", "fleet.vehicles"])
    const again = mapModule(routesModule, [[route]], { state: fleetLanded, now: NOW }).records[0]
    assert.equal(again.facts.Vehicle, "WH-24")
    assert.equal(again.facts.Driver, "Mads Jensen")
    assert.equal(again.facts.Depot, NAME_UNKNOWN)
  })

  test("a module read that holds no such row says — rather than waiting for ever", () => {
    const empty: ServerRecordsState = new Map([...firstSeconds, ["fleet.vehicles", held([], [])], ["fleet.drivers", held([], [])]])
    const record = recordFrom(routeAdapter, route, { resolve: resolverOver(empty), now: NOW })
    assert.equal(record.facts.Vehicle, NAME_UNKNOWN)
    assert.equal(record.facts.Driver, NAME_UNKNOWN)
  })

  test("a billable event names its product and agreement … while they load, never by id", () => {
    const event: BillableEvent = {
      id: "01a0d2a4-a280-7090-8000-000000000001",
      ...STAMPS,
      projectId: copenhagen.id,
      kind: "pickup",
      status: "ready",
      serviceDate: "2026-10-01",
      agreementId: "01a0d2a4-a280-7020-8000-000000000001",
      subscriptionId: null,
      productId: "01a0d2a4-a280-7021-8000-000000000001",
      quantity: 1,
      weightKg: null,
      unitPriceMinor: 1650,
      netMinor: 1650,
      vatPercent: 25,
      vatMinor: 413,
      currency: "DKK",
      priceListRowId: null,
      blockReason: null,
      links: { routeId: route.id, pickupId: null, ticketId: null, reversesEventId: null, proofId: null, visitId: null, unloadId: null, scaleTicketLineId: null, reminderId: null },
      charge: null,
      sourceEventId: null,
      createdBy: null,
      overrideReason: null,
      note: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
      hold: null,
      invoiceLineId: null,
    }
    const state: ServerRecordsState = new Map([["configure.organization", held([projectRecord], [copenhagen.id])], ["commercial.products", loading(IDLE)], ["customers.agreements", loading(IDLE)], ["route-studio.routes", loading(IDLE)]])
    const record = recordFrom(billableEventAdapter, event, { resolve: resolverOver(state), now: NOW })
    for (const text of shownText(record)) assert.doesNotMatch(text, ID_CHIP, `no id chip in "${text}"`)
    assert.equal(record.facts.Product, NAME_AWAITED)
    assert.equal(record.facts.Agreement, NAME_AWAITED)
  })
})

describe("a route names its depot and its unloading station from its own read (#760)", () => {
  const read = { ...route, depotName: "CAIRO Nasr City Depot", unloadingStationName: "CAIRO 15th of May Transfer Station" }

  test("a Dispatcher, granted no places, reads the names the route's read carries", () => {
    const record = recordFrom(routeAdapter, read, { resolve: resolverOver(firstSeconds), now: NOW })
    assert.equal(record.facts.Depot, "CAIRO Nasr City Depot")
    assert.equal(record.facts.Unloading, "CAIRO 15th of May Transfer Station")
    assert.equal(record.submittedValues?.depotId, `depot-${route.planned.depotId}`, "the id still travels to the wire")
  })

  test("a command's answer, which carries no names, keeps what the row it replaces said of the same place", () => {
    const before = recordFrom(routeAdapter, read, { resolve: resolverOver(firstSeconds), now: NOW })
    const answered = recordFrom(routeAdapter, route, { resolve: resolverOver(firstSeconds), now: NOW, replacing: before })
    assert.equal(answered.facts.Depot, "CAIRO Nasr City Depot")
    assert.equal(answered.facts.Unloading, "CAIRO 15th of May Transfer Station")
    const moved = { ...route, planned: { ...route.planned, depotId: "01a0d2a4-a280-7010-8000-000000000002" } }
    assert.equal(recordFrom(routeAdapter, moved, { resolve: resolverOver(firstSeconds), now: NOW, replacing: before }).facts.Depot, NAME_UNKNOWN, "another depot is not named by the old one's name")
  })

  test("a read that names no depot leaves it unnamed rather than guessing", () => {
    const bare = { ...route, depotName: null, unloadingStationName: null }
    const record = recordFrom(routeAdapter, bare, { resolve: resolverOver(firstSeconds), now: NOW })
    assert.equal(record.facts.Depot, NAME_UNKNOWN)
  })
})

describe("Dispatch day waits on the names it lists (#720)", () => {
  test("opens once no route is listed by a driver or a vehicle still being read", () => {
    assert.equal(dispatchDayAwaitsNames([{ facts: { Driver: NAME_AWAITED, Vehicle: "WH-24" } }]), true)
    assert.equal(dispatchDayAwaitsNames([{ facts: { Driver: "Mads Jensen", Vehicle: NAME_AWAITED } }]), true)
    assert.equal(dispatchDayAwaitsNames([{ facts: { Driver: "Mads Jensen", Vehicle: "WH-24" } }, { facts: { Driver: NAME_UNKNOWN } }]), false, "— is a role that reads no fleet: nothing more will come")
    assert.equal(dispatchDayAwaitsNames([]), false)
  })
})

describe("the modules a reference waits on", () => {
  test("are each adapter's, by its prefix, every switched module's", () => {
    const derived: Record<string, string[]> = {}
    for (const module of SERVER_MODULES) {
      const key = moduleKeyOf(module.workspaceId, module.moduleId)
      for (const adapter of module.resources) {
        const keys = (derived[adapter.prefix] ??= [])
        if (!keys.includes(key)) keys.push(key)
      }
    }
    const table = Object.fromEntries(Object.entries(MODULES_OF_PREFIX).map(([prefix, keys]) => [prefix, [...keys].sort()]))
    assert.deepEqual(table, Object.fromEntries(Object.entries(derived).map(([prefix, keys]) => [prefix, keys.sort()])))
  })
})
