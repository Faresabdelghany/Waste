// What a route scheme's page reads off the scheme, its routes and its holiday
// list: the Routes tab's one table of routes and dates without one, and the
// Holidays tab's dates, the coming ones before the past ones.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Occurrence } from "@waste/domain/planning/occurrences"
import type { SchemeRecurrence } from "@waste/domain/planning/recurrence"

import { applyBusinessFilters, emptyBusinessFilters } from "../../business-filters"
import type { BusinessRecord } from "../../prototype-record"
import { NOT_GENERATED, pageOfDay, schemeCollectionRows, schemeHolidayRows, SCHEME_HOLIDAY_FILTER_READERS, SCHEME_ROUTE_FILTER_READERS, SKIPPED, type SchemeDayPlan } from "../scheme-tabs"

describe("the Routes tab", () => {
  const route = (id: string, serviceDate: string, values: Record<string, string> = {}, facts: Record<string, string> = {}): BusinessRecord => ({
    id,
    name: id,
    context: "",
    status: "Planned",
    owner: "",
    value: "",
    updated: "",
    description: "",
    facts: { Deviation: "None", Vehicle: "WH-24", ...facts },
    related: [],
    source: "Waste API",
    freshness: "Now",
    submittedValues: { serviceDate, actualDate: serviceDate, ...values },
  })
  const planned = (date: string): Occurrence => ({ n: 1, date, plannedDate: date, week: 1, status: "planned" })
  const plan = (day: SchemeDayPlan["day"], groupId = "default", facts: Record<string, string> = { Stops: "10", "Waste fractions": "Residual", Vehicle: "WH-24", Driver: "Mads Jensen" }): SchemeDayPlan => ({ day, groupId, facts })
  const read = (rows: ReturnType<typeof schemeCollectionRows>) => rows.map((row) => [row.date, row.record.name, row.record.status])

  test("lists the routes and the coming dates without one, by the day they run on", () => {
    // Mon 4, Wed 6 and Fri 8 January 2027; Wednesday has its route.
    const rows = schemeCollectionRows({
      routes: [route("RC-2", "2027-01-06"), route("RC-1", "2026-12-30")],
      pickups: [],
      occurrences: [planned("2027-01-04"), planned("2027-01-06"), planned("2027-01-08")],
      plans: [plan("monday"), plan("wednesday"), plan("friday")],
    })
    assert.deepEqual(read(rows), [
      ["2026-12-30", "RC-1", "Planned"],
      ["2027-01-04", "", NOT_GENERATED],
      ["2027-01-06", "RC-2", "Planned"],
      ["2027-01-08", "", NOT_GENERATED],
    ])
    assert.equal(rows[1].record.facts.Stops, "10", "a date reads what its group plans for the weekday")
    assert.deepEqual(rows.map((row) => row.isRoute), [true, false, true, false])
  })

  test("a skipped date is one row naming its holiday, with nothing planned on it", () => {
    const [row] = schemeCollectionRows({
      routes: [],
      pickups: [],
      occurrences: [{ n: null, date: "2026-12-25", plannedDate: "2026-12-25", week: 52, status: "skipped", note: "Christmas Day" }],
      plans: [plan("friday"), plan("friday", "group-2")],
    })
    assert.deepEqual([row.record.status, row.note, row.record.facts], [SKIPPED, "Christmas Day", {}])
  })

  test("a route answers its service date though a holiday moved it, and a moved date without one says where it moved from", () => {
    const moved: Occurrence = { n: 1, date: "2026-12-28", plannedDate: "2026-12-25", week: 53, status: "shifted", note: "Christmas Day" }
    const made = schemeCollectionRows({ routes: [route("RC-1", "2026-12-25", { actualDate: "2026-12-28" })], pickups: [], occurrences: [moved], plans: [plan("friday")] })
    assert.deepEqual(read(made), [["2026-12-28", "RC-1", "Planned"]])
    const [open] = schemeCollectionRows({ routes: [], pickups: [], occurrences: [moved], plans: [plan("friday")] })
    assert.deepEqual([open.date, open.note, open.record.status], ["2026-12-28", "Moved from Fri 25 Dec, Christmas Day", NOT_GENERATED])
  })

  test("a date two groups serve keeps a row for the group without a route", () => {
    const plans = [plan("monday", "group-1"), plan("monday", "group-2", { Vehicle: "NR-08" })]
    const input = { pickups: [], occurrences: [planned("2027-01-04")], plans }
    assert.equal(schemeCollectionRows({ ...input, routes: [] }).length, 2)
    const half = schemeCollectionRows({ ...input, routes: [route("RC-1", "2027-01-04", { collectionGroupId: "group-1" })] })
    assert.deepEqual(half.map((row) => [row.record.name, row.record.facts.Vehicle]), [["RC-1", "WH-24"], ["", "NR-08"]])
    // A route of a group the record names otherwise (the legacy shape's one) still answers its date.
    assert.equal(schemeCollectionRows({ ...input, plans: [plan("monday")], routes: [route("RC-1", "2027-01-04", { collectionGroupId: "group-1" })] }).length, 1)
  })

  test("the Status filter tells the dates without a route from the routes, and the search reads the day as it is shown", () => {
    const rows = schemeCollectionRows({ routes: [route("RC-1", "2027-01-04")], pickups: [], occurrences: [planned("2027-01-08")], plans: [plan("friday")] })
    const records = rows.map((row) => row.record)
    const kept = (query: string, statuses: string[] = []) => applyBusinessFilters(records, { ...emptyBusinessFilters, statuses }, SCHEME_ROUTE_FILTER_READERS, query).map((record) => record.name)
    assert.deepEqual(kept("", [NOT_GENERATED]), [""])
    assert.deepEqual(kept("fri 8 jan"), [""])
    assert.deepEqual(kept("mon 4"), ["RC-1"])
  })

  test("the table opens on the page that holds the first day still to come, or its last page", () => {
    const rows = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((date) => ({ date }))
    assert.equal(pageOfDay(rows, "2026-12-03", 2), 2)
    assert.equal(pageOfDay(rows, "2026-11-01", 2), 1)
    assert.equal(pageOfDay(rows, "2027-01-01", 2), 3)
    assert.equal(pageOfDay([], "2027-01-01", 2), 1)
  })
})

describe("the Holidays tab", () => {
  const weekdays: SchemeRecurrence = { frequency: "weekly", serviceDays: ["monday", "tuesday", "wednesday", "thursday", "friday"], effectiveFrom: "2026-06-01", effectiveTo: "" }
  const holidays = new Map([
    ["2027-12-25", "Christmas Day"],
    ["2026-12-25", "Christmas Day"],
    ["2027-01-01", "New Year's Day"],
    ["2026-01-01", "New Year's Day"],
    ["2026-04-02", "Maundy Thursday"],
    ["2027-03-25", "Maundy Thursday"],
  ])
  const calendar = { holidays, weekend: ["saturday", "sunday"] as const }

  test("puts the coming dates first, then the past ones, each in date order (#677)", () => {
    const rows = schemeHolidayRows({ calendar, policy: "skip", recurrence: weekdays, today: "2026-12-11" })
    assert.deepEqual(
      rows.map((row) => [row.date, row.past]),
      [
        ["2026-12-25", false],
        ["2027-01-01", false],
        ["2027-03-25", false],
        ["2027-12-25", false],
        ["2026-01-01", true],
        ["2026-04-02", true],
      ],
    )
    assert.equal(rows[0].record.description, "Fri 25 Dec 2026", "the search reads the date with its year")
  })

  test("today's holiday is still to come", () => {
    const [row] = schemeHolidayRows({ calendar: { ...calendar, holidays: new Map([["2026-12-25", "Christmas Day"]]) }, policy: "skip", recurrence: weekdays, today: "2026-12-25" })
    assert.equal(row.past, false)
  })

  test("says what the scheme does on each: skipped, moved or collected by its policy, and none planned where it does not collect", () => {
    const labels = (policy: "skip" | "shift-next" | "collect", recurrence: SchemeRecurrence | null = weekdays) =>
      schemeHolidayRows({ calendar, policy, recurrence, today: "2026-12-11" })
        .slice(0, 4)
        .map((row) => row.label)
    // The scheme rests on Saturday 25 December 2027.
    assert.deepEqual(labels("skip"), ["Skipped", "Skipped", "Skipped", "None planned"])
    assert.deepEqual(labels("shift-next"), ["Moved to Mon 28 Dec", "Moved to Mon 4 Jan", "Moved to Fri 26 Mar", "None planned"])
    assert.deepEqual(labels("collect"), ["Collected", "Collected", "Collected", "None planned"])
    assert.deepEqual(labels("skip", null), ["None planned", "None planned", "None planned", "None planned"], "a scheme too incomplete to plan by collects on none")
    const [, , , , before] = schemeHolidayRows({ calendar, policy: "skip", recurrence: weekdays, today: "2026-12-11" })
    assert.equal(before.label, "None planned", "a holiday before the scheme's first day")
  })

  test("filters by what happens, when and the year, the moved dates as one choice", () => {
    const records = schemeHolidayRows({ calendar, policy: "shift-next", recurrence: weekdays, today: "2026-12-11" }).map((row) => row.record)
    const kept = (filters: Partial<typeof emptyBusinessFilters>) => applyBusinessFilters(records, { ...emptyBusinessFilters, ...filters }, SCHEME_HOLIDAY_FILTER_READERS).map((record) => record.id)
    assert.deepEqual(kept({ collections: ["Moved"] }), ["2026-12-25", "2027-01-01", "2027-03-25"])
    assert.deepEqual(kept({ whens: ["Past"] }), ["2026-01-01", "2026-04-02"])
    assert.deepEqual(kept({ years: ["2026"], whens: ["Upcoming"] }), ["2026-12-25"])
  })
})
