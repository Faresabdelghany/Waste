// Fly-tipping's wire (M12 of #293): a ticket carries a point, set on its
// create and its patch and cleared with null; a clearance is the office's
// stop at that point, naming its ticket and the fraction it collects alone;
// and a pickup carries the point it stands at, read as none on an event the
// outbox took before it.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { A_CLEARANCE_WITH_ITS_FRACTION, A_FLY_TIPPING_TICKET, THE_TICKET_ALONE } from "@waste/domain/execution/office-stops"

import { Pickup, PickupAdd } from "../pickups"
import { TicketCreate, TicketPatch } from "../tickets"

const ID = "01a0d2a4-a280-7001-8000-000000000001"
const OTHER = "01a0d2a4-a280-7001-8000-000000000002"
const POINT = { type: "Point", coordinates: [12.5683, 55.6761] }
const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) => result.error?.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) ?? []

describe("a ticket's location", () => {
  const body = { projectId: OTHER, subject: "Mattresses dumped by the recycling point", description: "Three mattresses and bin bags", kind: "fly-tipping" }

  test("is a flat point on the create, absent or null for none", () => {
    assert.deepEqual(TicketCreate.parse({ ...body, location: POINT }).location, POINT)
    assert.equal(TicketCreate.parse(body).location, undefined)
    assert.equal(TicketCreate.parse({ ...body, location: null }).location, null)
    assert.equal(TicketCreate.safeParse({ ...body, location: { type: "Point", coordinates: [12.5, 55.6, 4] } }).success, false, "a third ordinate is refused")
    assert.equal(TicketCreate.safeParse({ ...body, location: { type: "Point", coordinates: [200, 55.6] } }).success, false, "a longitude out of range is refused")
  })

  test("is set or cleared on a patch, which it alone changes", () => {
    assert.deepEqual(TicketPatch.parse({ location: POINT }), { location: POINT })
    assert.deepEqual(TicketPatch.parse({ location: null }), { location: null })
  })
})

describe("the office's clearance", () => {
  test("names its ticket and the fraction it collects, and nothing else", () => {
    assert.deepEqual(PickupAdd.parse({ service: "clear", ticketId: ID, wasteFractionId: OTHER }), { service: "clear", ticketId: ID, wasteFractionId: OTHER })
    assert.deepEqual(issues(PickupAdd.safeParse({ service: "clear", wasteFractionId: OTHER })), [{ path: "ticketId", message: A_FLY_TIPPING_TICKET }])
    assert.deepEqual(issues(PickupAdd.safeParse({ service: "clear", ticketId: ID })), [{ path: "wasteFractionId", message: A_CLEARANCE_WITH_ITS_FRACTION }])
    assert.deepEqual(issues(PickupAdd.safeParse({ service: "clear", ticketId: ID, wasteFractionId: OTHER, propertyId: OTHER, containerId: ID })), [
      { path: "containerId", message: THE_TICKET_ALONE },
      { path: "propertyId", message: THE_TICKET_ALONE },
    ])
  })
})

describe("a pickup's location", () => {
  const stop = {
    id: ID,
    projectId: OTHER,
    routeId: OTHER,
    containerId: null,
    position: 3,
    status: "planned",
    origin: "office",
    service: "clear",
    reason: null,
    contaminantCodeId: null,
    note: null,
    propertyId: null,
    sharedCollectionPointId: null,
    location: POINT,
    wasteFractionId: OTHER,
    arrivedAt: null,
    outcomeAt: null,
    subscriptionId: null,
    warehouseId: null,
    replacementContainerId: null,
    bulkyBookingId: null,
    movedFromPickupId: null,
    fill: null,
    createdAt: "2026-12-11T08:00:00.000Z",
    updatedAt: "2026-12-11T08:00:00.000Z",
  }

  test("is the point a clearance stands at, with no address", () => {
    assert.deepEqual(Pickup.parse(stop), stop)
  })

  test("reads as none on an event the outbox took before it", () => {
    const { location: _location, ...before } = stop
    assert.equal(Pickup.parse({ ...before, service: "empty", containerId: ID }).location, null)
  })
})
