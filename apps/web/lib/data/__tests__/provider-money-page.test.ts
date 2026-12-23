// A provider's Prices & settlements page's wording and order
// (lib/data/provider-money-page.ts): prices told apart by where they stand on
// the project's day, periods read by their last day in force (ADR-0005),
// awards named by their area, settlements latest first, and a line of work
// said with its reversal and weight.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ServiceProviderPriceStanding } from "@waste/contracts/service-provider-prices"

import { awardNames, feeLabel, feeOrigin, lineAmount, periodLabel, PRICE_GROUPS, pricesStanding, settlementStanding, settlementStatusLabel, settlementsLatestFirst, workLabel } from "../provider-money-page"

const price = (id: string, standing: ServiceProviderPriceStanding["standing"], validFrom: string, validTo: string | null, extra: Partial<ServiceProviderPriceStanding> = {}): ServiceProviderPriceStanding => ({
  id,
  serviceAreaAssignmentId: "assignment-1",
  productId: "product-1",
  productName: "Residual waste · 240L bin",
  productUnit: "pickup",
  bidMinor: 8550,
  unitPriceMinor: 8550,
  currency: "DKK",
  indexedFromId: null,
  indexLabel: null,
  indexBasisPoints: null,
  indexBase: null,
  validFrom,
  validTo,
  standing,
  readOn: "2026-12-18",
  ...extra,
})

describe("a provider's prices", () => {
  test("are grouped in force today, upcoming, then ended, the newest start first", () => {
    assert.deepEqual(PRICE_GROUPS.map((group) => group.standing), ["in-force", "upcoming", "ended"])
    const rows = [price("a", "ended", "2026-01-01", "2026-03-01"), price("b", "in-force", "2026-12-17", "2027-01-01"), price("c", "upcoming", "2027-01-01", null), price("d", "ended", "2026-03-01", "2026-06-01")]
    assert.deepEqual(pricesStanding(rows, "in-force").map((row) => row.id), ["b"])
    assert.deepEqual(pricesStanding(rows, "upcoming").map((row) => row.id), ["c"])
    assert.deepEqual(pricesStanding(rows, "ended").map((row) => row.id), ["d", "a"])
  })

  test("read a period by its last day in force, or open", () => {
    assert.equal(periodLabel("2026-12-17", "2027-01-01"), "2026-12-17 – 2026-12-31")
    assert.equal(periodLabel("2027-01-01", null), "2027-01-01 – open")
  })

  test("say the fee per unit and what made it: the bid, or the indexation", () => {
    assert.match(feeLabel(price("b", "in-force", "2026-12-17", null)), /85[.,]50.*\/pickup$/)
    assert.match(feeOrigin(price("b", "in-force", "2026-12-17", null)), /^Bid .*85[.,]50/)
    assert.match(feeOrigin(price("c", "upcoming", "2027-01-01", null, { indexLabel: "CPI", indexBasisPoints: 500, indexBase: "current-fee" })), /^CPI \+5 % on the current fee · bid /)
    assert.match(feeOrigin(price("c", "upcoming", "2027-01-01", null, { indexLabel: "Fuel", indexBasisPoints: -250, indexBase: "bid" })), /^Fuel -2\.5 % on the bid/)
  })
})

describe("a provider's awards and settlements", () => {
  test("name an assignment by its area's code and name, and leave out one whose area is not read", () => {
    const names = awardNames([{ id: "as-1", serviceAreaId: "area-1" }, { id: "as-2", serviceAreaId: "area-x" }], [{ id: "area-1", code: "CA-Ø-2", name: "Østerbro 2" }])
    assert.deepEqual([...names], [["as-1", "CA-Ø-2 · Østerbro 2"]])
  })

  test("list the latest period first, with the vocabulary's status and what it means for the lines", () => {
    assert.deepEqual(settlementsLatestFirst([{ id: "1", validFrom: "2026-11-01" }, { id: "2", validFrom: "2026-12-17" }]).map((row) => row.id), ["2", "1"])
    assert.deepEqual((["open", "calculated", "closed"] as const).map((status) => settlementStatusLabel({ status })), ["Open", "Calculated", "Closed"])
    assert.match(settlementStanding({ status: "closed" }), /stand still/)
    assert.match(settlementStanding({ status: "calculated" }), /calculate it again/)
  })

  test("say a line's work with its reversal and weight, and an unpriced amount as such", () => {
    assert.equal(workLabel({ productName: "Residual waste · 240L bin", reversal: false, weightKg: null }), "Residual waste · 240L bin")
    assert.equal(workLabel({ productName: "Residual waste · 240L bin", reversal: true, weightKg: null }), "Reversal of Residual waste · 240L bin")
    assert.equal(workLabel({ productName: "Per tonne", reversal: false, weightKg: 1500 }), "Per tonne · 1,500 kg")
    assert.equal(workLabel({ productName: null, reversal: false, weightKg: null }), "—")
    assert.equal(lineAmount(null, "DKK"), "No price on its day")
    assert.match(lineAmount(-5000, "DKK"), /50[.,]00/)
  })
})
