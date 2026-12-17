import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { formatDateRange, formatLongDate, formatShortDate, formatShortDayWithYear } from "../dates"

describe("dates", () => {
  test("long dates and ranges read like the product", () => {
    assert.equal(formatLongDate("2026-09-16"), "September 16, 2026")
    assert.equal(
      formatDateRange({ from: "2026-09-16", to: "2026-09-22" }),
      "September 16, 2026 – September 22, 2026",
    )
    assert.equal(formatDateRange({ from: "2026-09-16", to: "2026-09-16" }), "September 16, 2026")
  })
})

describe("formatShortDate", () => {
  test("reads like the registry facts", () => {
    assert.equal(formatShortDate("2026-09-18"), "18 Sep 2026")
  })
})

describe("formatShortDayWithYear", () => {
  test("names the weekday and the year, so two years' same day read apart (#677)", () => {
    assert.equal(formatShortDayWithYear("2026-12-25"), "Fri 25 Dec 2026")
    assert.equal(formatShortDayWithYear("2027-12-25"), "Sat 25 Dec 2027")
    assert.equal(formatShortDayWithYear("2027-01-01"), "Fri 1 Jan 2027")
  })
})
