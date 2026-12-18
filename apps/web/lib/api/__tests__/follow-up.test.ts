// The bounded re-reads after a route command whose effect the worker lands,
// and which cancels have the worker open Tickets (#672).
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Timers } from "@/lib/timers"

import { cancelOpensTickets, readAgainAfter, WORKER_FOLLOW_UP_MS } from "../records/follow-up"

function fakeTimers() {
  let next = 0
  const pending = new Map<number, { run: () => void; ms: number }>()
  const timers: Timers = {
    set: (run, ms) => {
      pending.set(++next, { run, ms })
      return next
    },
    clear: (handle) => void pending.delete(handle as number),
  }
  const advance = (to: number) => {
    for (const [handle, { run, ms }] of [...pending].sort((a, b) => a[1].ms - b[1].ms))
      if (ms <= to) {
        pending.delete(handle)
        run()
      }
  }
  return { timers, pending, advance }
}

describe("reading again after the worker", () => {
  test("reads once after each delay, then no more", () => {
    const { timers, pending, advance } = fakeTimers()
    let reads = 0
    readAgainAfter(() => reads++, WORKER_FOLLOW_UP_MS, timers)
    assert.equal(pending.size, WORKER_FOLLOW_UP_MS.length)
    advance(3_000)
    assert.equal(reads, 1)
    advance(60_000)
    assert.equal(reads, WORKER_FOLLOW_UP_MS.length)
    assert.equal(pending.size, 0, "nothing is left to run: the reads are bounded")
  })

  test("stopping, as the page closing does, cancels the reads not yet run", () => {
    const { timers, pending, advance } = fakeTimers()
    let reads = 0
    const stop = readAgainAfter(() => reads++, [1_000, 5_000], timers)
    advance(1_000)
    stop()
    advance(60_000)
    assert.equal(reads, 1)
    assert.equal(pending.size, 0)
  })
})

describe("a cancel the worker opens Tickets for (#672)", () => {
  const route = { serviceDate: "2026-10-05", operatingDate: "2026-10-05" }
  test("on or after the route's day, under a code that loses the work", () => {
    assert.equal(cancelOpensTickets(route, "weather", "2026-10-05"), true)
    assert.equal(cancelOpensTickets(route, "vehicle-breakdown", "2026-10-07"), true)
  })
  test("never ahead of the route's day, nor as a duplicate or a merge", () => {
    assert.equal(cancelOpensTickets(route, "weather", "2026-10-04"), false)
    assert.equal(cancelOpensTickets(route, "duplicate", "2026-10-05"), false)
    assert.equal(cancelOpensTickets(route, "merged", "2026-10-06"), false)
    assert.equal(cancelOpensTickets(route, undefined, "2026-10-06"), false, "no code the office gives, no ticket asked after")
  })
  test("an operating date moved earlier than the service date counts from the earlier day", () => {
    assert.equal(cancelOpensTickets({ serviceDate: "2026-10-06", operatingDate: "2026-10-05" }, "other", "2026-10-05"), true)
  })
})
