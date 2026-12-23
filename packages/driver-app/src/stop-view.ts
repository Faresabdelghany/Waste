// What the Driver App's route screen shows, one stop at a time: the route's
// steps in the order they are driven and the one that is next, and the words
// a stop, its job, an unload on the way and the route's end are told in. Read
// off the route as the driver has worked it (`withTaps`, route-view.ts), so
// the next stop is at hand from the press. Pure, as route-view is.
import type { ContainerSize, DriverPickup, DriverRouteDetail } from "@waste/contracts/driver-commands"
import type { RouteProgress } from "@waste/contracts/routes"
import { empties, extraEmptyings } from "@waste/domain/execution/services"
import { CLOSING_REASONS, DRIVER_PICKUP_REASONS, type AddedProofKind } from "@waste/domain/execution/vocabulary"
import { formatLongDay } from "@waste/domain/days"
import { count } from "@waste/domain/text"

import { timeOn } from "@waste/client/clock"

import type { QueueEntry } from "./command-queue"
import { pickupIdOf, type PilotCommandKind } from "./commands"
import { entriesInOrder, fractionInLine, stopCollects, waitingOn } from "./route-view"
import { FILL_LABELS } from "./words/fill-levels"
import { PICKUP_STATUS_LABELS, pickupReasonLabel } from "./words/route-labels"
import { TANK_KIND_LABELS, TANK_OUTLET_LABELS } from "./words/tank-words"

export type StopStep = { kind: "stop"; key: string; done: boolean; stop: DriverPickup; /** Counted over the stops alone, the unload visits between them unnumbered. */ number: number }
export type UnloadStep = { kind: "unload"; key: string; done: boolean; unloadingStationId: string; /** The stop it comes after, as the active Plan names it. */ afterPickupId: string | null }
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

/** Whether the driver has been on to a step: not where the route's end closed the stop, unseen. */
export const wentTo = (step: RouteStep): boolean => step.done && (step.kind === "unload" || step.stop.status !== "skipped" || !(CLOSING_REASONS as readonly (string | null)[]).includes(step.stop.reason))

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
    return { kind: "unload", key: `unload-${visits}`, done: taken >= visits || goneOn, unloadingStationId: entry.unloadingStationId, afterPickupId: before?.id ?? null }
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

/** A note to the driver as it is read, and the number in it to call. The number goes from the words where it stands by itself after them: the button beside them is that number. */
export function noteToDriver(note: string): { text: string; call: string | null } {
  const call = phoneNumberIn(note)
  const words = note.trimEnd()
  const last = call === null ? undefined : [...words.matchAll(PHONE_NUMBER)].at(-1)
  if (last === undefined || last[0].replaceAll(" ", "") !== call || last.index + last[0].length !== words.length) return { text: note, call }
  const before = words.slice(0, last.index).trimEnd()
  return { text: /[.!?]$/.test(before) ? before : note, call }
}

export type StopJobKind = "deliver" | "remove" | "swap" | "repair" | "wash" | "bulky" | "clear" | "extra"
/** What a stop asks for beyond its collection: as a title, as a word beside it in a list, and what is brought, taken away or worked on. */
export type StopJob = { kind: StopJobKind; title: string; chip: string; rows: { label: string; value: string }[]; /** A work order that names no container. */ noContainer: boolean; /** A bulky collection's, one a line. */ items: string[]; /** What is broken, on a repair booked for a ticket. */ fault: string | null }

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
export const NO_CONTAINER = "No container at this stop"

/** "240 L, residual": how large the container is — its type's name where nobody recorded what it holds — and what goes in it. */
const sizeLine = (size: ContainerSize, fraction: string): string => `${size.volumeLitres === null ? size.name : `${size.volumeLitres} L`}, ${fractionInLine(fraction)}`

/** The job of every stop of a route that is more than its collection, by the stop's id, read once for the route. A stop read from an API before the service is a collection. */
export function stopJobs(stops: readonly DriverPickup[]): ReadonlyMap<string, StopJob> {
  const extra = extraEmptyings(stops)
  const jobs = new Map<string, StopJob>()
  for (const stop of stops) {
    const service = stop.service ?? "empty"
    const kind = service !== "empty" ? service : extra.has(stop.id) ? "extra" : null
    if (kind === null) continue
    const label = stop.containerLabel
    const rows: StopJob["rows"] = []
    if (kind === "deliver" && label !== null) rows.push({ label: "Bring", value: label })
    if (kind === "swap" && stop.replacementContainerLabel != null) rows.push({ label: "Bring", value: stop.replacementContainerLabel })
    if ((kind === "swap" || kind === "remove") && label !== null) rows.push({ label: "Take away", value: label })
    if ((kind === "repair" || kind === "wash" || kind === "extra") && label !== null) rows.push({ label: "Container", value: label })
    // The size of what is handled: a swap's is the one brought. A repair and an API from before the sizes say none.
    const size = kind === "swap" ? stop.replacementContainerSize : kind === "repair" ? null : stop.containerSize
    if (size != null) rows.push({ label: "Size", value: sizeLine(size, stop.wasteFractionName) })
    const items = kind === "bulky" ? (stop.bulkyItems ?? []).map((item) => `${item.quantity} ${item.description}`) : []
    jobs.set(stop.id, { kind, ...JOB_WORDS[kind], rows, noContainer: label === null, items, fault: kind === "repair" ? (stop.fault ?? null) : null })
  }
  return jobs
}

/** A job in a line of a list: "Bring BIN-93304", "BIN-91051", "4 kinds of items". */
function jobLine(job: StopJob): string {
  if (job.kind === "bulky") return count(job.items.length, "kind of items", "kinds of items")
  const [first] = job.rows
  if (first === undefined || first.label === "Size") return "No container"
  return first.label === "Container" ? first.value : `${first.label} ${first.value}`
}

/** What each stop says beneath its street in a list, by its id: what became of it, its job, or where it is. */
export function stopLines(stops: readonly DriverPickup[], jobs: ReadonlyMap<string, StopJob>): ReadonlyMap<string, string> {
  return new Map(
    stops.map((stop) => {
      const job = jobs.get(stop.id)
      const { place } = splitAddress(stop.address)
      if (stop.status !== "planned") return [stop.id, outcomeLine(stop)]
      if (job !== undefined) return [stop.id, jobLine(job)]
      return [stop.id, place ?? stopCollects(stop)]
    }),
  )
}

/** Whether a route is the office's jobs — containers brought, taken away or seen to, an emptying among them — and no collection of a scheme's. */
export const isJobRoute = (stops: readonly DriverPickup[]): boolean => stops.some((stop) => !empties(stop)) && stops.every((stop) => !empties(stop) || stop.origin === "office")

/** What the vehicle brings from the start: every container a stop is to be given. Null where there is none. */
export function bringLine(stops: readonly DriverPickup[], jobs: ReadonlyMap<string, StopJob>): string | null {
  const brought = stops.flatMap((stop) => (jobs.get(stop.id)?.rows ?? []).filter((row) => row.label === "Bring").map((row) => row.value))
  if (brought.length === 0) return null
  const named = brought.length === 1 ? brought[0] : `${brought.slice(0, -1).join(", ")} and ${brought.at(-1)}`
  return `Bring ${count(brought.length, "container")}: ${named}.`
}

/** `alert` is what the driver must not miss, `refused` what was not done. */
export type StopChip = { label: string; tone: "plain" | "alert" | "refused" }

/** A stop's two chips at the most: what it collects and its container, which a job's card says instead, and before them a container found overflowing and a problem reported. One that was not done says so, and why. */
export function stopChips(stop: Pick<DriverPickup, "status" | "reason" | "wasteFractionName" | "containerLabel" | "fill" | "recorded">, job: StopJob | undefined): StopChip[] {
  const plain = (label: string): StopChip => ({ label, tone: "plain" })
  if (stop.status === "skipped" || stop.status === "failed") {
    const label = PICKUP_STATUS_LABELS[stop.status]
    return [stop.status === "failed" ? { label, tone: "refused" } : plain(label), ...(stop.reason === null ? [] : [plain(pickupReasonLabel(stop.reason))])]
  }
  const chips = job === undefined ? [plain(stop.wasteFractionName), ...(stop.containerLabel === null ? [] : [plain(stop.containerLabel)])] : []
  if ((stop.recorded ?? []).some((proof) => proof.kind === "problem")) chips.unshift({ label: "Problem reported", tone: "alert" })
  if (stop.fill === "overflowing") chips.unshift({ label: FILL_LABELS.overflowing, tone: "alert" })
  return chips.slice(0, 2)
}

/** What was added to a stop, by the tile that adds it, and how many things that is. A later weight or volume stands for the one before it. */
export function recordedAt(stop: Pick<DriverPickup, "fill" | "recorded">): { weight?: string; volume?: string; fill?: string; photo?: string; note?: string; count: number } {
  const of = (kind: AddedProofKind) => (stop.recorded ?? []).filter((proof) => proof.kind === kind)
  const weight = of("weight").at(-1)?.weightKg
  const volume = of("volume").at(-1)?.volumeLitres
  const photos = of("photo").length
  const notes = of("note").length
  const said = {
    ...(weight == null ? {} : { weight: `${weight} kg` }),
    ...(volume == null ? {} : { volume: `${volume} L` }),
    // Truthy, not non-null: an API from before the fill levels answers none at all.
    ...(stop.fill ? { fill: FILL_LABELS[stop.fill] } : {}),
  }
  return { ...said, ...(photos === 0 ? {} : { photo: count(photos, "photo") }), ...(notes === 0 ? {} : { note: count(notes, "note") }), count: Object.keys(said).length + photos + notes }
}

/** The tank a stop pumps: "Septic tank, 3000 L. Outlet to a soakaway." */
export function tankNote({ kind, volumeLitres, outlet }: NonNullable<DriverPickup["tank"]>): string {
  const lets = TANK_OUTLET_LABELS[outlet]
  return `${TANK_KIND_LABELS[kind]}, ${volumeLitres} L. ${lets.charAt(0).toUpperCase()}${lets.slice(1)}.`
}

/** How a decided stop stands: "Skipped, not presented". */
export const outcomeLine = (stop: Pick<DriverPickup, "status" | "reason">): string => (stop.reason === null ? PICKUP_STATUS_LABELS[stop.status] : `${PICKUP_STATUS_LABELS[stop.status]}, ${pickupReasonLabel(stop.reason).toLowerCase()}`)

/** What a decided stop says of itself: the outcome stands, and changing it is the office's. A failure of the driver's opened a ticket. A skipped one says no more than its chips do. */
export function finishedNote(stop: Pick<DriverPickup, "status" | "reason">): string | null {
  if (stop.status === "planned" || stop.status === "skipped") return null
  if (stop.status === "failed" && (DRIVER_PICKUP_REASONS as readonly (string | null)[]).includes(stop.reason)) return "The office has a ticket for this stop."
  return `${PICKUP_STATUS_LABELS[stop.status]}. Ask the office to correct it.`
}

/** A stop as a page over it names it: by its street, and by what is weighed or pumped there. */
export const stopLine = (stop: Pick<DriverPickup, "address">, number: number): string => `Stop ${number}, ${splitAddress(stop.address).street}`
export const weightLine = (stop: Pick<DriverPickup, "containerLabel" | "wasteFractionName">, number: number): string => `Stop ${number}, ${stop.containerLabel ?? fractionInLine(stop.wasteFractionName)}`
export const volumeLine = (stop: Pick<DriverPickup, "address" | "tank">, number: number): string => (stop.tank ? `Stop ${number}, ${TANK_KIND_LABELS[stop.tank.kind].toLowerCase()} ${stop.tank.volumeLitres} L` : stopLine(stop, number))

export const ENDING_NOTE = "The end is saved on this phone. It is sent as soon as the server answers."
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

/** The same as chips, on the route's last screen. */
export const outcomeChips = ({ completed, skipped, failed }: RouteProgress): { kind: "completed" | "skipped" | "failed"; label: string }[] =>
  ([["completed", completed], ["skipped", skipped], ["failed", failed]] as const).flatMap(([kind, n]) => (n > 0 || kind === "completed" ? [{ kind, label: `${n} ${kind}` }] : []))

/** The stops an early end closes, as the driver is asked: the next few, the last of them counting those after it. */
export function stopsClosed(steps: readonly RouteStep[], lines: ReadonlyMap<string, string>): { step: StopStep; line: string | undefined }[] {
  const left = steps.filter((step): step is StopStep => step.kind === "stop" && !step.done)
  return left.slice(0, 3).map((step, index) => ({ step, line: index === 2 && left.length > 3 ? `And ${left.length - 3} more after it` : lines.get(step.key) }))
}

/** When the route is driven, or was ended: "Sunday 20 December, 06:00". */
export const whenLine = (day: string, time: string | null): string => (time === null ? formatLongDay(day) : `${formatLongDay(day)}, ${time.slice(0, 5)}`)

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
  "record-fill": "Fill level",
  "record-volume": "Volume",
  "record-positions": "Position",
}

export const rejectionTitle = (kind: PilotCommandKind): string => `“${COMMAND_WORDS[kind]}” not accepted`

/** What waits on a phone with no signal. */
export function savedLine(waiting: number, messages = 0): string {
  const saved = [...(waiting === 0 ? [] : [count(waiting, "action")]), ...(messages === 0 ? [] : [count(messages, "message")])]
  return saved.length === 0 ? "What you do is saved on this phone" : `${saved.join(" and ")} saved on this phone`
}

/** What is on its way: the one stop it is about, by its number, else how much. */
export function sendingLine(waiting: readonly QueueEntry[], numberOf: (pickupId: string) => number | undefined): string {
  const stops = new Set(waiting.map((entry) => pickupIdOf(entry.command)))
  const [only] = stops
  const number = stops.size === 1 && only != null ? numberOf(only) : undefined
  return number === undefined ? `Sending ${count(waiting.length, "action")}` : `Sending stop ${number}`
}

/** Giving up what the server refused whole: the only way a person empties the queue. */
export const discardQuestion = (waiting: number): { title: string; sub: string } => ({ title: waiting === 1 ? "Discard this action?" : `Discard ${waiting} actions?`, sub: `${waiting === 1 ? "It" : "They"} will never be sent. This cannot be undone.` })

const WAITING_WORDS: Partial<Record<PilotCommandKind, string>> = { arrive: "arrived", "complete-pickup": "completed", "skip-pickup": "skipped", "fail-pickup": "failed" }

/** An action that waits, as the driver is asked whether to give it up: "Stop 2, completed at 14:02". */
export function actionLine({ command }: QueueEntry, number: number | undefined, timeZone: string | undefined): string {
  const done = WAITING_WORDS[command.kind] ?? COMMAND_WORDS[command.kind].toLowerCase()
  return `${number === undefined ? done.charAt(0).toUpperCase() + done.slice(1) : `Stop ${number}, ${done}`} at ${timeOn(command.occurredAt, timeZone)}`
}
