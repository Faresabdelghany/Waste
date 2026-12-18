// Containers on the adapter (#181, slice 5b of #81): the Registry's Container
// with the placement it serves at filed under it, as the records of
// `resources.containers`; the records the workspace writes become the bodies
// the API's contracts accept, held here against the contracts' own zod
// schemas; and the writes go out through the store's seam over a scripted
// `fetch`, the API's refusals coming back as its sentences. A command's
// movement is the ledger's too, so the ledger is read again after it (#198).
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ContainerType, ServiceFrequency, WasteFraction } from "@waste/contracts/catalogue"
import { ContainerCreate, ContainerPatch, ContainerServicePlacementCreate, ContainerServicePlacementPatch, SubscriptionMove, type Container, type ContainerServicePlacement } from "@waste/contracts/containers"
import type { Project } from "@waste/contracts/organisation"
import { Adjust, Decommission, Receive, Return, Transfer, type DecommissionReason, type StockMovement } from "@waste/contracts/stock"
import { WAREHOUSE_WITH_A_STOCK_PLACE } from "@waste/domain/resources/asset-state"
import { PROMISED_RATE_KEY, schemeFrequencyPromiseOfRecord } from "@/lib/prototype/service-frequencies"

import type { BusinessRecord } from "../../data/business-modules"
import { createExternalStore } from "../../external-store"
import { BODY_INVALID, labelled, problemSentence } from "../problem"
import { containerAddress } from "../../data/containers"
import { NOTHING_RESOLVED, recordFrom, type MappingContext, type Resolver } from "../records/adapter"
import { moduleKeyOf } from "@/lib/modules/keys"
import { CONTAINER_COMMANDS, containerAdapter, containerMovements, containersModule, endsBeforePlaced, INVENTORY_MODULE, inventoryModule, ledgerRow, stockMovementAdapter } from "../records/containers"
import { containerTypeAdapter, decommissionReasonAdapter, serviceFrequencyAdapter, wasteFractionAdapter } from "../records/master-data"
import { isServerBacked, SERVER_MODULES } from "../records/modules"
import { projectAdapter } from "../records/organisation"
import { commandRecord, keptRefusal, loaded, loadModule, readModuleInto, rereadsOf, resolverOver, writeRecord, type ServerRecordsState } from "../records/server-records"
import { bodyOf, clientOver, json, problem, scripted } from "./scripted-fetch"
import { NAME_AWAITED } from "@/lib/records/fields"

const problem400 = (path: string, message: string) => ({ type: "about:blank", title: "Bad Request", status: 400, detail: BODY_INVALID, errors: [{ path, message }] })

const NOW = new Date("2026-09-30T12:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }

// The seeded rows as the API answers them (packages/db/src/seed/registry.ts).
const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", currency: "DKK", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: "Danish public holidays", publicSlug: null, weightTolerancePercent: 5, paymentTermsDays: 30, paymentReferenceScheme: "none", holdForReview: false, branding: { brandColor: null, logoUrl: null, accessibilityStatementUrl: null } }
const harbor: Project = { ...copenhagen, id: "01a0d2a4-a280-7002-8000-000000000002", name: "Harbor Commercial" }
const residual: WasteFraction = { id: "01a0d2a4-a280-7007-8000-000000000001", ...STAMPS, key: "residual", name: "Residual", wasteCode: null, treatment: null, densityKgPerCubicMetre: null, hazardous: false }
const organic: WasteFraction = { ...residual, id: "01a0d2a4-a280-7007-8000-000000000002", key: "organic", name: "Organic" }
const wornOut: DecommissionReason = { id: "01a0d2a4-a280-70ae-8000-000000000001", createdAt: residual.createdAt, updatedAt: residual.updatedAt, code: "worn-out", name: "Worn out", status: "active" }
const bin240: ContainerType = { id: "01a0d2a4-a280-7008-8000-000000000002", ...STAMPS, name: "Two-wheel bin · 240 L", volumeLitres: 240, serviceSeconds: null }
const bin660: ContainerType = { ...bin240, id: "01a0d2a4-a280-7008-8000-000000000003", name: "Four-wheel bin · 660 L", volumeLitres: 660 }
const warehouseId = "01a0d2a4-a280-7021-8000-000000000001"
const subscriptionId = "01a0d2a4-a280-7013-8000-000000000001"

const bin91007: Container = {
  id: "01a0d2a4-a280-7014-8000-000000000007",
  ...STAMPS,
  projectId: copenhagen.id,
  label: "BIN-91007",
  containerTypeId: bin240.id,
  barcode: "WH91007",
  rfid: null,
  serialNumber: "OTTO-26-91007",
  ownership: "company",
  notes: null,
  assetState: null,
}
const placed: ContainerServicePlacement = {
  id: "01a0d2a4-a280-7015-8000-000000000007",
  ...STAMPS,
  projectId: copenhagen.id,
  containerId: bin91007.id,
  subscriptionId,
  sharedCollectionPointId: null,
  wasteFractionId: residual.id,
  serviceFrequencyId: null,
  effectiveServiceFrequencyId: null,
  validFrom: "2026-01-01",
  validTo: null,
}
const inStock: Container = {
  ...bin91007,
  id: "01a0d2a4-a280-7014-8000-000000000099",
  label: "BIN-99017",
  containerTypeId: bin660.id,
  barcode: null,
  serialNumber: null,
  ownership: "customer",
  notes: "Dented lid",
  assetState: { status: "in-warehouse", warehouseId, placementId: null, since: "2026-09-29T08:00:00.000Z", movementId: "01a0d2a4-a280-7022-8000-000000000001" },
}
const retiredPlacement: ContainerServicePlacement = { ...placed, id: "01a0d2a4-a280-7015-8000-000000000099", containerId: inStock.id, validFrom: "2026-01-01", validTo: "2026-09-01" }

// What the store has loaded when containers load: the organisation, then master data.
const projectRecords = [copenhagen, harbor].map((project) => recordFrom(projectAdapter, project, { resolve: NOTHING_RESOLVED, now: NOW }))
const masterContext: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }
const masterRecords = [
  recordFrom(wasteFractionAdapter, residual, masterContext),
  recordFrom(wasteFractionAdapter, organic, masterContext),
  recordFrom(containerTypeAdapter, bin240, masterContext),
  recordFrom(containerTypeAdapter, bin660, masterContext),
  // Why a container is scrapped (O30 of #290).
  recordFrom(decommissionReasonAdapter, wornOut, masterContext),
]
const serverIdsOf = (records: readonly BusinessRecord[], ids: readonly string[]) => new Map(records.map((record, index) => [record.id, ids[index]]))
const state: ServerRecordsState = new Map([
  ["configure.organization", loaded({ records: projectRecords, serverIds: serverIdsOf(projectRecords, [copenhagen.id, harbor.id]) }, 1)],
  ["configure.master", loaded({ records: masterRecords, serverIds: serverIdsOf(masterRecords, [residual.id, organic.id, bin240.id, bin660.id, wornOut.id]) }, 1)],
])
const resolve = resolverOver(state)
const context = (resolver: Resolver = resolve): MappingContext => ({ resolve: resolver, now: NOW })

const pageOf = (items: unknown[]) => json({ items, nextCursor: null })
const copenhagenWebId = projectRecords[0].id
const bin240WebId = masterRecords[2].id
const bin660WebId = masterRecords[3].id
const organicWebId = masterRecords[1].id
const wornOutWebId = masterRecords[4].id

/** A record the Add container form makes: the generic create path's id and kind, its values by field id. */
const formRecord = (values: Record<string, string>): BusinessRecord => ({
  id: "resources-container-1759230000000",
  name: values.containerId ?? "",
  context: "",
  status: "Available",
  owner: "",
  value: "",
  updated: "Just now",
  description: "",
  facts: {},
  related: [],
  source: "Waste",
  freshness: "Live",
  projectIds: values.projectId ? [values.projectId] : [],
  recordKind: "Container",
  submittedValues: values,
})

describe("the containers module", () => {
  test("is switched", () => {
    assert.ok(isServerBacked("resources", "containers"))
  })

  test("reads the containers and the placements together and files every placement under its container", async () => {
    const { fetch, calls } = scripted([() => pageOf([bin91007, inStock]), () => pageOf([placed, retiredPlacement])])
    const result = await loadModule(clientOver(fetch), containersModule, { state, now: NOW })
    assert.deepEqual(
      calls.map((call) => call.url),
      ["http://api.test/containers?limit=200", "http://api.test/placements?limit=200"],
    )
    assert.deepEqual(
      result.records.map((record) => record.id),
      [`asset-${bin91007.id}`, `asset-${inStock.id}`],
      "a server container is asset-<uuid>, the API's id the handle the schemes name it by",
    )
    assert.equal(result.serverIds.get(`asset-${bin91007.id}`), bin91007.id)
    assert.equal(result.records[0].submittedValues?.placementId, placed.id)
    assert.equal(result.records[1].submittedValues?.placementId, retiredPlacement.id)
  })
})

describe("a container", () => {
  const withPlacements = (container: Container, placements: ContainerServicePlacement[]) => ({ ...container, placements })
  const record = recordFrom(containerAdapter, withPlacements(bin91007, [placed]), context())
  const stocked = recordFrom(containerAdapter, withPlacements(inStock, [retiredPlacement]), context())

  test("is its label, its type and project by name, and the ledger's reading as its status", () => {
    assert.equal(record.name, "BIN-91007")
    assert.equal(record.context, "Two-wheel bin · 240 L · Copenhagen Central")
    assert.equal(record.status, "No stock record", "a container with no movement has no asset state")
    assert.equal(stocked.status, "In warehouse")
    assert.equal(record.recordKind, "Container")
    assert.deepEqual(record.projectIds, [copenhagenWebId])
    assert.equal(record.source, "Waste API")
    assert.equal(containerAdapter.statuses, undefined, "the asset state moves only by command")
    assert.ok(containerAdapter.owns(record))
  })

  test("shows the identity a person reads off the bin, the placement it serves at and where the ledger has it", () => {
    assert.equal(record.facts["Container ID"], "BIN-91007")
    assert.equal(record.facts.Barcode, "WH91007")
    assert.equal(record.facts.RFID, "Not recorded")
    assert.equal(record.facts["Container type"], "Two-wheel bin · 240 L")
    assert.equal(record.facts.Ownership, "Company owned")
    assert.equal(record.facts.Project, "Copenhagen Central")
    assert.equal(record.facts["Waste fractions"], "Residual")
    assert.equal(record.facts.Placement, "From 2026-01-01, open")
    assert.equal(record.facts.Subscription, NAME_AWAITED, "no id chip while the subscriptions are not read (#720)")
    assert.equal(stocked.facts.Warehouse, NAME_AWAITED, "no id chip while the warehouses are not read (#720)")
    assert.equal(stocked.facts.Placement, "From 2026-01-01 to 2026-08-31", "the last day in, as every period in the web reads")
    assert.equal(stocked.facts.Notes, "Dented lid")
  })

  test("at no place today, the list's address is where the ledger has it, never its type and project", () => {
    assert.equal(record.facts.Address, undefined, "the Address fact is a place's alone")
    assert.equal(containerAddress(record), "No stock record")
    assert.equal(containerAddress(stocked), `In warehouse · ${NAME_AWAITED}`)
    const retired = recordFrom(containerAdapter, withPlacements({ ...inStock, assetState: { ...inStock.assetState!, status: "retired", warehouseId: null } }, []), context())
    assert.equal(containerAddress(retired), "Retired")
    assert.equal(containerAddress({ ...record, facts: { ...record.facts, "Serves at": "Dock 4 · Harbor Offices, not located yet" } }), "Dock 4 · Harbor Offices, not located yet", "a place not located yet is still where it serves")
    assert.equal(containerAddress({ ...record, facts: { Address: "Parkvej 18" } }), "Parkvej 18")
    assert.equal(containerAddress({ ...record, facts: {} }), record.context, "a fixture row without the ledger's facts keeps its own line")
  })

  test("carries its values by the Add container form's field ids, relations by web id", () => {
    assert.deepEqual(record.submittedValues, {
      projectId: copenhagenWebId,
      containerId: "BIN-91007",
      barcode: "WH91007",
      rfid: "",
      serialNumber: "OTTO-26-91007",
      containerType: bin240WebId,
      ownership: "company",
      description: "",
      assetStatus: "",
      warehouseId: "",
      placementId: placed.id,
      subscriptionId: `subscription-${subscriptionId}`,
      sharedPointId: "",
      wasteFraction: masterRecords[0].id,
      serviceFrequencyId: "",
      [PROMISED_RATE_KEY]: "",
      placementFrom: "2026-01-01",
      placementTo: "",
      // Its subscription is not loaded here, so it serves on no day the record can say (container-places.test.ts reads the place).
      serving: JSON.stringify({ asOf: "2026-09-30", periods: [] }),
    })
    assert.equal(stocked.submittedValues?.assetStatus, "in-warehouse")
    assert.equal(stocked.submittedValues?.warehouseId, `warehouse-${warehouseId}`)
  })

  test("the record the Add container form makes becomes the create body the contract accepts", () => {
    const made = formRecord({ projectId: copenhagenWebId, containerId: "BIN-95001", barcode: "WH95001", rfid: "", serialNumber: "", containerType: bin240WebId, ownership: "customer", description: "Delivered with the lid taped", wasteFraction: organicWebId, status: "in_storage" })
    assert.ok(containerAdapter.owns(made), "a row the form minted is owned by its kind")
    const body = containerAdapter.toCreateBody?.(made, context())
    assert.deepEqual(body, { projectId: copenhagen.id, label: "BIN-95001", containerTypeId: bin240.id, barcode: "WH95001", ownership: "customer", notes: "Delivered with the lid taped" })
    assert.ok(ContainerCreate.safeParse(body).success)
  })

  test("a create is refused here, naming the field, without a project, a Container ID or a type the API holds", () => {
    assert.deepEqual(containerAdapter.toCreateBody?.(formRecord({ containerId: "BIN-1", containerType: bin240WebId }), context()), { path: "projectId", message: "Pick a project" })
    assert.deepEqual(containerAdapter.toCreateBody?.(formRecord({ projectId: copenhagenWebId, containerId: "", containerType: bin240WebId }), context()), { path: "containerId", message: "A container needs its Container ID" })
    assert.deepEqual(containerAdapter.toCreateBody?.(formRecord({ projectId: copenhagenWebId, containerId: "BIN-1", containerType: "two-wheel-240" }), context()), { path: "containerType", message: "Pick a container type the API holds" })
    assert.deepEqual(containerAdapter.toCreateBody?.(formRecord({ projectId: copenhagenWebId, containerId: "BIN-1", containerType: bin240WebId, ownership: "leased" }), context()), { path: "ownership", message: "Ownership is company, customer or unrecorded" })
  })

  test("an edit patches what moved of the identity; the project is set once", () => {
    const edited: BusinessRecord = { ...record, submittedValues: { ...record.submittedValues, containerId: "BIN-91007A", rfid: "E2091007", containerType: bin660WebId, barcode: "", description: "Relabelled" } }
    const body = containerAdapter.toPatchBody?.(record, edited, context())
    assert.deepEqual(body, { container: { label: "BIN-91007A", containerTypeId: bin660.id, barcode: null, rfid: "E2091007", notes: "Relabelled" } })
    assert.ok(ContainerPatch.safeParse((body as { container: unknown }).container).success)
    assert.equal(containerAdapter.toPatchBody?.(record, record, context()), null)
    const moved: BusinessRecord = { ...record, projectIds: [projectRecords[1].id], submittedValues: { ...record.submittedValues, projectId: projectRecords[1].id } }
    assert.deepEqual(containerAdapter.toPatchBody?.(record, moved, context()), { path: "projectId", message: "A container stays in its project" })
  })

  test("an edit corrects the placement's fraction, its cadence and an end the ledger has set; it never ends an open one", () => {
    const refractioned: BusinessRecord = { ...record, submittedValues: { ...record.submittedValues, wasteFraction: organicWebId } }
    const body = containerAdapter.toPatchBody?.(record, refractioned, context())
    assert.deepEqual(body, { placement: { id: placed.id, patch: { wasteFractionId: organic.id } } })
    assert.ok(ContainerServicePlacementPatch.safeParse((body as { placement: { patch: unknown } }).placement.patch).success)

    const corrected: BusinessRecord = { ...stocked, submittedValues: { ...stocked.submittedValues, placementTo: "2026-09-14" } }
    assert.deepEqual(containerAdapter.toPatchBody?.(stocked, corrected, context()), { placement: { id: retiredPlacement.id, patch: { validTo: "2026-09-15" } } }, "the form's last day in is the wire's first day out")

    const ended: BusinessRecord = { ...record, submittedValues: { ...record.submittedValues, placementTo: "2026-10-31" } }
    assert.deepEqual(containerAdapter.toPatchBody?.(record, ended, context()), { path: "placementTo", message: "A placement ends when its container is returned or decommissioned" })
  })

  test("a move of the asset state through an edit is refused before the API: it is the ledger's", async () => {
    const { fetch, calls } = scripted([])
    const current = loaded({ records: [record], serverIds: new Map([[record.id, bin91007.id]]) }, 1)
    const outcome = await writeRecord(clientOver(fetch), containersModule, current, { ...record, status: "In service" }, { state, now: NOW })
    assert.equal(outcome.kind, "refused")
    assert.equal(calls.length, 0)
  })
})

describe("writing a container", () => {
  test("a create posts the body and the answer, read back with its placements, replaces the row", async () => {
    const created: Container = { ...bin91007, id: "01a0d2a4-a280-7014-8000-000000000123", label: "BIN-95001", barcode: null, serialNumber: null }
    const { fetch, calls } = scripted([() => json(created, 201, { location: `/containers/${created.id}` })])
    const current = loaded({ records: [], serverIds: new Map() }, 1)
    const made = formRecord({ projectId: copenhagenWebId, containerId: "BIN-95001", containerType: bin240WebId })
    const outcome = await writeRecord(clientOver(fetch), containersModule, current, made, { state, now: NOW })
    assert.equal(calls[0].url, "http://api.test/containers")
    assert.equal(calls[0].init.method, "POST")
    assert.ok(ContainerCreate.safeParse(bodyOf(calls[0])).success)
    assert.equal(outcome.kind, "created")
    if (outcome.kind !== "created") return
    assert.equal(outcome.serverId, created.id)
    assert.equal(outcome.record.status, "No stock record")
    assert.equal(outcome.record.submittedValues?.placementId, "", "a container just registered serves nowhere")
  })

  test("an edit of the identity and the placement is two patches, then the row read back", async () => {
    const record = recordFrom(containerAdapter, { ...bin91007, placements: [placed] }, context())
    const edited: BusinessRecord = { ...record, submittedValues: { ...record.submittedValues, rfid: "E2091007", wasteFraction: organicWebId } }
    const { fetch, calls } = scripted([
      () => json({ ...bin91007, rfid: "E2091007" }),
      () => json({ ...placed, wasteFractionId: organic.id }),
      () => pageOf([{ ...placed, wasteFractionId: organic.id }]),
    ])
    const current = loaded({ records: [record], serverIds: new Map([[record.id, bin91007.id]]) }, 1)
    const outcome = await writeRecord(clientOver(fetch), containersModule, current, edited, { state, now: NOW })
    assert.deepEqual(
      calls.map((call) => `${call.init.method} ${call.url}`),
      [`PATCH http://api.test/containers/${bin91007.id}`, `PATCH http://api.test/placements/${placed.id}`, `GET http://api.test/placements?limit=200&containerId=${bin91007.id}`],
    )
    assert.deepEqual(bodyOf(calls[0]), { rfid: "E2091007" })
    assert.deepEqual(bodyOf(calls[1]), { wasteFractionId: organic.id })
    assert.equal(outcome.kind, "updated")
    if (outcome.kind !== "updated") return
    assert.equal(outcome.record.id, record.id)
    assert.equal(outcome.record.facts.RFID, "E2091007")
    assert.equal(outcome.record.facts["Waste fractions"], "Organic")
  })

  test("an edit whose patch the API took but whose row could not be read back has landed: saved, never a refusal that invites sending it again (#263)", async () => {
    const record = recordFrom(containerAdapter, { ...bin91007, placements: [placed] }, context())
    const edited: BusinessRecord = { ...record, submittedValues: { ...record.submittedValues, rfid: "E2091007" } }
    const { fetch, calls } = scripted([() => json({ ...bin91007, rfid: "E2091007" }), () => problem(503, "The API is unavailable")])
    const current = loaded({ records: [record], serverIds: new Map([[record.id, bin91007.id]]) }, 1)
    const outcome = await writeRecord(clientOver(fetch), containersModule, current, edited, { state, now: NOW })
    assert.deepEqual(calls.map((call) => call.init.method), ["PATCH", "GET"], "the patch landed; the placements' read failed")
    assert.deepEqual(outcome.kind === "landed" ? [outcome.recordId, outcome.serverId, outcome.problem.detail] : outcome.kind, [record.id, bin91007.id, "The API is unavailable"])
  })

  test("the API's refusal comes back as its own sentence", async () => {
    const { fetch } = scripted([() => problem(409, "A container labelled BIN-91007 is already registered")])
    const current = loaded({ records: [], serverIds: new Map() }, 1)
    const made = formRecord({ projectId: copenhagenWebId, containerId: "BIN-91007", containerType: bin240WebId })
    const outcome = await writeRecord(clientOver(fetch), containersModule, current, made, { state, now: NOW })
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.equal(problemSentence(outcome.problem), "A container labelled BIN-91007 is already registered")
  })
})

describe("the container's commands", () => {
  const nordhavn = { id: warehouseId, webId: `warehouse-${warehouseId}` }
  const record = recordFrom(containerAdapter, { ...bin91007, placements: [] }, context())
  const stocked = recordFrom(containerAdapter, { ...inStock, placements: [retiredPlacement] }, context())
  const current = loaded({ records: [record, stocked], serverIds: new Map([[record.id, bin91007.id], [stocked.id, inStock.id]]) }, 1)
  const options = { state, now: NOW }
  const movement = { id: "01a0d2a4-a280-7022-8000-000000000002", recordedAt: "2026-09-30T11:59:00.000Z", projectId: copenhagen.id, containerId: bin91007.id, kind: "receipt", fromKind: "supplier", fromWarehouseId: null, toKind: "warehouse", toWarehouseId: warehouseId, placementId: null, occurredAt: "2026-09-30T11:59:00.000Z", recordedBy: "01a0d2a4-a280-7005-8000-000000000001", reason: null, reference: null, correctsMovementId: null }
  const received: Container = { ...bin91007, assetState: { status: "in-warehouse", warehouseId, placementId: null, since: movement.occurredAt, movementId: movement.id } }

  const bodyFor = (name: string, input: Record<string, unknown>, row: BusinessRecord = record) => containerAdapter.commands?.[name]?.toBody?.(input, row, context())

  test("the container has the ledger's five commands, the one door into service and the move to another subscription (#771)", () => {
    assert.deepEqual(Object.keys(containerAdapter.commands ?? {}).sort(), ["adjust", "decommission", "issue", "moveSubscription", "receive", "return", "transfer"])
  })

  test("a move to another subscription posts the subscription and the day to the container's path, then reads the row back, and names no ledger: nothing moved (#771)", async () => {
    const { fetch, calls } = scripted([() => json({ id: "01a0d2a4-a280-7015-8000-000000000009" }, 201), () => json(bin91007), () => pageOf([])])
    const outcome = await commandRecord(clientOver(fetch), containersModule, current, record, "moveSubscription", { from: "2026-12-14", toSubscriptionId: `subscription-${subscriptionId}` }, options)
    assert.deepEqual(
      calls.map((call) => `${call.init.method} ${call.url}`),
      [`POST http://api.test/containers/${bin91007.id}/subscription-move`, `GET http://api.test/containers/${bin91007.id}`, `GET http://api.test/placements?limit=200&containerId=${bin91007.id}`],
    )
    assert.deepEqual(bodyOf(calls[0]), { subscriptionId, on: "2026-12-14" })
    assert.ok(SubscriptionMove.safeParse(bodyOf(calls[0])).success)
    assert.equal(outcome.kind, "done")
    assert.equal(containerAdapter.commands?.moveSubscription?.touches, undefined)
  })

  test("receive posts the warehouse to the container's command path, then the row is read back with the ledger's reading", async () => {
    const { fetch, calls } = scripted([() => json(movement, 201), () => json(received), () => pageOf([])])
    const outcome = await commandRecord(clientOver(fetch), containersModule, current, record, "receive", { warehouseId: nordhavn.webId, reference: "DN-4471" }, options)
    assert.deepEqual(
      calls.map((call) => `${call.init.method} ${call.url}`),
      [`POST http://api.test/containers/${bin91007.id}/receive`, `GET http://api.test/containers/${bin91007.id}`, `GET http://api.test/placements?limit=200&containerId=${bin91007.id}`],
    )
    assert.deepEqual(bodyOf(calls[0]), { warehouseId, reference: "DN-4471" })
    assert.ok(Receive.safeParse(bodyOf(calls[0])).success)
    assert.equal(outcome.kind, "done")
    if (outcome.kind !== "done") return
    assert.equal(outcome.record.id, record.id)
    assert.equal(outcome.record.status, "In warehouse")
  })

  test("every command but the move to another subscription names the ledger it appends to, and a done command hands it to the store to read again (#198)", async () => {
    const ledger = moduleKeyOf(INVENTORY_MODULE.workspaceId, INVENTORY_MODULE.moduleId)
    for (const [name, command] of Object.entries(containerAdapter.commands ?? {})) if (name !== "moveSubscription") assert.deepEqual(command.touches, [ledger], name)
    const { fetch } = scripted([() => json(movement, 201), () => json(received), () => pageOf([])])
    const outcome = await commandRecord(clientOver(fetch), containersModule, current, record, "receive", { warehouseId: nordhavn.webId }, options)
    assert.equal(outcome.kind, "done")
    if (outcome.kind !== "done") return
    assert.deepEqual(outcome.touches, [ledger])
    const withLedger: ServerRecordsState = new Map([...state, ["resources.containers", current], [ledger, loaded({ records: [], serverIds: new Map() }, 1)]])
    assert.deepEqual(rereadsOf(withLedger, outcome.touches, SERVER_MODULES), [inventoryModule], "the switched ledger, which the store holds ready")
  })

  test("every command's body is the one its contract accepts", () => {
    const cases: Array<[string, Record<string, unknown>, { safeParse: (value: unknown) => { success: boolean } }, unknown]> = [
      ["receive", { warehouseId: nordhavn.webId, occurredAt: "2026-09-30T09:00:00.000Z" }, Receive, { warehouseId, occurredAt: "2026-09-30T09:00:00.000Z" }],
      ["return", { warehouseId: nordhavn.webId, toKind: "maintenance", lastDay: "2026-09-29", reason: "Cracked lid" }, Return, { warehouseId, toKind: "maintenance", validTo: "2026-09-30", reason: "Cracked lid" }],
      ["transfer", { warehouseId: nordhavn.webId, toKind: "warehouse", reference: "TR-12" }, Transfer, { warehouseId, toKind: "warehouse", reference: "TR-12" }],
      // The reason is one of the master data's by server id, the note beside it optional (O30 of #290).
      ["decommission", { decommissionReasonId: wornOutWebId, reason: "Burnt out", lastDay: "2026-09-29" }, Decommission, { decommissionReasonId: wornOut.id, reason: "Burnt out", validTo: "2026-09-30" }],
      ["decommission", { decommissionReasonId: wornOutWebId }, Decommission, { decommissionReasonId: wornOut.id }],
      ["adjust", { toKind: "scrap", reason: "Counted twice at import" }, Adjust, { toKind: "scrap", warehouseId: null, reason: "Counted twice at import" }],
      ["adjust", { toKind: "warehouse", warehouseId: nordhavn.webId, reason: "Imported without its receipt" }, Adjust, { toKind: "warehouse", warehouseId, reason: "Imported without its receipt" }],
      // The movement it corrects by the web id Inventory shows it under, and when it happened on the project's clock (Copenhagen, summer time).
      ["adjust", { toKind: "scrap", reason: "Wrong receipt", correctsMovementId: `movement-${movement.id}`, occurredAt: "2026-09-30T10:00" }, Adjust, { toKind: "scrap", warehouseId: null, reason: "Wrong receipt", correctsMovementId: movement.id, occurredAt: "2026-09-30T08:00:00.000Z" }],
      ["issue", { subscriptionId: `subscription-${subscriptionId}`, wasteFractionId: organicWebId, validFrom: "2026-10-01" }, ContainerServicePlacementCreate, { subscriptionId, wasteFractionId: organic.id, validFrom: "2026-10-01" }],
    ]
    for (const [name, input, schema, expected] of cases) {
      const body = bodyFor(name, input)
      assert.deepEqual(body, expected, name)
      assert.ok(schema.safeParse(body).success, `${name}'s body is refused by its contract`)
    }
  })

  test("a command's body is refused here, naming the field, when it names nothing the API holds or leaves out what it needs", () => {
    assert.deepEqual(bodyFor("receive", {}), { path: "warehouseId", message: "Pick a warehouse the API holds" })
    assert.deepEqual(bodyFor("receive", { warehouseId: "warehouse-west" }), { path: "warehouseId", message: "Pick a warehouse the API holds" }, "a fixture warehouse is no row of the API's")
    assert.deepEqual(bodyFor("receive", { warehouseId: organicWebId }), { path: "warehouseId", message: "Pick a warehouse the API holds" }, "a row the store holds, of another kind")
    assert.deepEqual(bodyFor("issue", { subscriptionId, wasteFractionId: bin240WebId, validFrom: "2026-10-01" }), { path: "wasteFractionId", message: "Pick a waste fraction the API holds" }, "a container type is no fraction")
    assert.deepEqual(bodyFor("return", { warehouseId: nordhavn.webId }), { path: "lastDay", message: "Give the last day it serves" })
    assert.deepEqual(bodyFor("transfer", { warehouseId: nordhavn.webId, toKind: "service" }), { path: "toKind", message: "It arrives in a warehouse or in maintenance at one" })
    assert.deepEqual(bodyFor("decommission", { reason: "Burnt out" }), { path: "decommissionReasonId", message: "Pick a decommission reason the API holds" })
    assert.deepEqual(bodyFor("decommission", { decommissionReasonId: organicWebId }), { path: "decommissionReasonId", message: "Pick a decommission reason the API holds" }, "a fraction is no reason")
    assert.deepEqual(bodyFor("adjust", { toKind: "scrap", warehouseId: nordhavn.webId, reason: "x" }), { path: "warehouseId", message: WAREHOUSE_WITH_A_STOCK_PLACE }, "the contract's own sentence")
    assert.deepEqual(bodyFor("adjust", { toKind: "maintenance", reason: "x" }), { path: "warehouseId", message: WAREHOUSE_WITH_A_STOCK_PLACE })
    assert.deepEqual(bodyFor("issue", { wasteFractionId: organicWebId, validFrom: "2026-10-01" }), { path: "subscriptionId", message: "Give the subscription's id" })
    assert.deepEqual(bodyFor("issue", { subscriptionId, wasteFractionId: "organic", validFrom: "2026-10-01" }), { path: "wasteFractionId", message: "Pick a waste fraction the API holds" })
    assert.deepEqual(bodyFor("issue", { subscriptionId, wasteFractionId: organicWebId, validFrom: "1 Oct" }), { path: "validFrom", message: "Give the first day it serves" })
  })

  test("a return or a decommission whose last day comes before its placement's first is refused at the last day, as the API would by the wire's validTo", () => {
    const servingSince = recordFrom(containerAdapter, { ...bin91007, placements: [{ ...placed, validFrom: "2026-12-14" }] }, context())
    assert.deepEqual(bodyFor("return", { warehouseId: nordhavn.webId, lastDay: "2026-12-13" }, servingSince), { path: "lastDay", message: endsBeforePlaced("2026-12-14") })
    assert.deepEqual(bodyFor("decommission", { decommissionReasonId: wornOutWebId, lastDay: "2026-12-13" }, servingSince), { path: "lastDay", message: endsBeforePlaced("2026-12-14") })
    assert.deepEqual(bodyFor("return", { warehouseId: nordhavn.webId, lastDay: "2026-12-14" }, servingSince), { warehouseId, validTo: "2026-12-15" }, "its first day is a day in service")
  })

  test("a command's refusal names the field its form asked, the wire's validTo by the last day in service", () => {
    assert.equal(problemSentence(labelled(problem400("validTo", "Ends after it began"), CONTAINER_COMMANDS.return.labels)), "Last day in service: Ends after it began")
    assert.equal(problemSentence(labelled(problem400("sharedCollectionPointId", "Not open to the public"), CONTAINER_COMMANDS.issue.labels)), "Shared point: Not open to the public")
    assert.equal(problemSentence(labelled(problem400("warehouseId", "No such warehouse"), CONTAINER_COMMANDS.receive.labels)), "Warehouse: No such warehouse")
  })

  test("the issue opens the placement through the Registry's door, and the row is read back in service", async () => {
    const opened: ContainerServicePlacement = { ...placed, id: "01a0d2a4-a280-7015-8000-000000000200", containerId: inStock.id, wasteFractionId: organic.id, validFrom: "2026-10-01" }
    const inService: Container = { ...inStock, assetState: { status: "in-service", warehouseId: null, placementId: opened.id, since: "2026-09-30T12:00:00.000Z", movementId: "01a0d2a4-a280-7022-8000-000000000003" } }
    const { fetch, calls } = scripted([() => json(opened, 201, { location: `/placements/${opened.id}` }), () => json(inService), () => pageOf([retiredPlacement, opened])])
    const outcome = await commandRecord(clientOver(fetch), containersModule, current, stocked, "issue", { subscriptionId, wasteFractionId: organicWebId, validFrom: "2026-10-01" }, options)
    assert.equal(calls[0].url, `http://api.test/containers/${inStock.id}/placements`)
    assert.equal(calls[0].init.method, "POST")
    assert.equal(outcome.kind, "done")
    if (outcome.kind !== "done") return
    assert.equal(outcome.record.status, "In service")
    assert.equal(outcome.record.submittedValues?.placementId, opened.id, "the placement the ledger has it in service at")
    assert.equal(outcome.record.facts["Waste fractions"], "Organic")
  })

  test("the API's 409 comes back as its own sentence under a heading naming the container", async () => {
    const detail = "BIN-99017 is already in stock at Nordhavn warehouse"
    const { fetch } = scripted([() => problem(409, detail)])
    const outcome = await commandRecord(clientOver(fetch), containersModule, current, stocked, "receive", { warehouseId: nordhavn.webId }, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.equal(problemSentence(outcome.problem), detail)
    assert.equal(outcome.what, "BIN-99017 was not received")
    assert.deepEqual(outcome.touches, ["resources.inventory"], "the API had the command, so the ledger is read again: one read, the price of never missing a movement")
  })

  test("a movement that landed before the row's read back failed has landed: never refused, which would invite a second movement; the ledger and the containers are read again (#198, #263)", async () => {
    const { fetch, calls } = scripted([() => json(movement, 201), () => problem(503, "The API is restarting"), () => pageOf([])])
    const outcome = await commandRecord(clientOver(fetch), containersModule, current, record, "receive", { warehouseId: nordhavn.webId }, options)
    assert.deepEqual(calls.map((call) => call.init.method), ["POST", "GET", "GET"], "the POST, then the read back, which failed")
    assert.equal(outcome.kind, "landed", "the store reads the row again and answers done with it")
    if (outcome.kind !== "landed") return
    assert.deepEqual([...outcome.touches].sort(), ["resources.containers", "resources.inventory"])
  })

  test("a command refused before it is sent touches nothing: nothing reached the API", async () => {
    const { fetch, calls } = scripted([])
    const outcome = await commandRecord(clientOver(fetch), containersModule, current, record, "receive", {}, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.equal(calls.length, 0)
    assert.deepEqual(outcome.touches, [])
  })

  test("a container's own ledger is its movements read, oldest first", async () => {
    const { fetch, calls } = scripted([() => pageOf([movement])])
    const movements = await containerMovements(clientOver(fetch), bin91007.id)
    assert.equal(calls[0].url, `http://api.test/containers/${bin91007.id}/movements?limit=200`)
    assert.deepEqual(movements, [movement])
  })
})

describe("the inventory module", () => {
  const receipt: StockMovement = {
    id: "01a0d2a4-a280-7022-8000-000000000010",
    recordedAt: "2026-09-29T08:01:00.000Z",
    projectId: copenhagen.id,
    containerId: inStock.id,
    kind: "receipt",
    fromKind: "supplier",
    fromWarehouseId: null,
    toKind: "warehouse",
    toWarehouseId: warehouseId,
    placementId: null,
    occurredAt: "2026-09-29T08:00:00.000Z",
    recordedBy: "01a0d2a4-a280-7005-8000-000000000001",
    reason: null,
    decommissionReasonId: null,
    reference: "DN-4471",
    correctsMovementId: null,
  }
  const toMaintenance: StockMovement = { ...receipt, id: "01a0d2a4-a280-7022-8000-000000000011", kind: "transfer", fromKind: "warehouse", fromWarehouseId: warehouseId, toKind: "maintenance", reference: null, reason: "Cracked lid" }
  const containerRecord = recordFrom(containerAdapter, { ...inStock, placements: [] }, context())
  const withContainers: ServerRecordsState = new Map([...state, ["resources.containers", loaded({ records: [containerRecord], serverIds: new Map([[containerRecord.id, inStock.id]]) }, 1)]])

  test("is switched", () => {
    assert.ok(isServerBacked("resources", "inventory"))
  })

  test("lists the ledger across containers, oldest first, each movement a row naming its container by label", async () => {
    const { fetch, calls } = scripted([() => pageOf([receipt, toMaintenance])])
    const result = await loadModule(clientOver(fetch), inventoryModule, { state: withContainers, now: NOW })
    assert.deepEqual(calls.map((call) => call.url), ["http://api.test/stock-movements?limit=200"])
    assert.deepEqual(result.records.map((record) => record.name), ["Receipt · BIN-99017", "Transfer · BIN-99017"])
    const [first, second] = result.records
    assert.equal(first.id, `movement-${receipt.id}`)
    assert.equal(first.status, "Receipt")
    assert.equal(first.context, `Supplier → ${NAME_AWAITED}`, "the warehouse unnamed while it is not read")
    assert.equal(second.context, `${NAME_AWAITED} → Maintenance at ${NAME_AWAITED}`)
    assert.equal(first.facts.Container, "BIN-99017")
    assert.equal(first.facts.Reference, "DN-4471")
    assert.equal(second.facts.Reason, "Cracked lid")
    assert.equal(first.submittedValues?.containerId, containerRecord.id, "the container by its web id")
    assert.deepEqual(first.projectIds, [copenhagenWebId])
    assert.equal(first.recordKind, "Stock movement")
  })

  test("read again after a container's command, it stays ready with its rows while the read is out, then holds the movement the command appended (#198)", async () => {
    const before = await loadModule(clientOver(scripted([() => pageOf([receipt])]).fetch), inventoryModule, { state: withContainers, now: NOW })
    const store = createExternalStore<ServerRecordsState>(new Map([...withContainers, ["resources.inventory", loaded(before, 1)]]))
    let whileOut: string[] | undefined
    const { fetch, calls } = scripted([
      () => {
        const held = store.getSnapshot().get("resources.inventory")
        whileOut = held?.status === "ready" ? held.records.map((candidate) => candidate.name) : []
        return pageOf([receipt, toMaintenance])
      },
    ])
    const problem = await readModuleInto(store, clientOver(fetch), inventoryModule, { alive: () => true, now: () => 9 })
    assert.equal(problem, null)
    assert.deepEqual(calls.map((call) => call.url), ["http://api.test/stock-movements?limit=200"])
    assert.deepEqual(whileOut, ["Receipt · BIN-99017"])
    const ledger = store.getSnapshot().get("resources.inventory")
    assert.deepEqual(ledger?.records.map((candidate) => candidate.name), ["Receipt · BIN-99017", "Transfer · BIN-99017"])
    assert.equal(ledger?.loadedAt, 9)
    assert.equal(store.getSnapshot().get("resources.containers"), withContainers.get("resources.containers"), "the containers are left as they stand")
  })

  test("names its placement by the place its container serves at, else by its container, never by an id", () => {
    const placementId = "01a0d2a4-a280-7044-8000-0000000000aa"
    const issue: StockMovement = { ...receipt, id: "01a0d2a4-a280-7022-8000-000000000012", kind: "issue", fromKind: "warehouse", fromWarehouseId: warehouseId, toKind: "service", toWarehouseId: null, placementId }
    const placementOf = (containers: ServerRecordsState) => recordFrom(stockMovementAdapter, ledgerRow(issue), context(resolverOver(containers))).facts?.Placement
    const servingRecord = { ...containerRecord, facts: { ...containerRecord.facts, Property: "Strandvejen 12" }, submittedValues: { ...containerRecord.submittedValues, placementId } }
    const serving: ServerRecordsState = new Map([...state, ["resources.containers", loaded({ records: [servingRecord], serverIds: new Map([[servingRecord.id, inStock.id]]) }, 1)]])
    assert.equal(placementOf(serving), "Strandvejen 12")
    assert.equal(placementOf(withContainers), `Placement of ${containerRecord.name}`, "a placement its container no longer shows")
    const unread = placementOf(state)
    assert.ok(unread === "…" || unread === "—", `the container not held: ${unread}`)
  })

  test("is append-only: nothing is created or edited here, and a correction is the container's adjustment", async () => {
    const movement = recordFrom(stockMovementAdapter, ledgerRow(receipt), context(resolverOver(withContainers)))
    assert.equal(stockMovementAdapter.toCreateBody, undefined)
    assert.deepEqual(keptRefusal(stockMovementAdapter, movement, { ...movement, name: "Edited" }), { path: "kind", message: "The ledger is append-only: a wrong movement is corrected by adjusting its container" })
    const { fetch, calls } = scripted([])
    const current = loaded({ records: [movement], serverIds: new Map([[movement.id, receipt.id]]) }, 1)
    const outcome = await writeRecord(clientOver(fetch), inventoryModule, current, { ...movement, id: "resources-stock-movement-1", recordKind: "Stock movement" }, { state, now: NOW })
    assert.equal(outcome.kind, "refused")
    assert.equal(calls.length, 0)
  })
})

describe("a placed container's promised service frequency (O22 of #290)", () => {
  const twiceWeekly: ServiceFrequency = { id: "01a0d2a4-a280-7009-8000-000000000099", ...STAMPS, projectId: copenhagen.id, name: "Twice a week", description: null, collectionsPerWeek: 2, weeksBetween: null, daysBetween: 3 }
  const onDemand: ServiceFrequency = { ...twiceWeekly, id: "01a0d2a4-a280-7009-8000-000000000098", name: "On demand", collectionsPerWeek: null, daysBetween: null }
  const frequencies = [twiceWeekly, onDemand].map((frequency) => recordFrom(serviceFrequencyAdapter, frequency, masterContext))
  const withFrequencies: ServerRecordsState = new Map([
    ...state,
    ["configure.master", loaded({ records: [...masterRecords, ...frequencies], serverIds: serverIdsOf([...masterRecords, ...frequencies], [residual.id, organic.id, bin240.id, bin660.id, wornOut.id, twiceWeekly.id, onDemand.id]) }, 1)],
  ])
  const read = (placement: ContainerServicePlacement | undefined) =>
    recordFrom(containerAdapter, { ...bin91007, placements: placement === undefined ? [] : [placement] }, context(resolverOver(withFrequencies)))

  test("is the API's interval as collections per week, which the scheme preview reconciles against rather than the fixture catalog", () => {
    const record = read({ ...placed, effectiveServiceFrequencyId: twiceWeekly.id })
    assert.equal(record.submittedValues?.[PROMISED_RATE_KEY], "2")
    assert.deepEqual(schemeFrequencyPromiseOfRecord(record), { containerName: "BIN-91007", promisedName: "Twice a week", promisedRate: 2 })
  })

  test("is none for an on-demand frequency, a placement without one, and a container serving nowhere", () => {
    for (const record of [read({ ...placed, effectiveServiceFrequencyId: onDemand.id }), read(placed), read(undefined)]) {
      assert.equal(record.submittedValues?.[PROMISED_RATE_KEY], "")
      assert.equal(schemeFrequencyPromiseOfRecord(record), null)
    }
  })
})
