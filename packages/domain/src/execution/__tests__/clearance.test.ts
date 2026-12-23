// A clearance of fly-tipping (M12 of #293): the office's stop at a
// fly-tipping ticket's point, with no container, naming the ticket and the
// fraction it collects and nothing else; no work order, and a stop that puts
// waste on the truck for its time at the kerb.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { A_CLEARANCE_WITH_ITS_FRACTION, A_FLY_TIPPING_TICKET, addedStopIssues, CONTAINERLESS_SERVICES, ONLY_A_BULKY_COLLECTION, POINT_SERVICES, THE_TICKET_ALONE } from "../office-stops"
import { SERVICE_NOUNS } from "../services"
import { OFFICE_STOP_SERVICES, WORK_ORDER_SERVICES } from "../vocabulary"
import { CLEAR_SERVICE_SECONDS, loadsWaste, serviceSecondsOf } from "../workload"

describe("a clearance's shape", () => {
  test("is an office service with no container, standing at a point, and no work order", () => {
    assert.ok((OFFICE_STOP_SERVICES as readonly string[]).includes("clear"))
    assert.ok(CONTAINERLESS_SERVICES.includes("clear"))
    assert.deepEqual(POINT_SERVICES, ["clear"], "only a clearance stands at a point")
    assert.ok(!(WORK_ORDER_SERVICES as readonly string[]).includes("clear"))
    assert.equal(SERVICE_NOUNS.clear, "clearance")
  })

  test("names its ticket and the fraction it collects, and is whole with those alone", () => {
    assert.deepEqual(addedStopIssues({ service: "clear", ticketId: "ticket", wasteFractionId: "residual" }), [])
    assert.deepEqual(addedStopIssues({ service: "clear", wasteFractionId: "residual" }), [{ path: "ticketId", message: A_FLY_TIPPING_TICKET }])
    assert.deepEqual(addedStopIssues({ service: "clear", ticketId: "ticket" }), [{ path: "wasteFractionId", message: A_CLEARANCE_WITH_ITS_FRACTION }])
  })

  test("names no container, place, booking or ledger booking: the ticket's point is where it stands", () => {
    for (const path of ["containerId", "propertyId", "sharedCollectionPointId", "bulkyBookingId", "subscriptionId", "warehouseId", "replacementContainerId"] as const) {
      assert.deepEqual(addedStopIssues({ service: "clear", ticketId: "ticket", wasteFractionId: "residual", [path]: "x" }), [{ path, message: THE_TICKET_ALONE }], path)
    }
    // A null counts as not given, as a form sends one for the field it leaves empty.
    assert.deepEqual(addedStopIssues({ service: "clear", ticketId: "ticket", wasteFractionId: "residual", containerId: null, propertyId: null }), [])
  })

  test("leaves every other service's shape as it was", () => {
    assert.deepEqual(addedStopIssues({ service: "empty", containerId: "bin" }), [])
    assert.deepEqual(addedStopIssues({ service: "empty", containerId: "bin", bulkyBookingId: "booking" }), [{ path: "bulkyBookingId", message: ONLY_A_BULKY_COLLECTION }])
    assert.deepEqual(addedStopIssues({ service: "repair", containerId: "bin", ticketId: "ticket" }), [], "a work order may still answer a ticket")
  })
})

describe("a clearance's workload", () => {
  test("takes its own time at the kerb and loads waste whose weight nothing says", () => {
    assert.equal(serviceSecondsOf({ service: "clear", containerServiceSeconds: null }), CLEAR_SERVICE_SECONDS)
    assert.equal(loadsWaste({ service: "clear" }), true)
  })
})
