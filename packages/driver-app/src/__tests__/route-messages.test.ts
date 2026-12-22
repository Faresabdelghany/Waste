import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { DriverRouteMessageCreate } from "@waste/contracts/route-messages"
import { ROUTE_MESSAGE_BODY_MAX } from "@waste/domain/execution/route-messages"

import { authorLine, mintMessageId, sendable, sentAt, unseenMessages } from "../route-messages"

describe("a route's messages on the Driver App (O24 of #290)", () => {
  test("a message's id is minted on the device as the API takes it", () => {
    const id = mintMessageId(Date.UTC(2026, 9, 29, 6, 0), (bytes) => bytes.fill(7))
    assert.ok(DriverRouteMessageCreate.safeParse({ id, body: "Running late" }).success, id)
    assert.notEqual(mintMessageId(), mintMessageId())
  })

  test("a text is sent when it says something within the bound, and the thread names the office's and the driver's own", () => {
    assert.equal(sendable("   "), false)
    assert.equal(sendable("x".repeat(ROUTE_MESSAGE_BODY_MAX + 1)), false)
    assert.equal(sendable(" On my way "), true)
    assert.equal(authorLine({ author: "driver", senderName: "Mads Jensen" }), "You")
    assert.equal(authorLine({ author: "office", senderName: "Olivia Larsen" }), "Office · Olivia Larsen")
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
    assert.equal(sentAt({ recordedAt: "2026-12-13T08:30:00.000Z" }, "Africa/Cairo"), "13 Dec, 10:30")
    assert.equal(sentAt({ recordedAt: "2026-12-13T08:30:00.000Z" }, "America/New_York"), "13 Dec, 03:30")
  })
})
