// What a Ticket's bodies hold to at the boundary, in the words a refusal
// says: the rules the table's checks hold too — a pickup names its route, a
// re-collection's route and stop go with `recollected`, a product with a
// resolution Finance charges for — and the bounds of what a body carries.
import { BILLABLE_RESOLUTIONS } from "./vocabulary"

/** What a ticket whose label is not its number is told. */
export const LABEL_IS_THE_NUMBER = "label is the number under the ticket prefix"

/** What a body naming a pickup without its route is told. */
export const PICKUP_WITH_ITS_ROUTE = "Name the pickup's route with the pickup"

/** A pickup names its route: the table's `ticket_pickup_shape`, over a body that carries the whole picture. */
export const pickupWithItsRoute = (links: { routeId?: string | null; pickupId?: string | null } | undefined): boolean => links === undefined || links.pickupId == null || links.routeId != null

/** The pickup rule on a patch, where only both halves in the body are judged: a body moving `pickupId` alone names the stored route, and the route holds it. */
export const pickupWithItsRouteOnPatch = (links: { routeId?: string | null; pickupId?: string | null } | undefined): boolean => links === undefined || links.pickupId == null || links.routeId !== null

/** What a due before the moment the case occurred is told (#728, #740): by the API at `dueAt`, and by the web at the field, in the details' Due and in its adapter. */
export const DUE_BEFORE_OCCURRED = "Due comes on or after Occurred."

/**
 * Whether a due comes before the moment the case occurred; the same instant is on time. False while either is
 * absent or unreadable, since a ticket with no due date has nothing to order. A string is read as `Date` reads it,
 * so the web's local `datetime` text and the wire's ISO instant are both judged here.
 */
export function dueBeforeOccurred(dueAt: Date | string | null | undefined, occurredAt: Date | string | null | undefined): boolean {
  const due = instantOf(dueAt)
  const occurred = instantOf(occurredAt)
  return due !== undefined && occurred !== undefined && due < occurred
}

const instantOf = (value: Date | string | null | undefined): number | undefined => {
  if (value === null || value === undefined || value === "") return undefined
  const at = (typeof value === "string" ? new Date(value) : value).getTime()
  return Number.isFinite(at) ? at : undefined
}

/** What a create naming neither a type nor a kind is told. */
export const TYPE_OR_KIND = "Name the ticket's type, or its kind for the kind's default type"

/** What a completion naming a re-collection route with another resolution is told. */
export const RECOLLECTION_ROUTE_WITH_RECOLLECTED = "Name the re-collection's route with recollected and with nothing else"

/** The re-collection's route goes with `recollected`: the table's `ticket_recollection_shape`. */
export const recollectionRouteWithRecollected = (body: { resolution?: string; recollectionRouteId?: string }): boolean => body.recollectionRouteId === undefined || body.resolution === "recollected"

/** What a completion naming a re-collection stop without its route is told. */
export const RECOLLECTION_STOP_WITH_ITS_ROUTE = "Name the re-collection's stop with the route it is a stop of"

/** The re-collection's stop goes with its route (#111): the table's `ticket_recollection_pickup_shape`. */
export const recollectionStopWithItsRoute = (body: { recollectionRouteId?: string; recollectionPickupId?: string }): boolean => body.recollectionPickupId === undefined || body.recollectionRouteId !== undefined

/** What a completion naming a product with a resolution nothing is charged for is told. */
export const CHARGE_WITH_A_BILLABLE_RESOLUTION = "Only a re-collection or a service is charged; name a product with recollected or serviced"

/** The product goes with a resolution Finance charges for (#291 C3): the table's `ticket_charge_shape`. */
export const chargeWithABillableResolution = (body: { resolution: string; productId?: string }): boolean => body.productId === undefined || (BILLABLE_RESOLUTIONS as readonly string[]).includes(body.resolution)

/** What a project's charges naming a kind or a type twice are told. */
export const KIND_CHARGED_ONCE = "Each ticket kind or type is charged at one product; name each once"

/** The office's note after the record's reply: bounded so the two, a blank line between, fit a comment's paragraph. */
export const REPLY_NOTE_MAX = 1500

/**
 * What an occurrence ahead of the clock is told (#767), by the API at `occurredAt` and by the web at the field: a case is
 * recorded once it has happened, so its moment is never in the future (the API allowing a device's skew of minutes).
 */
export const OCCURRED_NOT_AHEAD = "Occurred cannot be in the future."

/** One field an edit moved, as `[before, after]` (#767): JSON values as the wire spells them, null for none. */
export type TicketChange = readonly [unknown, unknown]

/**
 * What an edit of a ticket's own fields moved (#767): each key of `after` whose value differs from `before`'s, as
 * `[before, after]`, values compared as JSON spells them; undefined in `after` is a field the edit left alone. Null
 * where nothing moved, so an edit restating the case appends no history row.
 */
export function ticketChanges(before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>): Record<string, TicketChange> | null {
  const changes: Record<string, TicketChange> = {}
  for (const [key, value] of Object.entries(after)) {
    if (value === undefined) continue
    const was = before[key] ?? null
    if (JSON.stringify(was) !== JSON.stringify(value)) changes[key] = [was, value]
  }
  return Object.keys(changes).length === 0 ? null : changes
}
