// The door of bulky-waste booking (O11 of #290): which days a place may be
// booked on, and the booking made for one. The office's routes
// (apps/api/src/routes/bulky-bookings.ts) call both, and the citizen portal
// (#383) is to call the same two for a signed-in customer's own places and
// agreement, behind its own fence: the rules of a booking live here, never in
// a route alone.
//
// A day may be booked where a route of the project not started yet runs on it
// (`@waste/domain/execution/bulky`): the office adds the route, then books,
// and any number of bookings may share the day. A booking keeps the lowest
// area code whose boundary in force that day holds its place, for the lists
// that narrow by area; a place with no location, or in no area, has none.
//
// The caller has proved the ids are the project's — the customer, the
// agreement, the place, the fraction — and answered a 400 for any that is
// not; what is judged here is what the rows say: the agreement the
// customer's (an invalid `customerId`), signed and in force on the day, the
// place one it serves that day, then the day itself — each a conflict but
// the first, in the domain's sentence, thrown as `Refused`.
import { refuseBulkyDay, type BulkyDay } from "@waste/domain/execution/bulky"
import { NOT_STARTED_ROUTE_STATUSES } from "@waste/domain/execution/vocabulary"
import { Refused } from "@waste/domain/refusal"
import { and, asc, count, eq, gt, gte, inArray, isNull, lte, sql } from "drizzle-orm"

import type { Tx } from "../client"
import { validOn } from "../query/valid-on"
import { agreement, subscription } from "../schema/agreements"
import { bulkyBooking, bulkyBookingItem } from "../schema/bulky"
import { property, sharedCollectionPoint } from "../schema/customers"
import { route } from "../schema/execution"
import { planningArea, planningAreaBoundary } from "../schema/planning-areas"
import type { Scope } from "../query/project-clock"

/** A booking's place: a property or a shared collection point, one of the two. */
export type BulkyPlace = { propertyId: string | null; sharedCollectionPointId: string | null }

export const agreementNotSigned = (number: string, status: string): string => `Agreement ${number} is ${status}; a bulky collection is booked under a signed one`
export const agreementNotInForce = (number: string, day: string): string => `Agreement ${number} is not in force on ${day}`
export const NOT_THE_CUSTOMERS = "The agreement is not this customer's"
export const notServedUnder = (number: string, day: string): string => `Agreement ${number} serves nothing at this place on ${day}`

/** The planning area the place lies in on the day, the lowest code where areas overlap; null where it has no location or lies in none. */
export async function bulkyAreaOf(tx: Tx, scope: Scope, place: BulkyPlace, day: string): Promise<string | null> {
  const location =
    place.propertyId !== null
      ? sql`(select ${property.location} from ${property} where ${property.companyId} = ${scope.companyId} and ${property.projectId} = ${scope.projectId} and ${property.id} = ${place.propertyId})`
      : sql`(select ${sharedCollectionPoint.location} from ${sharedCollectionPoint} where ${sharedCollectionPoint.companyId} = ${scope.companyId} and ${sharedCollectionPoint.projectId} = ${scope.projectId} and ${sharedCollectionPoint.id} = ${place.sharedCollectionPointId})`
  const [area] = await tx
    .select({ id: planningArea.id })
    .from(planningArea)
    .innerJoin(planningAreaBoundary, and(eq(planningAreaBoundary.companyId, planningArea.companyId), eq(planningAreaBoundary.planningAreaId, planningArea.id)))
    .where(and(eq(planningArea.companyId, scope.companyId), eq(planningArea.projectId, scope.projectId), validOn(planningAreaBoundary, day), sql`extensions.st_contains(${planningAreaBoundary.boundary}, ${location})`))
    .orderBy(asc(planningArea.code), asc(planningArea.id))
    .limit(1)
  return area?.id ?? null
}

/**
 * The days a bulky collection may be booked on inside the window, both ends
 * included, after the project's today, in date order: each day a route of the
 * project not started yet runs on, with how many run and how many bookings
 * not cancelled are for it.
 */
export async function bulkyDaysOf(tx: Tx, scope: Scope, window: { from: string; to: string }, today: string): Promise<BulkyDay[]> {
  const running = await tx
    .select({ day: route.operatingDate, routes: count() })
    .from(route)
    .where(and(eq(route.companyId, scope.companyId), eq(route.projectId, scope.projectId), inArray(route.status, [...NOT_STARTED_ROUTE_STATUSES]), gt(route.operatingDate, today), gte(route.operatingDate, window.from), lte(route.operatingDate, window.to)))
    .groupBy(route.operatingDate)
    .orderBy(asc(route.operatingDate))
  if (running.length === 0) return []
  const booked = new Map(
    (
      await tx
        .select({ day: bulkyBooking.day, booked: count() })
        .from(bulkyBooking)
        .where(and(eq(bulkyBooking.companyId, scope.companyId), eq(bulkyBooking.projectId, scope.projectId), gte(bulkyBooking.day, window.from), lte(bulkyBooking.day, window.to), isNull(bulkyBooking.cancelledAt)))
        .groupBy(bulkyBooking.day)
    ).map((row) => [row.day, row.booked]),
  )
  return running.map(({ day, routes }) => ({ day, routes, booked: booked.get(day) ?? 0 }))
}

/** What a booking is made of, the caller having proved each id the project's. */
export type BulkyBookingInput = {
  customerId: string
  agreementId: string
  place: BulkyPlace
  wasteFractionId: string
  day: string
  items: readonly { description: string; quantity: number }[]
  note: string | null
  /** The person booking it; null where no person of the company does. */
  bookedBy: string | null
}

/**
 * The agreement a booking names, as its rules read it on the day, held to
 * the first of them: it is the customer's, an invalid `customerId` where it
 * is another's.
 */
async function customersAgreement(tx: Tx, scope: Scope, input: Pick<BulkyBookingInput, "customerId" | "agreementId" | "day">): Promise<{ number: string; status: string; inForce: boolean }> {
  const [row] = await tx
    .select({ number: agreement.number, customerId: agreement.customerId, status: agreement.status, inForce: sql<boolean>`${validOn(agreement, input.day)}` })
    .from(agreement)
    .where(and(eq(agreement.companyId, scope.companyId), eq(agreement.projectId, scope.projectId), eq(agreement.id, input.agreementId)))
    .limit(1)
  if (row === undefined) throw new Error(`a bulky booking's agreement ${input.agreementId} was proved the project's and then not there`)
  if (row.customerId !== input.customerId) throw Refused.invalid("customerId", NOT_THE_CUSTOMERS)
  return row
}

/** The first of the agreement's rules alone, for a caller that judges every 400 of its body before any 409. */
export async function requireCustomersAgreement(tx: Tx, scope: Scope, input: Pick<BulkyBookingInput, "customerId" | "agreementId" | "day">): Promise<void> {
  await customersAgreement(tx, scope, input)
}

/**
 * The agreement a booking is made under, judged on the day: the customer's
 * (an invalid `customerId`), signed, in force, and serving the place that
 * day (a conflict each, in that order).
 */
export async function requireBookableAgreement(tx: Tx, scope: Scope, input: Pick<BulkyBookingInput, "customerId" | "agreementId" | "place" | "day">): Promise<void> {
  const row = await customersAgreement(tx, scope, input)
  if (row.status !== "active") throw Refused.conflict(agreementNotSigned(row.number, row.status))
  if (!row.inForce) throw Refused.conflict(agreementNotInForce(row.number, input.day))
  const [serving] = await tx
    .select({ id: subscription.id })
    .from(subscription)
    .where(
      and(
        eq(subscription.companyId, scope.companyId),
        eq(subscription.agreementId, input.agreementId),
        input.place.propertyId !== null ? eq(subscription.propertyId, input.place.propertyId) : eq(subscription.sharedCollectionPointId, input.place.sharedCollectionPointId ?? ""),
        validOn(subscription, input.day),
      ),
    )
    .limit(1)
  if (serving === undefined) throw Refused.conflict(notServedUnder(row.number, input.day))
}

/** Holds a booking's day to the rule: after the project's today, and one a route runs on (409 in the domain's sentence otherwise). */
export async function requireBulkyDay(tx: Tx, scope: Scope, day: string, today: string): Promise<void> {
  const refusal = refuseBulkyDay(await bulkyDaysOf(tx, scope, { from: day, to: day }, today), day, today)
  if (refusal !== undefined) throw Refused.conflict(refusal)
}

export async function bookBulky(tx: Tx, scope: Scope, id: string, input: BulkyBookingInput, today: string): Promise<string> {
  await requireBookableAgreement(tx, scope, input)
  await requireBulkyDay(tx, scope, input.day, today)
  await tx.insert(bulkyBooking).values({
    id,
    ...scope,
    customerId: input.customerId,
    agreementId: input.agreementId,
    propertyId: input.place.propertyId,
    sharedCollectionPointId: input.place.sharedCollectionPointId,
    wasteFractionId: input.wasteFractionId,
    day: input.day,
    planningAreaId: await bulkyAreaOf(tx, scope, input.place, input.day),
    note: input.note,
    bookedBy: input.bookedBy,
  })
  await replaceBulkyItems(tx, scope, id, input.items)
  return id
}

export async function replaceBulkyItems(tx: Tx, scope: Scope, bookingId: string, items: readonly { description: string; quantity: number }[]): Promise<void> {
  await tx.delete(bulkyBookingItem).where(and(eq(bulkyBookingItem.companyId, scope.companyId), eq(bulkyBookingItem.bookingId, bookingId)))
  if (items.length > 0) await tx.insert(bulkyBookingItem).values(items.map((item, index) => ({ ...scope, bookingId, position: index + 1, description: item.description, quantity: item.quantity })))
}

