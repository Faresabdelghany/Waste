// What a container issued under a subscription holds to (subscription-fit.ts,
// #754): the product's container type where it names one, and the
// subscription's quantity on every day from the placement's first.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { peakInForce, productCollects, productTakes, subscriptionFull, subscriptionHasRoom, wrongContainerType, wrongFraction } from "../subscription-fit"

const BIN_1100 = "01a0d3a5-e5e0-7000-8000-000000000001"
const BIN_240 = "01a0d3a5-e5e0-7000-8000-000000000002"

describe("productTakes", () => {
  test("takes its own container type and refuses another", () => {
    assert.equal(productTakes(BIN_1100, BIN_1100), true)
    assert.equal(productTakes(BIN_1100, BIN_240), false)
  })

  test("takes any type where the product names none", () => {
    assert.equal(productTakes(null, BIN_240), true)
    assert.equal(productTakes(undefined, BIN_240), true)
  })

  test("names both types in the sentence", () => {
    assert.equal(
      wrongContainerType({ product: "Residual 1100L collection", productType: "Four-wheel bin · 1,100 L", container: "BIN-0017", containerType: "Two-wheel bin · 240 L" }),
      "Residual 1100L collection collects Four-wheel bin · 1,100 L; BIN-0017 is a Two-wheel bin · 240 L",
    )
  })
})

describe("productCollects", () => {
  const RESIDUAL = "01a0d3a5-e5e0-7000-8000-000000000011"
  const PAPER = "01a0d3a5-e5e0-7000-8000-000000000012"

  test("collects its own fraction and refuses another", () => {
    assert.equal(productCollects(RESIDUAL, RESIDUAL), true)
    assert.equal(productCollects(PAPER, RESIDUAL), false)
  })

  test("collects any fraction where the product names none", () => {
    assert.equal(productCollects(null, RESIDUAL), true)
    assert.equal(productCollects(undefined, RESIDUAL), true)
  })

  test("names both fractions in the sentence", () => {
    assert.equal(
      wrongFraction({ product: "Paper 660L collection", productFraction: "Paper", container: "BIN-0003", containerFraction: "Residual" }),
      "Paper 660L collection collects Paper; BIN-0003 is placed for Residual",
    )
  })
})

describe("peakInForce", () => {
  test("is nought with nothing in force from the day", () => {
    assert.equal(peakInForce([], "2026-12-13"), 0)
    assert.equal(peakInForce([{ validFrom: "2026-01-01", validTo: "2026-12-13" }], "2026-12-13"), 0)
  })

  test("counts the open placements and those still running", () => {
    const periods = [
      { validFrom: "2026-01-01", validTo: null },
      { validFrom: "2026-06-01", validTo: "2027-01-01" },
      { validFrom: "2026-12-01", validTo: null },
    ]
    assert.equal(peakInForce(periods, "2026-12-13"), 3)
  })

  test("counts a later placement on the days it stands beside the others", () => {
    assert.equal(peakInForce([{ validFrom: "2026-01-01", validTo: null }, { validFrom: "2027-03-01", validTo: null }], "2026-12-13"), 2)
  })

  test("never counts one ending on the day the next starts beside it", () => {
    const periods = [
      { validFrom: "2026-01-01", validTo: "2027-01-01" },
      { validFrom: "2027-01-01", validTo: null },
    ]
    assert.equal(peakInForce(periods, "2026-12-13"), 1)
  })
})

describe("subscriptionHasRoom", () => {
  const two = [
    { validFrom: "2026-01-01", validTo: null },
    { validFrom: "2026-02-01", validTo: null },
  ]

  test("has room below the quantity and none at it", () => {
    assert.equal(subscriptionHasRoom(3, two, "2026-12-13"), true)
    assert.equal(subscriptionHasRoom(2, two, "2026-12-13"), false)
  })

  test("has room again from the day a placement ends", () => {
    assert.equal(subscriptionHasRoom(2, [two[0], { validFrom: "2026-02-01", validTo: "2027-01-01" }], "2027-01-01"), true)
  })

  test("says the quantity and the containers in service", () => {
    assert.equal(subscriptionFull(3, 3), "The subscription is for 3 containers and 3 are already in service from that day; end a placement or raise the quantity first")
    assert.equal(subscriptionFull(1, 1), "The subscription is for 1 container and 1 is already in service from that day; end a placement or raise the quantity first")
  })
})
