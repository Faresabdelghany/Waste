/**
 * Route Schemes — the Route Studio module every scheme surface reads: the
 * list, the scheme page, the wizard, the map's coverage, generation. The
 * module is Route Studio's (lib/modules/route-studio.ts), and this is the one
 * place that spells where the records live.
 */
import { resolveProjectCalendar, schemeCalendarOf } from "@/lib/prototype/route-schemes/project-calendar"
import { isHolidayPolicy } from "@waste/domain/planning/occurrences"
import { schemeLicenceDay, type JudgedDay } from "@waste/domain/planning/checks"
import { PLAN_AHEAD_DAYS_DEFAULT, planAheadDaysAllowed } from "@waste/domain/planning/lifecycle"
import { moduleAt } from "@/lib/modules/keys"
import { editChangesGeneration, futureRefreshableRoutes, schemeAfterOneOff, schemeEditPolicy, SCHEME_EDIT_APPLICATION_OPTIONS, type SchemeEditApplication, type SchemeEditQuestion } from "@/lib/prototype/route-schemes/edit"
import { collectionGroupsOfRecord, collectionGroupsToValues, type CollectionGroup } from "@/lib/prototype/route-schemes/groups"
import { schemeGenerationRecorded } from "@/lib/prototype/route-schemes/lifecycle"
import type { GuidedSchemeData } from "@/lib/prototype/route-schemes/quick-create"
import { formatShortDay, isIsoDate, serviceDayOf } from "@waste/domain/days"
import { isNoMatchIssue, type SchemeValidationResult } from "@/lib/prototype/route-schemes/validation"
import { count } from "@waste/domain/text"

import { typed } from "@/lib/records/fields"
import { dayIn } from "@/lib/format/clock"

import type { BusinessFormValues, RecurrenceCalendar } from "./business-form-types"
import type { BusinessRecord, ModuleLocation } from "./business-modules"
import { serviceDaysFromValues } from "@/lib/prototype/route-schemes/recurrence-values"

export const ROUTE_SCHEMES_MODULE = moduleAt("route-studio.schemes") satisfies ModuleLocation

/** Where a scheme keeps how many days from tomorrow the nightly job plans it (O21 of #290): a whole number of days, as text. */
export const PLAN_AHEAD_DAYS_KEY = "planAheadDays"

/** The scheme's Plan Ahead window in days, as the record carries it; the week where it says none. */
export function planAheadDaysOf(record: BusinessRecord): number {
  const days = Number(record.submittedValues?.[PLAN_AHEAD_DAYS_KEY])
  return planAheadDaysAllowed(days) ? days : PLAN_AHEAD_DAYS_DEFAULT
}

export function planAheadToggledSentence(scheme: BusinessRecord, enabled: boolean): string {
  return enabled
    ? `${scheme.name} keeps its next ${count(planAheadDaysOf(scheme), "day")} planned through the nightly plan-ahead run.`
    : `${scheme.name} stops auto-generating; already-generated routes remain.`
}

/** The owner a scheme's details name, or none: the API's scheme carries no owner, so its record's is empty and the row is left out rather than shown blank. */
export function schemeOwnerOf(record: Pick<BusinessRecord, "owner">): string | null {
  const owner = record.owner.trim()
  return owner === "" ? null : owner
}

/**
 * "1 route", "1.5 routes", "0.3 routes": the guided setup's routes a week
 * (`draftRoutesPerWeek`, #280), an average over the recurrence's rotation and
 * so rarely whole, at one decimal — the singular for what reads as one.
 */
export function routesPerWeekLabel(count: number): string {
  const shown = Math.round(count * 10) / 10
  return `${shown.toLocaleString("en-GB")} route${shown === 1 ? "" : "s"}`
}

/**
 * The status a scheme edit asks the API for on the Pilot, where the API holds
 * the structural rules and generates the routes: the stored one — the web's
 * own validation never lowers a Validated scheme, the API's 409 speaks for
 * what it refuses — and Validated for a Draft the edit leaves without a
 * blocking issue (`issues` from the live validation; null where there is no
 * recurrence to judge), the browser path's rule (D31). So a Draft — one a
 * person drafted, or one an edit left a Draft before an edit became one
 * request (#205) — is validated again by the save that leaves it sound.
 */
export function schemeEditStatusOnApi(stored: string, issues: readonly string[] | null): string {
  return stored === "Draft" && issues !== null && issues.length === 0 ? "Validated" : stored
}

/**
 * The typed values a scheme is created with from a draft — both create
 * paths' (Guided Setup's draft, Quick create's form mapped onto the same
 * shape): the draft's fields under the form's ids and its groups in the one
 * group shape, the legacy single-assignment keys for one group running
 * every service day and the explicit JSON otherwise (D36). `groups` are the
 * draft's with their fleet names denormalized; `extraValues` are the quick
 * form's fields outside the draft, carried verbatim beneath. On the Pilot
 * the route-schemes adapter reads these back into the create body.
 */
export function schemeValuesOfDraft(data: GuidedSchemeData, groups: readonly CollectionGroup[], extraValues: BusinessFormValues = {}): BusinessFormValues {
  return {
    ...extraValues,
    schemeName: data.schemeName.trim(),
    projectId: data.projectId ?? "",
    planningAreaId: data.planningAreaId ?? "",
    wasteFraction: data.wasteFraction,
    serviceType: data.serviceType,
    frequency: data.frequency,
    weekRotation: data.frequency === "every-2-weeks" ? data.weekRotation : "",
    serviceDays: data.serviceDays.join(", "),
    effectiveFrom: data.effectiveFrom,
    effectiveTo: data.effectiveTo,
    plannedStartTime: data.plannedStartTime,
    depotId: data.depotId ?? "",
    unloadingStationId: data.unloadingStationId ?? "",
    // Guided setup options (2026-09-16). Generation applies the holiday
    // policy through the same occurrence generator the wizard previewed with.
    holidayPolicy: data.holidayPolicy,
    // How a later edit of the running scheme applies (issue #38): the wizard's
    // choice, or the quick form's; the edit-save planner reads it here.
    editPolicy: data.editPolicy,
    // One group covering every service day stores as the legacy
    // single-assignment shape; anything else stores the groups explicitly
    // (D36) — never both, the group list is the single source of truth.
    ...collectionGroupsToValues(groups, data.serviceDays, data.schemeName),
  }
}

/** The timezone the project record of that id names, for its clock's day; undefined when it names none or is not among `projects`. */
export function timezoneOfProject(projects: readonly BusinessRecord[], projectId: string | undefined): string | undefined {
  const timezone = projects.find((record) => record.id === projectId)?.submittedValues?.timezone
  return typeof timezone === "string" && timezone !== "" ? timezone : undefined
}

/**
 * The day a collection group's driver is held to their licence on where the
 * API holds it (#178): the scheme's first day or the project's today,
 * whichever is later (`schemeLicenceDay`, @waste/domain/planning/checks) —
 * a draft with no first day yet is judged on today.
 */
export function licenceDayOf(effectiveFrom: string, timezone: string | undefined, now: Date = new Date()): JudgedDay {
  const today = dayIn(now, timezone)
  return schemeLicenceDay(isIsoDate(effectiveFrom) ? effectiveFrom : today, today)
}

/**
 * What the quick form's "Next dates" holds the recurrence to: the calendar of
 * the project the form names (its holiday list and weekend) and the form's
 * holiday policy, `skip` where it names none — the policy a quick scheme is
 * written with — so the preview leaves out Christmas Day as generation does.
 * No project named, no calendar: the recurrence's own dates.
 */
export function quickSchemeRecurrenceCalendar(
  values: BusinessFormValues,
  projects: readonly BusinessRecord[],
  calendars: readonly BusinessRecord[],
): RecurrenceCalendar | undefined {
  const projectId = typeof values.projectId === "string" && values.projectId !== "" ? values.projectId : undefined
  if (projectId === undefined) return undefined
  return {
    calendar: schemeCalendarOf(resolveProjectCalendar(projectId, { projects, calendars })),
    holidayPolicy: isHolidayPolicy(values.holidayPolicy) ? values.holidayPolicy : "skip",
  }
}

/**
 * The day the quick form's driver is held to their licence on (#178): on the
 * API, the scheme's first day or the project's today, whichever is later, as
 * the API judges a group's driver; in fixture mode none, and the class alone
 * is judged, as before.
 */
export function quickSchemeLicenceDay(
  values: { readonly [key: string]: unknown },
  projects: readonly BusinessRecord[],
  onApi: boolean,
  now: Date = new Date(),
): JudgedDay | undefined {
  if (!onApi) return undefined
  const effectiveFrom = typeof values.effectiveFrom === "string" ? values.effectiveFrom : ""
  const projectId = typeof values.projectId === "string" ? values.projectId : undefined
  return licenceDayOf(effectiveFrom, timezoneOfProject(projects, projectId), now)
}

export const PREVIEW_UNPLACED = "The containers' places are not read, so this preview cannot count them; the API matches containers when it generates routes."

type ModuleRead = { readonly status: string }

/**
 * Whether the preview had the API's containers placed (#207). On the
 * browser's own path, or with the containers still on fixtures, it always
 * has. On the Pilot, once the containers and every module their records are
 * read through (`CONTAINER_PLACE_MODULES`) are ready: one loading, failed or
 * not granted to the person's role leaves the preview with the fixtures'
 * containers, or with the API's standing nowhere because their place is
 * unread.
 */
export function containersPlaced(apiConfigured: boolean, containers: ModuleRead | null, through: readonly (ModuleRead | null)[]): boolean {
  if (!apiConfigured || containers === null) return true
  return [containers, ...through].every((state) => state === null || state.status === "ready")
}

/**
 * A scheme's validation where its containers may not be placed (#207): with
 * them placed, the web's own, the zero-match sentence blocking as in fixture
 * mode; without, the web's own less that one issue, which is no evidence
 * then, a notice standing in its place. Every other issue still blocks, and
 * the status is the web's rule over what is left.
 */
export function validationWhenUnplaced(result: SchemeValidationResult, placed: boolean): SchemeValidationResult & { notice: string | null } {
  if (placed || !result.issues.some(isNoMatchIssue)) return { ...result, notice: null }
  const issues = result.issues.filter((issue) => !isNoMatchIssue(issue))
  return { ...result, status: issues.length === 0 ? "Validated" : "Draft", issues, notice: PREVIEW_UNPLACED }
}

/** Why the Pilot's question offers "This collection only" disabled: the edit shapes more than one collection's routes can carry (#209). */
export const ONE_OFF_ONLY = "Only the planned start, the depot, the unloading station and a group's vehicle or driver can change for one collection; this edit changes more, so it applies to future collections."
export const ONE_OFF_NO_ROUTE = "No planned route of the scheme from today on can take this change for one collection."
export const ONE_OFF_SPLIT = "This change reaches groups whose next collections fall on different days: apply it to future collections, or change one group at a time."
export const ONE_OFF_ALREADY = "The next collection's routes already stand as this edit has them."
export const ONE_OFF_UNREAD = "Its next collection's routes are not read from the API."
/** What a scheme whose stored policy is the one-off says after the reason a shaping edit cannot apply so (#209). */
export const STORED_ONE_OFF = "This scheme applies a change to its next collection only: set its changes to apply to future collections, or to ask each time, to save this one."
const ONE_OFF_DESCRIPTION = "Only the next collection's routes follow the edit: they are moved as the office moves a route, and later generation runs keep them as moved. The scheme itself keeps its current configuration."
export const ROUTES_NOT_READ = "How this change applies is asked over the scheme's routes, which are not read from the API yet: save again once they are."

/** A value as the API reads it: JSON a form wrote (the groups, a rule by day) in one key order, so re-serialising it moves nothing. */
function canonical(value: string | boolean): string | boolean {
  if (typeof value !== "string" || !/^[[{]/.test(value.trim())) return value
  const sorted = (node: unknown): unknown =>
    Array.isArray(node) ? node.map(sorted) : node !== null && typeof node === "object" ? Object.fromEntries(Object.keys(node).sort().map((key) => [key, sorted((node as Record<string, unknown>)[key])])) : node
  try {
    return JSON.stringify(sorted(JSON.parse(value)))
  } catch {
    return value
  }
}

/**
 * Whether an edit shapes a collection as the API reads a scheme: its values
 * alone, the domain's rule (`editChangesGeneration`) over the JSON ones in
 * one key order. The facts are the edit form's display copies by field
 * label, which the API's record never carried and generation never reads.
 */
function shapesCollections(before: BusinessRecord, after: BusinessRecord): boolean {
  const values = (record: BusinessRecord) => Object.fromEntries(Object.entries(record.submittedValues ?? {}).map(([key, value]) => [key, canonical(value)]))
  return editChangesGeneration({ ...before, submittedValues: values(before) }, { ...after, facts: before.facts, submittedValues: values(after) })
}

/**
 * A command a one-off sends to one route (`ROUTE_COMMANDS`,
 * lib/api/records/routes.ts): the route, the command, and in its input the
 * fields the one-off moves alone — a field the input does not name the
 * command leaves as the route stands when it is sent.
 */
export type OneOffMove = { routeId: string; command: "assign" | "reschedule"; input: Record<string, string> }

/**
 * "This collection only" on the Pilot (#209): the `moves` on the routes of
 * the next collection, its service `date`, and the scheme to save beside them
 * — the stored one with the edit's rename or policy, null when the edit
 * carries neither.
 */
export type SchemeOneOff = { kind: "one-off"; date: string; moves: OneOffMove[]; scheme: BusinessRecord | null }

/** What a scheme edit does on the Pilot: ask how it applies, refuse it with the reason, save it — `following` the routes the save reaches when they are next generated, `releases` the sentence naming the office's holds it hands back (#780) where it hands back any — or move the next collection's routes alone. */
export type SchemeEditOnApi = { kind: "save"; following: number; releases?: string } | { kind: "ask"; question: SchemeEditQuestion } | { kind: "refuse"; message: string } | SchemeOneOff

/** The scheme's values a route copies and the office can move on it: the start by `reschedule`, the depot and the station by `assign`. */
const ONE_OFF_SCHEME_KEYS = ["plannedStartTime", "depotId", "unloadingStationId"] as const
/** A group's fleet, by id and by the names saved beside them: in the legacy shape the scheme's own keys. */
const ONE_OFF_GROUP_KEYS = ["vehicleId", "driverId", "vehicleName", "driverName"] as const
const ONE_OFF_LEGACY_KEYS = ["plannedVehicleId", "plannedDriverId"] as const
const valueOf = (record: Pick<BusinessRecord, "submittedValues">, key: string): string => typed(record, key) ?? ""

/** A scheme's `collectionGroups` JSON as stored, every member kept (the domain's reader keeps only the ones it knows), or null for the legacy shape. */
function storedGroups(values: Readonly<Record<string, string | boolean | undefined>>): Record<string, unknown>[] | null {
  const raw = values.collectionGroups
  if (typeof raw !== "string" || raw.trim() === "") return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : null
  } catch {
    return null
  }
}

/** The edit with what one collection's routes can carry put back as it was stored: whatever it still shapes, they cannot. */
function withOneOffPutBack(before: BusinessRecord, after: BusinessRecord): BusinessRecord {
  const was = before.submittedValues ?? {}
  const values: Record<string, string | boolean> = { ...after.submittedValues }
  for (const key of [...ONE_OFF_SCHEME_KEYS, ...ONE_OFF_LEGACY_KEYS]) {
    const stored = was[key]
    if (stored === undefined) delete values[key]
    else values[key] = stored
  }
  const priorGroups = storedGroups(was)
  const groups = storedGroups(values)
  if (priorGroups !== null && groups !== null) {
    const prior = new Map(priorGroups.map((group) => [group.id, group]))
    values.collectionGroups = JSON.stringify(
      groups.map((group) => {
        const stored = prior.get(group.id)
        if (stored === undefined) return group
        const kept = { ...group }
        for (const key of ONE_OFF_GROUP_KEYS) {
          if (stored[key] === undefined) delete kept[key]
          else kept[key] = stored[key]
        }
        return kept
      }),
    )
  }
  return { ...after, submittedValues: values }
}

function sameValues(a: BusinessRecord, b: BusinessRecord): boolean {
  const left = a.submittedValues ?? {}
  const right = b.submittedValues ?? {}
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => canonical(left[key] ?? "") === canonical(right[key] ?? ""))
}

/**
 * "This collection only" on the Pilot (#209): the next collection's routes
 * moved by the office's own commands — `reschedule` for the planned start,
 * `assign` for the depot, the unloading station and a group's vehicle or
 * driver — which the API holds against later generation runs; the scheme
 * keeps its shaping configuration (`schemeAfterOneOff`). An edit that shapes anything else is `unavailable`
 * with `ONE_OFF_ONLY`: a route has no command for its days, its stops or its
 * provider. The next collection is the earliest service date among the scheme's
 * routes still `planned` and running on or after `today`, the project's day
 * (a collection shifted past a holiday runs after its service date), that the
 * change reaches — every group's for a scheme value, a group's own for its
 * fleet — and the moves are the reached routes on it, each naming only what
 * it changes on that route. None left is `ONE_OFF_NO_ROUTE`; a group's fleet
 * whose next collection is another day is `ONE_OFF_SPLIT`, since one
 * collection is one date and the change would be lost; routes that already
 * stand as edited are `ONE_OFF_ALREADY`. A legacy-shaped scheme's one group
 * holds every route.
 */
export function schemeOneOffOnApi(before: BusinessRecord, after: BusinessRecord, routes: readonly BusinessRecord[], today: string): SchemeOneOff | { kind: "unavailable"; message: string } {
  if (shapesCollections(before, withOneOffPutBack(before, after))) return { kind: "unavailable", message: ONE_OFF_ONLY }
  const schemeMoved = ONE_OFF_SCHEME_KEYS.filter((key) => valueOf(before, key) !== valueOf(after, key))
  const priorGroups = new Map(collectionGroupsOfRecord(before, serviceDaysFromValues(before.submittedValues)).map((group) => [group.id, group]))
  const groups = collectionGroupsOfRecord(after, serviceDaysFromValues(after.submittedValues))
  const fleetMoved = new Map<string, Record<string, string>>()
  for (const group of groups) {
    const prior = priorGroups.get(group.id)
    if (prior === undefined) continue
    const moved: Record<string, string> = {}
    if ((group.vehicleId ?? "") !== (prior.vehicleId ?? "")) moved.vehicleId = group.vehicleId ?? ""
    if ((group.driverId ?? "") !== (prior.driverId ?? "")) moved.driverId = group.driverId ?? ""
    if (Object.keys(moved).length > 0) fleetMoved.set(group.id, moved)
  }
  // An explicit group's web id is its routes' `collectionGroupId`; the legacy shape's one group holds them all.
  const legacy = groups.length === 1 && groups[0].implicit
  const groupOf = (route: BusinessRecord) => (legacy ? groups[0].id : valueOf(route, "collectionGroupId"))
  const reached = routes.filter(
    (route) =>
      typed(route, "schemeId") === before.id &&
      typed(route, "status") === "planned" &&
      (typed(route, "operatingDate") ?? valueOf(route, "serviceDate")) >= today &&
      (schemeMoved.length > 0 || fleetMoved.has(groupOf(route))),
  )
  if (reached.length === 0) return { kind: "unavailable", message: ONE_OFF_NO_ROUTE }
  const date = reached.map((route) => valueOf(route, "serviceDate")).sort()[0]
  const onDate = reached.filter((route) => valueOf(route, "serviceDate") === date).sort((a, b) => a.id.localeCompare(b.id))
  for (const groupId of fleetMoved.keys()) {
    if (onDate.some((route) => groupOf(route) === groupId)) continue
    return { kind: "unavailable", message: reached.some((route) => groupOf(route) === groupId) ? ONE_OFF_SPLIT : ONE_OFF_NO_ROUTE }
  }
  // Each route is told only what it changes there: a field it already has is no move, which the command would refuse.
  const changed = (route: BusinessRecord, wanted: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(wanted).filter(([key, value]) => valueOf(route, key) !== value))
  const moves: OneOffMove[] = []
  for (const route of onDate) {
    const start = schemeMoved.includes("plannedStartTime") ? changed(route, { plannedStartTime: valueOf(after, "plannedStartTime") }) : {}
    if (Object.keys(start).length > 0) moves.push({ routeId: route.id, command: "reschedule", input: start })
    const places = Object.fromEntries((["depotId", "unloadingStationId"] as const).filter((key) => schemeMoved.includes(key)).map((key) => [key, valueOf(after, key)]))
    const assigned = changed(route, { ...places, ...fleetMoved.get(groupOf(route)) })
    if (Object.keys(assigned).length > 0) moves.push({ routeId: route.id, command: "assign", input: assigned })
  }
  if (moves.length === 0) return { kind: "unavailable", message: ONE_OFF_ALREADY }
  const scheme = schemeAfterOneOff(before, after)
  return { kind: "one-off", date, moves, scheme: scheme.name === before.name && sameValues(scheme, before) ? null : scheme }
}

/** What the toast says of the holds where the routes are not read, and the edit moves what a hold keeps (#780). */
export const HOLDS_UNREAD = "Any route the office moved by hand that this change reaches is handed back to the scheme."

/** Whether the edit moves anything a hold keeps — the scheme's start, depot or station, a group's fleet or days, the service days, the holiday policy — so it may release a hold whatever the routes. */
function touchesHolds(before: BusinessRecord, after: BusinessRecord): boolean {
  const keys = [...RELEASING_SCHEME_KEYS, "serviceDays", "holidayPolicy", "plannedVehicleId", "plannedDriverId", "serviceProviderId"]
  if (keys.some((key) => valueOf(before, key) !== valueOf(after, key))) return true
  return canonical(valueOf(before, "collectionGroups")) !== canonical(valueOf(after, "collectionGroups"))
}

/** The edit's scheme values whose change releases every held route of the scheme (the API's `PATCH /route-schemes/{id}`, #209). */
const RELEASING_SCHEME_KEYS = ["plannedStartTime", "depotId", "unloadingStationId"] as const

/**
 * The routes of the scheme the office moved by hand (`heldAt`, #209) that a
 * save of this edit hands back to the scheme, by the API's rule for a scheme
 * patch: a change of the scheme's planned start, depot or unloading station
 * releases every held route of the scheme; a change of a group's vehicle,
 * driver or provider, or a running group parked, releases that group's; a
 * service day taken from the scheme or from a group releases the held routes
 * whose own service day it was. `holidayPolicy` is whether a new holiday
 * policy may release more — the API re-decides the routes around a holiday,
 * which the web does not work out — while the scheme has a held route left.
 * The release itself is the API's, in the save's transaction (#780 only says it).
 */
export function holdsReleasedOnApi(before: BusinessRecord, after: BusinessRecord, routes: readonly BusinessRecord[]): { released: BusinessRecord[]; holidayPolicy: boolean } {
  const held = routes
    .filter((route) => typed(route, "schemeId") === before.id && typed(route, "status") === "planned" && typed(route, "heldAt") !== undefined)
    .sort((a, b) => (valueOf(a, "serviceDate").localeCompare(valueOf(b, "serviceDate")) || a.name.localeCompare(b.name)))
  if (held.length === 0) return { released: [], holidayPolicy: false }
  const schemeMoved = RELEASING_SCHEME_KEYS.some((key) => valueOf(before, key) !== valueOf(after, key))
  const daysAfter = new Set(serviceDaysFromValues(after.submittedValues))
  const priorGroups = collectionGroupsOfRecord(before, serviceDaysFromValues(before.submittedValues))
  const groups = collectionGroupsOfRecord(after, serviceDaysFromValues(after.submittedValues))
  // A route's group: by its `collectionGroupId`, else — the legacy shape's implicit group — the one running on its service day.
  const groupOf = (list: typeof groups, route: BusinessRecord): (typeof groups)[number] | undefined => {
    const id = valueOf(route, "collectionGroupId")
    const day = serviceDayOf(valueOf(route, "serviceDate"))
    return list.find((group) => group.id === id) ?? (list.every((group) => group.implicit) ? list.find((group) => group.days.includes(day)) : undefined)
  }
  const released = held.filter((route) => {
    if (schemeMoved) return true
    const serviceDate = valueOf(route, "serviceDate")
    if (!isIsoDate(serviceDate)) return false
    const day = serviceDayOf(serviceDate)
    if (daysAfter.size > 0 && !daysAfter.has(day)) return true
    const prior = groupOf(priorGroups, route)
    if (prior === undefined) return false
    const now = prior.implicit ? groupOf(groups, route) : groups.find((group) => group.id === prior.id)
    if (now === undefined || now.days.length === 0) return prior.days.length > 0
    if (prior.days.includes(day) && !now.days.includes(day)) return true
    return (["vehicleId", "driverId", "serviceProviderId"] as const).some((key) => (prior[key] ?? "") !== (now[key] ?? ""))
  })
  const holidayPolicy = valueOf(before, "holidayPolicy") !== valueOf(after, "holidayPolicy") && released.length < held.length
  return { released, holidayPolicy }
}

/** A held route as the sentence names it: its label, and the day the office moved it to where that is not its service day. */
const heldRouteNamed = (route: BusinessRecord): string => {
  const operating = typed(route, "operatingDate")
  return operating !== undefined && isIsoDate(operating) && operating !== valueOf(route, "serviceDate") ? `${route.name} (moved to ${formatShortDay(operating)})` : route.name
}

/** At most this many held routes are named in the sentence; the rest are counted. */
const HELD_NAMED_MAX = 5

/**
 * The sentence telling what a save of the edit does to the office's holds
 * (#780), or null where it releases none: the routes named — up to
 * `HELD_NAMED_MAX`, the rest counted — and that they go back to the scheme at
 * the next generation run, as the dialog asks and the toast reports.
 */
export function holdsReleasedSentence(released: { released: readonly BusinessRecord[]; holidayPolicy: boolean }, tense: "will" | "did"): string | null {
  const { released: routes, holidayPolicy } = released
  const policy = tense === "will" ? "The new holiday policy also hands back any held route it moves around a holiday." : "The new holiday policy also handed back any held route it moves around a holiday."
  if (routes.length === 0) return holidayPolicy ? policy : null
  const named = routes.slice(0, HELD_NAMED_MAX).map(heldRouteNamed)
  const rest = routes.length - named.length
  const list = rest > 0 ? `${named.join(", ")} and ${rest} more` : named.join(", ")
  const they = routes.length === 1 ? "it goes" : "they go"
  const subject = `${count(routes.length, "route")} the office moved by hand (${list})`
  const sentence =
    tense === "will"
      ? `This hands back ${subject} to the scheme: the office's hold is released, and ${they} back to the scheme's day, start and assignment when its routes are next generated.`
      : `Handed back ${subject} to the scheme: ${they} back to the scheme's day, start and assignment when its routes are next generated.`
  return holidayPolicy ? `${sentence} ${policy}` : sentence
}

/**
 * What a scheme edit does on the Pilot (#179), the edit policy's question
 * (lib/prototype/route-schemes/edit) over the routes the API holds — `routes`,
 * or null while they are not read. An edit of a scheme that is not running
 * (a Draft, never generated) or that shapes no collection saves. Otherwise
 * the policy decides — the answer given, else the one stored before the edit,
 * so a save that switches "Ask each time" off still asks: "future" saves,
 * the one-off moves the next collection's routes where they can carry the
 * edit (`schemeOneOffOnApi`, #209) and is refused with the reason where they
 * cannot, and "ask" asks while planned routes of the scheme after `today`,
 * the project's day, can still follow the edit (`futureRefreshableRoutes`:
 * a dispatched route is frozen) and
 * saves when none can. The question names the collection the one-off would
 * move, else the earliest of those routes, and shows the one-off disabled
 * with its reason where it cannot. Without the routes read neither the
 * question nor the one-off can be worked out, so that edit is refused until
 * they are.
 */
export function schemeEditOnApi(before: BusinessRecord, after: BusinessRecord, routes: readonly BusinessRecord[] | null, today: string, apply?: SchemeEditApplication): SchemeEditOnApi {
  const following = () =>
    futureRefreshableRoutes(before.id, today, routes ?? [])
      .map((route) => typed(route, "serviceDate") ?? "")
      .sort()
  if (before.status === "Draft" || !schemeGenerationRecorded(before) || !shapesCollections(before, after)) return { kind: "save", following: 0 }
  const policy = apply ?? schemeEditPolicy(before.submittedValues)
  // The holds a save releases (#780), said where the routes are read; unread, the save cannot name them, and the sentence says what it does instead.
  const releases = routes === null ? (touchesHolds(before, after) ? HOLDS_UNREAD : null) : holdsReleasedSentence(holdsReleasedOnApi(before, after, routes), "did")
  if (policy === "future") return { kind: "save", following: following().length, ...(releases === null ? {} : { releases }) }
  const stored = apply === undefined
  if (routes === null) return { kind: "refuse", message: policy === "single" && stored ? `${ONE_OFF_UNREAD} ${STORED_ONE_OFF}` : ROUTES_NOT_READ }
  const oneOff = schemeOneOffOnApi(before, after, routes, today)
  if (policy === "single") {
    if (oneOff.kind === "one-off") return oneOff
    return { kind: "refuse", message: stored ? `${oneOff.message} ${STORED_ONE_OFF}` : oneOff.message }
  }
  const dates = following()
  if (dates.length === 0) return { kind: "save", following: 0, ...(releases === null ? {} : { releases }) }
  const warning = holdsReleasedSentence(holdsReleasedOnApi(before, after, routes), "will")
  return {
    kind: "ask",
    question: {
      futureRoutes: dates.length,
      nextCollectionDate: oneOff.kind === "one-off" ? oneOff.date : dates[0],
      options: {
        future: {
          label: SCHEME_EDIT_APPLICATION_OPTIONS.future.label,
          description: "The scheme is saved as edited, and its planned routes follow it when its routes are next generated — Generate on its page, or the nightly Plan Ahead run over the days it covers. Routes that are ready, active or completed stay as they are.",
          ...(warning === null ? {} : { warning }),
        },
        single: { label: SCHEME_EDIT_APPLICATION_OPTIONS.single.label, description: ONE_OFF_DESCRIPTION, ...(oneOff.kind === "one-off" ? {} : { unavailable: oneOff.message }) },
      },
    },
  }
}
