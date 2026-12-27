// Bulky-waste booking (O11 of #290): the days a place may be booked on, what
// a collected booking is charged, and where a Bulky Booking stands. Pure, so
// the office's form, the API's availability read and the booking's own
// judgement are one rule.
//
// A booking is for a day after the project's today that a route of the
// project not started yet runs on: the office adds the route, then books. Any
// number of bookings may share a day.
//
// A booking made under a Bulky Schedule, before 2026-12-27, is charged once
// collected at the product it froze: as one job for a product sold by the
// `job`, or at its items' count, the sum of its lines' quantities, for one
// sold by the `item` (#449), so a sofa and two mattresses are three. One made
// since names no product and is charged nothing.
//
// A booking's status is read off its cancel stamp and the stop that names it:
// a planned stop routes it, a completed one collected it, and a stop skipped
// or failed leaves it booked again, the office's to move and route anew.
import type { ProductUnit } from "../registry/vocabulary"
import type { BulkyBookingStatus, PickupStatus } from "./vocabulary"

/** The most items one booking lists. */
export const BULKY_ITEMS_MAX = 20
/** The most of one item a booking lists. */
export const BULKY_ITEM_QUANTITY_MAX = 100
/** The most days one availability read spans, both ends included. */
export const BULKY_WINDOW_DAYS_MAX = 92
/** What an availability read over a wider window is told. */
export const WINDOW_TOO_WIDE = `Ask for ${BULKY_WINDOW_DAYS_MAX} days at most`
/** What a booking, or an availability read, naming no place or two is told. */
export const ONE_PLACE = "Name a property or a shared collection point, one of the two"

/** The units a bulky collection is charged by (#449): the booking as one job, or each of its items. */
export const BULKY_PRODUCT_UNITS = ["job", "item"] as const satisfies readonly ProductUnit[]

export const isBulkyProductUnit = (unit: ProductUnit): boolean => (BULKY_PRODUCT_UNITS as readonly ProductUnit[]).includes(unit)

export function bulkyQuantity(unit: ProductUnit, items: readonly { quantity: number }[]): number {
  return unit === "item" ? items.reduce((total, item) => total + item.quantity, 0) : 1
}

/** One day a place may be booked on: how many routes not started yet run on it, and how many bookings not cancelled are for it. */
export type BulkyDay = { day: string; routes: number; booked: number }

/** What a day no route runs on is told. */
export const noRouteThatDay = (day: string): string => `No route runs on ${day}: add one for that day first, then book the bulky collection on it`
/** What a day on or before the project's today is told. */
export const notAfterToday = (today: string): string => `A bulky collection is booked for a day after today, ${today}`

/** Why a booking may not be for the day: after the project's today first, then a day a route runs on; undefined where it may. */
export function refuseBulkyDay(days: readonly BulkyDay[], day: string, today: string): string | undefined {
  if (day <= today) return notAfterToday(today)
  return days.some((candidate) => candidate.day === day) ? undefined : noRouteThatDay(day)
}

export function bulkyBookingStatus(booking: { cancelledAt: unknown; stopStatus: PickupStatus | null }): BulkyBookingStatus {
  if (booking.cancelledAt !== null && booking.cancelledAt !== undefined) return "cancelled"
  if (booking.stopStatus === "planned") return "routed"
  if (booking.stopStatus === "completed") return "collected"
  return "booked"
}

/** The commands a booking's status gates, as a sentence names each. */
export type BulkyCommand = "route" | "cancel" | "change"
const DONE: Readonly<Record<BulkyCommand, string>> = { route: "routed", cancel: "cancelled", change: "changed" }

/** What a command a booking's status refuses is told: only a booked one is moved, routed or cancelled. */
export const onlyABookedBooking = (status: BulkyBookingStatus, command: BulkyCommand): string =>
  status === "routed" ? `The booking is routed already; take its stop off the route before it can be ${DONE[command]}` : `The booking is ${status}; only a booked one can be ${DONE[command]}`

/** What a stop added for a booking on a route of another day is told. */
export const notTheBookingsDay = (day: string, operatingDate: string): string => `The booking is for ${day}, and the route runs on ${operatingDate}`
