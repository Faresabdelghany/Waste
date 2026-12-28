import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { numberLabel, numberOf, routeLabel, scaleTicketLabel, ticketLabel } from "../numbering"

describe("a numbered document's label", () => {
  test("is the number under its series' prefix", () => {
    assert.equal(routeLabel(1042), "RC-1042")
    assert.equal(routeLabel(7), "RC-7")
    assert.equal(ticketLabel(8831), "T-8831")
    assert.equal(scaleTicketLabel(12), "ST-12")
  })

  test("is read back by the same table: the number under the document's prefix, or null", () => {
    assert.equal(numberOf("route", "RC-1042"), 1042)
    assert.equal(numberOf("route", numberLabel("route", 7)), 7)
    assert.equal(numberOf("route", "T-1042"), null, "a ticket's")
    assert.equal(numberOf("route", "RC-"), null)
    assert.equal(numberOf("route", "RC-12a"), null)
    assert.equal(numberOf("ticket", "T-0042"), 42)
  })
})
