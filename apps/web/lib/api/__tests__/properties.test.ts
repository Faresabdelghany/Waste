// Properties on the adapter (#184, slice 9b of #81): the Registry's places
// become the records of `customers.properties`; the records the workspace
// writes become the bodies the API's contracts accept, held here against the
// contracts' own zod schemas; and the writes go out through the store's seam
// over a scripted `fetch`, the API's refusals coming back as its sentences.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Project } from "@waste/contracts/organisation"
import { PropertyCreate, PropertyPatch, type Property } from "@waste/contracts/properties"

import type { BusinessRecord } from "../../data/business-modules"
import { createPropertyRecord, PROPERTIES_MODULE } from "../../data/properties"
import { BODY_INVALID, labelled, problemSentence } from "../problem"
import { NOTHING_RESOLVED, recordFrom, type MappingContext, type Resolver } from "../records/adapter"
import { webIdOf } from "@/lib/records/fields"
import { isServerBacked } from "../records/modules"
import { projectAdapter } from "../records/organisation"
import { propertiesModule, propertyAdapter } from "../records/properties"
import { loaded, loadModule, resolverOver, spellsStatus, writeRecord, type ServerRecordsState } from "../records/server-records"
import { bodyOf, clientOver, json, problem, scripted } from "./scripted-fetch"

const NOW = new Date("2026-09-30T12:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }

// The seeded rows as the API answers them (packages/db/src/seed/registry.ts), in the seed's id scheme.
const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: "Danish public holidays", weightTolerancePercent: 5 }
const HARBOR = "01a0d2a4-a280-7002-8000-000000000002"
const COPENHAGEN = webIdOf("project", copenhagen.id)

const parkvej: Property = {
  id: "01a0d2a4-a280-700c-8000-000000000001",
  ...STAMPS,
  projectId: copenhagen.id,
  name: "Parkvej 18",
  address: "Parkvej 18, 2100 København Ø",
  addressId: null,
  addressParts: null,
  registryId: "CPH-001882",
  kind: "residential",
  location: { type: "Point", coordinates: [12.5709, 55.7012] },
  notes: "Locked yard access.",
  driverInstructions: "Gate code 4711; the bins stand behind the garage.",
  serviceWindow: null,
  status: "active",
}
const dock4: Property = {
  ...parkvej,
  id: "01a0d2a4-a280-700c-8000-000000000002",
  projectId: HARBOR,
  name: "Dock 4 · Harbor Offices",
  address: "Dock 4, Nordhavn",
  registryId: null,
  kind: "commercial",
  location: null,
  notes: null,
  status: "inactive",
}

// The organisation as the store has it when the properties load.
const copenhagenRecord = recordFrom(projectAdapter, copenhagen, { resolve: NOTHING_RESOLVED, now: NOW })
const state: ServerRecordsState = new Map([
  ["configure.organization", loaded({ records: [copenhagenRecord], serverIds: new Map([[copenhagenRecord.id, copenhagen.id]]) }, 1)],
])
const context = (resolver: Resolver = resolverOver(state)): MappingContext => ({ resolve: resolver, now: NOW })

const pageOf = (items: unknown[]) => json({ items, nextCursor: null })
const MINTED = 1_700_000_000_000

const PROPERTY_VALUES: Record<string, string> = {
  projectId: COPENHAGEN,
  displayName: "Nørrebrogade 144",
  serviceAddress: "Nørrebrogade 144, 2200 København N",
  registryId: "",
  propertyType: "commercial",
  latitude: "55.6961",
  longitude: "12.546",
  specialConditions: "",
}

describe("the module", () => {
  test("is switched", () => {
    assert.ok(isServerBacked(PROPERTIES_MODULE.workspaceId, PROPERTIES_MODULE.moduleId))
    assert.deepEqual(propertiesModule.resources, [propertyAdapter])
  })
})

describe("a property", () => {
  test("loads from one list as `property-<uuid>`", async () => {
    const { fetch, calls } = scripted([() => pageOf([parkvej, dock4])])
    const result = await loadModule(clientOver(fetch), propertiesModule, { state, now: NOW })
    assert.deepEqual(calls.map((call) => call.url), ["http://api.test/properties?limit=200"])
    assert.deepEqual(result.records.map((record) => record.id), [`property-${parkvej.id}`, `property-${dock4.id}`])
    assert.equal(result.serverIds.get(`property-${parkvej.id}`), parkvej.id)
  })

  test("is the wire's fields, scoped to its project", () => {
    const record = recordFrom(propertyAdapter, parkvej, context())
    assert.equal(record.id, `property-${parkvej.id}`)
    assert.equal(record.name, "Parkvej 18")
    assert.equal(record.context, "Parkvej 18, 2100 København Ø · Residential")
    assert.equal(record.status, "Active")
    assert.equal(record.owner, "")
    assert.equal(record.description, "Locked yard access.")
    assert.equal(record.recordKind, "Property")
    assert.deepEqual(record.projectIds, [COPENHAGEN])
    assert.equal(record.updated, "5 days ago")
    assert.deepEqual(record.facts, {
      "Property type": "Residential",
      Address: "Parkvej 18, 2100 København Ø",
      "Registry identifier": "CPH-001882",
      Coordinates: "55.7012, 12.5709",
      "Driver instructions": "Gate code 4711; the bins stand behind the garage.",
      Project: "Copenhagen Central",
    })
    assert.deepEqual(record.related, [])
    assert.deepEqual(record.allowedTransitions, ["Inactive"])
    assert.deepEqual(record.submittedValues, {
      projectId: COPENHAGEN,
      displayName: "Parkvej 18",
      serviceAddress: "Parkvej 18, 2100 København Ø",
      addressId: "",
      registryId: "CPH-001882",
      propertyType: "residential",
      latitude: "55.7012",
      longitude: "12.5709",
      specialConditions: "Locked yard access.",
      driverInstructions: "Gate code 4711; the bins stand behind the garage.",
      serviceWindowStart: "",
      serviceWindowEnd: "",
    })
    assert.ok(propertyAdapter.owns(record))
  })

  test("an unlocated, inactive property of a project not loaded names neither a point nor a project", () => {
    const record = recordFrom(propertyAdapter, dock4, context())
    assert.equal(record.status, "Inactive")
    assert.deepEqual(record.allowedTransitions, ["Active"])
    assert.deepEqual(record.projectIds, [`project-${HARBOR}`])
    assert.equal(record.facts.Coordinates, undefined)
    assert.equal(record.facts.Project, undefined, "a project the store has not loaded is named by nothing but its id")
    assert.equal(record.submittedValues?.latitude, "")
    assert.equal(record.submittedValues?.longitude, "")
  })

  test("says exactly the wire's two statuses, so the store refuses the lifecycle's Prospect, On hold and Archived before the API", () => {
    assert.deepEqual(propertyAdapter.statuses, ["active", "inactive"])
    const record = recordFrom(propertyAdapter, parkvej, context())
    assert.ok(spellsStatus(propertiesModule, record, "Inactive"))
    assert.ok(spellsStatus(propertiesModule, record, "Active"))
    assert.ok(!spellsStatus(propertiesModule, record, "Prospect"))
    assert.ok(!spellsStatus(propertiesModule, record, "On hold"))
    assert.ok(!spellsStatus(propertiesModule, record, "Archived"))
  })

  test("a refusal names the field the form asked, by the form's id and by the wire's path, never the key in words", () => {
    const refused = (path: string, message: string) => ({ type: "about:blank", title: "Bad Request", status: 400, detail: BODY_INVALID, errors: [{ path, message }] })
    const said = (path: string, labels: typeof propertyAdapter.labels) => problemSentence(labelled(refused(path, "Is wrong"), labels))
    assert.equal(said("serviceWindowEnd", propertyAdapter.labels), "Access until: Is wrong")
    assert.equal(said("serviceWindow.to", propertyAdapter.labels), "Access until: Is wrong")
    assert.equal(said("registryId", propertyAdapter.labels), "Property registry identifier: Is wrong")
    assert.equal(said("name", propertyAdapter.labels), "Property name: Is wrong")
    assert.equal(said("kind", propertyAdapter.labels), "Property type: Is wrong")
  })

  test("the form's record becomes a PropertyCreate the contract accepts: the project by server id, the point from the two numbers", () => {
    const made = createPropertyRecord(PROPERTY_VALUES, { now: MINTED })
    assert.ok(propertyAdapter.owns(made))
    const body = propertyAdapter.toCreateBody?.(made, context())
    assert.deepEqual(body, {
      projectId: copenhagen.id,
      name: "Nørrebrogade 144",
      address: "Nørrebrogade 144, 2200 København N",
      kind: "commercial",
      location: { type: "Point", coordinates: [12.546, 55.6961] },
      status: "active",
    })
    const parsed = PropertyCreate.safeParse(body)
    assert.ok(parsed.success, JSON.stringify(parsed.error))
    const bare = propertyAdapter.toCreateBody?.(createPropertyRecord({ ...PROPERTY_VALUES, latitude: "", longitude: "", registryId: "CPH-7", specialConditions: "Gate code 4411" }, { now: MINTED }), context()) as Record<string, unknown>
    assert.equal(bare.location, undefined, "no point is no location: the API's null until geocoded")
    assert.equal(bare.registryId, "CPH-7")
    assert.equal(bare.notes, "Gate code 4411")
    assert.equal(bare.driverInstructions, undefined, "the office's conditions are never the driver's instructions")
    const instructed = propertyAdapter.toCreateBody?.(createPropertyRecord({ ...PROPERTY_VALUES, driverInstructions: "Bins behind the garage" }, { now: MINTED }), context()) as Record<string, unknown>
    assert.equal(instructed.driverInstructions, "Bins behind the garage")
    assert.ok(PropertyCreate.safeParse(bare).success)
  })

  test("is refused here, naming the field, for no project, no name, no address, a kind the wire lacks or half a point", () => {
    const made = (values: Record<string, string>) => propertyAdapter.toCreateBody?.(createPropertyRecord({ ...PROPERTY_VALUES, ...values }, { now: MINTED }), context())
    assert.deepEqual(made({ projectId: "project-nowhere" }), { path: "projectId", message: "Pick a project" })
    assert.deepEqual(made({ displayName: " " }), { path: "displayName", message: "A property needs a name" })
    assert.deepEqual(made({ serviceAddress: "" }), { path: "serviceAddress", message: "A property needs an address" })
    assert.deepEqual(made({ propertyType: "" }), { path: "propertyType", message: "A property needs a property type" })
    assert.deepEqual(made({ propertyType: "castle" }), { path: "propertyType", message: 'The API has no kind "castle" for a property; it knows residential, commercial, public, mixed, other' })
    assert.deepEqual(made({ latitude: "" }), { path: "latitude", message: "Give both the latitude and the longitude, or neither" })
    assert.deepEqual(made({ longitude: "east" }), { path: "longitude", message: "A coordinate is a number" })
  })

  test("an address found in the register goes as its id, its designation the API's to write; typed over, the id goes as a null (#291 C13)", () => {
    const DAR = "0a3f50a0-75ba-32b8-e044-0003ba298005"
    const found = propertyAdapter.toCreateBody?.(createPropertyRecord({ ...PROPERTY_VALUES, addressId: DAR }, { now: MINTED }), context()) as Record<string, unknown>
    assert.equal(found.addressId, DAR)
    assert.equal(found.address, undefined, "never both: the API refuses the pair")
    assert.ok(PropertyCreate.safeParse(found).success)
    const typed = propertyAdapter.toCreateBody?.(createPropertyRecord(PROPERTY_VALUES, { now: MINTED }), context()) as Record<string, unknown>
    assert.deepEqual([typed.address, typed.addressId], [PROPERTY_VALUES.serviceAddress, undefined])

    const record = recordFrom(propertyAdapter, { ...parkvej, addressId: DAR, addressParts: { streetName: "Parkvej", houseNumber: "18", floor: null, door: null, postcode: "2100", postTown: "København Ø", municipalityCode: "0101" } }, context())
    assert.equal(record.facts?.["Address register"], "Found in the register")
    const edit = (values: Record<string, string>): BusinessRecord => ({ ...record, submittedValues: { ...record.submittedValues, ...values } })
    const OTHER = "0a3f50a0-75ba-32b8-e044-0003ba298006"
    const moved = propertyAdapter.toPatchBody?.(record, edit({ addressId: OTHER, serviceAddress: "Parkvej 20, 2100 København Ø" }), context())
    assert.deepEqual(moved, { addressId: OTHER })
    assert.ok(PropertyPatch.safeParse(moved).success)
    const typedOver = propertyAdapter.toPatchBody?.(record, edit({ addressId: "", serviceAddress: "Parkvej 18 (back gate), 2100 København Ø" }), context())
    assert.deepEqual(typedOver, { address: "Parkvej 18 (back gate), 2100 København Ø", addressId: null })
    assert.ok(PropertyPatch.safeParse(typedOver).success)
  })

  test("a patch says what moved of the property: a cleared registry id and notes as null, a point dropped as null, a status", () => {
    const record = recordFrom(propertyAdapter, parkvej, context())
    const edit = (values: Record<string, string>, status = record.status): BusinessRecord => ({ ...record, status, submittedValues: { ...record.submittedValues, ...values } })
    const renamed = propertyAdapter.toPatchBody?.(record, edit({ displayName: "Parkvej 18A", registryId: "", specialConditions: "" }), context())
    assert.deepEqual(renamed, { name: "Parkvej 18A", registryId: null, notes: null })
    assert.ok(PropertyPatch.safeParse(renamed).success)
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({ driverInstructions: "Gate code 9001" }), context()), { driverInstructions: "Gate code 9001" }, "the driver's instructions move on their own")
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({ driverInstructions: "" }), context()), { driverInstructions: null }, "and a cleared one is a null")
    // Its access hours (O14 of #290): whole, and a blank pair is a null.
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({ serviceWindowStart: "07:00", serviceWindowEnd: "12:00" }), context()), { serviceWindow: { from: "07:00", to: "12:00" } })
    const hours = recordFrom(propertyAdapter, { ...parkvej, serviceWindow: { from: "07:00", to: "12:00" } }, context())
    assert.equal(hours.facts?.["Access hours"], "07:00–12:00")
    assert.deepEqual(propertyAdapter.toPatchBody?.(hours, { ...hours, submittedValues: { ...hours.submittedValues, serviceWindowStart: "", serviceWindowEnd: "" } }, context()), { serviceWindow: null })
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({ serviceWindowStart: "12:00", serviceWindowEnd: "07:00" }), context()), { path: "serviceWindowEnd", message: "A window closes after it opens, on the same day" })
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({ latitude: "", longitude: "" }), context()), { location: null })
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({}, "Inactive"), context()), { status: "inactive" })
    assert.equal(propertyAdapter.toPatchBody?.(record, edit({}), context()), null)
  })

  test("a patch is refused for a project moved, or half a point", () => {
    const record = recordFrom(propertyAdapter, parkvej, context())
    const edit = (values: Record<string, string>): BusinessRecord => ({ ...record, submittedValues: { ...record.submittedValues, ...values } })
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({ projectId: "project-harbor" }), context()), { path: "projectId", message: "A property stays in its project" })
    assert.deepEqual(propertyAdapter.toPatchBody?.(record, edit({ longitude: "" }), context()), { path: "longitude", message: "Give both the latitude and the longitude, or neither" })
  })

  test("through the store's write, a create posts and the API's 409 for a name taken comes back as its sentence", async () => {
    const made = createPropertyRecord(PROPERTY_VALUES, { now: MINTED })
    const created: Property = { ...parkvej, id: "019995e0-0000-7000-8000-0000000000c1", name: "Nørrebrogade 144", address: "Nørrebrogade 144, 2200 København N" }
    const { fetch, calls } = scripted([() => json(created, 201, { location: `/properties/${created.id}` })])
    const current = loaded({ records: [], serverIds: new Map() }, 1)
    const outcome = await writeRecord(clientOver(fetch), propertiesModule, current, made, { state, now: NOW })
    assert.equal(calls[0].init.method, "POST")
    assert.equal(calls[0].url, "http://api.test/properties")
    assert.ok(PropertyCreate.safeParse(bodyOf(calls[0])).success)
    assert.equal(outcome.kind, "created")
    if (outcome.kind !== "created") return
    assert.equal(outcome.serverId, created.id)
    assert.equal(outcome.record.name, "Nørrebrogade 144")

    const refused = scripted([() => problem(409, 'This project already has a property called "Nørrebrogade 144"')])
    const answer = await writeRecord(clientOver(refused.fetch), propertiesModule, current, made, { state, now: NOW })
    assert.equal(answer.kind, "refused")
    if (answer.kind !== "refused") return
    assert.equal(problemSentence(answer.problem), 'This project already has a property called "Nørrebrogade 144"')
  })
})
