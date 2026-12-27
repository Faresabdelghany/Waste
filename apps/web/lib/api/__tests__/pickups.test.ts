// Pickups on the adapter (#179, slice 6 of #81): a route's stops as the
// records of `route-studio.pickups`, which the Pickups table, the route's
// stops and the map read — the map placing an API route's stops where the
// API's containers stand (#184) — and the dispatcher's two commands on a stop, `remove` and
// `correct-outcome`, whose bodies are held here against the contracts' own
// zod schemas and sent through the store's seam over a scripted `fetch`. A
// pickup is never created or edited here: generation writes it, the driver
// decides it, and the office's commands move it.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ContainerType, WasteFraction } from "@waste/contracts/catalogue"
import type { Container } from "@waste/contracts/containers"
import type { Driver } from "@waste/contracts/fleet"
import type { Project } from "@waste/contracts/organisation"
import { PickupCorrection, PickupRemove, type Pickup, type PickupDetail } from "@waste/contracts/pickups"
import type { ContaminantCode } from "@waste/contracts/pickup-exceptions"
import type { ProofOfService } from "@waste/contracts/proofs"
import type { Route } from "@waste/contracts/routes"
import { CODE_WITH_CONTAMINATION, REASON_WITH_A_MISS } from "@waste/domain/execution/office-stops"
import { routesInWindow } from "@/lib/prototype/map-planning/routes"

import type { BusinessRecord } from "../../data/business-modules"
import { NO_ONE } from "../../data/properties"
import { contaminantCodeOptions } from "../../data/routes"
import { FIXTURE_GAZETTEER } from "@waste/fixtures/gazetteer"
import { problemSentence } from "../problem"
import { NOTHING_RESOLVED, recordFrom, type MappingContext, type Resolver } from "../records/adapter"
import { containerAdapter } from "../records/containers"
import { containerTypeAdapter, contaminantCodeAdapter, wasteFractionAdapter } from "../records/master-data"
import { isServerBacked } from "../records/modules"
import { projectAdapter } from "../records/organisation"
import { CORRECT_PICKUP, pickupAdapter, pickupProofObjects, pickupProofs, pickupsModule, proofLine, proofObjectNoun, REMOVE_PICKUP, stopCalled } from "../records/pickups"
import { PICKUPS_MODULE } from "@/lib/data/routes"
import { shownColumns } from "@/lib/data/workspace-export"
import { ROUTE_STUDIO } from "@/lib/modules/route-studio"
import { SCHEME_STOP_FILTER_READERS, schemeStopContainerType } from "@/lib/prototype/route-schemes/scheme-tabs"
import { driverAdapter } from "../records/fleet"
import { routeAdapter, routesWindowFrom } from "../records/routes"
import { commandRecord, keptRefusal, loaded, loadModule, resolverOver, writeRecord, type ServerRecordsState } from "../records/server-records"
import { bodyOf, clientOver, json, problem, scripted } from "./scripted-fetch"
import { NAME_AWAITED, NAME_UNKNOWN } from "@/lib/records/fields"

const NOW = new Date("2026-09-30T12:00:00Z")
const STAMPS = { createdAt: "2026-09-29T02:00:00.000Z", updatedAt: "2026-09-29T02:00:00.000Z" }

const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", currency: "DKK", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: "Danish public holidays", publicSlug: null, weightTolerancePercent: 5, paymentTermsDays: 30, paymentReferenceScheme: "none", holdForReview: false, branding: { brandColor: null, logoUrl: null, accessibilityStatementUrl: null } }
const residual: WasteFraction = { id: "01a0d2a4-a280-7005-8000-000000000001", ...STAMPS, key: "residual", name: "Residual", wasteCode: null, treatment: null, densityKgPerCubicMetre: null, hazardous: false }
const bin240: ContainerType = { id: "01a0d2a4-a280-7008-8000-000000000002", ...STAMPS, name: "Two-wheel bin · 240 L", volumeLitres: 240, serviceSeconds: null }
const container = (id: string, label: string): Container => ({ id, ...STAMPS, projectId: copenhagen.id, label, containerTypeId: bin240.id, barcode: null, rfid: null, serialNumber: null, ownership: "company", notes: null, assetState: null })
// Three seeded containers (packages/db/src/seed/registry.ts, EXPLICIT_CONTAINERS).
const bin82014 = container("01a0d2a4-a280-7014-8000-000000000001", "BIN-82014")
const bin66420 = container("01a0d2a4-a280-7014-8000-000000000002", "BIN-66420")
const bin44831 = container("01a0d2a4-a280-7014-8000-000000000003", "BIN-44831")

const route: Route = {
  id: "01a0d2a4-a280-7030-8000-000000000001",
  ...STAMPS,
  projectId: copenhagen.id,
  routeSchemeId: "01a0d2a4-a280-7016-8000-000000000001",
  collectionGroupId: "01a0d2a4-a280-7017-8000-000000000001",
  serviceDate: "2026-10-01",
  operatingDate: "2026-10-01",
  number: 1042,
  label: "RC-1042",
  status: "active",
  note: null,
  cancelReasonCode: null,
  cancelledByGeneration: false,
  generationRunId: null,
  plannedStartTime: "06:30",
  planned: { vehicleId: null, driverId: null, trailerId: null, serviceProviderId: null, depotId: null, unloadingStationId: null },
  heldAt: null,
  actual: { vehicleId: null, driverId: null, trailerId: null },
  dispatchedAt: "2026-10-01T04:10:00.000Z",
  startedAt: "2026-10-01T04:31:00.000Z",
  completedAt: null,
  cancelledAt: null,
  progress: { planned: 2, completed: 1, skipped: 0, failed: 0, total: 3, fraction: 1 / 3 },
}
const pickupOf = (id: string, containerId: string, position: number, over: Partial<Pickup> = {}): Pickup => ({
  id,
  ...STAMPS,
  projectId: copenhagen.id,
  routeId: route.id,
  containerId,
  position,
  status: "planned",
  origin: "generation",
  service: "empty",
  reason: null,
  contaminantCodeId: null,
  note: null,
  propertyId: "01a0d2a4-a280-7011-8000-000000000001",
  sharedCollectionPointId: null,
  location: null,
  wasteFractionId: residual.id,
  subscriptionId: null,
  warehouseId: null,
  replacementContainerId: null,
  bulkyBookingId: null,
  movedFromPickupId: null,
  fill: null,
  arrivedAt: null,
  outcomeAt: null,
  ...over,
})
const first = pickupOf("01a0d2a4-a280-7033-8000-000000000001", bin82014.id, 1, { status: "completed", arrivedAt: "2026-10-01T04:12:00.000Z", outcomeAt: "2026-10-01T04:15:00.000Z" })
const second = pickupOf("01a0d2a4-a280-7033-8000-000000000002", bin66420.id, 2)
const third = pickupOf("01a0d2a4-a280-7033-8000-000000000003", bin44831.id, 3)

const noResolve = (resolver: Resolver = NOTHING_RESOLVED): MappingContext => ({ resolve: resolver, now: NOW })
const serverIdsOf = (records: readonly BusinessRecord[], ids: readonly string[]) => new Map(records.map((record, index) => [record.id, ids[index]]))
const projectRecord = recordFrom(projectAdapter, copenhagen, noResolve())
const masterRecords = [recordFrom(wasteFractionAdapter, residual, noResolve()), recordFrom(containerTypeAdapter, bin240, noResolve())]
const before: ServerRecordsState = new Map([
  ["configure.organization", loaded({ records: [projectRecord], serverIds: serverIdsOf([projectRecord], [copenhagen.id]) }, 1)],
  ["configure.master", loaded({ records: masterRecords, serverIds: serverIdsOf(masterRecords, [residual.id, bin240.id]) }, 1)],
])
const containerRecords = [bin82014, bin66420, bin44831].map((row) => recordFrom(containerAdapter, { ...row, placements: [] }, noResolve(resolverOver(before))))
const routeRecord = recordFrom(routeAdapter, route, noResolve(resolverOver(before)))
const state: ServerRecordsState = new Map([
  ...before,
  ["resources.containers", loaded({ records: containerRecords, serverIds: serverIdsOf(containerRecords, [bin82014.id, bin66420.id, bin44831.id]) }, 1)],
  ["route-studio.routes", loaded({ records: [routeRecord], serverIds: serverIdsOf([routeRecord], [route.id]) }, 1)],
])
const context = (resolver: Resolver = resolverOver(state)): MappingContext => ({ resolve: resolver, now: NOW })
/** The containers as the map reads them once today's placement places each: the point it stands at among its values. */
const placedContainers = containerRecords.map((record, index) => ({ ...record, submittedValues: { ...record.submittedValues, latitude: (55.6761 + index * 0.001).toFixed(4), longitude: "12.5683" } }))
const options = { state, now: NOW }
const pageOf = (items: unknown[], nextCursor: string | null = null) => json({ items, nextCursor })

describe("the pickups module", () => {
  test("is switched", () => {
    assert.ok(isServerBacked(PICKUPS_MODULE.workspaceId, PICKUPS_MODULE.moduleId))
  })

  test("reads every pickup of the routes' window, page after page, each pickup-<uuid>", async () => {
    const { fetch, calls } = scripted([() => pageOf([first, second], "next"), () => pageOf([third])])
    const from = routesWindowFrom()
    const result = await loadModule(clientOver(fetch), pickupsModule, options)
    assert.deepEqual(
      calls.map((call) => call.url),
      [`http://api.test/pickups?limit=200&from=${from}`, `http://api.test/pickups?limit=200&from=${from}&cursor=next`],
    )
    assert.deepEqual(
      result.records.map((record) => record.id),
      [first, second, third].map((pickup) => `pickup-${pickup.id}`),
    )
  })
})

describe("a pickup", () => {
  test("names no route or container a role cannot read, never their ids, but its property and fraction (Customer Service)", () => {
    const parkvej: BusinessRecord = { ...projectRecord, id: `property-${second.propertyId}`, name: "Parkvej 18", recordKind: "Property", facts: {} }
    // Customer Service reads the properties and the master data, never the routes or the containers.
    const customerService: ServerRecordsState = new Map([...before, ["customers.properties", loaded({ records: [parkvej], serverIds: new Map([[parkvej.id, second.propertyId as string]]) }, 1)]])
    const record = recordFrom(pickupAdapter, second, context(resolverOver(customerService)))
    assert.equal(record.name, "Stop 2 · Parkvej 18")
    assert.equal(record.context, "Residual")
    assert.equal(record.facts.Route, undefined)
    assert.equal(record.submittedValues?.routeId, `route-${route.id}`, "the stop still names its route to the map and the commands")
    assert.equal(recordFrom(pickupAdapter, second, context(resolverOver(before))).name, "Stop 2 · Residual", "with no place read, the fraction")
  })

  test("is the stop the Pickups table, the route's stops and the map read", () => {
    const record = recordFrom(pickupAdapter, second, context())
    assert.equal(record.id, `pickup-${second.id}`)
    assert.equal(record.name, "Stop 2 · BIN-66420")
    assert.equal(record.context, "RC-1042 · Residual")
    assert.equal(record.status, "Planned")
    assert.equal(record.value, "Emptying")
    assert.equal(record.recordKind, "Pickup")
    assert.equal(record.deepLink, `/route-studio?module=routes&record=${routeRecord.id}`)
    assert.deepEqual(record.projectIds, [projectRecord.id])
    assert.deepEqual(record.facts, {
      Route: "RC-1042",
      Stop: "2",
      Type: "Collection",
      "Container ID": "BIN-66420",
      "Container Type": "Two-wheel bin · 240 L",
      "Waste fraction": "Residual",
      Project: "Copenhagen Central",
    })
    assert.deepEqual(record.submittedValues, {
      routeId: routeRecord.id,
      containerId: containerRecords[1].id,
      propertyId: `property-${second.propertyId}`,
      origin: "generation",
      service: "empty",
      wasteFractionId: masterRecords[0].id,
      position: "2",
      schemeId: routeRecord.submittedValues?.schemeId,
      serviceDate: "2026-10-01",
      operatingDate: "2026-10-01",
      status: "planned",
    })
  })

  test("a stop the office added says so, and an address-only one is named by the place it is collected at, with no container (#111)", () => {
    const parkvej: BusinessRecord = { ...projectRecord, id: `property-${second.propertyId}`, name: "Parkvej 18", recordKind: "Property", facts: { Address: "Parkvej 18, 2100 København Ø" } }
    const withPlaces: ServerRecordsState = new Map([...state, ["customers.properties", loaded({ records: [parkvej], serverIds: new Map([[parkvej.id, second.propertyId as string]]) }, 1)]])
    const addressOnly = recordFrom(pickupAdapter, { ...second, containerId: null, origin: "office", position: 4, note: "Re-collection of T-1001" }, context(resolverOver(withPlaces)))
    assert.equal(addressOnly.name, "Stop 4 · Parkvej 18")
    assert.deepEqual([addressOnly.facts.Address, addressOnly.facts["Added by"], addressOnly.facts["Container ID"]], ["Parkvej 18, 2100 København Ø", "The office", undefined])
    assert.equal(addressOnly.submittedValues?.containerId, undefined)
    assert.deepEqual([addressOnly.submittedValues?.propertyId, addressOnly.submittedValues?.origin], [parkvej.id, "office"])
    assert.equal(addressOnly.description, "Parkvej 18, 2100 København Ø · Added by the office", "where it is, then who added it")
    assert.equal(recordFrom(pickupAdapter, { ...second, containerId: null, origin: "office" }, context()).name, `Stop 2 · ${NAME_AWAITED}`)
    const officeContainer = recordFrom(pickupAdapter, { ...second, origin: "office" }, context())
    assert.deepEqual([officeContainer.name, officeContainer.facts["Added by"], officeContainer.facts.Address], ["Stop 2 · BIN-66420", "The office", undefined])
    assert.equal(recordFrom(pickupAdapter, second, context()).facts["Added by"], undefined, "a generated stop says nothing of the kind")
  })

  test("a delivery says its subscription, a removal its warehouse, a swap its replacement and its warehouse, unnamed until their modules load, never by id chip (O3b of #290)", () => {
    const subscription = "01a0d2a4-a280-7021-8000-000000000001"
    const warehouse = "01a0d2a4-a280-7009-8000-000000000001"
    const office = { ...second, origin: "office" } as const
    const delivery = recordFrom(pickupAdapter, { ...office, service: "deliver", subscriptionId: subscription }, context())
    assert.deepEqual([delivery.facts.Type, delivery.facts.Subscription, delivery.facts["Back to warehouse"], delivery.facts.Replacement], ["Delivery", NAME_AWAITED, undefined, undefined])
    const removal = recordFrom(pickupAdapter, { ...office, service: "remove", warehouseId: warehouse }, context())
    assert.deepEqual([removal.facts.Type, removal.facts.Subscription, removal.facts["Back to warehouse"]], ["Removal", undefined, NAME_AWAITED])
    const swap = recordFrom(pickupAdapter, { ...office, service: "swap", warehouseId: warehouse, replacementContainerId: bin44831.id }, context())
    assert.deepEqual([swap.facts.Type, swap.facts.Replacement, swap.facts["Back to warehouse"]], ["Swap", "BIN-44831", NAME_AWAITED])
    assert.equal(recordFrom(pickupAdapter, { ...office, service: "swap", warehouseId: warehouse, replacementContainerId: subscription }, context()).facts.Replacement, NAME_UNKNOWN, "a replacement the read containers do not hold is unnamed, never its id chip")
  })

  test("a decided stop says when, on the project's clock, and why it was missed", () => {
    const done = recordFrom(pickupAdapter, first, context())
    assert.equal(done.status, "Completed")
    assert.equal(done.value, "Emptying", "the value is the stop's service (#675), its time a fact")
    assert.equal(done.facts["Arrived at"], "06:12")
    assert.equal(done.facts["Completed at"], "06:15", "the map's playback reads the actual time here")
    const removed = recordFrom(pickupAdapter, { ...second, status: "skipped", reason: "removed-by-dispatcher", note: "Blocked by roadworks", outcomeAt: "2026-10-01T04:40:00.000Z" }, context())
    assert.equal(removed.status, "Skipped")
    assert.equal(removed.facts["Skipped at"], "06:40")
    assert.equal(removed.facts.Reason, "Removed by dispatcher")
    assert.equal(removed.facts.Note, "Blocked by roadworks")
    assert.equal(removed.facts["Completed at"], undefined)
    assert.equal(removed.submittedValues?.reason, "removed-by-dispatcher")
  })

  test("the Pickups table and its export head each column by what it holds: the route and the waste fraction, the status, then the service (#675)", () => {
    const { entityLabel, contextColumns, valueLabel } = ROUTE_STUDIO.modules.pickups
    const shown = { showContext: true, showDescription: false, showUpdated: false, showArea: false, showServiceDays: false, showContainerType: false, showWasteFraction: false, showAddress: false, showFillLevel: false, showNextCollection: false, showProject: false, hiddenColumns: [] }
    const columns = shownColumns({ view: "records", rich: false, entityLabel, contextColumns, valueLabel, options: shown, staticColumns: [], factColumns: [] })
    assert.deepEqual(columns.map((column) => column.header), ["Pickup", "Route", "Waste fraction", "Status", "Service"])
    const rows = [first, { ...second, origin: "office", service: "swap" } as const, { ...third, status: "skipped", reason: "removed-by-dispatcher", outcomeAt: "2026-10-01T04:40:00.000Z" } as const]
    assert.deepEqual(
      rows.map((pickup) => columns.map((column) => column.cell(recordFrom(pickupAdapter, pickup, context())))),
      [
        ["Stop 1 · BIN-82014", "RC-1042", "Residual", "Completed", "Emptying"],
        ["Stop 2 · BIN-66420", "RC-1042", "Residual", "Planned", "Swap"],
        ["Stop 3 · BIN-44831", "RC-1042", "Residual", "Skipped", "Emptying"],
      ],
    )
  })

  test("says its container's type and its route's planned driver, which the scheme's Stops tab reads (#676)", () => {
    const mads: Driver = { id: "01a0d2a4-a280-7015-8000-000000000001", ...STAMPS, projectId: copenhagen.id, name: "Mads Jensen", workforceReference: null, employment: "employee", serviceProviderId: null, homeDepotId: null, homeDepotName: null, licenceClass: "ce", licenceNumber: null, licenceExpiry: "2028-12-31", userAccountId: null, status: "active", notes: null, shift: null }
    const madsRecord = recordFrom(driverAdapter, mads, noResolve(resolverOver(before)))
    const withDrivers: ServerRecordsState = new Map([...before, ["fleet.drivers", loaded({ records: [madsRecord], serverIds: serverIdsOf([madsRecord], [mads.id]) }, 1)]])
    const driven = recordFrom(routeAdapter, { ...route, planned: { ...route.planned, driverId: mads.id } }, noResolve(resolverOver(withDrivers)))
    const assigned: ServerRecordsState = new Map([...state, ["route-studio.routes", loaded({ records: [driven], serverIds: serverIdsOf([driven], [route.id]) }, 1)]])
    const stop = recordFrom(pickupAdapter, second, context(resolverOver(assigned)))
    assert.deepEqual([stop.facts["Container Type"], stop.facts.Driver], ["Two-wheel bin · 240 L", "Mads Jensen"])
    assert.deepEqual([schemeStopContainerType(stop), SCHEME_STOP_FILTER_READERS.containerTypes?.(stop), SCHEME_STOP_FILTER_READERS.drivers?.(stop)], ["Two-wheel bin · 240 L", ["Two-wheel bin · 240 L"], ["Mads Jensen"]])
    assert.equal(recordFrom(pickupAdapter, second, context()).facts.Driver, undefined, "a route with no planned driver gives its stops none")
    const unread = recordFrom(pickupAdapter, second, context(NOTHING_RESOLVED))
    assert.deepEqual([unread.facts["Container Type"], unread.facts.Driver], [undefined, undefined], "nothing to say before the containers and the routes are read")
  })

  test("keeps its route and container by id until their modules load, and names neither by it (#720), and shows no route it cannot name", () => {
    const record = recordFrom(pickupAdapter, second, context(NOTHING_RESOLVED))
    assert.equal(record.name, `Stop 2 · ${NAME_UNKNOWN}`)
    assert.equal(record.facts.Route, undefined)
    assert.equal(record.submittedValues?.routeId, `route-${route.id}`)
    assert.equal(record.submittedValues?.containerId, `asset-${bin66420.id}`)
    assert.equal(record.facts["Container ID"], undefined, "no label to link a container by")
  })

  test("the map draws an API route through the API's containers where they stand, each stop under its container's label (#184)", () => {
    const pickups = [first, second, third].map((pickup) => recordFrom(pickupAdapter, pickup, context()))
    const [drawn] = routesInWindow([routeRecord], pickups, placedContainers, null, FIXTURE_GAZETTEER)
    assert.ok(drawn, "the route is drawable")
    assert.equal(drawn.id, routeRecord.id)
    assert.equal(drawn.bucket, "in-progress")
    assert.equal(drawn.stops.length, 3)
    assert.deepEqual(
      drawn.stops.map((stop) => stop.label),
      ["BIN-82014", "BIN-66420", "BIN-44831"],
    )
    assert.equal(drawn.stops[0].actual, "06:15")
    assert.equal(drawn.date, "2026-10-01")
  })

  test("a listed stop is named by its sequence, the order its route's Plan visits it in (#219), beside the baseline position; the map draws the route in that order", () => {
    // The Plan visits the third bin first: `GET /pickups` carries each stop's sequence beside its position.
    const listed = [{ ...first, sequence: 2 }, { ...second, sequence: 3 }, { ...third, sequence: 1 }]
    const records = listed.map((pickup) => recordFrom(pickupAdapter, pickup, context()))
    assert.deepEqual(
      records.map((record) => record.name),
      ["Stop 2 · BIN-82014", "Stop 3 · BIN-66420", "Stop 1 · BIN-44831"],
    )
    assert.deepEqual(
      records.map((record) => [record.facts.Stop, record.submittedValues?.position, record.submittedValues?.sequence]),
      [
        ["2", "1", "2"],
        ["3", "2", "3"],
        ["1", "3", "1"],
      ],
    )
    const [drawn] = routesInWindow([routeRecord], records, placedContainers, null, FIXTURE_GAZETTEER)
    assert.deepEqual(
      drawn.stops.map((stop) => [stop.index, stop.label]),
      [
        [1, "BIN-44831"],
        [2, "BIN-82014"],
        [3, "BIN-66420"],
      ],
    )
  })

  test("is never created or edited here", async () => {
    assert.equal(pickupAdapter.toCreateBody, undefined)
    assert.equal(pickupAdapter.statuses, undefined)
    const record = recordFrom(pickupAdapter, second, context())
    assert.deepEqual(keptRefusal(pickupAdapter, record, { ...record, name: "Stop 9" }), { path: "", message: "A pickup is changed by its commands: remove it from a route that has not started, or correct its outcome" })
    const { fetch, calls } = scripted([])
    const current = loaded({ records: [record], serverIds: new Map([[record.id, second.id]]) }, 1)
    assert.equal((await writeRecord(clientOver(fetch), pickupsModule, current, { ...record, status: "Completed" }, options)).kind, "refused")
    assert.equal(calls.length, 0)
  })
})

describe("the pickup's commands", () => {
  const record = recordFrom(pickupAdapter, second, context())
  const current = loaded({ records: [record], serverIds: new Map([[record.id, second.id]]) }, 1)
  const remove = pickupAdapter.commands?.[REMOVE_PICKUP]
  const correct = pickupAdapter.commands?.[CORRECT_PICKUP]
  const detail = (pickup: Pickup, proofs: ProofOfService[] = []): PickupDetail => ({ ...pickup, proofs })

  test("each names the route's modules too (`touches`): a stop removed or corrected moves its route's progress, on the Routes table and the Live board, and where a bulky booking stands (O11 of #290)", () => {
    for (const [name, command] of Object.entries(pickupAdapter.commands ?? {})) assert.deepEqual(command.touches, ["route-studio.routes", "operate.bulky-bookings"], name)
  })

  test("remove carries its reason; without one it is refused here", async () => {
    const body = remove?.toBody?.({ reason: "Blocked by roadworks" }, record, context())
    assert.deepEqual(body, { reason: "Blocked by roadworks" })
    assert.ok(PickupRemove.safeParse(body).success)
    assert.deepEqual(remove?.toBody?.({ reason: "" }, record, context()), { path: "reason", message: "Say why the stop is removed" })
    const { fetch, calls } = scripted([() => json(detail({ ...second, status: "skipped", reason: "removed-by-dispatcher", note: "Blocked by roadworks", outcomeAt: "2026-10-01T04:40:00.000Z" }))])
    const outcome = await commandRecord(clientOver(fetch), pickupsModule, current, record, REMOVE_PICKUP, { reason: "Blocked by roadworks" }, options)
    assert.equal(calls[0].url, `http://api.test/pickups/${second.id}/remove`)
    assert.equal(calls[0].init.method, "POST")
    assert.equal(outcome.kind, "done")
    if (outcome.kind !== "done") return
    assert.equal(outcome.record.status, "Skipped")
    assert.equal(outcome.record.id, record.id)
  })

  test("the API's 409 on an active route's stop comes back as its sentence", async () => {
    const sentence = "Route RC-1042 is active; a stop is skipped by the driver"
    const { fetch } = scripted([() => problem(409, sentence)])
    const outcome = await commandRecord(clientOver(fetch), pickupsModule, current, record, REMOVE_PICKUP, { reason: "Blocked" }, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.equal(outcome.what, "Stop 2 · BIN-66420 was not removed")
    assert.equal(problemSentence(outcome.problem), sentence)
  })

  test("a correction says the outcome and why; a reason goes with a miss and none with a completion", () => {
    const completed = correct?.toBody?.({ outcome: "completed", reason: "", note: "Collected, the driver's tap was lost" }, record, context())
    assert.deepEqual(completed, { outcome: "completed", note: "Collected, the driver's tap was lost" })
    assert.ok(PickupCorrection.safeParse(completed).success)
    const skipped = correct?.toBody?.({ outcome: "skipped", reason: "not-presented", note: "Bin was not out" }, record, context())
    assert.deepEqual(skipped, { outcome: "skipped", reason: "not-presented", note: "Bin was not out" })
    assert.ok(PickupCorrection.safeParse(skipped).success)
    assert.deepEqual(correct?.toBody?.({ outcome: "failed", reason: "", note: "x" }, record, context()), { path: "reason", message: REASON_WITH_A_MISS })
    assert.deepEqual(correct?.toBody?.({ outcome: "completed", reason: "capacity", note: "x" }, record, context()), { path: "reason", message: REASON_WITH_A_MISS })
    assert.deepEqual(correct?.toBody?.({ outcome: "planned", note: "x" }, record, context()), { path: "outcome", message: "Pick the outcome: completed, skipped or failed" })
    assert.deepEqual(correct?.toBody?.({ outcome: "skipped", reason: "lost", note: "x" }, record, context()), { path: "reason", message: "Pick a reason the API knows" })
    assert.deepEqual(correct?.toBody?.({ outcome: "completed", note: " " }, record, context()), { path: "note", message: "Say why the outcome is corrected" })
  })

  test("a correction posts to correct-outcome and the stop's answer replaces the row", async () => {
    const { fetch, calls } = scripted([() => json(detail({ ...second, status: "completed", outcomeAt: "2026-10-01T09:00:00.000Z" }))])
    const outcome = await commandRecord(clientOver(fetch), pickupsModule, current, record, CORRECT_PICKUP, { outcome: "completed", note: "Collected" }, options)
    assert.equal(calls[0].url, `http://api.test/pickups/${second.id}/correct-outcome`)
    assert.deepEqual(bodyOf(calls[0]), { outcome: "completed", note: "Collected" })
    assert.equal(outcome.kind, "done")
    if (outcome.kind !== "done") return
    assert.equal(outcome.record.status, "Completed")
    assert.equal(outcome.record.facts["Completed at"], "11:00")
  })

  test("the stop's proofs are its own read, in recording order", async () => {
    const proof: ProofOfService = { id: "01a0d2a4-a280-7034-8000-000000000001", recordedAt: "2026-10-01T04:15:00.000Z", projectId: copenhagen.id, routeId: route.id, pickupId: first.id, sessionId: "01a0d2a4-a280-7035-8000-000000000001", kind: "completion", source: "driver-app", occurredAt: "2026-10-01T04:15:00.000Z", recordedBy: "01a0d2a4-a280-7009-8000-000000000003", deviceId: "phone-1", location: null, locationAccuracyM: null, reason: null, note: null, weightKg: null, volumeLitres: null, objectKey: null, outcome: null, contaminantCodeId: null }
    const { fetch, calls } = scripted([() => json(detail(first, [proof]))])
    assert.deepEqual(await pickupProofs(clientOver(fetch), first.id), [proof])
    assert.equal(calls[0].url, `http://api.test/pickups/${first.id}`)
  })

  test("its photos and signatures are a read of their own, a signed URL per proof naming an object, null where Storage holds none (O1 of #290)", async () => {
    const COMPANY_ID = "01a0d2a4-a280-7001-8000-000000000001"
    const items = [
      { proofId: "01a0d2a4-a280-7034-8000-000000000002", objectKey: `${COMPANY_ID}/${route.id}/01a0d2a4-a280-7034-8000-000000000002.jpg`, url: "http://storage.test/object/sign/proofs/a.jpg?token=t", expiresAt: "2026-10-01T04:25:00.000Z" },
      { proofId: "01a0d2a4-a280-7034-8000-000000000003", objectKey: `${COMPANY_ID}/${route.id}/01a0d2a4-a280-7034-8000-000000000003.png`, url: null, expiresAt: "2026-10-01T04:25:00.000Z" },
    ]
    const { fetch, calls } = scripted([() => json({ items })])
    assert.deepEqual(await pickupProofObjects(clientOver(fetch), first.id), items)
    assert.equal(calls[0].url, `http://api.test/pickups/${first.id}/proof-objects`)
    assert.deepEqual(["photo", "signature", "completion"].map((kind) => proofObjectNoun({ kind: kind as ProofOfService["kind"] })), ["photo", "signature", "file"])
  })

  test("a proof reads as one line on the project's clock: its kind and source, an outcome, a weight and a note where it has them (O2 of #290)", () => {
    const proof: ProofOfService = { id: "01a0d2a4-a280-7034-8000-000000000001", recordedAt: "2026-10-01T04:15:00.000Z", projectId: copenhagen.id, routeId: route.id, pickupId: first.id, sessionId: "01a0d2a4-a280-7035-8000-000000000001", kind: "arrival", source: "driver-app", occurredAt: "2026-10-01T04:15:00.000Z", recordedBy: "01a0d2a4-a280-7009-8000-000000000003", deviceId: "phone-1", location: null, locationAccuracyM: null, reason: null, note: null, weightKg: null, volumeLitres: null, objectKey: null, outcome: null, contaminantCodeId: null }
    assert.equal(proofLine(proof, "Europe/Copenhagen"), "2026-10-01 06:15 · Arrival · Driver app")
    assert.equal(proofLine({ ...proof, kind: "weight", weightKg: 212 }, "Europe/Copenhagen"), "2026-10-01 06:15 · Weight · Driver app · 212 kg")
    assert.equal(proofLine({ ...proof, kind: "note", note: "Lid cracked" }, "Europe/Copenhagen"), "2026-10-01 06:15 · Note · Driver app · Lid cracked")
    assert.equal(proofLine({ ...proof, kind: "correction", source: "dispatch", outcome: "completed", note: "Driver called in" }, "Europe/Copenhagen"), "2026-10-01 06:15 · Correction · Dispatch · Completed · Driver called in")
  })
})

describe("a stop's contaminant code (M5 of #293)", () => {
  const plastic: ContaminantCode = { id: "01a0d2a4-a280-702a-8000-000000000001", ...STAMPS, code: "plastic-in-residual", name: "Plastic in residual", status: "active", wasteFractionIds: [residual.id] }
  const codeRecord = recordFrom(contaminantCodeAdapter, plastic, context())
  const withCode: ServerRecordsState = new Map([
    ...state,
    ["configure.master", loaded({ records: [...masterRecords, codeRecord], serverIds: serverIdsOf([...masterRecords, codeRecord], [residual.id, bin240.id, plastic.id]) }, 1)],
  ])
  const over = () => context(resolverOver(withCode))
  const correct = pickupAdapter.commands?.[CORRECT_PICKUP]

  test("a stop tagged with a code names it by the master data's row, its web id beside its name", () => {
    const tagged = recordFrom(pickupAdapter, { ...second, status: "failed", reason: "contamination", contaminantCodeId: plastic.id, outcomeAt: "2026-10-01T05:00:00.000Z" }, over())
    assert.deepEqual([tagged.facts["Contaminant code"], tagged.submittedValues?.contaminantCodeId], ["Plastic in residual", codeRecord.id])
    assert.equal(recordFrom(pickupAdapter, second, over()).facts["Contaminant code"], undefined, "an untagged stop says nothing")
  })

  test("a correction names the code by its server id with contamination or a completion, None untags, and absent keeps the stop's", () => {
    const record = recordFrom(pickupAdapter, second, over())
    const tagged = correct?.toBody?.({ outcome: "failed", reason: "contamination", note: "Plastic bags", contaminantCodeId: codeRecord.id }, record, over())
    assert.deepEqual(tagged, { outcome: "failed", reason: "contamination", note: "Plastic bags", contaminantCodeId: plastic.id })
    assert.ok(PickupCorrection.safeParse(tagged).success)
    assert.deepEqual(correct?.toBody?.({ outcome: "completed", note: "Emptied, plastic in it", contaminantCodeId: NO_ONE }, record, over()), { outcome: "completed", note: "Emptied, plastic in it", contaminantCodeId: null })
    assert.deepEqual(correct?.toBody?.({ outcome: "completed", note: "x" }, record, over()), { outcome: "completed", note: "x" }, "absent keeps the stop's")
    assert.deepEqual(correct?.toBody?.({ outcome: "failed", reason: "inaccessible", note: "x", contaminantCodeId: codeRecord.id }, record, over()), { path: "contaminantCodeId", message: CODE_WITH_CONTAMINATION })
    assert.deepEqual(correct?.toBody?.({ outcome: "failed", reason: "contamination", note: "x", contaminantCodeId: "contaminant-code-unknown" }, record, over()), { path: "contaminantCodeId", message: "Pick a contaminant code" })
  })

  test("the picker offers the active codes for the stop's fraction after None, and the stop's own code whatever it is now", () => {
    const glassOnly = { ...codeRecord, id: "contaminant-code-glass", name: "Food in glass", submittedValues: { ...codeRecord.submittedValues, wasteFractionIds: "fraction-glass" } }
    const everyFraction = { ...codeRecord, id: "contaminant-code-any", name: "Hazardous", submittedValues: { ...codeRecord.submittedValues, wasteFractionIds: "" } }
    const retired = { ...codeRecord, id: "contaminant-code-old", name: "Textiles", submittedValues: { ...codeRecord.submittedValues, status: "inactive", wasteFractionIds: "" } }
    const stop = recordFrom(pickupAdapter, second, over())
    const offered = (on: BusinessRecord) => contaminantCodeOptions([codeRecord, glassOnly, everyFraction, retired], on).map((option) => option.label)
    assert.deepEqual(offered(stop), ["None", "Plastic in residual", "Hazardous"])
    assert.deepEqual(offered({ ...stop, submittedValues: { ...stop.submittedValues, contaminantCodeId: retired.id } }), ["None", "Plastic in residual", "Hazardous", "Textiles · Retired"], "a stop keeps its own code")
  })
})

describe("a stop the store cannot name (#700)", () => {
  // A Service Provider's account reads no containers, master data, places or projects: the wire's names are all it has.
  const names = { containerLabel: "BIN-66420", wasteFractionName: "Residual", address: "Jagtvej 101, 2200 København N" }

  test("is named by the wire's label, fraction and address, never by an id chip", () => {
    const record = recordFrom(pickupAdapter, { ...second, ...names }, noResolve())
    assert.equal(record.name, "Stop 2 · BIN-66420")
    assert.equal(record.facts["Waste fraction"], "Residual")
    assert.equal(record.facts["Container ID"], "BIN-66420")
    assert.equal(record.facts.Address, "Jagtvej 101, 2200 København N", "where the container stop is, since its container's record is not there to say")
    assert.equal(record.facts.Project, undefined, "a project the store does not hold goes unnamed")
    assert.equal(record.context, "Residual", "a route the store does not hold is left out, never its id")
    assert.doesNotMatch(JSON.stringify([record.name, record.context, record.facts]), /asset-|fraction-|project-|property-|route-/)
  })

  test("an address-only stop is named by its place's address", () => {
    const record = recordFrom(pickupAdapter, { ...second, ...names, containerId: null, containerLabel: null, origin: "office" }, noResolve())
    assert.equal(record.name, "Stop 2 · Jagtvej 101, 2200 København N")
  })

  test("the store's records still name it first, and a command's answer, which carries no names, says — rather than an id chip", () => {
    assert.equal(recordFrom(pickupAdapter, { ...second, ...names, containerLabel: "STALE" }, context()).name, "Stop 2 · BIN-66420")
    assert.equal(recordFrom(pickupAdapter, second, noResolve()).name, `Stop 2 · ${NAME_UNKNOWN}`)
  })

  test("a route's page calls a stop by the store's row, else by the route's read, else —", () => {
    const held = (serverId: string) => (serverId === bin66420.id ? "BIN-66420 (held)" : undefined)
    assert.equal(stopCalled({ ...second, ...names }, held), "BIN-66420 (held)")
    assert.equal(stopCalled({ ...second, ...names }, () => undefined), "BIN-66420")
    assert.equal(stopCalled({ ...second, ...names, containerId: null, containerLabel: null }, () => undefined), "Jagtvej 101, 2200 København N")
    assert.equal(stopCalled(second, () => undefined), NAME_UNKNOWN)
    assert.equal(stopCalled({ ...second, containerId: null, propertyId: null, sharedCollectionPointId: null }, () => undefined), "A stop with no place")
  })
})
