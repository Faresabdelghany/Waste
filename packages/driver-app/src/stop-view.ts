// What the Driver App's route screen shows, one stop at a time: the route's
// steps in the order they are driven and the one that is next, and the words
// a stop, its job, an unload on the way and the route's end are told in. Read
// off the route as the driver has worked it (`withTaps`, route-view.ts), so
// the next stop is at hand from the press. Pure, as route-view is.
import type { DriverPickup, DriverRouteDetail } from "@waste/contracts/driver-commands"
import type { RouteProgress } from "@waste/contracts/routes"
import { extraEmptyings } from "@waste/domain/execution/services"
import { DRIVER_PICKUP_REASONS } from "@waste/domain/execution/vocabulary"
import { count } from "@waste/domain/text"

import type { QueueEntry } from "./command-queue"
import type { PilotCommandKind } from "./commands"
import { entriesInOrder, waitingOn } from "./route-view"
import { FILL_LABELS } from "./words/fill-levels"
import { PICKUP_STATUS_LABELS, pickupReasonLabel } from "./words/route-labels"

export type StopStep = { kind: "stop"; key: string; done: boolean; stop: DriverPickup; /** Counted over the stops alone, the unload visits between them unnumbered. */ number: number }
export type UnloadStep = { kind: "unload"; key: string; done: boolean; unloadingStationId: string }
export type RouteStep = StopStep | UnloadStep

/** The loads the stations took on this route: those the read carries and those waiting to be sent, each once — a command's id is its row's. */
function loadsTaken(route: Pick<DriverRouteDetail, "id" | "unloads">, waiting: readonly QueueEntry[]): number {
  const taken = new Set(route.unloads.filter((unload) => unload.refusal == null).map((unload) => unload.id))
  for (const { command } of waitingOn(waiting, route.id)) if (command.kind === "record-unload" && command.body.refusal === undefined) taken.add(command.id)
  return taken.size
}

/** When the driver decided a stop, or null for one still to do or closed by the system. */
function decidedAt(stop: Pick<DriverPickup, "status" | "reason" | "outcomeAt">): number | null {
  const byDriver = stop.status === "completed" || (DRIVER_PICKUP_REASONS as readonly (string | null)[]).includes(stop.reason)
  return stop.status !== "planned" && byDriver && stop.outcomeAt !== null ? Date.parse(stop.outcomeAt) : null
}

/**
 * The route's stops and the active Plan's unload visits, in the order driven,
 * each done or not. A visit is done once the stations have taken as many loads
 * as there are visits up to it, or once the driver has gone on: decided a later
 * stop after the one the visit follows, since an unload is never required.
 */
export function routeSteps(route: Pick<DriverRouteDetail, "id" | "pickups" | "activePlan" | "unloads">, waiting: readonly QueueEntry[]): RouteStep[] {
  const taken = loadsTaken(route, waiting)
  const entries = entriesInOrder(route.pickups, route.activePlan)
  let number = 0
  let visits = 0
  let before: DriverPickup | null = null
  return entries.map((entry, index): RouteStep => {
    if (entry.kind === "stop") {
      number += 1
      before = entry.stop
      return { kind: "stop", key: entry.stop.id, done: entry.stop.status !== "planned", stop: entry.stop, number }
    }
    visits += 1
    const since = before === null ? null : decidedAt(before)
    const goneOn = entries.slice(index + 1).some((later) => {
      const at = later.kind === "stop" ? decidedAt(later.stop) : null
      return at !== null && since !== null && at > since
    })
    return { kind: "unload", key: `unload-${visits}`, done: taken >= visits || goneOn, unloadingStationId: entry.unloadingStationId }
  })
}

/** The step to do next: the first not done, past a stop the server refused an outcome of, which the driver has already left, for as long as there is another. */
export function nextStep(steps: readonly RouteStep[], refused: ReadonlySet<string>): RouteStep | null {
  const left = steps.filter((step) => !step.done)
  return left.find((step) => !refused.has(step.key)) ?? left[0] ?? null
}

/** An address as the driver looks for it: the street and number large, the rest beneath. A point standing in for an address (a clearance's) is left whole. */
export function splitAddress(address: string): { street: string; place: string | null } {
  const comma = address.indexOf(",")
  const place = address.slice(comma + 1).trim()
  if (comma <= 0 || !/[^\d\s.,+-]/.test(place)) return { street: address, place: null }
  return { street: address.slice(0, comma).trim(), place }
}

const PHONE_NUMBER = /\+\d(?: ?\d){7,13}|\d{2} \d{2} \d{2} \d{2}|\d{4} \d{4}|\d{3} \d{2} \d{3}|0\d{9,10}|\d{8}/g
const A_DAY = /^(19|20)\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/

/** The phone number a note to the driver holds, to call from the stop; null where there is none. A code, a date or an amount is not one: a wrong button is worse than none. */
export function phoneNumberIn(note: string): string | null {
  for (const match of note.matchAll(PHONE_NUMBER)) {
    const before = note.slice(0, match.index)
    const after = note.slice(match.index + match[0].length)
    if (/\d[ .,:/-]?$/.test(before) || /^[ .,:/-]?\d/.test(after)) continue
    const digits = match[0].replaceAll(" ", "")
    // A Danish number of eight digits starts with neither 0 nor 1.
    if (digits.length === 8 && (/^[01]/.test(digits) || A_DAY.test(digits))) continue
    return digits
  }
  return null
}

export type StopJobKind = "deliver" | "remove" | "swap" | "repair" | "wash" | "bulky" | "clear" | "extra"
/** What a stop asks for beyond its collection: as a title, as a word beside it in a list, and what is brought, taken away or worked on. */
export type StopJob = { kind: StopJobKind; title: string; chip: string; rows: { label: string; value: string }[]; /** A bulky collection's, one a line. */ items: string[] }

const JOB_WORDS: Readonly<Record<StopJobKind, { title: string; chip: string }>> = {
  deliver: { title: "Deliver a container", chip: "Deliver" },
  remove: { title: "Remove the container", chip: "Remove" },
  swap: { title: "Swap the container", chip: "Swap" },
  repair: { title: "Repair the container", chip: "Repair" },
  wash: { title: "Wash the container", chip: "Wash" },
  bulky: { title: "Collect bulky items", chip: "Bulky items" },
  clear: { title: "Clear dumped waste", chip: "Dumped waste" },
  extra: { title: "Extra emptying", chip: "Extra" },
}

/** A work order names the container it is of; one that names none says so rather than leave the driver to look for it. */
const NO_CONTAINER = "No container at this stop"

/** The job of every stop of a route that is more than its collection, by the stop's id, read once for the route. A stop read from an API before the service is a collection. */
export function stopJobs(stops: readonly DriverPickup[]): ReadonlyMap<string, StopJob> {
  const extra = extraEmptyings(stops)
  const jobs = new Map<string, StopJob>()
  for (const stop of stops) {
    const service = stop.service ?? "empty"
    const kind = service !== "empty" ? service : extra.has(stop.id) ? "extra" : null
    if (kind === null) continue
    const label = stop.containerLabel ?? NO_CONTAINER
    const rows: StopJob["rows"] = []
    if (kind === "deliver") rows.push({ label: "Bring", value: label })
    if (kind === "swap" && stop.replacementContainerLabel != null) rows.push({ label: "Bring", value: stop.replacementContainerLabel })
    if (kind === "swap" || kind === "remove") rows.push({ label: "Take away", value: label })
    if (kind === "repair" || kind === "wash" || kind === "extra") rows.push({ label: "Container", value: label })
    const items = kind === "bulky" ? (stop.bulkyItems ?? []).map((item) => (item.quantity === 1 ? item.description : `${item.quantity} × ${item.description}`)) : []
    jobs.set(stop.id, { kind, ...JOB_WORDS[kind], rows, items })
  }
  return jobs
}

/** A stop's two chips at the most: what it collects and its container — which a job's card names instead — and before them a container found overflowing. */
export function stopChips(stop: Pick<DriverPickup, "wasteFractionName" | "containerLabel" | "fill">, job: StopJob | undefined): { label: string; alert: boolean }[] {
  const chips = [{ label: stop.wasteFractionName, alert: false }]
  if (stop.containerLabel !== null && job === undefined) chips.push({ label: stop.containerLabel, alert: false })
  if (stop.fill === "overflowing") chips.unshift({ label: FILL_LABELS.overflowing, alert: true })
  return chips.slice(0, 2)
}

/** How a decided stop stands: "Skipped · Not presented". */
export const outcomeLine = (stop: Pick<DriverPickup, "status" | "reason">): string => (stop.reason === null ? PICKUP_STATUS_LABELS[stop.status] : `${PICKUP_STATUS_LABELS[stop.status]} · ${pickupReasonLabel(stop.reason)}`)

/** What a decided stop says of itself: the outcome stands, and changing it is the office's. */
export const finishedNote = (stop: Pick<DriverPickup, "status" | "reason">): string => `${outcomeLine(stop)}. Ask the office to correct it.`

export const SENDING_NOTE = "It is saved on this phone. You can add to it once it is sent."

/** "3 of 10 done", under the route's code. */
export const doneLine = (progress: RouteProgress): string => `${progress.total - progress.planned} of ${progress.total} done`

export const stopsLeft = (progress: RouteProgress): string => (progress.planned === 0 ? "All stops closed" : `${count(progress.planned, "stop")} left`)

/** "8 completed, 1 skipped, 1 failed", without what there is none of. */
export function outcomesLine(progress: RouteProgress): string {
  const parts = [`${progress.completed} completed`]
  if (progress.skipped > 0) parts.push(`${progress.skipped} skipped`)
  if (progress.failed > 0) parts.push(`${progress.failed} failed`)
  return parts.join(", ")
}

/** What a stop closed without a collection comes to, by which of the two the driver chose. */
export const NOT_DONE = {
  skip: { title: "Skip", detail: "You did not try to collect", means: "The stop closes as skipped. No ticket opens." },
  fail: { title: "Fail", detail: "You tried, but could not collect", means: "The stop closes as failed. The office gets a high-priority ticket." },
} as const

/** Each command by the button that sends it. */
const COMMAND_WORDS: Readonly<Record<PilotCommandKind, string>> = {
  "start-route": "Start route",
  pause: "Pause route",
  resume: "Resume route",
  "end-route": "End route",
  arrive: "Arrived",
  "complete-pickup": "Complete",
  "skip-pickup": "Skip",
  "fail-pickup": "Fail",
  "report-problem": "Report a problem",
  "record-unload": "Record unload",
  "add-note": "Note",
  "add-weight": "Weight",
  "add-photo": "Photo",
  "add-signature": "Signature",
  "record-fill": "Fill level",
  "record-volume": "Volume",
  "record-positions": "Position",
}

export const rejectionTitle = (kind: PilotCommandKind): string => `“${COMMAND_WORDS[kind]}” not accepted`

/** What waits on a phone with no signal. */
export const savedLine = (waiting: number): string => (waiting === 0 ? "What you do is saved on this phone" : `${count(waiting, "action")} saved on this phone`)
