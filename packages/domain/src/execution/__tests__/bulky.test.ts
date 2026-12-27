// Bulky-waste booking (O11 of #290): a day is bookable after today where a
// route runs on it, and a booking's status is its stamp and its stop.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { PRODUCT_UNITS } from "../../registry/vocabulary"
import { bulkyBookingStatus, bulkyQuantity, isBulkyProductUnit, noRouteThatDay, notAfterToday, onlyABookedBooking, refuseBulkyDay } from "../bulky"

describe("a day a booking may take", () => {
  const days = [
    { day: "2027-03-02", routes: 1, booked: 0 },
    { day: "2027-03-09", routes: 2, booked: 40 },
  ]

  test("comes after today and has a route, judged in that order, however many bookings it holds", () => {
    assert.equal(refuseBulkyDay(days, "2027-03-09", "2027-03-02"), undefined)
    assert.equal(refuseBulkyDay(days, "2027-03-02", "2027-03-02"), notAfterToday("2027-03-02"))
    assert.equal(refuseBulkyDay(days, "2027-03-10", "2027-03-02"), noRouteThatDay("2027-03-10"))
  })
})

describe("a booking's status", () => {
  test("is cancelled by its stamp, routed by a planned stop, collected by a completed one, and booked otherwise", () => {
    assert.equal(bulkyBookingStatus({ cancelledAt: "2027-03-01T10:00:00Z", stopStatus: null }), "cancelled")
    assert.equal(bulkyBookingStatus({ cancelledAt: null, stopStatus: "planned" }), "routed")
    assert.equal(bulkyBookingStatus({ cancelledAt: null, stopStatus: "completed" }), "collected")
    assert.equal(bulkyBookingStatus({ cancelledAt: null, stopStatus: null }), "booked")
  })

  test("refuses a command in a sentence that says what to do", () => {
    assert.equal(onlyABookedBooking("routed", "cancel"), "The booking is routed already; take its stop off the route before it can be cancelled")
    assert.equal(onlyABookedBooking("collected", "change"), "The booking is collected; only a booked one can be changed")
  })
})

describe("what a collected booking is charged (#449)", () => {
  test("a product sold by the item is charged the items' count, the sum of the lines; one sold by the job is the booking once", () => {
    const items = [{ quantity: 1 }, { quantity: 2 }, { quantity: 4 }]
    assert.equal(bulkyQuantity("item", items), 7)
    assert.equal(bulkyQuantity("job", items), 1)
  })

  test("a bulky collection is charged at a product sold by the job or by the item, and by no other unit", () => {
    assert.deepEqual(PRODUCT_UNITS.filter(isBulkyProductUnit), ["job", "item"])
  })
})
