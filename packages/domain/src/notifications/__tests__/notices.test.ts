// A staff notice (O16 of #290): an alert's at or above the severity a person
// picked, and the e-mail an alert, an assigned ticket and a counting rule's
// ticket become.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { alertNotice, countingTicketNotice, severityReaches, ticketAssignedNotice } from "../notices"

describe("an alert's severity against a person's threshold", () => {
  test("reaches it at the threshold and above, never below", () => {
    assert.equal(severityReaches("critical", "high"), true)
    assert.equal(severityReaches("high", "high"), true)
    assert.equal(severityReaches("medium", "high"), false)
    assert.equal(severityReaches("low", "low"), true)
  })
})

describe("the notices", () => {
  test("an alert says its severity, its title and its details, with the project it was raised in", () => {
    assert.deepEqual(alertNotice({ severity: "critical", title: "Route 1042 not started", details: "Planned for 06:30; no session.", detectedAt: "2026-10-29T06:45:00.000Z" }, { projectName: "Copenhagen Central", companyName: "Kystbyen" }), {
      subject: "Critical alert · Route 1042 not started",
      body: "A critical alert was raised in Copenhagen Central.\n\nRoute 1042 not started\nPlanned for 06:30; no session.\n\nDetected 2026-10-29T06:45:00.000Z.\n\n— Kystbyen",
    })
  })

  test("a ticket assigned names its number, subject and priority, and who it is for", () => {
    assert.deepEqual(ticketAssignedNotice({ number: 1207, subject: "Missed collection at Parkvej 18", priority: "high", dueAt: null }, { projectName: "Copenhagen Central", companyName: "Kystbyen", recipientName: "Olivia Larsen" }), {
      subject: "Ticket T-1207 assigned to you · Missed collection at Parkvej 18",
      body: "Olivia Larsen, ticket T-1207 in Copenhagen Central is now yours.\n\nMissed collection at Parkvej 18\nPriority: high.\n\n— Kystbyen",
    })
    assert.match(ticketAssignedNotice({ number: 7, subject: "x", priority: "none", dueAt: "2026-10-30T12:00:00.000Z" }, { projectName: "P", companyName: "C", recipientName: "R" }).body, /Due 2026-10-30T12:00:00\.000Z\./)
  })

  test("a counting rule's ticket names its number, the team it waits with, and what was counted", () => {
    assert.deepEqual(countingTicketNotice({ number: 88, subject: "Emptied too often", description: "13 completed emptyings at this property in March 2026 reached the counting rule." }, { projectName: "Copenhagen Central", companyName: "Kystbyen", teamName: "Customer service" }), {
      subject: "Ticket T-88 for Customer service · Emptied too often",
      body: "A counting rule opened ticket T-88 in Copenhagen Central, waiting with Customer service.\n\nEmptied too often\n13 completed emptyings at this property in March 2026 reached the counting rule.\n\n— Kystbyen",
    })
  })
})
