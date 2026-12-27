// The wire of bulky-waste booking (O11 of #290,
// @waste/domain/execution/bulky): the Bulky Bookings, and the days a place
// may be booked on. The routes are apps/api/src/routes/bulky-bookings.ts.
//
// A booking names its customer, the place (one of two), the agreement it is
// made under, the day, the fraction and the items; the area is the server's,
// read from the place and the day. Its status is a reading, and its stop the
// office's Add stop (`PickupAdd.bulkyBookingId`).
import { BULKY_ITEM_QUANTITY_MAX, BULKY_ITEMS_MAX, BULKY_WINDOW_DAYS_MAX, ONE_PLACE, WINDOW_TOO_WIDE } from "@waste/domain/execution/bulky"
import { BULKY_BOOKING_STATUSES } from "@waste/domain/execution/vocabulary"
import { placesNamed } from "@waste/domain/registry/served-places"
import * as z from "zod"

import { IsoDate, IsoDateTime } from "./dates"
import { PickupStatus } from "./execution"
import { Id } from "./ids"
import { dayWindow, ProjectScopedListQuery, requiredDayWindow } from "./queries"
import { NonNegativeInt, PositiveInt, resourceBodies, stamped } from "./resource"
import { Label, Paragraph } from "./text"

/** Where a booking stands: booked, routed by a planned stop, collected by a completed one, or cancelled. */
export const BulkyBookingStatus = z.enum(BULKY_BOOKING_STATUSES)
export type BulkyBookingStatus = z.infer<typeof BulkyBookingStatus>

export const BulkyItem = z.strictObject({
  description: Label,
  quantity: PositiveInt.max(BULKY_ITEM_QUANTITY_MAX),
})
export type BulkyItem = z.infer<typeof BulkyItem>

const Items = z.array(BulkyItem).min(1).max(BULKY_ITEMS_MAX)

/** The stop that names a booking now: its planned one, or the one that collected it. */
export const BulkyStop = z.object({ pickupId: Id, routeId: Id, status: PickupStatus })
export type BulkyStop = z.infer<typeof BulkyStop>

export const BulkyBooking = z.object({
  ...stamped,
  projectId: Id,
  customerId: Id,
  agreementId: Id,
  propertyId: Id.nullable(),
  sharedCollectionPointId: Id.nullable(),
  wasteFractionId: Id,
  day: IsoDate,
  items: z.array(BulkyItem),
  note: Paragraph.nullable(),
  status: BulkyBookingStatus,
  /** The planning area the place lies in on the day; null where it lies in none. */
  planningAreaId: Id.nullable(),
  /** The Bulky Schedule it was booked under, and the product it is charged at: a booking's made before 2026-12-27, null since. */
  scheduleId: Id.nullable(),
  productId: Id.nullable(),
  /** Its live stop; null while booked or cancelled. */
  stop: BulkyStop.nullable(),
  bookedBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  cancelledBy: Id.nullable(),
  cancelReason: Paragraph.nullable(),
})
export type BulkyBooking = z.infer<typeof BulkyBooking>

const onePlace = (body: { propertyId?: string | null; sharedCollectionPointId?: string | null }): boolean => placesNamed(body) === 1

/** `POST /bulky-bookings`: the customer, the place, the agreement, the day, the fraction and the items. A patch moves a booked booking's day, judged again, replaces its items whole, or changes its note. */
const bulkyBookingBodies = resourceBodies(
  {
    customerId: Id,
    agreementId: Id,
    propertyId: Id.nullable().optional(),
    sharedCollectionPointId: Id.nullable().optional(),
    wasteFractionId: Id,
    day: IsoDate,
    items: Items,
    note: Paragraph.nullable().optional(),
  },
  { createOnly: { customerId: true, agreementId: true, propertyId: true, sharedCollectionPointId: true, wasteFractionId: true } },
)

export const BulkyBookingCreate = bulkyBookingBodies.create.refine(onePlace, { message: ONE_PLACE, path: ["propertyId"] })
export type BulkyBookingCreate = z.infer<typeof BulkyBookingCreate>

export const BulkyBookingPatch = bulkyBookingBodies.patch
export type BulkyBookingPatch = z.infer<typeof BulkyBookingPatch>

/** `POST /bulky-bookings/:id/cancel`: why. */
export const BulkyBookingCancel = z.strictObject({ reason: Paragraph })
export type BulkyBookingCancel = z.infer<typeof BulkyBookingCancel>

/** A page of bookings: one project's, of one status, customer, place or area, over a window of their days. */
export const BulkyBookingListQuery = dayWindow(
  ProjectScopedListQuery.extend({
    status: BulkyBookingStatus.optional(),
    customerId: Id.optional(),
    propertyId: Id.optional(),
    sharedCollectionPointId: Id.optional(),
    planningAreaId: Id.optional(),
  }),
)
export type BulkyBookingListQuery = z.infer<typeof BulkyBookingListQuery>

/** `GET /bulky-bookings/availability`: the place, optionally under the project it is of, and the window of days, both ends included. */
export const BulkyAvailabilityQuery = requiredDayWindow(
  z
    .strictObject({
      projectId: Id.optional(),
      propertyId: Id.optional(),
      sharedCollectionPointId: Id.optional(),
    })
    .refine(onePlace, { message: ONE_PLACE, path: ["propertyId"] }),
  { maxDays: { days: BULKY_WINDOW_DAYS_MAX, tooLong: WINDOW_TOO_WIDE } },
)
export type BulkyAvailabilityQuery = z.infer<typeof BulkyAvailabilityQuery>

/** One day the place may be booked on: how many routes of its project not started yet run on it, and how many bookings are for it. */
export const BulkyAvailableDay = z.object({ day: IsoDate, routes: PositiveInt, booked: NonNegativeInt })
export type BulkyAvailableDay = z.infer<typeof BulkyAvailableDay>

/** The place's days in the window, in date order: each one after the project's today that a route runs on. */
export const BulkyAvailability = z.object({ days: z.array(BulkyAvailableDay) })
export type BulkyAvailability = z.infer<typeof BulkyAvailability>
