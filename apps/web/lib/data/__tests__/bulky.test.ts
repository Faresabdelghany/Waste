// Bulky-waste booking's words on the web (O11 of #290): the items a dialog
// holds, the days it offers, and what its pickers list.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { mintedRecord } from "../containers"

import { agreementsOfCustomer, bookingPlaceOf, bookingRecordOf, bookingsForRoute, dayOption, placesOfAgreement, routesForBooking, withBookingDay, itemsOf, itemsSentence } from "../bulky"

describe("a booking's items", () => {
  test("are the rows filled in, each with a description and a count from 1 to 100, empty rows left out", () => {
    assert.deepEqual(itemsOf([{ description: " Sofa ", quantity: "1" }, { description: "", quantity: "" }, { description: "Chair", quantity: "2" }]), [
      { description: "Sofa", quantity: 1 },
      { description: "Chair", quantity: 2 },
    ])
    assert.equal(itemsOf([{ description: "", quantity: "" }]), "List an item at least")
    assert.equal(itemsOf([{ description: "", quantity: "2" }]), "Say what each item is")
    assert.equal(itemsOf([{ description: "Sofa", quantity: "0" }]), "Give each item a count from 1 to 100")
    assert.equal(itemsSentence([{ description: "Sofa", quantity: 1 }, { description: "Chair", quantity: 2 }]), "Sofa, 2 × Chair")
  })
})

describe("a day the dialog offers", () => {
  test("names its weekday, the routes that run and the bookings it holds already", () => {
    assert.deepEqual(dayOption({ day: "2027-03-09", routes: 1, booked: 0 }), { value: "2027-03-09", label: "Tue 9 Mar · 1 route" })
    assert.deepEqual(dayOption({ day: "2027-03-16", routes: 2, booked: 3 }), { value: "2027-03-16", label: "Tue 16 Mar · 2 routes · 3 booked" })
  })
})

describe("the pickers of a booking", () => {
  const row = (id: string, status: string, values: Record<string, string>) => mintedRecord({ id, name: id, status, recordKind: "Row", values })

  test("offer the customer's signed agreements alone, in force on a day the availability window holds", () => {
    const signed = (id: string, values: Record<string, string>) => row(id, "Active", { customerId: "customer-1", projectId: "project-1", ...values })
    const agreements = [
      signed("agreement-1", { effectiveFrom: "2026-01-01" }),
      row("agreement-2", "Draft", { customerId: "customer-1" }),
      row("agreement-3", "Active", { customerId: "customer-2" }),
      signed("agreement-4", { effectiveFrom: "2026-01-01", effectiveTo: "2027-03-01" }),
      signed("agreement-5", { effectiveFrom: "2026-01-01", effectiveTo: "2027-03-02" }),
      signed("agreement-6", { effectiveFrom: "2027-05-31" }),
      signed("agreement-7", { effectiveFrom: "2027-06-01" }),
    ]
    const todayOf = (project: string) => (project === "project-1" ? "2027-03-01" : "")
    assert.deepEqual(
      agreementsOfCustomer(agreements, "customer-1", todayOf).map((record) => record.id),
      ["agreement-1", "agreement-5", "agreement-6"],
      "ended on today or before, or starting past the window's last day, 2027-05-31, is not offered",
    )
    assert.deepEqual(agreementsOfCustomer(agreements, "", todayOf), [])
  })

  test("offer the routes of the booking's project running on its day, not started", () => {
    const booking = bookingRecordOf({ projectId: "project-1", customerId: "c", agreementId: "a", propertyId: "p", sharedCollectionPointId: "", wasteFractionId: "f", day: "2027-03-09", items: [{ description: "Sofa", quantity: 1 }], note: "" }, "Parkvej 18", 1)
    const routes = [
      row("route-1", "Planned", { projectId: "project-1", operatingDate: "2027-03-09", status: "planned" }),
      row("route-2", "Ready", { projectId: "project-1", operatingDate: "2027-03-09", status: "ready" }),
      row("route-3", "Active", { projectId: "project-1", operatingDate: "2027-03-09", status: "active" }),
      row("route-4", "Planned", { projectId: "project-1", operatingDate: "2027-03-10", status: "planned" }),
      row("route-5", "Planned", { projectId: "project-2", operatingDate: "2027-03-09", status: "planned" }),
    ]
    assert.deepEqual(
      routesForBooking(routes, booking).map((record) => record.id),
      ["route-1", "route-2"],
    )
  })
})

describe("a booking's place and day", () => {
  const row = (id: string, status: string, values: Record<string, string>) => mintedRecord({ id, name: id, status, recordKind: "Row", values })
  const booking = bookingRecordOf({ projectId: "project-1", customerId: "c", agreementId: "agreement-1", propertyId: "property-1", sharedCollectionPointId: "", wasteFractionId: "f", day: "2027-03-09", items: [{ description: "Sofa", quantity: 1 }], note: "" }, "Parkvej 18", 1)

  test("are the places the agreement's subscriptions serve, not ended", () => {
    const subscriptions = [
      row("subscription-1", "Active", { agreementId: "agreement-1", propertyId: "property-1" }),
      row("subscription-2", "Pending", { agreementId: "agreement-1", sharedPointId: "shared-point-1" }),
      row("subscription-3", "Expired", { agreementId: "agreement-1", propertyId: "property-9" }),
      row("subscription-4", "Active", { agreementId: "agreement-2", propertyId: "property-2" }),
    ]
    assert.deepEqual([...placesOfAgreement(subscriptions, "agreement-1")], ["property-1", "shared-point-1"])
  })

  test("move by the day alone, and the place is read off the row", () => {
    assert.deepEqual(bookingPlaceOf(booking), { kind: "property", webId: "property-1" })
    assert.equal(withBookingDay(booking, "2027-03-16").submittedValues?.day, "2027-03-16")
  })

  test("a route's Add stop offers the booked bookings of its project for the day it runs", () => {
    const route = row("route-1", "Planned", { projectId: "project-1", operatingDate: "2027-03-09", status: "planned" })
    const booked = { ...booking, id: "bulky-booking-1", submittedValues: { ...booking.submittedValues, bulkyStatus: "booked" } }
    const routed = { ...booked, id: "bulky-booking-2", submittedValues: { ...booked.submittedValues, bulkyStatus: "routed" } }
    const otherDay = withBookingDay({ ...booked, id: "bulky-booking-3" }, "2027-03-10")
    assert.deepEqual(
      bookingsForRoute([booked, routed, otherDay], route).map((option) => option.value),
      ["bulky-booking-1"],
    )
  })
})
