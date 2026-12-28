import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { exceptionIssues, hoursIssues } from "../drop-off-points"

describe("hoursIssues and exceptionIssues", () => {
  test("a window opens before it closes, on the clock, and windows of one weekday never overlap", () => {
    assert.deepEqual(
      hoursIssues([
        { weekday: "monday", opensAt: "10:00", closesAt: "18:00" },
        { weekday: "saturday", opensAt: "13:00", closesAt: "17:00" },
        { weekday: "saturday", opensAt: "08:00", closesAt: "11:00" },
      ]),
      [],
    )
    assert.deepEqual(hoursIssues([{ weekday: "monday", opensAt: "18:00", closesAt: "10:00" }]), ["Monday: a window must open before it closes (18:00–10:00)"])
    assert.deepEqual(hoursIssues([{ weekday: "monday", opensAt: "10:00", closesAt: "10:00" }]), ["Monday: a window must open before it closes (10:00–10:00)"])
    assert.deepEqual(hoursIssues([{ weekday: "tuesday", opensAt: "25:00", closesAt: "26:00" }]), ["Tuesday: a time is HH:MM on the clock (25:00–26:00)"])
    assert.deepEqual(
      hoursIssues([
        { weekday: "saturday", opensAt: "08:00", closesAt: "12:00" },
        { weekday: "saturday", opensAt: "11:00", closesAt: "14:00" },
        { weekday: "sunday", opensAt: "12:00", closesAt: "14:00" },
      ]),
      ["Saturday: 08:00–12:00 and 11:00–14:00 overlap"],
    )
    assert.deepEqual(
      hoursIssues([
        { weekday: "saturday", opensAt: "08:00", closesAt: "12:00" },
        { weekday: "saturday", opensAt: "12:00", closesAt: "14:00" },
      ]),
      [],
      "one window may close as the next opens",
    )
  })

  test("an exception is one per date, its times both given or neither, and opens before it closes", () => {
    assert.deepEqual(exceptionIssues([{ date: "2026-12-24", opensAt: "09:00", closesAt: "12:00", note: null }]), [])
    assert.deepEqual(
      exceptionIssues([
        { date: "2026-12-24", opensAt: "09:00", closesAt: null, note: null },
        { date: "2026-12-31", opensAt: "12:00", closesAt: "09:00", note: null },
        { date: "2026-12-31", opensAt: null, closesAt: null, note: null },
      ]),
      ["2026-12-24: give both times, or neither for closed all day", "2026-12-31: a window must open before it closes (12:00–09:00)", "2026-12-31: one exception a date"],
    )
  })
})
