import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { baleVoid, contractCancel, lastPriceEnds, laterPriceSet, PRICE_OUTSIDE_CONTRACT, priceFrom, priceOn, priceStartsAfterEnd, salesContractStanding, type PricePeriod } from "../rules"

describe("a bale", () => {
  test("in stock is voided; a voided one is voided already", () => {
    assert.deepEqual(baleVoid("in-stock"), { kind: "move", to: "voided" })
    assert.deepEqual(baleVoid("voided"), { kind: "stay" })
  })
})

describe("a sales contract", () => {
  test("open is cancelled; a cancelled one is cancelled already", () => {
    assert.deepEqual(contractCancel("open"), { kind: "move", to: "cancelled" })
    assert.deepEqual(contractCancel("cancelled"), { kind: "stay" })
  })

  test("stands by its period, unless it was cancelled", () => {
    const contract = { status: "open" as const, validFrom: "2027-01-01", validTo: "2027-07-01" }
    assert.equal(salesContractStanding(contract, "2026-12-31"), "upcoming")
    assert.equal(salesContractStanding(contract, "2027-01-01"), "in-force")
    assert.equal(salesContractStanding(contract, "2027-06-30"), "in-force")
    assert.equal(salesContractStanding(contract, "2027-07-01"), "ended", "validTo is the first day out")
    assert.equal(salesContractStanding({ ...contract, status: "cancelled" }, "2027-03-01"), "cancelled")
  })
})

describe("a contract's price chain", () => {
  const contract = { validFrom: "2027-01-01", validTo: "2028-01-01" }
  const first: PricePeriod = { id: "p1", validFrom: "2027-01-01", validTo: "2028-01-01" }

  test("changes from a day by cutting the row in force there, the new row running to where it ran", () => {
    assert.deepEqual(priceFrom(contract, [first], "2027-04-01"), { kind: "change", cut: { id: "p1", validTo: "2027-04-01" }, added: { validFrom: "2027-04-01", validTo: "2028-01-01" } })
    const open = { validFrom: "2027-01-01", validTo: null }
    assert.deepEqual(priceFrom(open, [{ ...first, validTo: null }], "2027-04-01"), { kind: "change", cut: { id: "p1", validTo: "2027-04-01" }, added: { validFrom: "2027-04-01", validTo: null } })
  })

  test("runs inside the contract: a day before its first or on its end is refused at the day", () => {
    assert.deepEqual(priceFrom(contract, [first], "2026-12-31"), { kind: "refuse", status: 400, sentence: PRICE_OUTSIDE_CONTRACT })
    assert.deepEqual(priceFrom(contract, [first], "2028-01-01"), { kind: "refuse", status: 400, sentence: PRICE_OUTSIDE_CONTRACT })
  })

  test("is changed at its end, never in its middle: a later or same-day change already made is refused", () => {
    const chain: PricePeriod[] = [
      { id: "p1", validFrom: "2027-01-01", validTo: "2027-04-01" },
      { id: "p2", validFrom: "2027-04-01", validTo: "2028-01-01" },
    ]
    assert.deepEqual(priceFrom(contract, chain, "2027-02-01"), { kind: "refuse", status: 409, sentence: laterPriceSet("2027-04-01") })
    assert.deepEqual(priceFrom(contract, chain, "2027-04-01"), { kind: "refuse", status: 409, sentence: laterPriceSet("2027-04-01") })
    assert.deepEqual(priceFrom(contract, chain, "2027-05-01"), { kind: "change", cut: { id: "p2", validTo: "2027-05-01" }, added: { validFrom: "2027-05-01", validTo: "2028-01-01" } })
  })

  test("the first day is its first row's; on a contract's first day a row already starts", () => {
    assert.deepEqual(priceFrom(contract, [first], "2027-01-01"), { kind: "refuse", status: 409, sentence: laterPriceSet("2027-01-01") })
    assert.deepEqual(priceFrom(contract, [], "2027-01-01"), { kind: "change", cut: null, added: { validFrom: "2027-01-01", validTo: "2028-01-01" } })
  })

  test("ends with its contract: the last row follows the end, unless it would start on or after it", () => {
    const chain: PricePeriod[] = [
      { id: "p1", validFrom: "2027-01-01", validTo: "2027-04-01" },
      { id: "p2", validFrom: "2027-04-01", validTo: "2028-01-01" },
    ]
    assert.deepEqual(lastPriceEnds(chain, "2027-09-01"), { kind: "move", id: "p2", validTo: "2027-09-01" })
    assert.deepEqual(lastPriceEnds(chain, null), { kind: "move", id: "p2", validTo: null })
    assert.deepEqual(lastPriceEnds(chain, "2027-04-01"), { kind: "refuse", sentence: priceStartsAfterEnd("2027-04-01") })
    assert.deepEqual(lastPriceEnds([], "2027-04-01"), { kind: "none" })
  })

  test("names the price in force on a day", () => {
    const chain: PricePeriod[] = [
      { id: "p1", validFrom: "2027-01-01", validTo: "2027-04-01" },
      { id: "p2", validFrom: "2027-04-01", validTo: null },
    ]
    assert.equal(priceOn(chain, "2027-03-31")?.id, "p1")
    assert.equal(priceOn(chain, "2027-04-01")?.id, "p2")
    assert.equal(priceOn(chain, "2026-12-31"), undefined)
  })
})
