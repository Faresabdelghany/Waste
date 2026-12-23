// The fleet, service provider, warehouse and depot forms on the API path
// (#725): every field the form shows is one its adapter reads back from the
// row and sends on a create and on an edit — a changed value changes the
// body, or is refused by name — so none is asked, taken and dropped while
// the save says it succeeded.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { WasteFraction } from "@waste/contracts/catalogue"
import type { Vehicle } from "@waste/contracts/fleet"
import type { Project, ServiceProvider } from "@waste/contracts/organisation"
import type { Depot, UnloadingStation, Warehouse } from "@waste/contracts/places"
import type { VehicleType } from "@waste/contracts/vehicle-types"

import type { BusinessRecord } from "../../data/business-modules"
import type { BusinessFieldCondition, BusinessFormField, BusinessFormSchema } from "../../data/business-form-types"
import { getBusinessFormSchema } from "../../data/business-form-schemas"
import { formSchemaOnApi } from "../../data/forms-on-api"
import { NOTHING_RESOLVED, recordFrom, type MappingContext, type Resource, type ResourceAdapter } from "../records/adapter"
import { vehicleAdapter } from "../records/fleet"
import { vehicleTypeAdapter, wasteFractionAdapter } from "../records/master-data"
import { projectAdapter, serviceProviderAdapter } from "../records/organisation"
import { depotAdapter, unloadingStationAdapter, warehouseAdapter } from "../records/places"
import { loaded, resolverOver, type ServerRecordsState } from "../records/server-records"

const NOW = new Date("2026-09-30T12:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }
const at = (lng: number, lat: number) => ({ type: "Point" as const, coordinates: [lng, lat] as [number, number] })

const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", currency: "DKK", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: "Danish public holidays", publicSlug: null, weightTolerancePercent: 5, paymentTermsDays: 30, paymentReferenceScheme: "none", holdForReview: false, branding: { brandColor: null, logoUrl: null, accessibilityStatementUrl: null } }
const nordren: ServiceProvider = { id: "01a0d2a4-a280-7003-8000-000000000001", ...STAMPS, legalName: "NordRen ApS", registrationNumber: "40291188", country: "DK", contactName: "Lars Mikkelsen", contactEmail: "contact@nordren.example", status: "active" }
const residual: WasteFraction = { id: "01a0d2a4-a280-7005-8000-000000000001", ...STAMPS, key: "residual", name: "Residual", wasteCode: null, treatment: null, densityKgPerCubicMetre: null, hazardous: false }
const rearLoader: VehicleType = { id: "01a0d2a4-a280-7008-8000-000000000001", ...STAMPS, key: "rear-loader", name: "Rear loader", description: null, containerTypeIds: [] }
const nordhavn: Depot = { id: "01a0d2a4-a280-7010-8000-000000000001", ...STAMPS, projectId: copenhagen.id, code: "DEPOT-NORDHAVN", name: "Nordhavn Depot", address: "Kaj 14, Nordhavn", location: at(12.5958, 55.7091), ownership: "company", serviceProviderId: null, opensAt: "05:00", closesAt: "22:00", vehicleCapacity: 12, status: "active", notes: null }
const arc: UnloadingStation = { id: "01a0d2a4-a280-7012-8000-000000000001", ...STAMPS, code: "STATION-ARC", name: "ARC Amager", address: "Kraftværksvej 31", location: at(12.6186, 55.6903), ownership: "external", serviceProviderId: null, opensAt: "06:00", closesAt: "18:00", weighbridge: true, transfer: false, status: "active", notes: null, wasteFractionIds: [residual.id], projectIds: [] }
const west: Warehouse = { id: "01a0d2a4-a280-7011-8000-000000000001", ...STAMPS, projectId: copenhagen.id, code: "WAREHOUSE-WEST", name: "Warehouse West", address: "Logistikvej 8, Valby", location: at(12.5031, 55.6612), depotId: nordhavn.id, status: "active", notes: null }
const wh24: Vehicle = {
  id: "01a0d2a4-a280-7013-8000-000000000001",
  ...STAMPS,
  projectId: copenhagen.id,
  registration: "CN 42 018",
  callsign: "WH-24",
  kind: "powered-vehicle",
  vehicleTypeId: rearLoader.id, vehicleTypeName: "Rear loader",
  ownership: "company",
  serviceProviderId: null,
  status: "active",
  capacityKg: 18_000,
  requiredLicenceClass: "c",
  homeDepotId: nordhavn.id, homeDepotName: null,
  fuel: "hvo",
  telematicsDeviceId: "GPS-24",
  notes: null,
  compartments: [{ position: 1, name: null, capacityKg: null, volumeLitres: 20_000, wasteFractionIds: [residual.id], wasteFractionNames: ["Residual"] }],
}

const noResolve: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }
const held = <R extends Resource>(adapter: ResourceAdapter<R>, rows: R[]) => {
  const records = rows.map((row) => recordFrom(adapter as ResourceAdapter<Resource>, row, noResolve))
  return { records, serverIds: new Map(records.map((record, index) => [record.id, rows[index].id])) }
}
const master = [recordFrom(wasteFractionAdapter, residual, noResolve), recordFrom(vehicleTypeAdapter, rearLoader, noResolve)]
const state: ServerRecordsState = new Map([
  ["configure.organization", loaded(held(projectAdapter, [copenhagen]), 1)],
  ["service-providers.service-providers", loaded(held(serviceProviderAdapter, [nordren]), 1)],
  ["configure.master", loaded({ records: master, serverIds: new Map([[master[0].id, residual.id], [master[1].id, rearLoader.id]]) }, 1)],
  ["resources.depots", loaded(held(depotAdapter, [nordhavn]), 1)],
])
const context = (): MappingContext => ({ resolve: resolverOver(state), now: NOW })

const matches = (condition: BusinessFieldCondition | undefined, values: Readonly<Record<string, unknown>>) => {
  if (condition === undefined) return true
  const value = values[condition.fieldId]
  const filled = value === true || (typeof value === "string" && value.trim() !== "")
  if (condition.hasValue !== undefined && filled !== condition.hasValue) return false
  if (condition.equals !== undefined && value !== condition.equals) return false
  if (condition.oneOf && !condition.oneOf.includes(value as never)) return false
  if (condition.notIn?.includes(value as never)) return false
  return true
}

/** The fields the dialog shows for these values, as it decides (`visibleWhen`). */
const visibleFields = (schema: BusinessFormSchema, values: Readonly<Record<string, unknown>>): BusinessFormField[] =>
  schema.sections.flatMap((section) => section.fields).filter((field) => matches(field.visibleWhen, values))

/** Another value for the field: a box flipped, another of its options, a number moved by one, a blank filled, any other text added to. */
function another(field: BusinessFormField, value: unknown): string | boolean {
  if (typeof value === "boolean") return !value
  const option = field.options?.find((candidate) => candidate.value !== value)
  if (option !== undefined) return option.value
  const text = typeof value === "string" ? value : ""
  if (text === "") return "7"
  if (/^\d+(\.\d+)?$/.test(text)) return String(Number(text) + 1)
  return `${text}x`
}

const withValue = (record: BusinessRecord, fieldId: string, value: string | boolean): BusinessRecord => ({ ...record, submittedValues: { ...record.submittedValues, [fieldId]: value } })

function apiForm(workspaceId: string, moduleId: string): BusinessFormSchema {
  const registered = getBusinessFormSchema(workspaceId as never, moduleId)
  assert.ok(registered, `${workspaceId}.${moduleId}`)
  return formSchemaOnApi(registered)
}

/** Every shown field is read back from the row, and a change of it changes the create's body and makes an edit's patch (or is refused by name). */
function assertEveryShownFieldIsSent(schema: BusinessFormSchema, adapter: ResourceAdapter<Resource>, row: Resource) {
  const record = recordFrom(adapter, row, context())
  const shown = visibleFields(schema, record.submittedValues ?? {})
  assert.ok(shown.length > 0)
  const created = JSON.stringify(adapter.toCreateBody?.(record, context()))
  for (const field of shown) {
    assert.ok(record.submittedValues !== undefined && field.id in record.submittedValues, `${field.id} is not read back from the row`)
    const changed = withValue(record, field.id, another(field, record.submittedValues[field.id]))
    // A new row is its module's adapter's that owns it (a location's kind picks the depot's route or the station's): a change that hands it to another adapter is sent there.
    const handedOver = !adapter.owns({ ...changed, id: "form-minted-row" })
    assert.ok(handedOver || JSON.stringify(adapter.toCreateBody?.(changed, context())) !== created, `${field.id} is not sent on a create`)
    assert.notEqual(adapter.toPatchBody?.(record, changed, context()) ?? null, null, `${field.id} is not sent on an edit`)
  }
  return shown.map((field) => field.id)
}

describe("the forms on the API path ask only what their adapters send (#725)", () => {
  test("Fleet › Vehicles: no cost rate, effective dates, availability rule, trailer compatibility, body type or compartments text", () => {
    const schema = apiForm("fleet", "vehicles")
    const shown = assertEveryShownFieldIsSent(schema, vehicleAdapter as ResourceAdapter<Resource>, wh24)
    for (const gone of ["costRate", "effectiveFrom", "effectiveTo", "availability", "trailerCompatibility", "bodyOrLiftType", "compartments"]) assert.ok(!shown.includes(gone), gone)
    assert.deepEqual(schema.validationRules, [])
    assert.ok(!schema.contextFieldIds?.includes("effectiveFrom"))
  })

  test("Service providers: the company alone, no project or relationship dates", () => {
    const schema = apiForm("service-providers", "service-providers")
    const shown = assertEveryShownFieldIsSent(schema, serviceProviderAdapter as ResourceAdapter<Resource>, nordren)
    assert.deepEqual(shown, ["legalName", "registrationNumber", "country", "contactName", "contactEmail"])
    assert.deepEqual(schema.contextFieldIds, ["registrationNumber"])
  })

  test("Warehouses: no record source, effective date, zones or stock rules", () => {
    const schema = apiForm("resources", "warehouses")
    const shown = assertEveryShownFieldIsSent(schema, warehouseAdapter as ResourceAdapter<Resource>, west)
    assert.deepEqual(shown, ["projectId", "name", "code", "status", "address", "latitude", "longitude", "colocatedDepotId"])
  })

  test("Depots: no record source, effective dates or colocated warehouse; a depot's capacity, a station's fractions and boxes", () => {
    const schema = apiForm("resources", "depots")
    const depot = assertEveryShownFieldIsSent(schema, depotAdapter as ResourceAdapter<Resource>, nordhavn)
    const station = assertEveryShownFieldIsSent(schema, unloadingStationAdapter as ResourceAdapter<Resource>, arc)
    for (const gone of ["source", "effectiveFrom", "effectiveTo", "linkedWarehouseId"]) assert.ok(!depot.includes(gone) && !station.includes(gone), gone)
    assert.ok(depot.includes("projectId") && depot.includes("vehicleCapacity") && !depot.includes("weighbridgeAvailable") && !depot.includes("transferStation"))
    assert.ok(!station.includes("projectId") && station.includes("acceptedFractionIds") && station.includes("weighbridgeAvailable") && station.includes("transferStation"))
    assert.ok(station.includes("servedProjectIds") && !depot.includes("servedProjectIds"))
    assert.deepEqual(schema.validationRules, [])
  })

  test("Depots: a station's Project section holds Serves projects alone, never required, so the dialog draws it; a depot's holds its operating project (#784)", () => {
    const schema = apiForm("resources", "depots")
    const sectionsFor = (locationType: string) =>
      schema.sections
        .map((section) => [section.title, section.fields.filter((field) => matches(field.visibleWhen, { locationType })).map((field) => field.id)] as const)
        .filter(([, fields]) => fields.length > 0)
    assert.deepEqual(sectionsFor("unloading")[0], ["Project", ["servedProjectIds"]])
    assert.deepEqual(sectionsFor("depot")[0], ["Project", ["projectId"]])
    const served = schema.sections.flatMap((section) => section.fields).find((field) => field.id === "servedProjectIds")
    assert.ok(served !== undefined)
    assert.equal(served.type, "multiselect")
    assert.equal(served.label, "Serves projects")
    assert.ok(!served.required && served.requiredWhen === undefined)
  })

  test("a form not listed stays as the registry has it", () => {
    const registered = getBusinessFormSchema("fleet", "drivers")
    assert.ok(registered)
    assert.equal(formSchemaOnApi(registered), registered)
  })
})
