import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { maskedAddress } from "../address"

describe("an address in a log line", () => {
  test("keeps an e-mail's first letter and domain, and a phone's last two digits", () => {
    assert.equal(maskedAddress("email", "hanne.holm@example.dk"), "h***@example.dk")
    assert.equal(maskedAddress("sms", "+45 20 30 40 50"), "***50")
    assert.equal(maskedAddress("email", "odd"), "***")
  })
})
