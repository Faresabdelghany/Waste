import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { Property, PropertyCreate, PropertyListQuery, PropertyPatch } from "../properties"
import { refusal, refusesAnEmptyPatch, refusesWhatTheServerOwns } from "./expect"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"
const STAMPS = { createdAt: "2026-09-24T13:41:00.000Z", updatedAt: "2026-09-24T13:41:00.000Z" }
const POINT = { type: "Point", coordinates: [12.5683, 55.6761] }
/** The same point with an altitude: what a flat column refuses with 22023 after the write, and the contracts refuse first (#101). */
const LIFTED = { type: "Point", coordinates: [12.5683, 55.6761, 10] }

/** An address register's id: a UUID of the register's, not a v7 of this system's. */
const DAR_ID = "0a3f50a0-75ba-32b8-e044-0003ba298018"

const property = {
  id: ID,
  projectId: OTHER,
  name: "Parkvej 18",
  address: "Parkvej 18, 2000 Frederiksberg",
  addressId: DAR_ID,
  addressParts: { streetName: "Parkvej", houseNumber: "18", floor: null, door: null, postcode: "2000", postTown: "Frederiksberg", municipalityCode: "0147" },
  registryId: "4001234567",
  kind: "residential",
  location: POINT,
  notes: "Gate code at the caretaker.",
  driverInstructions: "Gate code 4711; the bins stand behind the garage.",
  serviceWindow: { from: "07:00", to: "12:00" },
  status: "active",
  ...STAMPS,
}

describe("Property", () => {
  test("is the service address, with the point it was geocoded to", () => {
    assert.deepEqual(Property.parse(property), property)
    const ungeocoded = { ...property, location: null, addressId: null, addressParts: null, registryId: null, notes: null, driverInstructions: null }
    assert.deepEqual(Property.parse(ungeocoded), ungeocoded)
  })

  test("takes the address as prose and the location as GeoJSON, and refuses anything else", () => {
    assert.equal(Property.safeParse({ ...property, address: "" }).success, false)
    assert.equal(Property.safeParse({ ...property, location: { type: "Point", coordinates: [200, 55] } }).success, false)
    assert.equal(Property.safeParse({ ...property, location: [12.5683, 55.6761] }).success, false)
    assert.equal(Property.safeParse({ ...property, kind: "house" }).success, false)
  })

  test("holds its point flat: a third ordinate is refused at the coordinates, on the resource, the create and the patch alike (#101)", () => {
    assert.deepEqual(refusal(Property.safeParse({ ...property, location: LIFTED })).map((issue) => issue.path), ["location.coordinates"])
    const body = { projectId: OTHER, name: "Parkvej 18", address: "Parkvej 18, 2000 Frederiksberg", kind: "residential", location: LIFTED }
    assert.deepEqual(refusal(PropertyCreate.safeParse(body)).map((issue) => issue.path), ["location.coordinates"])
    assert.deepEqual(refusal(PropertyPatch.safeParse({ location: LIFTED })).map((issue) => issue.path), ["location.coordinates"])
    assert.equal(PropertyCreate.safeParse({ ...body, location: POINT }).success, true)
  })
})

describe("PropertyCreate and PropertyPatch", () => {
  const body = { projectId: OTHER, name: "Parkvej 18", address: "Parkvej 18, 2000 Frederiksberg", kind: "residential" }

  test("default a new property to active, and say so in the schema", () => {
    assert.deepEqual(PropertyCreate.parse(body), { ...body, status: "active" })
    assert.match(PropertyCreate.shape.status.description ?? "", /active/)
  })

  test("need the project, the name, the address and the kind, and mint nothing", () => {
    for (const key of ["projectId", "name", "address", "kind"]) {
      const without: Record<string, unknown> = { ...body }
      delete without[key]
      assert.deepEqual(refusal(PropertyCreate.safeParse(without)).map((issue) => issue.path), [key])
    }
    refusesWhatTheServerOwns(PropertyCreate, body)
  })

  test("take the address typed or as the address register's id, one of the two (#291 C13)", () => {
    const { address: _typed, ...found } = { ...body, addressId: DAR_ID.toUpperCase() }
    assert.equal(PropertyCreate.parse(found).addressId, DAR_ID, "the register's id is read lowercase")
    assert.equal(PropertyCreate.parse(found).address, undefined)
    assert.deepEqual(refusal(PropertyCreate.safeParse({ ...body, addressId: DAR_ID })), [{ path: "addressId", message: "Give the address typed, or the address register's addressId, not both" }])
    assert.deepEqual(refusal(PropertyCreate.safeParse({ ...found, addressId: "Parkvej 18" })).map((issue) => issue.path), ["addressId"])
    assert.deepEqual(PropertyPatch.parse({ addressId: DAR_ID }), { addressId: DAR_ID })
    assert.deepEqual(PropertyPatch.parse({ addressId: null }), { addressId: null }, "null lets the register's id go")
    assert.deepEqual(PropertyPatch.parse({ address: "Parkvej 20", addressId: null }), { address: "Parkvej 20", addressId: null })
    assert.deepEqual(refusal(PropertyPatch.safeParse({ address: "Parkvej 20", addressId: DAR_ID })).map((issue) => issue.path), ["addressId"])
  })

  test("a patch clears an optional field with a null, and never carries the project", () => {
    assert.deepEqual(PropertyPatch.parse({ location: POINT }), { location: POINT })
    assert.deepEqual(PropertyPatch.parse({ notes: null }), { notes: null })
    assert.deepEqual(PropertyPatch.parse({ driverInstructions: null }), { driverInstructions: null }, "the driver's instructions are cleared with a null")
    refusesAnEmptyPatch(PropertyPatch)
    assert.match(refusal(PropertyPatch.safeParse({ name: "x", projectId: OTHER }))[0].message, /projectId/)
  })
})

describe("the list query of a property", () => {
  test("filters by project, on top of a page", () => {
    assert.deepEqual(PropertyListQuery.parse({}), { limit: 50 })
    assert.deepEqual(PropertyListQuery.parse({ projectId: OTHER, limit: "25" }), { projectId: OTHER, limit: 25 })
  })
})
