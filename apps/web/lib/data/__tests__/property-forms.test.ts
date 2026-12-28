// The Pilot's forms for properties (#184): each offers what the wire carries and nothing it would drop,
// its field ids are the keys the adapter reads, and what a person fills in is
// the body the contract accepts — held here through the adapters themselves,
// so a renamed field cannot quietly send nothing.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Project } from "@waste/contracts/organisation"
import { PropertyCreate, type Property } from "@waste/contracts/properties"

import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "../../api/records/adapter"
import { projectAdapter } from "../../api/records/organisation"
import { propertyAdapter } from "../../api/records/properties"
import { loaded, resolverOver, type ServerRecordsState } from "../../api/records/server-records"
import type { BusinessFormSchema } from "../business-form-types"
import {
  createPropertyRecord,
  formValuesOf,
  PROPERTY_EDIT_FORM,
  PROPERTY_FORM,
  updatedRecord,
} from "../properties"

const NOW = new Date("2026-09-30T12:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }
const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: "Danish public holidays", weightTolerancePercent: 5 }
const parkvej: Property = { id: "01a0d2a4-a280-700c-8000-000000000001", ...STAMPS, projectId: copenhagen.id, name: "Parkvej 18", address: "Parkvej 18, 2100 København Ø", addressId: null, addressParts: null, registryId: null, kind: "residential", location: null, notes: null, driverInstructions: null, serviceWindow: null, status: "active" }

const bare: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }
const projectRecord = recordFrom(projectAdapter, copenhagen, { ...bare})
const base: ServerRecordsState = new Map([
  ["configure.organization", loaded({ records: [projectRecord], serverIds: new Map([[projectRecord.id, copenhagen.id]]) }, 1)],
])
const parkvejRecord = recordFrom(propertyAdapter, parkvej, { ...bare, resolve: resolverOver(base) })
const state: ServerRecordsState = new Map([...base, ["customers.properties", loaded({ records: [parkvejRecord], serverIds: new Map([[parkvejRecord.id, parkvej.id]]) }, 1)]])
const context: MappingContext = { ...bare, resolve: resolverOver(state) }

const fieldIdsOf = (schema: BusinessFormSchema) => schema.sections.flatMap((section) => section.fields.map((field) => field.id))
const requiredOf = (schema: BusinessFormSchema) => schema.sections.flatMap((section) => section.fields.filter((field) => field.required).map((field) => field.id))
const fieldOf = (schema: BusinessFormSchema, id: string) => schema.sections.flatMap((section) => section.fields).find((field) => field.id === id)

describe("the property form on the Pilot", () => {
  test("tells the driver's instructions apart from the office's own conditions", () => {
    assert.equal(fieldOf(PROPERTY_FORM, "driverInstructions")?.description, "Shown to the driver at the stop.")
    assert.equal(fieldOf(PROPERTY_FORM, "specialConditions")?.description, "The office's own; never shown to a driver.")
  })

  test("offers what the wire carries — the point as two numbers — and nothing it would drop", () => {
    assert.deepEqual(fieldIdsOf(PROPERTY_FORM), ["projectId", "displayName", "addressId", "serviceAddress", "registryId", "propertyType", "latitude", "longitude", "specialConditions", "driverInstructions", "serviceWindowStart", "serviceWindowEnd"])
    assert.deepEqual(requiredOf(PROPERTY_FORM), ["projectId", "displayName", "serviceAddress", "propertyType"], "a property is registered before it is geocoded")
  })

  test("what it makes is a create body the contract accepts, and the edit holds the project and opens on the record's values", () => {
    const made = createPropertyRecord({ projectId: projectRecord.id, displayName: "Ryesgade 3", serviceAddress: "Ryesgade 3, 2200 København N", registryId: "", propertyType: "mixed", latitude: "55.6931", longitude: "12.5667", specialConditions: "" }, { now: 1 })
    assert.equal(made.name, "Ryesgade 3")
    assert.deepEqual(made.projectIds, [projectRecord.id])
    assert.ok(PropertyCreate.safeParse(propertyAdapter.toCreateBody?.(made, context)).success)
    assert.equal(fieldOf(PROPERTY_EDIT_FORM, "projectId")?.readOnly, true)
    assert.deepEqual(fieldIdsOf(PROPERTY_EDIT_FORM), fieldIdsOf(PROPERTY_FORM))
    const values = formValuesOf(PROPERTY_EDIT_FORM, parkvejRecord)
    assert.equal(values.displayName, "Parkvej 18")
    const edited = updatedRecord(parkvejRecord, { ...values, displayName: "Parkvej 18A" }, PROPERTY_EDIT_FORM.nameField ?? "displayName")
    assert.equal(edited.id, parkvejRecord.id)
    assert.equal(edited.name, "Parkvej 18A")
    assert.deepEqual(propertyAdapter.toPatchBody?.(parkvejRecord, edited, context), { name: "Parkvej 18A" })
  })
})
