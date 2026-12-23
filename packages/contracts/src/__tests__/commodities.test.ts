// Commodity sales on the wire (M25 of #293): a grade, a bale, a station's
// commodity stock and a sales contract with its price chain.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { ENDS_AFTER_IT_STARTS } from "@waste/domain/periods"

import { Bale, BaleCreate, BaleListQuery, BalePatch, BaleVoid, CommodityGrade, CommodityGradeCreate, CommodityGradePatch, CommodityStock, SalesContract, SalesContractCancel, SalesContractCreate, SalesContractPatch, SalesContractPriceChange } from "../commodities"
import { refusal, refusesWhatTheServerOwns } from "./expect"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"
const STAMPS = { id: ID, createdAt: "2026-12-11T08:00:00.000Z", updatedAt: "2026-12-11T08:00:00.000Z" }

describe("a grade", () => {
  const create = { code: "occ-11", name: "OCC 11", wasteFractionId: ID }

  test("is a code, a name and the fraction it is sorted from, active unless said", () => {
    assert.deepEqual(CommodityGradeCreate.parse(create), { ...create, status: "active" })
    refusesWhatTheServerOwns(CommodityGradeCreate, create)
    assert.equal(CommodityGradeCreate.safeParse({ ...create, code: "OCC 11" }).success, false, "the code is a slug")
  })

  test("is renamed or retired, and its code and fraction are what it is", () => {
    assert.deepEqual(CommodityGradePatch.parse({ status: "inactive" }), { status: "inactive" })
    assert.equal(CommodityGradePatch.safeParse({ code: "occ-12" }).success, false)
    assert.equal(CommodityGradePatch.safeParse({ wasteFractionId: OTHER }).success, false)
    assert.equal(CommodityGradePatch.safeParse({}).success, false)
  })

  test("reads as stored", () => {
    const grade = { ...STAMPS, ...create, status: "active" }
    assert.deepEqual(CommodityGrade.parse(grade), grade)
  })
})

describe("a bale", () => {
  const create = { projectId: ID, unloadingStationId: ID, gradeId: OTHER, netKg: 480, baledAt: "2026-12-11T09:30:00.000Z" }

  test("is so many kilograms of a grade pressed at a station for a project, standing where the yard says", () => {
    assert.deepEqual(BaleCreate.parse(create), create)
    assert.equal(BaleCreate.parse({ ...create, location: "Bay 3" }).location, "Bay 3")
    refusesWhatTheServerOwns(BaleCreate, create)
    assert.deepEqual(refusal(BaleCreate.safeParse({ ...create, netKg: 0 })).map((issue) => issue.path), ["netKg"])
    assert.deepEqual(refusal(BaleCreate.safeParse({ ...create, number: 7 })).map((issue) => issue.path), [""], "the number is the server's")
  })

  test("is re-weighed or moved, its location cleared; the grade, the station and when it was pressed are the bale's", () => {
    assert.deepEqual(BalePatch.parse({ netKg: 470, location: null }), { netKg: 470, location: null })
    for (const field of ["gradeId", "unloadingStationId", "projectId"]) assert.equal(BalePatch.safeParse({ [field]: OTHER }).success, false, field)
    assert.equal(BalePatch.safeParse({ baledAt: create.baledAt }).success, false)
    assert.equal(BalePatch.safeParse({}).success, false)
  })

  test("is voided saying why", () => {
    assert.equal(BaleVoid.safeParse({}).success, false)
    assert.equal(BaleVoid.parse({ reason: "Pressed twice" }).reason, "Pressed twice")
  })

  test("reads with its grade's fraction and how it stands", () => {
    const bale = { ...STAMPS, ...create, number: 7, wasteFractionId: OTHER, location: null, note: null, status: "in-stock", voidedAt: null, voidReason: null }
    assert.deepEqual(Bale.parse(bale), bale)
    assert.equal(BaleListQuery.safeParse({ status: "shipped" }).success, false, "shipped joins with the shipment")
  })
})

describe("a station's commodity stock", () => {
  test("is a row per project and grade: the bales standing and their kilograms", () => {
    const stock = { unloadingStationId: ID, rows: [{ projectId: ID, gradeId: OTHER, wasteFractionId: ID, bales: 3, netKg: 1_420 }] }
    assert.deepEqual(CommodityStock.parse(stock), stock)
  })
})

describe("a sales contract", () => {
  const create = { projectId: ID, customerId: OTHER, gradeId: ID, quantityKg: 240_000, pricePerTonneMinor: 85_000, validFrom: "2027-01-01", validTo: "2028-01-01" }

  test("sells a grade to a buyer over a period at a first price per tonne", () => {
    assert.deepEqual(SalesContractCreate.parse(create), create)
    assert.equal(SalesContractCreate.parse({ ...create, validTo: undefined }).validTo, undefined, "open ended")
    refusesWhatTheServerOwns(SalesContractCreate, create)
    assert.deepEqual(refusal(SalesContractCreate.safeParse({ ...create, validTo: "2027-01-01" })), [{ path: "validTo", message: ENDS_AFTER_IT_STARTS }])
    assert.equal(SalesContractCreate.safeParse({ ...create, pricePerTonneMinor: -1 }).success, false, "a price below zero is the owner's question")
  })

  test("changes its kilograms, terms and end; its start, buyer, grade and price are not a patch", () => {
    assert.deepEqual(SalesContractPatch.parse({ validTo: null, reference: null }), { validTo: null, reference: null })
    for (const [field, value] of [["validFrom", "2027-02-01"], ["customerId", ID], ["gradeId", OTHER], ["pricePerTonneMinor", 1]] as const)
      assert.equal(SalesContractPatch.safeParse({ [field]: value }).success, false, field)
  })

  test("changes its price from a day, and is cancelled saying why", () => {
    assert.deepEqual(SalesContractPriceChange.parse({ validFrom: "2027-04-01", pricePerTonneMinor: 90_000 }), { validFrom: "2027-04-01", pricePerTonneMinor: 90_000 })
    assert.equal(SalesContractPriceChange.safeParse({ validFrom: "2027-04-01" }).success, false)
    assert.equal(SalesContractCancel.safeParse({}).success, false)
  })

  test("reads with its currency and its price chain", () => {
    const contract = {
      ...STAMPS,
      projectId: ID,
      number: 3,
      customerId: OTHER,
      gradeId: ID,
      quantityKg: 240_000,
      currency: "DKK",
      reference: null,
      terms: null,
      status: "open",
      cancelReason: null,
      validFrom: "2027-01-01",
      validTo: null,
      prices: [
        { id: ID, pricePerTonneMinor: 85_000, validFrom: "2027-01-01", validTo: "2027-04-01" },
        { id: OTHER, pricePerTonneMinor: 90_000, validFrom: "2027-04-01", validTo: null },
      ],
    }
    assert.deepEqual(SalesContract.parse(contract), contract)
  })
})
