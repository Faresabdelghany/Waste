// Commodity sales on the adapter (M25 of #293, #413), part a: a Grade is the
// seventh kind of Master data, sorted from a fraction set once; a Bale is
// pressed at a station on the project's clock and moves by its void alone; a
// Sales Contract is typed in the project's currency and spells its end as the
// last day in force. The bodies are held against the contracts' own zod
// schemas, and the commands each status offers are the domain's.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  BaleCreate,
  BalePatch,
  BaleVoid,
  CommodityGradeCreate,
  CommodityGradePatch,
  SalesContractCancel,
  SalesContractCreate,
  SalesContractPatch,
  SalesContractPriceChange,
  type Bale,
  type CommodityGrade,
  type SalesContract,
} from "@waste/contracts/commodities"

import type { BusinessRecord } from "../../data/business-modules"
import { BALE_STATION_FIELD, baleCommandsOffered, CANCEL_CONTRACT, NO_TRANSFER_STATION, CHANGE_PRICE, contractCommandsOffered, VOID_BALE, wholeKilograms } from "../../data/commodities"
import { createMasterDataRecord, masterDataKindOf } from "../../data/master-data"
import { isLocalRefusal, type LocalRefusal } from "@/lib/records/fields"
import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "../records/adapter"
import { BALE_SET_ONCE, baleAdapter, commodityStockLine, GIVE_THE_NET, GIVE_WHEN_PRESSED } from "../records/bales"
import { commodityGradeAdapter, masterDataModule } from "../records/master-data"
import { isServerBacked } from "../records/modules"
import { CONTRACT_SET_ONCE, PRICE_BY_CHANGE, priceLine, priceRefusal, salesContractAdapter } from "../records/sales-contracts"
import { stockLine } from "../records/haul-out"

const STAMPS = { createdAt: "2026-10-20T09:00:00.000Z", updatedAt: "2026-10-21T09:30:00.000Z" }
const SERVER = {
  project: "01a0d2a4-a280-7002-8000-000000000001",
  fraction: "01a0d2a4-a280-7003-8000-000000000001",
  station: "01a0d2a4-a280-7012-8000-000000000001",
  grade: "01a0d2a4-a280-7090-8000-000000000001",
  customer: "01a0d2a4-a280-7004-8000-000000000001",
}
const WEB = { project: "project-kystbyen", fraction: "waste-fraction-plastic", station: "station-omlast", grade: "commodity-grade-hdpe", customer: "customer-buyer" }

const projectRow: BusinessRecord = {
  id: WEB.project,
  name: "Kystbyen",
  context: "",
  status: "Active",
  updated: "",
  freshness: "",
  source: "",
  owner: "",
  value: "",
  description: "",
  facts: {},
  related: [],
  submittedValues: { timezone: "Europe/Copenhagen", currency: "DKK" },
}
const byWeb = new Map<string, string>(Object.entries(WEB).map(([key, webId]) => [webId, SERVER[key as keyof typeof SERVER]]))
const context: MappingContext = {
  resolve: {
    ...NOTHING_RESOLVED,
    serverIdOf: (webId) => byWeb.get(webId),
    byServerId: (serverId) => (serverId === SERVER.project ? projectRow : undefined),
  },
  now: new Date("2026-10-29T09:00:00Z"),
  today: () => "2026-10-29",
}
const refusalOf = (answer: unknown): LocalRefusal => {
  assert.ok(isLocalRefusal(answer), `expected a refusal, got ${JSON.stringify(answer)}`)
  return answer
}

describe("a grade as master data", () => {
  const grade: CommodityGrade = { id: SERVER.grade, ...STAMPS, code: "hdpe-natural", name: "HDPE natural", wasteFractionId: SERVER.fraction, status: "active" }

  test("is the master data's seventh kind, its fraction set once and its code a key", () => {
    assert.equal(masterDataModule.resources.at(-1), commodityGradeAdapter, "after the fractions it is sorted from")
    const record = recordFrom(commodityGradeAdapter, grade, context)
    assert.equal(masterDataKindOf(record), "commodity-grade")
    assert.equal(record.facts.Code, "hdpe-natural")

    const made = createMasterDataRecord("commodity-grade", { name: "PET clear", key: "pet-clear", wasteFractionId: WEB.fraction }, { now: 1, actorName: "Olivia Larsen", lookups: { projectName: () => undefined, containerTypeName: () => undefined } })
    const body = commodityGradeAdapter.toCreateBody?.(made, context)
    assert.deepEqual(CommodityGradeCreate.parse(body), { code: "pet-clear", name: "PET clear", wasteFractionId: SERVER.fraction, status: "active" })
    const unsorted = createMasterDataRecord("commodity-grade", { name: "PET clear", key: "pet-clear" }, { now: 1, actorName: "Olivia Larsen", lookups: { projectName: () => undefined, containerTypeName: () => undefined } })
    assert.equal(refusalOf(commodityGradeAdapter.toCreateBody?.(unsorted, context)).path, "wasteFractionId")
  })

  test("is renamed and retired by its edit, never moved to another fraction or code", () => {
    const before = recordFrom(commodityGradeAdapter, grade, context)
    const edit = (values: Record<string, string>) => ({ ...before, submittedValues: { ...before.submittedValues, ...values } })
    assert.deepEqual(CommodityGradePatch.parse(commodityGradeAdapter.toPatchBody?.(before, edit({ name: "HDPE natural, baled", status: "inactive" }), context)), { name: "HDPE natural, baled", status: "inactive" })
    assert.equal(refusalOf(commodityGradeAdapter.toPatchBody?.(before, edit({ wasteFractionId: "waste-fraction-other" }), context)).path, "wasteFractionId")
    assert.equal(refusalOf(commodityGradeAdapter.toPatchBody?.(before, edit({ key: "hdpe" }), context)).path, "key")
  })
})

describe("a bale on the adapter", () => {
  const bale: Bale = {
    id: "01a0d2a4-a280-7091-8000-000000000001",
    ...STAMPS,
    projectId: SERVER.project,
    number: 7,
    unloadingStationId: SERVER.station,
    gradeId: SERVER.grade,
    wasteFractionId: SERVER.fraction,
    netKg: 480,
    baledAt: "2026-10-28T13:30:00.000Z",
    location: "Bay 3",
    note: null,
    status: "in-stock",
    voidedAt: null,
    voidReason: null,
  }

  test("reads as its number, its grade and net, pressed on the project's clock", () => {
    assert.ok(isServerBacked("resources", "bales"))
    const record = recordFrom(baleAdapter, bale, context)
    assert.equal(record.name, "BL-7")
    assert.equal(record.status, "In stock")
    assert.equal(record.facts.Pressed, "2026-10-28 14:30", "Copenhagen's clock, an hour ahead in October")
    assert.equal(record.facts.Location, "Bay 3")
    assert.equal(record.submittedValues?.baledAt, "2026-10-28T14:30")
    // Read back under the form's station field, so an edit keeps it.
    assert.equal(record.submittedValues?.transferStationId, `station-${SERVER.station}`)
    const voided = recordFrom(baleAdapter, { ...bale, status: "voided", voidedAt: "2026-10-29T08:00:00.000Z", voidReason: "Pressed on the wrong grade" }, context)
    assert.equal(voided.status, "Voided")
    assert.equal(voided.description, "Voided: Pressed on the wrong grade")
  })

  test("is pressed with the body the contract takes, the instant the project's", () => {
    const typed: BusinessRecord = { ...projectRow, id: "bales-1", name: "", projectIds: [WEB.project], submittedValues: { projectId: WEB.project, transferStationId: WEB.station, gradeId: WEB.grade, netKg: "480", baledAt: "2026-10-28T14:30", location: "Bay 3" } }
    assert.deepEqual(BaleCreate.parse(baleAdapter.toCreateBody?.(typed, context)), {
      projectId: SERVER.project,
      unloadingStationId: SERVER.station,
      gradeId: SERVER.grade,
      netKg: 480,
      baledAt: "2026-10-28T13:30:00.000Z",
      location: "Bay 3",
    })
    const without = (values: Record<string, string>) => ({ ...typed, submittedValues: { ...typed.submittedValues, ...values } })
    assert.equal(refusalOf(baleAdapter.toCreateBody?.(without({ netKg: "48.5" }), context)).message, GIVE_THE_NET)
    assert.equal(refusalOf(baleAdapter.toCreateBody?.(without({ netKg: "0" }), context)).message, GIVE_THE_NET)
    assert.equal(refusalOf(baleAdapter.toCreateBody?.(without({ baledAt: "" }), context)).message, GIVE_WHEN_PRESSED)
    assert.equal(refusalOf(baleAdapter.toCreateBody?.(without({ gradeId: "" }), context)).path, "gradeId")
  })

  test("is re-weighed and moved by its edit, never moved off its station, grade or time", () => {
    const before = recordFrom(baleAdapter, bale, context)
    const edit = (values: Record<string, string>) => ({ ...before, submittedValues: { ...before.submittedValues, ...values } })
    assert.deepEqual(BalePatch.parse(baleAdapter.toPatchBody?.(before, edit({ netKg: "470", location: "" }), context)), { netKg: 470, location: null })
    assert.equal(baleAdapter.toPatchBody?.(before, edit({}), context), null)
    for (const key of ["transferStationId", "gradeId", "baledAt"]) assert.equal(refusalOf(baleAdapter.toPatchBody?.(before, edit({ [key]: "x" }), context)).message, BALE_SET_ONCE)
  })

  test("is voided saying why, offered only while it stands", () => {
    assert.deepEqual(baleCommandsOffered("in-stock"), [VOID_BALE])
    assert.deepEqual(baleCommandsOffered("voided"), [])
    const record = recordFrom(baleAdapter, bale, context)
    const toBody = baleAdapter.commands?.[VOID_BALE]?.toBody
    assert.deepEqual(BaleVoid.parse(toBody?.({ reason: "Counted twice" }, record, context)), { reason: "Counted twice" })
    assert.equal(refusalOf(toBody?.({ reason: " " }, record, context)).path, "reason")
  })

  test("is counted out of the station's loose stock, and a station's bales read by count and weight", () => {
    assert.equal(stockLine({ inKg: 10_000, outKg: 0, baledKg: 970, adjustedKg: 0, onHandKg: 9_030, rejectedKg: 0 }), "9,030 kg on hand · in 10,000 kg · out 0 kg · baled 970 kg")
    assert.equal(commodityStockLine({ bales: 2, netKg: 970 }), "2 bales · 970 kg")
    assert.equal(commodityStockLine({ bales: 1, netKg: 480 }), "1 bale · 480 kg")
    assert.equal(wholeKilograms(" 480 "), 480)
    assert.equal(wholeKilograms("2147483648"), undefined)
  })
})

describe("a sales contract on the adapter", () => {
  const contract: SalesContract = {
    id: "01a0d2a4-a280-7092-8000-000000000001",
    ...STAMPS,
    projectId: SERVER.project,
    number: 3,
    customerId: SERVER.customer,
    gradeId: SERVER.grade,
    quantityKg: 40_000,
    currency: "DKK",
    reference: "PO-7781",
    terms: null,
    status: "open",
    cancelReason: null,
    validFrom: "2026-10-01",
    validTo: "2027-01-01",
    prices: [
      { id: "01a0d2a4-a280-7093-8000-000000000001", validFrom: "2026-10-01", validTo: "2026-11-15", pricePerTonneMinor: 85_000 },
      { id: "01a0d2a4-a280-7093-8000-000000000002", validFrom: "2026-11-15", validTo: "2027-01-01", pricePerTonneMinor: 90_000 },
    ],
  }

  test("reads as its number, the price in force on the project's day and its prices, each end its last day in", () => {
    assert.ok(isServerBacked("commercial", "sales-contracts"))
    const record = recordFrom(salesContractAdapter, contract, context)
    assert.equal(record.name, "SC-3")
    assert.equal(record.status, "Open")
    assert.match(record.value, /850\.00/, "the first price is in force on 2026-10-29")
    assert.equal(record.facts.Period, "2026-10-01 to 2026-12-31")
    assert.match(priceLine(contract.prices[0]!, "DKK"), /^From 2026-10-01 to 2026-11-14: .*850\.00.*\/t$/)
    assert.equal(record.submittedValues?.lastDay, "2026-12-31")
    assert.equal(record.submittedValues?.price, "850.00")
  })

  test("is made with the body the contract takes, the price in minor units and the end the first day out", () => {
    const typed: BusinessRecord = {
      ...projectRow,
      id: "sales-contracts-1",
      name: "",
      projectIds: [WEB.project],
      submittedValues: { projectId: WEB.project, customerId: WEB.customer, gradeId: WEB.grade, quantityKg: "40000", price: "850.5", validFrom: "2026-10-01", lastDay: "2026-12-31", reference: "PO-7781" },
    }
    assert.deepEqual(SalesContractCreate.parse(salesContractAdapter.toCreateBody?.(typed, context)), {
      projectId: SERVER.project,
      customerId: SERVER.customer,
      gradeId: SERVER.grade,
      quantityKg: 40_000,
      pricePerTonneMinor: 85_050,
      validFrom: "2026-10-01",
      validTo: "2027-01-01",
      reference: "PO-7781",
    })
    const without = (values: Record<string, string>) => ({ ...typed, submittedValues: { ...typed.submittedValues, ...values } })
    assert.equal(refusalOf(salesContractAdapter.toCreateBody?.(without({ price: "850.505" }), context)).message, priceRefusal("DKK"))
    assert.equal(refusalOf(salesContractAdapter.toCreateBody?.(without({ customerId: "" }), context)).path, "customerId")
    assert.equal(refusalOf(salesContractAdapter.toCreateBody?.(without({ quantityKg: "-1" }), context)).path, "quantityKg")
    assert.equal(refusalOf(salesContractAdapter.toCreateBody?.(without({ lastDay: "soon" }), context)).path, "lastDay")
  })

  test("changes its kilograms, terms and end by its edit; its price only from a day", () => {
    const before = recordFrom(salesContractAdapter, contract, context)
    const edit = (values: Record<string, string>) => ({ ...before, submittedValues: { ...before.submittedValues, ...values } })
    assert.deepEqual(SalesContractPatch.parse(salesContractAdapter.toPatchBody?.(before, edit({ quantityKg: "42000", lastDay: "2027-01-31", reference: "" }), context)), { quantityKg: 42_000, validTo: "2027-02-01", reference: null })
    assert.deepEqual(SalesContractPatch.parse(salesContractAdapter.toPatchBody?.(before, edit({ lastDay: "" }), context)), { validTo: null })
    assert.equal(salesContractAdapter.toPatchBody?.(before, edit({}), context), null)
    assert.equal(refusalOf(salesContractAdapter.toPatchBody?.(before, edit({ price: "900.00" }), context)).message, PRICE_BY_CHANGE)
    for (const key of ["customerId", "gradeId", "validFrom"]) assert.equal(refusalOf(salesContractAdapter.toPatchBody?.(before, edit({ [key]: "x" }), context)).message, CONTRACT_SET_ONCE)
  })

  test("offers a price change and a cancel while open, each sending the body its route takes", () => {
    assert.deepEqual(contractCommandsOffered("open"), [CHANGE_PRICE, CANCEL_CONTRACT])
    assert.deepEqual(contractCommandsOffered("cancelled"), [])
    const record = recordFrom(salesContractAdapter, contract, context)
    const change = salesContractAdapter.commands?.[CHANGE_PRICE]?.toBody
    assert.deepEqual(SalesContractPriceChange.parse(change?.({ validFrom: "2026-12-01", price: "910" }, record, context)), { validFrom: "2026-12-01", pricePerTonneMinor: 91_000 })
    assert.equal(refusalOf(change?.({ validFrom: "2026-12-01", price: "nine hundred" }, record, context)).path, "price")
    assert.equal(refusalOf(change?.({ price: "910" }, record, context)).path, "validFrom")
    const cancel = salesContractAdapter.commands?.[CANCEL_CONTRACT]?.toBody
    assert.deepEqual(SalesContractCancel.parse(cancel?.({ reason: "Buyer withdrew" }, record, context)), { reason: "Buyer withdrew" })
  })
})

describe("a bale or a contract the generic create has just minted", () => {
  // business-workspace.tsx mints `<module>-<kind>-<now>` and stamps the form's record kind.
  test("is the adapter's by its kind until the server answers, so its write has a resource", () => {
    assert.equal(baleAdapter.owns({ id: "bales-bale-1797023847189", recordKind: "Bale" } as BusinessRecord), true)
    assert.equal(salesContractAdapter.owns({ id: "sales-contracts-sales-contract-1797023847189", recordKind: "Sales contract" } as BusinessRecord), true)
    assert.equal(baleAdapter.owns({ id: "bale-01a0d2a4-a280-7091-8000-000000000001" } as BusinessRecord), true)
    assert.equal(salesContractAdapter.owns({ id: "sales-contract-01a0d2a4-a280-7091-8000-000000000001" } as BusinessRecord), true)
    assert.equal(baleAdapter.owns({ id: "sales-contracts-sales-contract-1797023847189", recordKind: "Sales contract" } as BusinessRecord), false)
    assert.equal(salesContractAdapter.owns({ id: "bales-bale-1797023847189", recordKind: "Bale" } as BusinessRecord), false)
  })
})

describe("New sales contract's period", () => {
  test("asks for a last day on or after the first in the form's words, and lets a blank last day run on", async () => {
    const { getBusinessFormSchema } = await import("../../data/business-form-schemas")
    const rules = getBusinessFormSchema("commercial", "sales-contracts")?.validationRules ?? []
    assert.deepEqual(rules, [{ type: "date-order", startField: "validFrom", endField: "lastDay", allowSame: true, message: "The last day in force is on or after the first" }])
  })
})

describe("Press bale's station", () => {
  test("is offered transfer stations alone, and says so when the project has none", async () => {
    const { getBusinessFormSchema } = await import("../../data/business-form-schemas")
    const { moduleSpecOfKey } = await import("@/lib/modules/manifest")
    const field = getBusinessFormSchema("resources", "bales")?.sections.flatMap((section) => section.fields).find((candidate) => candidate.label === "Transfer station")
    assert.equal(field?.id, BALE_STATION_FIELD)
    assert.equal(field?.emptyLabel, NO_TRANSFER_STATION)
    const offers = moduleSpecOfKey("resources.depots")?.picked?.offers
    assert.ok(offers)
    const place = (values: Record<string, unknown>) => ({ id: "location-1", submittedValues: values }) as unknown as BusinessRecord
    assert.equal(offers(BALE_STATION_FIELD, place({ locationType: "unloading", transferStation: true })), true)
    assert.equal(offers(BALE_STATION_FIELD, place({ locationType: "unloading", transferStation: false })), false)
    assert.equal(offers(BALE_STATION_FIELD, place({ locationType: "depot" })), false)
    // A route's unloading station is offered as before.
    assert.equal(offers("unloadingStationId", place({ locationType: "unloading", transferStation: false })), true)
  })
})

describe("a bale or a contract not yet numbered", () => {
  test("is the new bale or contract in a refusal's toast, never its kind and a timestamp", async () => {
    const { getBusinessFormSchema } = await import("../../data/business-form-schemas")
    const { unnamedRecordName } = await import("../../data/business-form-records")
    const bale = getBusinessFormSchema("resources", "bales")
    const contract = getBusinessFormSchema("commercial", "sales-contracts")
    assert.ok(bale && contract)
    assert.equal(unnamedRecordName(bale), "The new bale")
    assert.equal(unnamedRecordName(contract), "The new sales contract")
    assert.equal(unnamedRecordName({ recordKind: "Field inspection" }), "The new field inspection", "a form without one is the new one of its kind, never a clock")
    assert.equal(unnamedRecordName({ recordKind: "SLA policy" }), "The new SLA policy", "an initialism keeps its capitals")
  })
})

describe("a commodity command's toast", () => {
  test("tells the status a command moved a row to, and nothing where the row stays as it was", async () => {
    const { commandMovedSentence } = await import("../../data/commodities")
    assert.equal(commandMovedSentence({ status: "Open" }, { name: "SC-1", status: "Open" }), undefined, "Change price keeps a contract open")
    assert.equal(commandMovedSentence({ status: "Open" }, { name: "SC-1", status: "Cancelled" }), "SC-1 is now cancelled.")
    assert.equal(commandMovedSentence({ status: "Pressed" }, { name: "B-1", status: "Voided" }), "B-1 is now voided.")
  })
})

describe("the commodity forms' buttons", () => {
  test("say what their dialog does, as New product's Create product does", async () => {
    const { getBusinessFormSchema } = await import("../../data/business-form-schemas")
    assert.equal(getBusinessFormSchema("resources", "bales")?.submitLabel, "Press bale")
    assert.equal(getBusinessFormSchema("commercial", "sales-contracts")?.submitLabel, "Create sales contract")
  })
})
