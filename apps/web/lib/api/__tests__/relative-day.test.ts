// A record's Updated (lib/api/records/adapter.ts `relativeDay`): a ticket
// edited 13 minutes before a fresh session read it was "Updated just now"
// (#728). "Just now" is the minute; inside the hour it counts the minutes.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { relativeDay } from "../records/adapter"

const NOW = new Date("2026-12-12T10:00:00")
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const MINUTE = 60_000

describe("a record's Updated", () => {
  test("is just now inside the minute, a clock a little ahead included", () => {
    assert.equal(relativeDay(ago(0), NOW), "Just now")
    assert.equal(relativeDay(ago(59_000), NOW), "Just now")
    assert.equal(relativeDay(ago(-30_000), NOW), "Just now")
  })

  test("counts the minutes inside the hour", () => {
    assert.equal(relativeDay(ago(MINUTE), NOW), "1 minute ago")
    assert.equal(relativeDay(ago(13 * MINUTE), NOW), "13 minutes ago")
    assert.equal(relativeDay(ago(59 * MINUTE + 59_000), NOW), "59 minutes ago")
  })

  test("is today past the hour, and the calendar's days after", () => {
    assert.equal(relativeDay(ago(2 * 60 * MINUTE), NOW), "Today")
    assert.equal(relativeDay(new Date("2026-12-11T10:00:00").toISOString(), NOW), "Yesterday")
  })
})
