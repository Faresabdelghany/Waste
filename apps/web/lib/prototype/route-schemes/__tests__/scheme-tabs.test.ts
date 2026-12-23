// What a route scheme's page reads off its holiday list: the Holidays tab's
// chips, the coming dates before the past ones, each naming its year.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { schemeHolidayChips, schemeVersionOf } from "../scheme-tabs"
import type { BusinessRecord } from "../../prototype-record"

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

describe("a scheme's version", () => {
  const scheme = (id: string, name: string, effectiveFrom: string, projectId = "project-cph", facts: Record<string, string> = {}): BusinessRecord =>
    ({ id, name, context: "", status: "Validated", owner: "", value: "", updated: "", description: "", facts, related: [], source: "Waste API", freshness: "Now", submittedValues: { projectId, effectiveFrom } })

  test("is its place among the schemes of its name and project, by their first days: a new version reads v2", () => {
    const first = scheme("scheme-1", "RS-North", "2026-12-18")
    const second = scheme("scheme-2", "RS-North", "2027-01-05")
    const elsewhere = scheme("scheme-3", "RS-North", "2026-11-01", "project-aarhus")
    const other = scheme("scheme-4", "RS-South", "2026-01-01")
    const all = [second, first, elsewhere, other]
    assert.equal(schemeVersionOf(first, all), "v1")
    assert.equal(schemeVersionOf(second, all), "v2")
    assert.equal(schemeVersionOf(elsewhere, all), "v1", "another project's scheme of the name is no version of it")
  })

  test("the Version fact a prototype record carries wins, and a scheme alone is v1", () => {
    assert.equal(schemeVersionOf(scheme("scheme-1", "RS-North", "2026-12-18", "project-cph", { Version: "v3 · from 1 Jan" }), []), "v3")
    assert.equal(schemeVersionOf(scheme("scheme-1", "RS-North", "2026-12-18")), "v1")
  })
})
