// What the Driver App's screens read off the door's last read and the
// Command Queue (Issue #145). The browser disables what the read model makes
// impossible — no Start on a route that is not ready, no outcome on a stop
// already decided, nothing on a route completed — holds off a second tap
// while one waits, and otherwise lets the server decide: nothing here judges
// a licence, a vehicle's status or another route's session, so a start the
// server will refuse is still offered and its sentence shown when it comes
// back (no local `decide`, ADR-0004).
//
// One reading goes past the last read, and only to offer, never to show: a
// start waiting in the queue counts as the route underway, so a driver who
// started out of reach can go on recording stops, which the server then
// judges in order behind the start.
import type { DriverPickup, DriverRouteDetail } from "@waste/contracts/driver-commands"
import type { FlatPoint } from "@waste/contracts/geojson"
import type { ActivePlan } from "@waste/contracts/plans"
import type { Route } from "@waste/contracts/routes"
import type { Session } from "@waste/contracts/sessions"
import { extraEmptyings } from "@waste/domain/execution/services"
import { count } from "@waste/domain/text"
import { stopsInOrder } from "@waste/domain/execution/routes"

import { itemsSentence, PICKUP_SERVICE_LABELS } from "./words/pickup-services"
import type { QueueEntry } from "./command-queue"
import { pickupIdOf, type PilotCommandKind } from "./commands"

const OUTCOMES: readonly PilotCommandKind[] = ["complete-pickup", "skip-pickup", "fail-pickup"]

export function waitingOn(waiting: readonly QueueEntry[], routeId: string): QueueEntry[] {
  return waiting.filter((entry) => entry.command.routeId === routeId)
}

const waits = (waiting: readonly QueueEntry[], routeId: string, kinds: readonly PilotCommandKind[]): boolean => waitingOn(waiting, routeId).some((entry) => kinds.includes(entry.command.kind))

/** One entry of the route screen's list: a stop, or an unload visit the active Plan makes on the way (O15 of #290). */
export type RouteEntry<Stop> = { kind: "stop"; stop: Stop } | { kind: "unload"; unloadingStationId: string }

/**
 * The stops in the order they are driven with the active Plan's unload
 * visits between them, each after the stop it follows: where the vehicle is
 * full, it empties at the station and goes on. A visit after a stop the read
 * does not carry is left out, and a Plan from an API before them has none.
 */
export function entriesInOrder<Stop extends Pick<DriverPickup, "id" | "position" | "sequence">>(pickups: readonly Stop[], plan: Pick<ActivePlan, "unloads"> | null): RouteEntry<Stop>[] {
  const unloads = plan?.unloads ?? []
  return stopsInOrder(pickups).flatMap((stop): RouteEntry<Stop>[] => [
    { kind: "stop", stop },
    ...unloads.filter((unload) => unload.afterPickupId === stop.id).map((unload): RouteEntry<Stop> => ({ kind: "unload", unloadingStationId: unload.unloadingStationId })),
  ])
}

/**
 * What a stop collects, beneath its address: the container's label and the
 * fraction, or the fraction alone at an address-only stop the office added
 * (#111), which names no container — never a dangling separator.
 */
export function stopCollects(stop: Pick<DriverPickup, "containerLabel" | "wasteFractionName">): string {
  return stop.containerLabel === null ? stop.wasteFractionName : `${stop.containerLabel} · ${stop.wasteFractionName}`
}

/** The fill estimate's question (M23 of #293): the stop by its number, beneath it what the stop collects, its container named once. */
export function fillQuestion(stop: Pick<DriverPickup, "containerLabel" | "wasteFractionName">, number: number): { title: string; description: string } {
  return { title: `How full was stop ${number}?`, description: stopCollects(stop) }
}

/** What an office emptying of a container generation's plan empties on the route as well is: a second visit the office asked for. */
export const EXTRA_EMPTYING = "Extra emptying"

/**
 * What each of a route's stops is for, beside its status, where it is more
 * than its collection (O3 of #290): a work order by its service — a swap with
 * the container the driver brings, by its label (O3b), a bulky collection
 * with the items the driver takes away (O11) — an extra emptying by
 * the domain's one rule (`extraEmptyings`), read once for the route; a
 * collection is not in the map. A stop read from an API before the service is
 * a collection.
 */
export function stopServices(stops: readonly DriverPickup[]): ReadonlyMap<string, string> {
  const extra = extraEmptyings(stops)
  const labels = new Map<string, string>()
  for (const stop of stops) {
    const service = stop.service ?? "empty"
    if (service === "swap" && stop.replacementContainerLabel != null) labels.set(stop.id, `${PICKUP_SERVICE_LABELS.swap} for ${stop.replacementContainerLabel}`)
    else if (service === "bulky" && (stop.bulkyItems?.length ?? 0) > 0) labels.set(stop.id, `${PICKUP_SERVICE_LABELS.bulky}: ${itemsSentence(stop.bulkyItems)}`)
    else if (service !== "empty") labels.set(stop.id, PICKUP_SERVICE_LABELS[service])
    else if (extra.has(stop.id)) labels.set(stop.id, EXTRA_EMPTYING)
  }
  return labels
}

/** A point as Maps reads it: latitude, then longitude. */
const mapsPlace = ({ coordinates: [longitude, latitude] }: FlatPoint): string => `${latitude},${longitude}`

/** "Open in Maps" over the pickup's own point, which the phone hands to its maps app; null for a property not yet geocoded. */
export function mapsHref(location: FlatPoint | null): string | null {
  if (location === null) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsPlace(location))}`
}

/** The most places one Maps link hands over: a destination and three waypoints, the most a Maps URL takes in a phone's browser (nine in the app or on a desktop). */
export const MAPS_STOPS_MAX = 4

/**
 * "Navigate the next stops in Maps": from wherever the phone is, through the
 * next places still to do in the order they are driven, the last of those one
 * link carries the destination. A stop already decided, or with its outcome
 * waiting to be sent, is behind the driver; a stop with no point is left out;
 * stops at one place (a property's several bins) are one waypoint. The link
 * moves on as stops are decided. Null when no stop still to do has a point.
 */
export function routeMapsHref(route: Pick<DriverRouteDetail, "id" | "pickups">, waiting: readonly QueueEntry[]): string | null {
  const decided = new Set(
    waitingOn(waiting, route.id)
      .filter((entry) => OUTCOMES.includes(entry.command.kind))
      .map((entry) => pickupIdOf(entry.command)),
  )
  const places: string[] = []
  for (const stop of stopsInOrder(route.pickups)) {
    if (stop.status !== "planned" || decided.has(stop.id) || stop.location === null) continue
    const place = mapsPlace(stop.location)
    if (places[places.length - 1] !== place) places.push(place)
    if (places.length === MAPS_STOPS_MAX) break
  }
  if (places.length === 0) return null
  const destination = places[places.length - 1]
  const waypoints = places.slice(0, -1)
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destination)}${waypoints.length > 0 ? `&waypoints=${encodeURIComponent(waypoints.join("|"))}` : ""}`
}

const underway = (route: Pick<Route, "id" | "status">, waiting: readonly QueueEntry[]): boolean => route.status === "active" || (route.status === "ready" && waits(waiting, route.id, ["start-route"]))

export type StopActions = {
  /** One of the stop's commands waits: the stop shows "Sending" and offers nothing more. */
  sending: boolean
  /** "Arrived", once, on a stop still to do: the door keeps the first arrival's instant and only adds a proof for another. */
  arrive: boolean
  /** Complete, skip and fail. */
  outcome: boolean
  /** A problem, a note or a weight: what adds to the stop's record without deciding it, before or after its outcome. */
  report: boolean
}

export function stopActions(route: Pick<Route, "id" | "status">, stop: Pick<DriverPickup, "id" | "status" | "arrivedAt">, waiting: readonly QueueEntry[]): StopActions {
  const sending = waitingOn(waiting, route.id).some((entry) => pickupIdOf(entry.command) === stop.id)
  const open = underway(route, waiting) && !waits(waiting, route.id, ["end-route"]) && !sending
  return { sending, arrive: open && stop.status === "planned" && stop.arrivedAt === null, outcome: open && stop.status === "planned", report: open }
}

export type RouteActions = {
  start: boolean
  pause: boolean
  resume: boolean
  report: boolean
  unload: boolean
  end: boolean
  /** The route's start or end waits to be sent. */
  sending: boolean
}

export function routeActions(route: Pick<Route, "id" | "status">, session: Pick<Session, "pausedAt"> | null, waiting: readonly QueueEntry[]): RouteActions {
  const starting = waits(waiting, route.id, ["start-route"])
  const ending = waits(waiting, route.id, ["end-route"])
  const open = underway(route, waiting) && !ending
  const toggling = waits(waiting, route.id, ["pause", "resume"])
  const paused = session?.pausedAt != null
  return {
    start: route.status === "ready" && !starting,
    pause: open && !toggling && !paused,
    resume: open && !toggling && paused,
    report: open,
    unload: open,
    end: open,
    sending: starting || ending,
  }
}

/** The end-route confirm: how many planned stops no waiting outcome covers, which the end closes as skipped. */
export function endRouteWarning(route: Pick<DriverRouteDetail, "id" | "pickups">, waiting: readonly QueueEntry[]): string {
  const decided = new Set(
    waitingOn(waiting, route.id)
      .filter((entry) => OUTCOMES.includes(entry.command.kind))
      .map((entry) => pickupIdOf(entry.command)),
  )
  const open = route.pickups.filter((stop) => stop.status === "planned" && !decided.has(stop.id)).length
  if (open === 0) return "Every stop has an outcome."
  return `${count(open, "stop")} not done will be marked skipped`
}

/**
 * What a read the display cache stands in for says (O25 of #290): the
 * server's last answer, and when it gave it, on the project's clock the
 * answer names (#781), as every other time the office and the driver read —
 * never the phone's, which may be set anywhere. A kept answer from before the
 * door named its clock has none, and is told on the phone's.
 */
export function keptNotice(readAt: string, timeZone?: string): string {
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", ...(timeZone === undefined ? {} : { timeZone }) }).format(new Date(readAt))
  return `Offline copy: the server's answer at ${time}. What you do now is sent when the connection returns.`
}

export function unreachableBanner(waiting: number): string {
  return `Can't reach the server · ${count(waiting, "action")} waiting`
}

export function routesInDayOrder<Item extends Pick<Route, "operatingDate" | "plannedStartTime" | "number">>(routes: readonly Item[]): Item[] {
  return [...routes].sort((a, b) => a.operatingDate.localeCompare(b.operatingDate) || (a.plannedStartTime ?? "").localeCompare(b.plannedStartTime ?? "") || a.number - b.number)
}

/** A tap whose answer changes nothing the screen shows — a problem reported, an unload recorded — so the screen confirms it by its command's id. */
export type ConfirmedTap = { commandId: string; kind: "report-problem" | "record-unload" }

const CONFIRMED: Record<ConfirmedTap["kind"], { waiting: string; done: string }> = {
  "report-problem": { waiting: "Problem saved on this phone. It goes to the office as soon as the server answers.", done: "Problem reported to the office." },
  "record-unload": { waiting: "Unload saved on this phone. It is recorded as soon as the server answers.", done: "Unload recorded." },
}

/**
 * What the driver is told of such a tap: saved on the phone while its command
 * waits in the queue, done once it has left the queue unrejected — the server
 * answered it, since the answered leave the screen's queue only after the
 * route is read again — and nothing when it was rejected, whose sentence the
 * rejection shows.
 */
export function tapConfirmation(tap: ConfirmedTap, waiting: readonly QueueEntry[], rejections: readonly { commandId: string }[]): string | null {
  if (rejections.some((rejection) => rejection.commandId === tap.commandId)) return null
  const words = CONFIRMED[tap.kind]
  return waiting.some((entry) => entry.command.id === tap.commandId) ? words.waiting : words.done
}
