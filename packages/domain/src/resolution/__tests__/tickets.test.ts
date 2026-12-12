// A ticket's due against the moment it occurred (#740): due before occurred is
// refused, the same instant is on time, and a blank or unreadable side orders nothing.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { dueBeforeOccurred } from "../tickets"

describe("a due before the case occurred", () => {
  test("a due before occurred breaks the order, the same instant and a later one do not", () => {
    assert.equal(dueBeforeOccurred("2026-12-11T08:00:00.000Z", "2026-12-12T10:00:00.000Z"), true)
    assert.equal(dueBeforeOccurred("2026-12-12T10:00:00.000Z", "2026-12-12T10:00:00.000Z"), false)
    assert.equal(dueBeforeOccurred("2026-12-13T10:00:00.000Z", "2026-12-12T10:00:00.000Z"), false)
  })

  test("instants and the wire's text are judged alike", () => {
    assert.equal(dueBeforeOccurred(new Date("2026-12-11T08:00:00Z"), "2026-12-12T10:00:00Z"), true)
    assert.equal(dueBeforeOccurred("2026-12-12T10:00:00Z", new Date("2026-12-12T10:00:00Z")), false)
  })

  test("a blank or unreadable side orders nothing", () => {
    assert.equal(dueBeforeOccurred(null, "2026-12-12T10:00:00Z"), false)
    assert.equal(dueBeforeOccurred(undefined, "2026-12-12T10:00:00Z"), false)
    assert.equal(dueBeforeOccurred("2026-12-11T08:00:00Z", ""), false)
    assert.equal(dueBeforeOccurred("not a time", "2026-12-12T10:00:00Z"), false)
  })
})
