// What the Driver App's screens read off the door's last read and the
// Command Queue (Issue #145). The browser disables what the read model makes
// impossible — no Start on a route that is not ready, no outcome on a stop
// already decided, nothing on a route completed — holds off a second tap
// while one waits, and otherwise lets the server decide: nothing here judges
// a licence, a vehicle's status or another route's session, so a start the
// server will refuse is still offered and its sentence shown when it comes
// back (no local `decide`, ADR-0004).
//
// Two readings go past the last read. A start waiting in the queue counts as
// the route underway, so a driver who started out of reach can go on
// recording stops, which the server then judges in order behind the start.
// And what the driver pressed at a stop is shown as pressed (`withTaps`): the
// stop done, the count up, the next stop at hand, with nothing to wait for. It
// is the press that is shown, not a judgement of it, and a rejection takes it
// off again.
import type { DriverPickup, DriverRecorded, DriverRouteDetail } from "@waste/contracts/driver-commands"
import type { FlatPoint } from "@waste/contracts/geojson"
import type { ActivePlan } from "@waste/contracts/plans"
import type { Route } from "@waste/contracts/routes"
import type { Session } from "@waste/contracts/sessions"
import { progressOf } from "@waste/domain/execution/progress"
import type { FillLevel, PickupReason, PickupStatus } from "@waste/domain/execution/vocabulary"
import { count } from "@waste/domain/text"
import { stopsInOrder } from "@waste/domain/execution/routes"

import { timeOn } from "@waste/client/clock"
import type { QueueEntry } from "./command-queue"
import { pickupIdOf, type PilotCommandKind } from "./commands"

/** What each outcome's command leaves a stop as. */
const OUTCOME_STATUS: Partial<Record<PilotCommandKind, PickupStatus>> = { "complete-pickup": "completed", "skip-pickup": "skipped", "fail-pickup": "failed" }

/** The commands that decide a stop. */
export const OUTCOMES = Object.keys(OUTCOME_STATUS) as readonly PilotCommandKind[]

export function waitingOn(waiting: readonly QueueEntry[], routeId: string): QueueEntry[] {
  return waiting.filter((entry) => entry.command.routeId === routeId)
}

/** What a command adds to a stop's record, as the server will answer it: under the command's own id, so the two are one. */
function recordedBy({ id, kind, body }: QueueEntry["command"]): DriverRecorded | null {
  if (kind === "add-weight") return { id, kind: "weight", weightKg: body.weightKg, volumeLitres: null }
  if (kind === "record-volume") return { id, kind: "volume", weightKg: null, volumeLitres: body.volumeLitres }
  if (kind === "add-photo") return { id, kind: "photo", weightKg: null, volumeLitres: null }
  if (kind === "add-note") return { id, kind: "note", weightKg: null, volumeLitres: null }
  return kind === "report-problem" ? { id, kind: "problem", weightKg: null, volumeLitres: null } : null
}

/**
 * A route as the driver has worked it: the server's read with what they
 * pressed since laid over it, in the order pressed — an outcome on a stop
 * still to do, an arrival, a fill level, what was added to its record — and
 * its count to match. A stop the read has decided already stands as read.
 */
export function withTaps<Read extends Pick<DriverRouteDetail, "id" | "pickups" | "progress">>(route: Read, taps: readonly Pick<QueueEntry, "command">[]): Read {
  const byStop = new Map<string, Pick<QueueEntry, "command">["command"][]>()
  for (const { command } of taps) {
    const pickupId = pickupIdOf(command)
    if (command.routeId === route.id && pickupId !== null) byStop.set(pickupId, [...(byStop.get(pickupId) ?? []), command])
  }
  if (byStop.size === 0) return route
  const pickups = route.pickups.map((read) =>
    (byStop.get(read.id) ?? []).reduce((stop, command): DriverPickup => {
      const { kind, occurredAt, body } = command
      const added = recordedBy(command)
      if (added !== null) {
        // An API from before the record answers none.
        const recorded = stop.recorded ?? []
        return recorded.some((proof) => proof.id === added.id) ? stop : { ...stop, recorded: [...recorded, added] }
      }
      if (kind === "record-fill") return { ...stop, fill: (body as { fill: FillLevel }).fill }
      if (stop.status !== "planned") return stop
      if (kind === "arrive") return { ...stop, arrivedAt: stop.arrivedAt ?? occurredAt }
      const status = OUTCOME_STATUS[kind]
      return status === undefined ? stop : { ...stop, status, reason: (body as { reason?: PickupReason }).reason ?? null, outcomeAt: occurredAt }
    }, read),
  )
  const counts = { ...route.progress }
  for (const [index, stop] of pickups.entries()) {
    if (stop.status === route.pickups[index].status) continue
    counts.planned -= 1
    counts[stop.status] += 1
  }
  return { ...route, pickups, progress: progressOf(counts) }
}

/** A route's count in the start screen's list, which carries no stops, with the outcomes that wait to be sent counted as made. */
export function progressWithTaps(route: Pick<Route, "id" | "progress">, waiting: readonly QueueEntry[]): Route["progress"] {
  const counts = { ...route.progress }
  for (const { command } of waitingOn(waiting, route.id)) {
    const status = OUTCOME_STATUS[command.kind]
    if (status === undefined || counts.planned === 0) continue
    counts.planned -= 1
    counts[status] += 1
  }
  return progressOf(counts)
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
  return stop.containerLabel === null ? stop.wasteFractionName : `${stop.containerLabel}, ${fractionInLine(stop.wasteFractionName)}`
}

/** A waste fraction inside a line: lower case, but for one that is an abbreviation. */
export const fractionInLine = (name: string): string => (/^\p{Lu}\p{Ll}/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name)

/** The fill estimate's question (M23 of #293): the stop by its number, beneath it what the stop collects, its container named once. */
export function fillQuestion(stop: Pick<DriverPickup, "containerLabel" | "wasteFractionName">, number: number): { title: string; description: string } {
  return { title: `How full was stop ${number}?`, description: stopCollects(stop) }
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

export const underway = (route: Pick<Route, "id" | "status">, waiting: readonly QueueEntry[]): boolean => route.status === "active" || (route.status === "ready" && waits(waiting, route.id, ["start-route"]))

export type StopActions = {
  /** The stop's outcome waits to be sent: it says so and offers nothing more. What only adds to its record — a weight, an arrival — holds nothing back. */
  sending: boolean
  /** "Arrived", once, on a stop still to do: the door keeps the first arrival's instant and only adds a proof for another. */
  arrive: boolean
  /** Complete, skip and fail. */
  outcome: boolean
  /** A problem, a note or a weight: what adds to the stop's record without deciding it, before or after its outcome. */
  report: boolean
}

export function stopActions(route: Pick<Route, "id" | "status">, stop: Pick<DriverPickup, "id" | "status" | "arrivedAt">, waiting: readonly QueueEntry[]): StopActions {
  const own = waitingOn(waiting, route.id).filter((entry) => pickupIdOf(entry.command) === stop.id)
  const sending = own.some((entry) => OUTCOMES.includes(entry.command.kind))
  const open = underway(route, waiting) && !waits(waiting, route.id, ["end-route"]) && !sending
  const arrived = stop.arrivedAt !== null || own.some((entry) => entry.command.kind === "arrive")
  return { sending, arrive: open && stop.status === "planned" && !arrived, outcome: open && stop.status === "planned", report: open }
}

/** Since when the route is paused, or null while it runs: what the driver pressed last, sent or not, else what the session says. */
export function pausedSince(route: Pick<Route, "id">, session: Pick<Session, "pausedAt"> | null, waiting: readonly QueueEntry[]): string | null {
  const last = waitingOn(waiting, route.id).findLast((entry) => entry.command.kind === "pause" || entry.command.kind === "resume")
  if (last !== undefined) return last.command.kind === "pause" ? last.command.occurredAt : null
  return session?.pausedAt ?? null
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
  const paused = pausedSince(route, session, waiting) !== null
  return {
    start: route.status === "ready" && !starting,
    pause: open && !paused,
    resume: open && paused,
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
  return `${count(open, "stop")} not done will be marked skipped.`
}

/**
 * When the server gave what the display cache stands in for (O25 of #290), on
 * the project's clock the answer names (#781), as every other time the office
 * and the driver read — never the phone's, which may be set anywhere. A kept
 * answer from before the door named its clock has none, and is told on the
 * phone's.
 */
export const keptLine = (what: string, readAt: string, timeZone?: string): string => `${what} as of ${timeOn(readAt, timeZone)}`

export function routesInDayOrder<Item extends Pick<Route, "operatingDate" | "plannedStartTime" | "number">>(routes: readonly Item[]): Item[] {
  return [...routes].sort((a, b) => a.operatingDate.localeCompare(b.operatingDate) || (a.plannedStartTime ?? "").localeCompare(b.plannedStartTime ?? "") || a.number - b.number)
}

/** A tap whose answer changes nothing the screen shows — a problem with the route itself reported, an unload recorded — so the screen confirms it by its command's id. */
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
