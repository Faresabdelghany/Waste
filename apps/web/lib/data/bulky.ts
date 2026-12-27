// Bulky-waste booking on the web (O11 of #290): the words and the bodies the
// office's surfaces speak. Operate › Bulky Bookings books a customer's items
// onto a day a route of the project runs on, routes a booking onto a route of
// its day, and cancels one still booked (`/bulky-bookings`). The pure half
// lives here, so a test spells it; the surfaces are
// components/waste/commands/bulky-surfaces.tsx, the adapter
// lib/api/records/bulky-bookings.ts.
import type { BulkyAvailableDay } from "@waste/contracts/bulky"
import { BULKY_ITEM_QUANTITY_MAX, BULKY_ITEMS_MAX, BULKY_WINDOW_DAYS_MAX } from "@waste/domain/execution/bulky"
import { NOT_STARTED_ROUTE_STATUSES, type BulkyBookingStatus } from "@waste/domain/execution/vocabulary"
import { addDays, formatShortDay } from "@waste/domain/days"
import { isOneOf } from "@waste/domain/lists"
import { count } from "@waste/domain/text"

import { moduleAt } from "@/lib/modules/keys"
import type { BusinessRecord, ModuleLocation } from "@/lib/data/business-modules"
import { mintedRecord } from "@/lib/data/containers"

import { itemsSentence } from "./pickup-services"

export const BULKY_BOOKINGS_MODULE = moduleAt("operate.bulky-bookings") satisfies ModuleLocation

/** The record's keys the surfaces read beside the facts. */
export const BULKY_SERVER_ID_KEY = "bulkyServerId"
export const BULKY_STATUS_KEY = "bulkyStatus"
export const BULKY_DAY_KEY = "day"
export const BULKY_ITEMS_KEY = "items"

export const BULKY_STATUS_LABELS: Readonly<Record<BulkyBookingStatus, string>> = { booked: "Booked", routed: "Routed", collected: "Collected", cancelled: "Cancelled" }

/** The items one booking lists at most, and the most of one item: the API's own caps. */
export { BULKY_ITEM_QUANTITY_MAX, BULKY_ITEMS_MAX as ITEMS_MAX }

/** One item as the dialog edits it: the count a string, as an input holds it. */
export type ItemRow = { description: string; quantity: string }

/** The items a dialog holds, as the wire takes them, or the sentence that refuses them. */
export function itemsOf(rows: readonly ItemRow[]): { description: string; quantity: number }[] | string {
  const listed = rows.filter((row) => row.description.trim() !== "" || row.quantity.trim() !== "")
  if (listed.length === 0) return "List an item at least"
  if (listed.length > BULKY_ITEMS_MAX) return `List ${BULKY_ITEMS_MAX} items at most`
  const items: { description: string; quantity: number }[] = []
  for (const row of listed) {
    const quantity = Number(row.quantity)
    if (row.description.trim() === "") return "Say what each item is"
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > BULKY_ITEM_QUANTITY_MAX) return `Give each item a count from 1 to ${BULKY_ITEM_QUANTITY_MAX}`
    items.push({ description: row.description.trim(), quantity })
  }
  return items
}

export { itemsSentence }

/** A day a route runs on, as the day list names it: "Tue 9 Mar · 2 routes · 3 booked". */
export function dayOption(day: BulkyAvailableDay): { value: string; label: string } {
  return { value: day.day, label: [formatShortDay(day.day), count(day.routes, "route"), ...(day.booked === 0 ? [] : [`${day.booked} booked`])].join(" · ") }
}

/** The window an availability read asks for: from the project's today, as far ahead as the API answers in one read. */
export const availabilityWindow = (today: string): { from: string; to: string } => ({ from: today, to: addDays(today, BULKY_WINDOW_DAYS_MAX - 1) })

/** What the booking dialog holds once filled in: every id the web's, the place one of the two. */
export type BookingDraft = {
  projectId: string
  customerId: string
  agreementId: string
  propertyId: string
  sharedCollectionPointId: string
  wasteFractionId: string
  day: string
  items: readonly { description: string; quantity: number }[]
  note: string
}

/** The row the booking dialog makes, minted for the session: the adapter's `toCreateBody` reads its values (lib/api/records/bulky-bookings.ts). */
export function bookingRecordOf(draft: BookingDraft, placeName: string, now: number): BusinessRecord {
  return mintedRecord({
    id: `bulky-bookings-bulky-booking-${now}`,
    name: `Bulky collection · ${placeName} · ${formatShortDay(draft.day)}`,
    status: BULKY_STATUS_LABELS.booked,
    recordKind: "Bulky booking",
    values: {
      projectId: draft.projectId,
      customerId: draft.customerId,
      agreementId: draft.agreementId,
      propertyId: draft.propertyId,
      sharedCollectionPointId: draft.sharedCollectionPointId,
      wasteFractionId: draft.wasteFractionId,
      [BULKY_DAY_KEY]: draft.day,
      [BULKY_ITEMS_KEY]: JSON.stringify(draft.items),
      ...(draft.note.trim() === "" ? {} : { note: draft.note.trim() }),
    },
  })
}

const valueOf = (record: BusinessRecord, key: string): string => {
  const value = record.submittedValues?.[key]
  return typeof value === "string" ? value : ""
}

/** The agreements a customer's booking may be made under: the customer's own, signed, and in force on a day the availability window holds after its project's today — its last day in after today, its first day before the window ends. The API judges the day picked. */
export function agreementsOfCustomer<T extends BusinessRecord>(agreements: readonly T[], customerId: string, todayOf: (projectId: string) => string): T[] {
  return agreements.filter((record) => {
    if (customerId === "" || valueOf(record, "customerId") !== customerId || record.status !== "Active") return false
    const today = todayOf(valueOf(record, "projectId"))
    const first = valueOf(record, "effectiveFrom")
    const last = valueOf(record, "effectiveTo")
    return (last === "" || last > today) && (first === "" || first <= availabilityWindow(today).to)
  })
}

/** The places a booking under an agreement may be at: those its subscriptions serve, not ended — the property's or the shared point's web id. The API judges the day. */
export function placesOfAgreement(subscriptions: readonly BusinessRecord[], agreementId: string): ReadonlySet<string> {
  const places = new Set<string>()
  for (const subscription of subscriptions) {
    if (agreementId === "" || valueOf(subscription, "agreementId") !== agreementId || subscription.status === "Expired") continue
    const place = valueOf(subscription, "propertyId") || valueOf(subscription, "sharedPointId")
    if (place !== "") places.add(place)
  }
  return places
}

export function routesForBooking<T extends BusinessRecord>(routes: readonly T[], booking: BusinessRecord): T[] {
  const projectId = valueOf(booking, "projectId")
  const day = valueOf(booking, BULKY_DAY_KEY)
  return routes.filter((route) => valueOf(route, "projectId") === projectId && valueOf(route, "operatingDate") === day && isOneOf(valueOf(route, "status"), NOT_STARTED_ROUTE_STATUSES))
}

export function bookingsForRoute(bookings: readonly BusinessRecord[], route: BusinessRecord): { value: string; label: string }[] {
  const projectId = valueOf(route, "projectId")
  const day = valueOf(route, "operatingDate")
  return bookings.filter((booking) => bookingMoves(booking) && valueOf(booking, "projectId") === projectId && valueOf(booking, BULKY_DAY_KEY) === day).map((booking) => ({ value: booking.id, label: `${booking.context} · ${booking.description}` }))
}

/** A booking's place by web id, and which of the two it is; undefined where the row names none. */
export function bookingPlaceOf(booking: BusinessRecord): { kind: "property" | "point"; webId: string } | undefined {
  const property = valueOf(booking, "propertyId")
  if (property !== "") return { kind: "property", webId: property }
  const point = valueOf(booking, "sharedCollectionPointId")
  return point === "" ? undefined : { kind: "point", webId: point }
}

export const withBookingDay = (booking: BusinessRecord, day: string): BusinessRecord => ({ ...booking, value: day, submittedValues: { ...booking.submittedValues, [BULKY_DAY_KEY]: day } })

/** Whether a booking's details offer Route, Change day and Cancel: only a booked one moves. */
export const bookingMoves = (record: BusinessRecord): boolean => valueOf(record, BULKY_STATUS_KEY) === "booked"
