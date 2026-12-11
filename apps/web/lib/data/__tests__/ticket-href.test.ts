// A ticket listed outside its module (a route's Tickets tab) opens by its
// title as by its Open link: both go to one address, its row in Operate ›
// Tickets.
import assert from "node:assert/strict"
import { test } from "node:test"

import { ticketHref, TICKETS_MODULE } from "../tickets"
import { workspaceHref } from "../workspace-href"

test("a ticket's title and its Open link open the ticket's row in Operate › Tickets", () => {
  assert.equal(ticketHref("ticket-0001"), "/tickets?module=tickets&record=ticket-0001")
  assert.equal(ticketHref("ticket-0001"), workspaceHref(TICKETS_MODULE, "ticket-0001"))
})
