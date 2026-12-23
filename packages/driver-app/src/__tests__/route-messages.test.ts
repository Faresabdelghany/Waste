import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { RouteMessage } from "@waste/contracts/route-messages"
import { mintId } from "@waste/domain/ids"
import { ROUTE_MESSAGE_BODY_MAX } from "@waste/domain/execution/route-messages"

import { authorLine, messageDays, officeLine, sendable, sentAt, unseenMessages, writtenAt } from "../route-messages"

describe("a route's messages on the Driver App (O24 of #290)", () => {
  test("a text is sent when it says something within the bound, and the thread names the office's and the driver's own", () => {
    assert.equal(sendable("   "), false)
    assert.equal(sendable("x".repeat(ROUTE_MESSAGE_BODY_MAX + 1)), false)
    assert.equal(sendable(" On my way "), true)
    assert.equal(authorLine({ author: "driver", senderName: "Mads Jensen" }), "You")
    assert.equal(authorLine({ author: "office", senderName: "Olivia Larsen" }), "Olivia Larsen")
    assert.equal(officeLine({ senderName: "Olivia Larsen" }), "Olivia, the office")
  })

  test("the office's messages are new until they are shown, or the driver has answered after them", () => {
    const thread = [{ id: "1", author: "office" }, { id: "2", author: "driver" }, { id: "3", author: "office" }, { id: "4", author: "office" }] as const
    assert.equal(unseenMessages(thread, undefined), 2)
    assert.equal(unseenMessages(thread, "3"), 1)
    assert.equal(unseenMessages(thread, "4"), 0)
    assert.equal(unseenMessages([], undefined), 0)
  })

  test("a message tells when it was sent on the route's project's clock, never the phone's (#781)", () => {
    // 08:30 UTC: 10:30 in Cairo, whatever the phone's own timezone.
    assert.equal(sentAt({ recordedAt: "2026-12-13T08:30:00.000Z" }, "Africa/Cairo"), "10:30")
    assert.equal(sentAt({ recordedAt: "2026-12-13T08:30:00.000Z" }, "America/New_York"), "03:30")
    const id = mintId(Date.parse("2026-12-13T08:30:00.000Z"), new Uint8Array(10))
    assert.equal(writtenAt({ id }, "Africa/Cairo"), "10:30", "and one still on the phone by its id")
  })

  test("the thread is read under its days, on the project's clock", () => {
    const thread = ["2026-12-19T21:30:00.000Z", "2026-12-19T22:30:00.000Z", "2026-12-20T08:00:00.000Z"].map((recordedAt) => ({ recordedAt }) as RouteMessage)
    assert.deepEqual(messageDays(thread, "Africa/Cairo").map((day) => [day.label, day.messages.length]), [["Saturday 19 December", 1], ["Sunday 20 December", 2]])
    assert.deepEqual(messageDays([], "Africa/Cairo"), [])
  })
})
