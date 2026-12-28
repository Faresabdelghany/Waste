import type { APIRequestContext } from "@playwright/test"
import { formatShortDay } from "@waste/domain/days"

import { dayIn, driverNamed, SEEDED_DRIVER } from "./dispatched-route"
import { seededDriverDoor } from "./driver-door"
import { uniqueName } from "./env"
import { chainLanded, expect, problemOf, test } from "./fixtures"
import { answerOf, openRoute, pick, routeCommand, toasts } from "./routes-support"
import { listAll, projectNamed, TESTER_PROJECT } from "./tester"

// Bulky-waste booking on the API (O11 of #290). Each test draws a planning
// area for its run somewhere no other run's area is, with a property inside
// it served under a customer's agreement. A booking goes on a day a planned or
// ready route of the project runs on; there is no schedule, no limit and no
// price (2026-12-27).
//
// The first drives the API alone: the office adds a route for tomorrow, the
// availability read answers that day, and two bookings share it; a day with
// no route is refused. The office routes the first booking as a stop on the
// route, assigned to the seeded driver and dispatched, and the driver's read
// of the route lists the stop at the property with the booking's items.
//
// The second drives the office's web (O11b): Operate › Bulky Bookings' dialog
// books the customer's items on a day a route runs; the booking's details move
// it to another such day, and the route of that day's Add stop collects it as
// a bulky booking. Every body is the one the contracts take, read off the
// browser's own request. Everything is made for the run, uniquely named, and
// never cleaned up.

type Named = { id: string; name: string }
type Day = { day: string; routes: number; booked: number }
type Booking = { id: string; status: string; day: string; items: { description: string; quantity: number }[]; stop: { pickupId: string; routeId: string; status: string } | null; planningAreaId: string | null; scheduleId: string | null; productId: string | null }
type DriverStop = { id: string; service: string; containerId: string | null; propertyId: string | null; bulkyBookingId: string | null; bulkyItems: { description: string; quantity: number }[] }

const made = async <T>(api: APIRequestContext, path: string, data: unknown): Promise<T> => {
  const response = await api.post(path, { data })
  expect(response.status(), `POST ${path}: ${await response.text()}`).toBe(201)
  return (await response.json()) as T
}

/** A square of about a hundred metres at a spot drawn for the run, far from the seed's areas and, with odds of millions to one, from any earlier run's. */
function spot(): { centre: [number, number]; square: { type: "Polygon"; coordinates: [number, number][][] } } {
  const [lon, lat] = [9 + Math.random() * 1.5, 56 + Math.random() * 1.2].map((value) => Math.round(value * 10_000) / 10_000)
  const d = 0.001
  return {
    centre: [lon, lat],
    square: { type: "Polygon", coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] },
  }
}

type Ground = { project: Named; area: Named; property: Named; customer: Named; agreement: { id: string; number: string }; fraction: Named; today: string }

async function groundFor(api: APIRequestContext): Promise<Ground> {
  const project = await projectNamed(api, TESTER_PROJECT)
  const fraction = (await listAll<Named>(api, "/waste-fractions")).find((row) => row.name === "Residual")
  if (fraction === undefined) throw new Error("the seed holds no Residual fraction")
  const today = dayIn("Europe/Copenhagen")
  const { centre, square } = spot()
  const area = await made<Named>(api, "/planning-areas", { projectId: project.id, code: uniqueName("E2E-BLK").replace(/\s+/g, "-").toUpperCase(), name: uniqueName("E2E Bulky area"), purpose: "service-operations", boundary: { boundary: square, validFrom: today } })
  const property = await made<Named>(api, "/properties", { projectId: project.id, name: uniqueName("E2E Bulky property"), address: "Skovvej 1, 8600 Silkeborg", kind: "residential", location: { type: "Point", coordinates: centre } })
  const customer = await made<Named>(api, "/customers", { kind: "person", name: uniqueName("E2E Bulky customer") })
  const collection = await made<Named>(api, "/products", { projectId: project.id, name: uniqueName("E2E Bulky residual"), kind: "container-collection", unit: "pickup", status: "active" })
  const agreement = await made<{ id: string; number: string }>(api, "/agreements", { projectId: project.id, number: uniqueName("E2E-BLK").replace(/\s+/g, "-").toUpperCase(), customerId: customer.id, payerCustomerId: customer.id, status: "active", billingCadence: "monthly", currency: "DKK", validFrom: today, validTo: null })
  await made(api, `/agreements/${agreement.id}/subscriptions`, { productId: collection.id, propertyId: property.id, validFrom: today, validTo: null })
  return { project, area, property, customer, agreement, fraction, today }
}

const daysAfter = (today: string, days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

test("a bulky booking goes on a day a route runs, which takes any number of them; the office routes it as a stop of that day, and the driver reads its items", async ({ api, browser }) => {
  test.setTimeout(120_000)
  const driver = await driverNamed(api, SEEDED_DRIVER.name)
  const { project, area, property, customer, agreement, fraction, today } = await groundFor(api)

  const day = daysAfter(today, 1)
  const route = await made<{ id: string }>(api, "/routes", { projectId: project.id, operatingDate: day, driverId: driver.id, acceptSameDay: true })
  const offered = async () => {
    const read = await api.get(`/bulky-bookings/availability?propertyId=${property.id}&from=${today}&to=${daysAfter(today, 14)}`)
    expect(read.status(), await read.text()).toBe(200)
    return ((await read.json()) as { days: Day[] }).days
  }
  const days = await offered()
  expect(days.every((offer) => offer.day > today && offer.routes >= 1)).toBe(true)
  const before = days.find((offer) => offer.day === day)
  expect(before).toBeTruthy()

  const body = { customerId: customer.id, agreementId: agreement.id, propertyId: property.id, wasteFractionId: fraction.id, day, items: [{ description: "Sofa", quantity: 1 }, { description: "Mattress", quantity: 2 }], note: "By the garage" }
  const booking = await made<Booking>(api, "/bulky-bookings", body)
  expect(booking).toMatchObject({ status: "booked", day, items: body.items, stop: null, planningAreaId: area.id, scheduleId: null, productId: null })
  await made<Booking>(api, "/bulky-bookings", body)
  expect((await offered()).find((offer) => offer.day === day)?.booked).toBeGreaterThanOrEqual((before?.booked ?? 0) + 2)
  const empty = daysAfter(today, 400)
  const refused = await api.post("/bulky-bookings", { data: { ...body, day: empty } })
  expect(refused.status()).toBe(409)
  expect((await problemOf(refused)).detail).toContain(empty)

  const stop = await made<{ id: string; service: string; containerId: string | null; propertyId: string | null; bulkyBookingId: string | null }>(api, `/routes/${route.id}/pickups`, { service: "bulky", bulkyBookingId: booking.id })
  expect({ service: stop.service, containerId: stop.containerId, propertyId: stop.propertyId, bulkyBookingId: stop.bulkyBookingId }).toEqual({ service: "bulky", containerId: null, propertyId: property.id, bulkyBookingId: booking.id })
  const routed = (await (await api.get(`/bulky-bookings/${booking.id}`)).json()) as Booking
  expect({ status: routed.status, stop: routed.stop }).toEqual({ status: "routed", stop: { pickupId: stop.id, routeId: route.id, status: "planned" } })
  const cancel = await api.post(`/bulky-bookings/${booking.id}/cancel`, { data: { reason: "Customer called" } })
  expect(cancel.status()).toBe(409)
  const dispatched = await api.post(`/routes/${route.id}/dispatch`)
  expect(dispatched.status(), await dispatched.text()).toBe(200)

  const asDriver = await seededDriverDoor(browser)
  try {
    const read = await asDriver.get(`/driver/routes/${route.id}`)
    expect(read.status(), await read.text()).toBe(200)
    const pickups = ((await read.json()) as { pickups: DriverStop[] }).pickups
    const card = pickups.find((pickup) => pickup.id === stop.id)
    expect(card).toMatchObject({ service: "bulky", containerId: null, propertyId: property.id, bulkyBookingId: booking.id, bulkyItems: body.items })
  } finally {
    await asDriver.dispose()
  }
})

test("the office books a bulky collection through its dialog on a day a route runs, moves it to another from its details, and the route of that day's Add stop collects it", async ({ api, page }) => {
  test.setTimeout(150_000)
  const { project, property, customer, agreement, fraction, today } = await groundFor(api)
  const [first, second] = [daysAfter(today, 2), daysAfter(today, 3)]
  await made(api, "/routes", { projectId: project.id, operatingDate: first })
  const route = await made<{ id: string; label: string }>(api, "/routes", { projectId: project.id, operatingDate: second })
  const dayNamed = (day: string) => page.getByRole("option", { name: new RegExp(`^${formatShortDay(day)} \\d+ route`) })

  const listed = answerOf(page, "GET", "/bulky-bookings")
  await page.goto("/operate?module=bulky-bookings")
  expect((await listed).status()).toBe(200)
  await chainLanded(page)
  const book = page.getByRole("button", { name: "Book bulky collection" })
  await expect(book).toBeEnabled({ timeout: 30_000 })
  await book.click()
  const dialog = page.getByRole("dialog", { name: "Book bulky collection" })
  await pick(dialog, page, "Customer", customer.name)
  await pick(dialog, page, "Agreement", `${agreement.number} · ${customer.name}`)
  const [availability] = await Promise.all([answerOf(page, "GET", "/bulky-bookings/availability"), pick(dialog, page, "Property", property.name)])
  expect(availability.status()).toBe(200)
  await pick(dialog, page, "Waste fraction", fraction.name)
  await dialog.getByRole("combobox", { name: /^Day/ }).click()
  await dayNamed(first).click()
  await dialog.getByLabel("Item 1", { exact: true }).fill("Wardrobe")
  await dialog.getByLabel("Note for the driver").fill("Ring twice")
  const [booked] = await Promise.all([answerOf(page, "POST", "/bulky-bookings"), dialog.getByRole("button", { name: "Book", exact: true }).click()])
  expect(booked.status(), await booked.text()).toBe(201)
  expect(booked.request().postDataJSON()).toEqual({ customerId: customer.id, agreementId: agreement.id, propertyId: property.id, wasteFractionId: fraction.id, day: first, items: [{ description: "Wardrobe", quantity: 1 }], note: "Ring twice" })
  const booking = (await booked.json()) as Booking

  const details = page.getByTestId("bulky-booking-commands")
  await details.getByRole("button", { name: "Change day" }).click()
  const moving = page.getByRole("dialog", { name: "Change day" })
  await moving.getByRole("combobox", { name: "Day" }).click()
  await dayNamed(second).click()
  const [moved] = await Promise.all([answerOf(page, "PATCH", `/bulky-bookings/${booking.id}`), moving.getByRole("button", { name: "Move booking" }).click()])
  expect(moved.status(), await moved.text()).toBe(200)
  expect(moved.request().postDataJSON()).toEqual({ day: second })
  await expect(toasts(page)).toContainText("Booking moved")

  const details_ = await openRoute(page, route)
  const addStop = await routeCommand(page, details_, "Add stop")
  await expect(addStop).toBeEnabled({ timeout: 30_000 })
  await addStop.click()
  const adding = page.getByRole("dialog", { name: "Add stop" })
  await pick(adding, page, "Collect", "A bulky booking")
  await adding.getByRole("combobox", { name: /^Bulky booking/ }).click()
  await page.getByRole("option", { name: new RegExp(customer.name) }).click()
  const [stopped] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/pickups`), adding.getByRole("button", { name: "Add stop" }).click()])
  expect(stopped.status(), await stopped.text()).toBe(201)
  expect(stopped.request().postDataJSON()).toEqual({ service: "bulky", bulkyBookingId: booking.id })
  expect(((await stopped.json()) as { note: string | null }).note).toBe("Ring twice")
  const routed = (await (await api.get(`/bulky-bookings/${booking.id}`)).json()) as Booking
  expect([routed.status, routed.day]).toEqual(["routed", second])
})
