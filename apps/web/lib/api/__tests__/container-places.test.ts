// Where a server container stands (#184, slice 9b of #81): a container's
// placement names its property, and the property its point. A container whose placement is
// in force on its project's day carries that place — its point as typed
// coordinates, its name and address as facts — and every planning area whose
// boundary in force contains the point, so the map places it and the
// collection groups' rule preview scopes it as the fixtures' containers are.
// A container serving nowhere today, or at a place not yet located, has no
// place on the map; one serving nowhere today is out of service to the
// preview (#207).
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ContainerType, WasteFraction } from "@waste/contracts/catalogue"
import type { Container, ContainerServicePlacement } from "@waste/contracts/containers"
import type { Project } from "@waste/contracts/organisation"
import type { PlanningArea, PlanningAreaBoundary } from "@waste/contracts/planning-areas"
import type { Property } from "@waste/contracts/properties"
import { FIXTURE_GAZETTEER } from "@waste/fixtures/gazetteer"
import { containerLocation } from "@/lib/prototype/map-planning/positions"
import { resolveStopMatches, servingReadingOf } from "@/lib/prototype/route-schemes/matching"

import type { BusinessRecord } from "../../data/business-modules"
import { NOTHING_RESOLVED, recordFrom, type MappingContext, type Resource, type ResourceAdapter } from "../records/adapter"
import { webIdOf } from "@/lib/records/fields"
import { containerAdapter, type ContainerResource } from "../records/containers"
import { containersAt, SERVES_AT_KEY, servicesSummary } from "../../data/place-services"
import { containerTypeAdapter, wasteFractionAdapter } from "../records/master-data"
import { projectAdapter } from "../records/organisation"
import { planningAreaAdapter } from "../records/planning"
import { propertyAdapter } from "../records/properties"
import { loaded, resolverOver, type ServerRecordsState } from "../records/server-records"

const NOW = new Date("2026-09-30T12:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }
const HARBOR = "01a0d2a4-a280-7002-8000-000000000002"

const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: "Danish public holidays", weightTolerancePercent: 5 }
const square = (west: number, south: number, east: number, north: number): PlanningAreaBoundary["boundary"] => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
})
// Another project's area first: its outline covers Parkvej too, and a container of Copenhagen Central is no stop of it.
const harborArea: PlanningArea = { id: "01a0d2a4-a280-7016-8000-000000000004", ...STAMPS, projectId: HARBOR, code: "OP-HAR-01", name: "Nordhavn Harbor Area", purpose: "route-planning" }
const osterbroArea: PlanningArea = { ...harborArea, id: "01a0d2a4-a280-7016-8000-000000000002", projectId: copenhagen.id, code: "OP-OST-02", name: "Østerbro Zone 2" }
const boundaryOf = (area: PlanningArea, id: string, boundary = square(12.56, 55.69, 12.58, 55.71)): PlanningAreaBoundary => ({ id, ...STAMPS, projectId: area.projectId, planningAreaId: area.id, boundary, validFrom: "2026-01-01", validTo: null })
// A second area of Copenhagen Central over Parkvej alone, inside Østerbro Zone 2: areas of one project overlap.
const parkvejBlock: PlanningArea = { ...osterbroArea, id: "01a0d2a4-a280-7016-8000-000000000003", code: "OP-OST-03", name: "Parkvej Block" }

const residual: WasteFraction = { id: "01a0d2a4-a280-7007-8000-000000000001", ...STAMPS, key: "residual", name: "Residual", wasteCode: null, treatment: null, densityKgPerCubicMetre: null, hazardous: false }
const bin240: ContainerType = { id: "01a0d2a4-a280-7008-8000-000000000002", ...STAMPS, name: "Two-wheel bin · 240 L", volumeLitres: 240, serviceSeconds: null }
const parkvej: Property = { id: "01a0d2a4-a280-700c-8000-000000000001", ...STAMPS, projectId: copenhagen.id, name: "Parkvej 18", address: "Parkvej 18, 2100 København Ø", addressId: null, addressParts: null, registryId: null, kind: "residential", location: { type: "Point", coordinates: [12.5709, 55.7012] }, notes: null, driverInstructions: null, serviceWindow: null, status: "active" }
const dock4: Property = { ...parkvej, id: "01a0d2a4-a280-700c-8000-000000000002", name: "Dock 4 · Harbor Offices", address: "Dock 4, Nordhavn", location: null }
// A located property that no planning area's boundary contains.
const kongens: Property = { ...parkvej, id: "01a0d2a4-a280-700c-8000-000000000003", name: "Kongens Nytorv 4", address: "Kongens Nytorv 4, 1050 København K", kind: "commercial", location: { type: "Point", coordinates: [12.5855, 55.6805] } }

// The store as it stands when the containers load: every module a placement's place is read through, loaded before them in SERVER_MODULES' order.
const bare: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }
let state: ServerRecordsState = new Map()
function load<R extends Resource>(key: string, adapter: ResourceAdapter<R>, resources: readonly R[]) {
  const context: MappingContext = { ...bare, resolve: resolverOver(state) }
  const records = resources.map((resource) => recordFrom(adapter, resource, context))
  state = new Map([...state, [key, loaded({ records, serverIds: new Map(records.map((record, index) => [record.id, resources[index].id])) }, 1)]])
}
load("configure.organization", projectAdapter, [copenhagen])
load("configure.areas", planningAreaAdapter, [
  { ...harborArea, boundaries: [boundaryOf(harborArea, "01a0d2a4-a280-7017-8000-000000000004")] },
  { ...osterbroArea, boundaries: [boundaryOf(osterbroArea, "01a0d2a4-a280-7017-8000-000000000002")] },
  { ...parkvejBlock, boundaries: [boundaryOf(parkvejBlock, "01a0d2a4-a280-7017-8000-000000000003", square(12.565, 55.698, 12.575, 55.705))] },
])
const masterRecords = [recordFrom(wasteFractionAdapter, residual, bare), recordFrom(containerTypeAdapter, bin240, bare)]
state = new Map([...state, ["configure.master", loaded({ records: masterRecords, serverIds: new Map([[masterRecords[0].id, residual.id], [masterRecords[1].id, bin240.id]]) }, 1)]])
load("customers.properties", propertyAdapter, [parkvej, dock4, kongens])
const context: MappingContext = { ...bare, resolve: resolverOver(state) }

const containerOf = (id: string, label: string): Container => ({ id, ...STAMPS, projectId: copenhagen.id, label, containerTypeId: bin240.id, barcode: null, rfid: null, serialNumber: null, ownership: "company", notes: null, assetState: null })
const placementOf = (id: string, container: Container, property: Property, validFrom: string, validTo: string | null): ContainerServicePlacement => ({ id, ...STAMPS, projectId: copenhagen.id, containerId: container.id, propertyId: property.id, wasteFractionId: residual.id, serviceFrequencyId: null, validFrom, validTo })
function placed(label: string, index: number, property: Property, validFrom: string, validTo: string | null = null): BusinessRecord {
  const ordinal = String(index).padStart(12, "0")
  const container = containerOf(`01a0d2a4-a280-7014-8000-${ordinal}`, label)
  const resource: ContainerResource = { ...container, placements: [placementOf(`01a0d2a4-a280-7015-8000-${ordinal}`, container, property, validFrom, validTo)] }
  return recordFrom(containerAdapter, resource, context)
}

const areaId = `area-${osterbroArea.id}`
// The day the records are read on: NOW on Copenhagen's clock.
const ASOF = "2026-09-30"
/** A record's serving, for each placement not ended by today: its period and the areas its place lies in. */
const readingOf = (record: BusinessRecord) => servingReadingOf(record)
const PARKVEJ = "Parkvej 18, 2100 København Ø"
const KONGENS = "Kongens Nytorv 4, 1050 København K"
const AREA_NAMES: Record<string, string> = { [`area-${"01a0d2a4-a280-7016-8000-000000000002"}`]: "Østerbro Zone 2", [`area-${"01a0d2a4-a280-7016-8000-000000000003"}`]: "Parkvej Block" }
/** The serving the record carries: each period's areas by id and by name, its fraction, its place, and the one the record shows marked. */
const serving = (...periods: { from: string; until: string | null; areaIds: string[]; place: string; shown?: true }[]) => ({
  asOf: ASOF,
  periods: periods.map((period) => ({ ...period, areaNames: period.areaIds.map((id) => AREA_NAMES[id]), fractions: ["Residual"] })),
})
const blockId = `area-${parkvejBlock.id}`

describe("a container placed today", () => {
  test("at a located property carries the property's point, its name and address, and every planning area whose boundary in force contains it", () => {
    const record = placed("BIN-91001", 1, parkvej, "2026-01-01")
    assert.equal(record.facts.Property, "Parkvej 18")
    assert.equal(record.facts.Address, "Parkvej 18, 2100 København Ø")
    assert.deepEqual(readingOf(record), serving({ from: "2026-01-01", until: null, areaIds: [areaId, blockId], place: PARKVEJ, shown: true }), "the placement from 2026-01-01, open; the areas of its own project, not another project's that covers the same street")
    assert.equal(record.facts["Planning area"], "Østerbro Zone 2 · Parkvej Block", "every area, joined, which the map's readers split (#232)")
    assert.equal(record.submittedValues?.planningAreaId, areaId)
    assert.equal(record.submittedValues?.latitude, "55.7012")
    assert.equal(record.submittedValues?.longitude, "12.5709")
    assert.deepEqual(containerLocation(record, FIXTURE_GAZETTEER), { lng: 12.5709, lat: 55.7012 }, "the map places it at the property's point")
  })

  test("is a stop the rule preview matches in each area that contains it, by its fraction's and its type's names, whatever its asset state (#207)", () => {
    const record = placed("BIN-91008", 8, parkvej, "2026-01-01")
    assert.equal(record.status, "No stock movement", "no movement yet, as every seeded container")
    for (const area of [areaId, blockId]) {
      const preview = resolveStopMatches({ rule: { fractions: ["Residual"], containerTypes: ["Two-wheel bin · 240 L"], vehicleType: "Rear loader" }, areaId: area, projectIds: [webIdOf("project", copenhagen.id)], containers: [record] })
      assert.deepEqual([preview.scopeTotal, preview.matched.map((profile) => profile.name), preview.excluded], [1, ["BIN-91008"], []], area)
    }
  })

  test("carries what the map's statistics and filters read of a place: the property's type", () => {
    const record = placed("BIN-91006", 6, parkvej, "2026-01-01")
    assert.equal(record.facts["Property type"], "Residential")
  })

  test("at a property outside every area carries its place, and no area where no boundary contains it", () => {
    const record = placed("BIN-91002", 2, kongens, "2026-06-01")
    assert.equal(record.facts.Property, "Kongens Nytorv 4")
    assert.equal(record.facts.Address, "Kongens Nytorv 4, 1050 København K")
    assert.equal(record.facts["Planning area"], undefined)
    assert.equal(record.submittedValues?.planningAreaId, undefined)
    assert.deepEqual(readingOf(record), serving({ from: "2026-06-01", until: null, areaIds: [], place: KONGENS, shown: true }))
    assert.deepEqual(containerLocation(record, FIXTURE_GAZETTEER), { lng: 12.5855, lat: 55.6805 })
  })

  test("at a property not yet located says where it serves and has no place on the map", () => {
    const record = placed("BIN-91003", 3, dock4, "2026-01-01")
    assert.equal(record.facts["Serves at"], "Dock 4 · Harbor Offices, not located yet")
    assert.equal(record.facts.Property, undefined)
    assert.equal(record.facts.Address, undefined)
    assert.equal(record.submittedValues?.latitude, undefined)
    assert.deepEqual(readingOf(record), serving({ from: "2026-01-01", until: null, areaIds: [], place: "Dock 4 · Harbor Offices, Dock 4, Nordhavn", shown: true }), "it serves today, at a place no area can contain yet")
    assert.equal(containerLocation(record, FIXTURE_GAZETTEER), null)
  })

  test("with no movement yet and a next placement scheduled, shows the placement serving today, as the worker matches it (#207)", () => {
    const container = containerOf("01a0d2a4-a280-7014-8000-000000000014", "BIN-91014")
    const today = placementOf("01a0d2a4-a280-7015-8000-000000000014", container, parkvej, "2026-01-01", "2026-11-01")
    const next = placementOf("01a0d2a4-a280-7015-8000-000000000015", container, kongens, "2026-11-01", null)
    const record = recordFrom(containerAdapter, { ...container, placements: [today, next] }, context)
    assert.equal(record.facts.Placement, "From 2026-01-01 to 2026-10-31")
    assert.equal(record.facts.Property, "Parkvej 18")
    assert.deepEqual(readingOf(record), serving({ from: "2026-01-01", until: "2026-11-01", areaIds: [areaId, blockId], place: PARKVEJ, shown: true }, { from: "2026-11-01", until: null, areaIds: [], place: KONGENS }), "each placement's own period and areas: a scheme from November is judged on the next")
  })
})

describe("a container serving nowhere today", () => {
  test("whose placement ended has no place, and serves in no period", () => {
    const record = placed("BIN-91004", 4, parkvej, "2026-01-01", "2026-09-01")
    assert.deepEqual([record.facts.Property, record.facts.Address, record.facts["Serves at"]], [undefined, undefined, undefined])
    assert.deepEqual(readingOf(record), serving())
    assert.equal(containerLocation(record, FIXTURE_GAZETTEER), null)
  })

  test("whose placement has not begun is not on today's map, but is in its areas' scope with its period: a scheme from its first day matches it (#232)", () => {
    const record = placed("BIN-91005", 5, parkvej, "2026-10-01")
    assert.deepEqual([record.facts.Property, record.facts["Planning area"], record.submittedValues?.planningAreaId], [undefined, undefined, undefined], "the map's readings are today's")
    assert.equal(containerLocation(record, FIXTURE_GAZETTEER), null)
    assert.deepEqual(readingOf(record), serving({ from: "2026-10-01", until: null, areaIds: [areaId, blockId], place: PARKVEJ, shown: true }))
    assert.equal(record.facts["Serves at"], "Parkvej 18, 2100 København Ø — from 2026-10-01", "where and from when, for the preview's matched rows: a property by its address")
    const preview = (from?: string) => resolveStopMatches({ rule: { fractions: ["Residual"] }, areaId, ...(from === undefined ? {} : { from }), containers: [record] })
    assert.deepEqual(preview("2026-10-01").matched.map((profile) => profile.name), ["BIN-91005"], "a scheme from the 1st")
    assert.deepEqual(preview().excluded.map((exclusion) => exclusion.reason), ["Serves from 2026-10-01 — not in service"], "judged today")
  })

  test("nor one with no placement at all", () => {
    const record = recordFrom(containerAdapter, { ...containerOf("01a0d2a4-a280-7014-8000-000000000009", "BIN-91009"), placements: [] }, context)
    assert.deepEqual(readingOf(record), serving())
    assert.equal(containerLocation(record, FIXTURE_GAZETTEER), null)
  })
})

describe("what a place is served with (#753)", () => {
  const PARKVEJ_ID = `property-${parkvej.id}`

  test("a container names the place its placement serves at today, which the place's details list it under", () => {
    const today = placed("BIN-91101", 101, parkvej, "2026-01-01")
    const unlocated = placed("BIN-91102", 102, dock4, "2026-01-01")
    const atKongensToday = placed("BIN-91103", 103, kongens, "2026-06-01")
    const ended = placed("BIN-91104", 104, parkvej, "2026-01-01", "2026-09-01")
    const ahead = placed("BIN-91105", 105, parkvej, "2026-10-01")
    assert.equal(today.submittedValues?.[SERVES_AT_KEY], PARKVEJ_ID)
    assert.equal(unlocated.submittedValues?.[SERVES_AT_KEY], `property-${dock4.id}`, "a place not yet located is still where it serves")
    assert.equal(atKongensToday.submittedValues?.[SERVES_AT_KEY], `property-${kongens.id}`)
    assert.deepEqual([ended.submittedValues?.[SERVES_AT_KEY], ahead.submittedValues?.[SERVES_AT_KEY]], [undefined, undefined], "serving nowhere today")
    assert.deepEqual(containersAt([today, unlocated, atKongensToday, ended, ahead], PARKVEJ_ID).map((record) => record.name), ["BIN-91101"])
  })

  test("a container the ledger serves at a booked placement still stands where today's serves, until its last day (#776)", () => {
    // Returned with its last day tomorrow, and issued at Kongens Nytorv from the day after: the ledger names the booked placement.
    const container = containerOf("01a0d2a4-a280-7014-8000-000000000111", "BIN-91111")
    const today = placementOf("01a0d2a4-a280-7015-8000-000000000111", container, parkvej, "2026-01-01", "2026-10-02")
    const booked = placementOf("01a0d2a4-a280-7015-8000-000000000112", container, kongens, "2026-10-02", null)
    const assetState = { status: "in-service" as const, warehouseId: null, placementId: booked.id, since: "2026-09-29T08:00:00.000Z", movementId: "01a0d2a4-a280-7030-8000-000000000001" }
    const record = recordFrom(containerAdapter, { ...container, assetState, placements: [today, booked] }, context)
    assert.equal(record.submittedValues?.[SERVES_AT_KEY], PARKVEJ_ID, "listed at the property today")
    assert.deepEqual(containersAt([record], PARKVEJ_ID).map((row) => row.name), ["BIN-91111"])
    assert.deepEqual(containersAt([record], `property-${kongens.id}`), [], "not yet at Kongens Nytorv")
    assert.equal(record.facts.Placement, "From 2026-01-01 to 2026-10-01", "the record shows the placement in force today")
    assert.equal(record.facts.Property, "Parkvej 18")
    assert.deepEqual(containerLocation(record, FIXTURE_GAZETTEER), { lng: 12.5709, lat: 55.7012 }, "on today's map where it stands")
    assert.deepEqual(readingOf(record), serving({ from: "2026-01-01", until: "2026-10-02", areaIds: [areaId, blockId], place: PARKVEJ, shown: true }, { from: "2026-10-02", until: null, areaIds: [], place: KONGENS }))
    // On the day after, it stands at Kongens Nytorv.
    const tomorrow = recordFrom(containerAdapter, { ...container, assetState, placements: [today, booked] }, { ...context, now: new Date("2026-10-02T12:00:00Z") })
    assert.equal(tomorrow.submittedValues?.[SERVES_AT_KEY], `property-${kongens.id}`)
    assert.equal(tomorrow.facts.Placement, "From 2026-10-02, open")
  })

  test("a container the ledger has back in a warehouse is listed at no place, its placement's last day still ahead (#776)", () => {
    const container = containerOf("01a0d2a4-a280-7014-8000-000000000113", "BIN-91113")
    const ending = placementOf("01a0d2a4-a280-7015-8000-000000000113", container, parkvej, "2026-01-01", "2026-10-01")
    const assetState = { status: "in-warehouse" as const, warehouseId: null, placementId: ending.id, since: "2026-09-30T08:00:00.000Z", movementId: "01a0d2a4-a280-7030-8000-000000000002" }
    const record = recordFrom(containerAdapter, { ...container, assetState, placements: [ending] }, context)
    assert.equal(record.submittedValues?.[SERVES_AT_KEY], undefined)
    assert.deepEqual(containersAt([record], PARKVEJ_ID), [])
  })

  test("a property's Containers are those standing there today, read from the containers module", () => {
    const rows = [placed("BIN-91121", 121, parkvej, "2026-01-01"), placed("BIN-91122", 122, parkvej, "2026-01-01"), placed("BIN-91123", 123, parkvej, "2026-01-01", "2026-09-01"), placed("BIN-91124", 124, kongens, "2026-06-01")]
    const withContainers = resolverOver(new Map([...state, ["resources.containers", loaded({ records: rows, serverIds: new Map() }, 1)]]))
    const record = recordFrom(propertyAdapter, parkvej, { ...bare, resolve: withContainers })
    assert.equal(record.value, "Residual ×2")
    assert.equal(record.value, servicesSummary(containersAt(rows, PARKVEJ_ID)))
    assert.equal(recordFrom(propertyAdapter, parkvej, bare).value, "", "none where the containers are not read")
  })
})
