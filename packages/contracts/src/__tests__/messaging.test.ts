// Messaging on the wire (O16 of #290): a notice to one of the company's own
// accounts, as its recipient reads it back.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { Message } from "../messaging"
import { refusal } from "./expect"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"
const STAMP = "2026-10-24T08:00:00.000Z"

const message = {
  id: ID,
  createdAt: STAMP,
  updatedAt: STAMP,
  projectId: OTHER,
  userAccountId: ID,
  channel: "email",
  recipient: "olivia.larsen@kystbyen.example",
  subject: "Ticket T-8831 is assigned to you",
  body: "Missed collection: BIN-82014 at Parkvej 18",
  status: "queued",
  attempts: 0,
  provider: null,
  providerMessageId: null,
  reason: null,
  sentAt: null,
}

describe("Message", () => {
  test("is what an account was sent, where to, and how its sending stands", () => {
    assert.deepEqual(Message.parse(message), message)
    const sent = { ...message, status: "sent", attempts: 1, provider: "log", providerMessageId: "log-1", sentAt: STAMP }
    assert.deepEqual(Message.parse(sent), sent)
    assert.deepEqual(refusal(Message.safeParse({ ...message, status: "delivered" })).map((issue) => issue.path), ["status"])
  })

  test("always names the account it went to", () => {
    assert.deepEqual(refusal(Message.safeParse({ ...message, userAccountId: null })).map((issue) => issue.path), ["userAccountId"])
  })
})
