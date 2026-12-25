import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { TICKET_RESOLUTIONS, TICKET_STATUSES } from "@waste/domain/resolution/vocabulary"

import { invoiceLine, invoiceStanding, momentOf, ticketLine, ticketStanding } from "../words"

/** The words with their no-break spaces read as spaces. */
const plain = (text: string) => text.replaceAll("\u00a0", " ")

describe("the portal's words (#383)", () => {
  test("a ticket says where it stands, and once completed what it ended in", () => {
    assert.equal(ticketStanding({ status: "open", resolution: null }), "Received")
    assert.equal(ticketStanding({ status: "rejected", resolution: null }), "Closed")
    assert.equal(ticketStanding({ status: "completed", resolution: "recollected" }), "New collection arranged")
    for (const status of TICKET_STATUSES) assert.ok(ticketStanding({ status, resolution: null }), status)
    for (const resolution of TICKET_RESOLUTIONS) assert.ok(ticketStanding({ status: "completed", resolution }), resolution)
  })

  test("a ticket's line leaves out a kind that says nothing to a customer", () => {
    const occurredAt = "2026-10-05T23:30:00.000Z"
    assert.equal(plain(ticketLine({ label: "T-12", kind: "missed-collection", occurredAt }, "Europe/Copenhagen")), "T-12 · Missed collection · 6 Oct 2026")
    assert.equal(plain(ticketLine({ label: "T-13", kind: "internal-task", occurredAt }, "UTC")), "T-13 · 5 Oct 2026")
  })

  test("only an overdue invoice is coloured, and a credit note asks for nothing", () => {
    assert.deepEqual(invoiceStanding({ paymentStatus: "overdue" }), { word: "Overdue", tone: "destructive" })
    assert.deepEqual(invoiceStanding({ paymentStatus: "open" }), { word: "To pay", tone: "neutral" })
    assert.deepEqual(invoiceStanding({ paymentStatus: null }), { word: "Credit note", tone: "neutral" })
  })

  test("an invoice's line names the due day while something is owed, and what is left once a part is paid", () => {
    const invoice = { issuedOn: "2026-10-05", dueOn: "2026-11-04", grossMinor: 50_000, outstandingMinor: 50_000, currency: "DKK" }
    assert.equal(plain(invoiceLine(invoice)), "Issued 5 Oct 2026 · due 4 Nov 2026")
    assert.match(plain(invoiceLine({ ...invoice, outstandingMinor: 20_000 })), /due 4 Nov 2026 · DKK 200\.00 left to pay$/)
    assert.equal(plain(invoiceLine({ ...invoice, outstandingMinor: 0 })), "Issued 5 Oct 2026")
  })

  test("a message's moment is the reader's own clock", () => {
    assert.equal(momentOf("2026-10-05T12:02:00.000Z", "Europe/Copenhagen"), "5 Oct 2026, 14:02")
  })
})
