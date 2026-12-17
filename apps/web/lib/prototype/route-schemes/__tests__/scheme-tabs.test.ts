// What a route scheme's page reads off its holiday list: the Holidays tab's
// chips, the coming dates before the past ones, each naming its year.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { schemeHolidayChips } from "../scheme-tabs"

describe("the Holidays tab", () => {
  test("names each date's year, so a list across two years reads its Christmases apart (#677)", () => {
    const dates = new Map([
      ["2027-12-25", "Christmas Day"],
      ["2026-12-25", "Christmas Day"],
      ["2027-01-01", "New Year's Day"],
      ["2026-01-01", "New Year's Day"],
      ["2026-04-02", "Maundy Thursday"],
      ["2027-03-25", "Maundy Thursday"],
    ])
    const { upcoming, past } = schemeHolidayChips(dates, "2026-12-11")
    assert.deepEqual(
      upcoming.map((chip) => chip.label),
      ["Fri 25 Dec 2026 · Christmas Day", "Fri 1 Jan 2027 · New Year's Day", "Thu 25 Mar 2027 · Maundy Thursday", "Sat 25 Dec 2027 · Christmas Day"],
    )
    assert.deepEqual(
      past.map((chip) => chip.label),
      ["Thu 1 Jan 2026 · New Year's Day", "Thu 2 Apr 2026 · Maundy Thursday"],
    )
  })

  test("today's holiday is still to come", () => {
    const { upcoming, past } = schemeHolidayChips(new Map([["2026-12-25", "Christmas Day"]]), "2026-12-25")
    assert.deepEqual([upcoming.map((chip) => chip.date), past], [["2026-12-25"], []])
  })
})
