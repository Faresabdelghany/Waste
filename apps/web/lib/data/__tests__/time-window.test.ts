import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../business-modules"
import { ROUTE_STUDIO } from "../../modules/route-studio"
import { timelineFactsOf } from "../business-view-kinds"
import { nearestTimelineDay, noWindowSentence, offersTimeline, recordsOnDay, timelineByDay, timelineDayOf, timelineHours, timeWindowOf } from "../time-window"

const row = (value: string, facts: Record<string, string> = {}): BusinessRecord =>
  ({ id: `row-${value}`, name: value, context: "", status: "Active", value, facts }) as unknown as BusinessRecord

describe("timeWindowOf", () => {
  test("reads the first HH:MM–HH:MM of the value or the facts", () => {
    assert.deepEqual(timeWindowOf(row("07:00–15:30")), { startMinutes: 420, endMinutes: 930, label: "07:00–15:30" })
    assert.deepEqual(timeWindowOf(row("", { "Opening hours": "Mon–Fri 6:00-20:00" }))?.startMinutes, 360)
  })

  test("a lone time, a date or a window ending before it starts is none", () => {
    assert.equal(timeWindowOf(row("", { "Planned start": "07:00", "Service date": "2026-11-19" })), null)
    assert.equal(timeWindowOf(row("18:00–06:00")), null)
  })
})

describe("timeWindowOf on Route Studio's facts", () => {
  const { schemes, routes, pickups, weights } = ROUTE_STUDIO.modules
  const placed = (module: Parameters<typeof timelineFactsOf>[0], facts: Record<string, string>) => timeWindowOf(row("", facts), timelineFactsOf(module))

  test("a route runs from its planned start for its Plan's duration", () => {
    assert.deepEqual(placed(routes, { "Planned start": "06:00", Duration: "1 h 05 min" }), { startMinutes: 360, endMinutes: 425, label: "06:00–07:05" })
    assert.deepEqual(placed(routes, { "Planned start": "06:00", Duration: "10 min" })?.label, "06:00–06:10")
  })

  test("a route not measured is its start alone, one with no planned start the time it started, and never its driver's shift", () => {
    assert.deepEqual(placed(routes, { "Planned start": "06:00" }), { startMinutes: 360, endMinutes: null, label: "06:00" })
    assert.equal(placed(routes, { "Started at": "2026-12-18 20:12" })?.label, "20:12")
    assert.equal(placed(routes, { "Driver's shift": "07:00–15:00" }), null)
  })

  test("a route past midnight is drawn to the day's end under its true label", () => {
    assert.deepEqual(placed(routes, { "Planned start": "22:30", Duration: "3 h 00 min" }), { startMinutes: 1350, endMinutes: 1440, label: "22:30–01:30" })
  })

  test("a stop runs from its arrival to its outcome, is its outcome where no arrival was sent, and has no time before either", () => {
    assert.equal(placed(pickups, { "Arrived at": "06:10", "Completed at": "06:14" })?.label, "06:10–06:14")
    assert.deepEqual(placed(pickups, { "Skipped at": "20:12" }), { startMinutes: 1212, endMinutes: null, label: "20:12" })
    assert.equal(placed(pickups, { Route: "RC-1036" }), null)
  })

  test("a scheme is its planned start and an unload when it occurred", () => {
    assert.equal(placed(schemes, { "Planned start": "06:00" })?.label, "06:00")
    assert.equal(placed(weights, { Occurred: "2026-12-18 14:05" })?.label, "14:05")
  })

  test("each of the four offers the Timeline whatever its rows hold", () => {
    for (const spec of [schemes, routes, pickups, weights]) assert.equal(offersTimeline([], timelineFactsOf(spec)), true)
  })
})

describe("the Timeline's day", () => {
  const { schemes, routes, pickups, weights } = ROUTE_STUDIO.modules
  const routeFacts = timelineFactsOf(routes)
  const on = (operatingDate?: string, serviceDate = operatingDate): BusinessRecord =>
    ({ ...row(operatingDate ?? "no day"), submittedValues: { ...(operatingDate ? { operatingDate } : {}), ...(serviceDate ? { serviceDate } : {}) } }) as BusinessRecord
  const names = (records: readonly BusinessRecord[]) => records.map((record) => record.name)

  test("a route and its stops stand on the day it runs, a holiday's shift and all, and an unload on the day it occurred", () => {
    assert.equal(timelineDayOf(on("2026-12-28", "2026-12-25"), routeFacts), "2026-12-28")
    assert.equal(timelineDayOf(on("2026-12-28", "2026-12-25"), timelineFactsOf(pickups)), "2026-12-28")
    assert.equal(timelineDayOf(row("", { Occurred: "2026-12-18 14:05" }), timelineFactsOf(weights)), "2026-12-18")
  })

  test("a scheme runs on many days, so its Timeline has none to pick, and nor has a list whose rows say no day", () => {
    assert.equal(timelineByDay([row("", { "Planned start": "06:00" })], timelineFactsOf(schemes)), false)
    assert.equal(timelineByDay([on()], routeFacts), false)
    assert.equal(timelineByDay([on(), on("2026-12-28")], routeFacts), true)
  })

  test("a day holds its own records, and one that says no day on every day", () => {
    const records = [on("2026-12-27"), on("2026-12-28"), on()]
    assert.deepEqual(names(recordsOnDay(records, routeFacts, "2026-12-28")), ["2026-12-28", "no day"])
    assert.deepEqual(names(recordsOnDay(records, routeFacts, "2026-12-29")), ["no day"])
  })

  test("an empty day leads to the next one with records, to the last before it where none follows, and nowhere where there is no other", () => {
    const records = [on("2026-12-31"), on("2026-12-23"), on("2026-12-21"), on("2026-12-28")]
    assert.equal(nearestTimelineDay(records, routeFacts, "2026-12-27"), "2026-12-28")
    assert.equal(nearestTimelineDay(records, routeFacts, "2027-01-02"), "2026-12-31")
    assert.equal(nearestTimelineDay([on("2026-12-27"), on()], routeFacts, "2026-12-27"), null)
  })
})

describe("timelineHours", () => {
  test("covers the windows, with an hour after the last start", () => {
    assert.deepEqual(timelineHours([{ startMinutes: 375, endMinutes: 640, label: "" }]), { startHour: 6, endHour: 11 })
    assert.deepEqual(timelineHours([{ startMinutes: 1212, endMinutes: null, label: "" }]), { startHour: 20, endHour: 22 })
    assert.deepEqual(timelineHours([]), { startHour: 6, endHour: 18 })
  })
})

describe("offersTimeline (#657)", () => {
  test("a list naming no facts to draw it from, its rows a planned start and no window, offers no Timeline", () => {
    assert.equal(offersTimeline([row("Planned", { "Planned start": "07:00", "Service date": "2026-11-19" })]), false)
    assert.equal(offersTimeline([]), false)
  })

  test("one row with a window is enough", () => {
    assert.equal(offersTimeline([row("Planned"), row("", { "Opening hours": "Mon–Fri 06:00–20:00" })]), true)
  })

  test("the empty Timeline blames the filters only when some are set", () => {
    assert.equal(noWindowSentence(true), "No records with a time window match the current filters.")
    assert.equal(noWindowSentence(false), "No record here has a time window.")
  })
})
