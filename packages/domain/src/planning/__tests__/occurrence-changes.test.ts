import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ServiceDay } from "../../days"
import { danishHolidayName, holidayListFromDates } from "../holiday-names"
import { occurrenceChanges } from "../occurrence-changes"
import { occurrencePreview, type OccurrencePreviewInput } from "../occurrences"
import type { SchemeRecurrence } from "../recurrence"
import { DANISH_WEEKEND, REGRESSION_HOLIDAY_DATES, calendarOf, weekdays } from "./holiday-fixture"

const calendar = calendarOf(holidayListFromDates(REGRESSION_HOLIDAY_DATES, danishHolidayName), DANISH_WEEKEND)

// Mon and Thu from Mon 7 Dec to Wed 23 Dec 2026: before the holidays.
const scheme = (recurrence: Partial<SchemeRecurrence> = {}, holidayPolicy: OccurrencePreviewInput["holidayPolicy"] = "skip"): OccurrencePreviewInput => ({
  recurrence: { ...weekdays, serviceDays: ["monday", "thursday"] as ServiceDay[], effectiveFrom: "2026-12-07", effectiveTo: "2026-12-23", ...recurrence },
  holidayPolicy,
  calendar,
})
const read = ({ rows }: ReturnType<typeof occurrenceChanges>) => rows.map(({ row, change }) => [row.date, change])

describe("occurrenceChanges", () => {
  test("the same answers change nothing, and the rows are the preview's", () => {
    const changes = occurrenceChanges(scheme(), scheme())
    assert.deepEqual([changes.added, changes.removed], [0, 0])
    assert.deepEqual(changes.rows, occurrencePreview(scheme()).rows.map((row) => ({ row, change: null })))
  })

  test("a service day more adds its dates, and one less leaves its dates in place as removed", () => {
    const changes = occurrenceChanges(scheme(), scheme({ serviceDays: ["monday", "wednesday"] }))
    assert.deepEqual([changes.added, changes.removed], [3, 2])
    assert.deepEqual(read(changes), [
      ["2026-12-07", null],
      ["2026-12-09", "added"],
      ["2026-12-10", "removed"],
      ["2026-12-14", null],
      ["2026-12-16", "added"],
      ["2026-12-17", "removed"],
      ["2026-12-21", null],
      ["2026-12-23", "added"],
    ])
  })

  test("a date moves to where the new holiday policy puts it, and a date now skipped is one row", () => {
    const december = { serviceDays: ["friday"] as ServiceDay[], effectiveFrom: "2026-12-18", effectiveTo: "2026-12-31" }
    // Christmas Day is a Friday; the next working day is Mon 28 Dec.
    const shifted = occurrenceChanges(scheme(december, "collect"), scheme(december, "shift-next"))
    assert.deepEqual(read(shifted), [["2026-12-18", null], ["2026-12-25", "removed"], ["2026-12-28", "added"]])
    const skipped = occurrenceChanges(scheme(december, "collect"), scheme(december, "skip"))
    assert.deepEqual(read(skipped), [["2026-12-18", null], ["2026-12-25", null]])
    assert.deepEqual([skipped.added, skipped.removed, skipped.rows[1].row.status], [0, 1, "skipped"])
  })

  test("a later start removes the dates before it, and an open-ended preview reaching further is no change", () => {
    const ongoing = { effectiveTo: "" }
    const later = occurrenceChanges(scheme(ongoing), scheme({ ...ongoing, effectiveFrom: "2026-12-14" }))
    assert.deepEqual([later.added, later.removed], [0, 2])
    assert.deepEqual(read(later).slice(0, 3), [["2026-12-07", "removed"], ["2026-12-10", "removed"], ["2026-12-14", null]])
    const earlier = occurrenceChanges(scheme({ ...ongoing, effectiveFrom: "2026-12-14" }), scheme(ongoing))
    assert.deepEqual([earlier.added, earlier.removed], [2, 0])
  })

  test("an end date removes the dates past it, and taking it away adds them back", () => {
    const ended = occurrenceChanges(scheme(), scheme({ effectiveTo: "2026-12-16" }))
    assert.deepEqual(read(ended).slice(-2), [["2026-12-17", "removed"], ["2026-12-21", "removed"]])
    const open = occurrenceChanges(scheme(), scheme({ effectiveTo: "" }))
    assert.equal(open.removed, 0)
    assert.equal(open.added, occurrencePreview(scheme({ effectiveTo: "" })).count - occurrencePreview(scheme()).count)
  })
})
