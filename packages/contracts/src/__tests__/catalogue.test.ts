import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { WASTE_CODE_SHAPE } from "@waste/domain/registry/waste-code"

import { ContainerType, ContainerTypeCreate, ContainerTypePatch, ServiceFrequency, ServiceFrequencyCreate, ServiceFrequencyPatch, WasteFraction, WasteFractionCreate, WasteFractionPatch } from "../catalogue"
import { refusal, refusesAnEmptyPatch, refusesWhatTheServerOwns } from "./expect"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"
const STAMPS = { createdAt: "2026-09-24T13:41:00.000Z", updatedAt: "2026-09-24T13:41:00.000Z" }

const fraction = { id: ID, key: "hard-plastic", name: "Hard plastic", wasteCode: "150102", treatment: "recycling", densityKgPerCubicMetre: 40, hazardous: false, ...STAMPS }
const containerType = { id: ID, name: "240 L two-wheeled", volumeLitres: 240, serviceSeconds: 30, ...STAMPS }
const frequency = {
  id: ID,
  projectId: OTHER,
  name: "Every other week",
  description: "Collected on the even weeks of the calendar.",
  collectionsPerWeek: 1,
  weeksBetween: 2,
  daysBetween: null,
  ...STAMPS,
}

describe("WasteFraction", () => {
  test("is the row on the wire: the slug the system quotes and the name a person reads", () => {
    assert.deepEqual(WasteFraction.parse(fraction), fraction)
  })

  test("holds the key to a lowercase slug, so two rows cannot differ by case or spacing alone", () => {
    for (const key of ["residual", "food", "glass2", "hard-plastic", "wood-and-branches"]) {
      assert.equal(WasteFraction.parse({ ...fraction, key }).key, key, key)
    }
    for (const key of ["Residual", "hard plastic", "hard_plastic", "-food", "food-", "food--waste", "", "x".repeat(51)]) {
      assert.equal(WasteFraction.safeParse({ ...fraction, key }).success, false, JSON.stringify(key))
    }
  })
})

describe("WasteFractionCreate and WasteFractionPatch", () => {
  test("take the key and the name, and mint nothing", () => {
    assert.deepEqual(WasteFractionCreate.parse({ key: "food", name: "Food waste" }), { key: "food", name: "Food waste" })
    refusesWhatTheServerOwns(WasteFractionCreate, { key: "food", name: "Food waste" })
    for (const key of ["key", "name"]) {
      const body: Record<string, unknown> = { key: "food", name: "Food waste" }
      delete body[key]
      assert.deepEqual(refusal(WasteFractionCreate.safeParse(body)).map((issue) => issue.path), [key])
    }
  })

  test("rename the fraction, and refuse an empty patch or a new key: the slug the system quotes is set once", () => {
    assert.deepEqual(WasteFractionPatch.parse({ name: "Food" }), { name: "Food" })
    refusesAnEmptyPatch(WasteFractionPatch)
    assert.match(refusal(WasteFractionPatch.safeParse({ name: "Food", key: "food-waste" }))[0].message, /key/)
    assert.equal(WasteFractionPatch.safeParse({ name: "  " }).success, false)
  })

  test("take the waste code as the European List of Waste prints it compact, or none, and a patch clears it with a null (#291 slice 29)", () => {
    assert.deepEqual(WasteFractionCreate.parse({ key: "food", name: "Food waste", wasteCode: "200108" }), { key: "food", name: "Food waste", wasteCode: "200108" })
    assert.deepEqual(WasteFractionPatch.parse({ wasteCode: "200121*" }), { wasteCode: "200121*" })
    assert.deepEqual(WasteFractionPatch.parse({ wasteCode: null }), { wasteCode: null })
    assert.equal(WasteFraction.parse({ ...fraction, wasteCode: null }).wasteCode, null)
  })

  test("a fraction's hazardous flag is set on create and moved by a patch, never false beside a starred code (O18 of #290)", () => {
    assert.equal(WasteFraction.parse({ ...fraction, hazardous: true }).hazardous, true)
    assert.equal(WasteFraction.safeParse({ ...fraction, hazardous: undefined }).success, false, "the row always says")
    assert.deepEqual(WasteFractionCreate.parse({ key: "batteries", name: "Batteries", wasteCode: "200133*" }), { key: "batteries", name: "Batteries", wasteCode: "200133*" })
    assert.equal(WasteFractionCreate.parse({ key: "asbestos", name: "Asbestos", hazardous: true }).hazardous, true)
    assert.deepEqual(WasteFractionPatch.parse({ hazardous: false }), { hazardous: false })
    for (const body of [{ key: "batteries", name: "Batteries", wasteCode: "200133*", hazardous: false }]) {
      const [issue] = refusal(WasteFractionCreate.safeParse(body))
      assert.equal(issue.path, "hazardous")
      assert.equal(issue.message, "A waste code with an asterisk is a hazardous entry of the list: the fraction is hazardous")
    }
    assert.deepEqual(refusal(WasteFractionPatch.safeParse({ wasteCode: "200133*", hazardous: false })).map((issue) => issue.path), ["hazardous"])
    assert.equal(WasteFractionPatch.safeParse({ wasteCode: "200301", hazardous: false }).success, true)
  })

  test("a fraction's treatment is the domain's list or none, set on create and moved or cleared by a patch (M13 of #293)", () => {
    assert.equal(WasteFraction.parse({ ...fraction, treatment: null }).treatment, null)
    assert.equal(WasteFractionCreate.parse({ key: "food", name: "Food waste", treatment: "recycling" }).treatment, "recycling")
    assert.deepEqual(WasteFractionPatch.parse({ treatment: null }), { treatment: null })
  })

  test("a fraction's density is a whole number of kg a cubic metre, 1 to 2000, or none (O10 of #290)", () => {
    assert.equal(WasteFraction.parse({ ...fraction, densityKgPerCubicMetre: null }).densityKgPerCubicMetre, null)
    assert.equal(WasteFractionCreate.parse({ key: "glass", name: "Glass", densityKgPerCubicMetre: 300 }).densityKgPerCubicMetre, 300)
    for (const density of [0, 2001, 12.5]) assert.deepEqual(refusal(WasteFractionPatch.safeParse({ densityKgPerCubicMetre: density })).map((issue) => issue.path), ["densityKgPerCubicMetre"], String(density))
    assert.deepEqual(WasteFractionPatch.parse({ densityKgPerCubicMetre: null }), { densityKgPerCubicMetre: null })
    assert.equal(WasteFractionPatch.safeParse({ treatment: "landfill" }).success, false)
    for (const wasteCode of ["20 01 08", "2001080", "210101", "food"]) {
      const refused = refusal(WasteFractionPatch.safeParse({ wasteCode }))
      assert.deepEqual([refused[0]?.path, refused[0]?.message], ["wasteCode", WASTE_CODE_SHAPE], wasteCode)
    }
  })
})

describe("ContainerType", () => {
  test("is the row on the wire, the volume null where nobody recorded one", () => {
    assert.deepEqual(ContainerType.parse(containerType), containerType)
    assert.deepEqual(ContainerType.parse({ ...containerType, volumeLitres: null }), { ...containerType, volumeLitres: null })
    // O10 of #290: the seconds an emptying takes at the kerb, 1 to 3600, or none.
    assert.deepEqual(ContainerType.parse({ ...containerType, serviceSeconds: null }), { ...containerType, serviceSeconds: null })
    for (const seconds of [0, 3601]) assert.deepEqual(refusal(ContainerTypePatch.safeParse({ serviceSeconds: seconds })).map((issue) => issue.path), ["serviceSeconds"], String(seconds))
  })

  test("takes whole positive litres and nothing else: zero is not a volume", () => {
    for (const volumeLitres of [0, -240, 240.5, "240"]) {
      assert.equal(ContainerType.safeParse({ ...containerType, volumeLitres }).success, false, JSON.stringify(volumeLitres))
    }
  })
})

describe("ContainerTypeCreate and ContainerTypePatch", () => {
  test("take the name, leave the volume out for null, and mint nothing", () => {
    assert.deepEqual(ContainerTypeCreate.parse({ name: "660 L four-wheeled" }), { name: "660 L four-wheeled" })
    assert.deepEqual(ContainerTypeCreate.parse({ name: "660 L", volumeLitres: null }), { name: "660 L", volumeLitres: null })
    refusesWhatTheServerOwns(ContainerTypeCreate, { name: "660 L four-wheeled" })
    assert.deepEqual(refusal(ContainerTypeCreate.safeParse({ volumeLitres: 660 })).map((issue) => issue.path), ["name"])
  })

  test("clear the volume with null, and refuse an empty patch", () => {
    assert.deepEqual(ContainerTypePatch.parse({ volumeLitres: null }), { volumeLitres: null })
    refusesAnEmptyPatch(ContainerTypePatch)
  })
})

describe("ServiceFrequency", () => {
  test("is the definition on the wire: a rate, at most one interval, and the project it belongs to", () => {
    assert.deepEqual(ServiceFrequency.parse(frequency), frequency)
    const onDemand = { ...frequency, description: null, collectionsPerWeek: null, weeksBetween: null, daysBetween: null }
    assert.deepEqual(ServiceFrequency.parse(onDemand), onDemand)
  })

  test("holds the shape rule: no interval without a rate, and never both intervals", () => {
    assert.equal(ServiceFrequency.safeParse({ ...frequency, collectionsPerWeek: null }).success, false)
    assert.equal(ServiceFrequency.safeParse({ ...frequency, daysBetween: 3 }).success, false)
    assert.equal(ServiceFrequency.safeParse({ ...frequency, weeksBetween: 0 }).success, false)
  })
})

describe("ServiceFrequencyCreate and ServiceFrequencyPatch", () => {
  const body = { projectId: OTHER, name: "Weekly", collectionsPerWeek: 1 }

  test("take the project and the name, read an absent rate as on demand, and mint nothing", () => {
    assert.deepEqual(ServiceFrequencyCreate.parse(body), body)
    assert.deepEqual(ServiceFrequencyCreate.parse({ projectId: OTHER, name: "On demand" }), { projectId: OTHER, name: "On demand" })
    refusesWhatTheServerOwns(ServiceFrequencyCreate, body)
    for (const key of ["projectId", "name"]) {
      const without: Record<string, unknown> = { ...body }
      delete without[key]
      assert.deepEqual(refusal(ServiceFrequencyCreate.safeParse(without)).map((issue) => issue.path), [key])
    }
  })

  test("refuse a create whose interval has no rate, an absent rate being the null the row will hold", () => {
    assert.deepEqual(refusal(ServiceFrequencyCreate.safeParse({ projectId: OTHER, name: "Fortnightly", weeksBetween: 2 })), [
      { path: "", message: "Give collectionsPerWeek with at most one of weeksBetween and daysBetween, or none of the three (on demand)" },
    ])
    assert.equal(ServiceFrequencyCreate.safeParse({ ...body, weeksBetween: 2, daysBetween: 3 }).success, false)
  })

  test("patch the fields given, refuse an empty patch, and never take the project", () => {
    assert.deepEqual(ServiceFrequencyPatch.parse({ weeksBetween: 2 }), { weeksBetween: 2 })
    assert.deepEqual(ServiceFrequencyPatch.parse({ description: null }), { description: null })
    refusesAnEmptyPatch(ServiceFrequencyPatch)
    assert.equal(ServiceFrequencyPatch.safeParse({ weeksBetween: 2, daysBetween: 3 }).success, false)
    assert.match(refusal(ServiceFrequencyPatch.safeParse({ name: "Weekly", projectId: OTHER }))[0].message, /projectId/)
  })
})
