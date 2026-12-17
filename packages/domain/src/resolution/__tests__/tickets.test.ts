// A ticket's due against the moment it occurred (#740): due before occurred is
// refused, the same instant is on time, and a blank or unreadable side orders nothing;
// and what an edit moved, field by field (#767).
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { dueBeforeOccurred, ticketChanges } from "../tickets"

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

describe("ticketChanges (#767)", () => {
  test("names each field the edit moved as [before, after], values compared as JSON spells them, and nothing it left", () => {
    const before = { subject: "Bin lids", priority: "none", dueAt: null, location: { type: "Point", coordinates: [12.5, 55.6] }, routeId: "r1" }
    assert.deepEqual(ticketChanges(before, { subject: "Bin lids left open", priority: "none", dueAt: "2026-10-02T07:00:00.000Z", location: { type: "Point", coordinates: [12.5, 55.6] }, routeId: null }), {
      subject: ["Bin lids", "Bin lids left open"],
      dueAt: [null, "2026-10-02T07:00:00.000Z"],
      routeId: ["r1", null],
    })
    assert.deepEqual(ticketChanges({}, { "fieldValues.requestedOn": "2026-10-05" }), { "fieldValues.requestedOn": [null, "2026-10-05"] }, "a field the ticket held none of was none")
    assert.equal(ticketChanges(before, { ...before }), null, "an edit restating the case moved nothing")
    assert.equal(ticketChanges(before, { subject: undefined }), null, "undefined is a field the edit left alone")
  })
})
