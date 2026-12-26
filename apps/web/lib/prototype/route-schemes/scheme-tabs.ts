// Scheme detail page (D9, D17): what its tabs read off the scheme and the
// routes and stops generated for it, and the derivations that let the Routes,
// Stops and Holidays tabs render and filter through the shared filter model
// (lib/prototype/business-filters) exactly like the workspace record tables.
//
// The Routes tab is one table: the scheme's routes, and the coming dates it
// has made no route for yet, each reading what its collection group plans for
// that weekday (`schemeCollectionRows`).
//
// A generated route carries no waste-fraction fact of its own — its fractions
// are whatever the Stops still in its plan serve, read live so a Stop
// reassignment or a regeneration is reflected immediately. Generated Stops
// carry no date of their own either — the Stops tab projects the dated
// route's operating date onto each one. Both projections are render-time
// only and are never written back to the store.
//
// Reader declaration order is the category order the filter popover shows.
import { formatShortDay, isoWeek, type ServiceDay, serviceDayOf } from "@waste/domain/days"
import { holidayDecision, type HolidayPolicy, type Occurrence, type SchemeCalendar } from "@waste/domain/planning/occurrences"
import { matchesRecurrence, type SchemeRecurrence } from "@waste/domain/planning/recurrence"

import { formatShortDayWithYear } from "@/lib/format/dates"
import type { BusinessRecord } from "../prototype-record"
import {
  singleFilterValue,
  splitFilterValues,
  type FilterValueReaders,
} from "../business-filters"
import { EMPTY_FACT } from "../record-values"
import { stringValue } from "./validation"

/** Fact the Routes tab exposes derived fractions under — the containers convention. */
const ROUTE_FRACTIONS_FACT = "Waste fractions"
/** Fact the Stops tab exposes the route's operating date under (ISO date). */
const STOP_SERVICE_DATE_FACT = "Service date"

export const stringValueOf = (
  record: BusinessRecord,
  key: string,
): string | undefined => stringValue(record.submittedValues ?? {}, key)

/**
 * The scheme's planned start time, or undefined when it has none (issue
 * #32): submittedValues win over the legacy "Planned start" fact, both are
 * trimmed, and the "—" display placeholder counts as absent — a scheme
 * without one shows "—".
 */
export function schemePlannedStartTime(
  scheme: BusinessRecord,
): string | undefined {
  const raw =
    stringValueOf(scheme, "plannedStartTime")?.trim() ||
    scheme.facts?.["Planned start"]?.trim()
  return raw && raw !== EMPTY_FACT ? raw : undefined
}

/**
 * The note a route detail shows for its `Deviation` fact (issue #26): the
 * stamped fact other than "None", read from the record alone so every
 * presentation path agrees. A route with the "None" placeholder or no fact
 * renders no deviation row.
 */
export function routeDeviationNote(route: BusinessRecord): string | null {
  const stamped = route.facts.Deviation?.trim()
  return stamped && stamped !== "None" ? stamped : null
}

export function schemeGeneratedRoutes(
  schemeId: string,
  routes: readonly BusinessRecord[],
): BusinessRecord[] {
  return routes
    .filter((route) => stringValueOf(route, "schemeId") === schemeId)
    .sort((a, b) =>
      (stringValueOf(a, "serviceDate") ?? "").localeCompare(
        stringValueOf(b, "serviceDate") ?? "",
      ),
    )
}

function plannedRouteStops(
  route: BusinessRecord,
  pickups: readonly BusinessRecord[],
): BusinessRecord[] {
  return pickups.filter((pickup) => stringValueOf(pickup, "routeId") === route.id)
}

export function routeWasteFractions(
  route: BusinessRecord,
  pickups: readonly BusinessRecord[],
): string[] {
  const fractions = plannedRouteStops(route, pickups).flatMap((stop) =>
    splitFilterValues(stop.facts["Waste fraction"]),
  )
  return Array.from(new Set(fractions)).sort((left, right) =>
    left.localeCompare(right),
  )
}

export function withRouteWasteFractions(
  route: BusinessRecord,
  pickups: readonly BusinessRecord[],
): BusinessRecord {
  const fractions = routeWasteFractions(route, pickups)
  if (fractions.length === 0) return route
  return {
    ...route,
    facts: { ...route.facts, [ROUTE_FRACTIONS_FACT]: fractions.join(" · ") },
  }
}

/** The projected fractions of a route row — the table cell and the filter read this. */
export function routeWasteFractionsLabel(route: BusinessRecord): string | undefined {
  return route.facts[ROUTE_FRACTIONS_FACT]
}

export function withStopServiceDate(
  pickup: BusinessRecord,
  isoDate: string | undefined,
): BusinessRecord {
  if (!isoDate) return pickup
  return { ...pickup, facts: { ...pickup.facts, [STOP_SERVICE_DATE_FACT]: isoDate } }
}

/** The container a Stop serves, by its Container ID; a Stop whose container has none shows the street line of its address. */
export function schemeStopContainerLabel(pickup: BusinessRecord): string | undefined {
  return pickup.facts["Container ID"] || pickup.facts.Address?.split(",")[0]?.trim() || undefined
}

/** Generated Stops store "Container Type"; the lower-case key covers rows copied from container facts. */
export function schemeStopContainerType(pickup: BusinessRecord): string | undefined {
  return pickup.facts["Container Type"] ?? pickup.facts["Container type"]
}

/** A date the scheme plans and has made no route for. */
export const NOT_GENERATED = "Not generated"
/** A date the scheme's holiday policy drops. */
export const SKIPPED = "Skipped"

/** What one collection group plans for one weekday, as the facts a route of it would carry. */
export type SchemeDayPlan = { day: ServiceDay; groupId: string; facts: Record<string, string> }

/** A row of the Routes tab: a route, or a date without one. */
export type SchemeCollectionRow = {
  /** What the row shows, searches and filters by: the route with its fractions, or the date's plan under `NOT_GENERATED` or `SKIPPED`. Never written to the store. */
  record: BusinessRecord
  /** The day it runs on, after any holiday shift. */
  date: string
  note: string | null
  /** False for a date without a route, which opens nothing. */
  isRoute: boolean
}

/** Why a planned date is not an ordinary one: the holiday it falls on, and the day it moved from. */
export function occurrenceNote(occurrence: Pick<Occurrence, "status" | "plannedDate" | "note">): string | null {
  const moved = occurrence.status === "shifted" ? `Moved from ${formatShortDay(occurrence.plannedDate)}` : null
  return [moved, occurrence.note].filter(Boolean).join(", ") || null
}

const dateRow = (occurrence: Occurrence, id: string, facts: Record<string, string>): SchemeCollectionRow => {
  const note = occurrenceNote(occurrence)
  return {
    record: {
      id: `date-${occurrence.plannedDate}-${id}`,
      name: "",
      context: "",
      status: occurrence.status === "skipped" ? SKIPPED : NOT_GENERATED,
      owner: "",
      value: "",
      updated: "",
      description: [formatShortDay(occurrence.date), note].filter(Boolean).join(" "),
      facts,
      related: [],
      source: "",
      freshness: "",
    },
    date: occurrence.date,
    note,
    isRoute: false,
  }
}

/**
 * The Routes tab's rows, by the day they run on: every route of the scheme,
 * and every planned date with no route yet. A route answers its service date
 * (ADR-0002), whatever day it was moved to, and its collection group: a date
 * two groups serve keeps a row for the group that has no route.
 */
export function schemeCollectionRows({
  routes,
  pickups,
  occurrences,
  plans,
}: {
  routes: readonly BusinessRecord[]
  pickups: readonly BusinessRecord[]
  occurrences: readonly Occurrence[]
  plans: readonly SchemeDayPlan[]
}): SchemeCollectionRow[] {
  const routeRows = routes.map((route): SchemeCollectionRow => {
    const date = stringValueOf(route, "actualDate") ?? stringValueOf(route, "serviceDate") ?? ""
    const shown = withRouteWasteFractions(route, pickups)
    return {
      record: date === "" ? shown : { ...shown, description: [formatShortDay(date), route.description].filter(Boolean).join(" ") },
      date,
      note: routeDeviationNote(route),
      isRoute: true,
    }
  })
  const dateRows = occurrences.flatMap((occurrence): SchemeCollectionRow[] => {
    const made = routes.filter((route) => stringValueOf(route, "serviceDate") === occurrence.plannedDate)
    if (occurrence.status === "skipped") return made.length > 0 ? [] : [dateRow(occurrence, SKIPPED, {})]
    const planned = plans.filter((plan) => plan.day === serviceDayOf(occurrence.plannedDate))
    if (made.length >= Math.max(planned.length, 1)) return []
    if (planned.length === 0) return [dateRow(occurrence, NOT_GENERATED, {})]
    return planned
      .filter((plan) => !made.some((route) => stringValueOf(route, "collectionGroupId") === plan.groupId))
      .map((plan) => dateRow(occurrence, plan.groupId, plan.facts))
  })
  return [...routeRows, ...dateRows].sort((left, right) => left.date.localeCompare(right.date) || Number(right.isRoute) - Number(left.isRoute))
}

/** The page of a table by date that holds the first day still to come, so a scheme with months of routes opens on the ones ahead. */
export function pageOfDay(rows: readonly { date: string }[], today: string, pageSize: number): number {
  const first = rows.findIndex((row) => row.date >= today)
  return first === -1 ? Math.max(1, Math.ceil(rows.length / pageSize)) : Math.floor(first / pageSize) + 1
}

/** What the scheme does on a holiday: `skipped` and `collected` on the day, `moved` to another, `none` where it collects nothing that day. */
export type HolidayCollection = "skipped" | "moved" | "collected" | "none"

const HOLIDAY_COLLECTION_LABELS: Record<HolidayCollection, string> = { skipped: SKIPPED, moved: "Moved", collected: "Collected", none: "None planned" }

const HOLIDAY_COLLECTION_FACT = "Collection"
const HOLIDAY_WHEN_FACT = "When"
const HOLIDAY_YEAR_FACT = "Year"

export type SchemeHolidayRow = {
  /** What the row searches and filters by. Never written to the store. */
  record: BusinessRecord
  date: string
  name: string
  week: number
  collection: HolidayCollection
  /** "Skipped", "Moved to Mon 28 Dec", "Collected", "None planned". */
  label: string
  past: boolean
}

/**
 * The Holidays tab's rows (#677): the dates from today on, then those before
 * it, each in date order. A list holds every year's dates, so a date names
 * its year: two Christmases otherwise read alike. `recurrence` is null for a
 * scheme too incomplete to plan by, which plans nothing on any of them.
 */
export function schemeHolidayRows({
  calendar,
  policy,
  recurrence,
  today,
}: {
  calendar: SchemeCalendar
  policy: HolidayPolicy
  recurrence: SchemeRecurrence | null
  today: string
}): SchemeHolidayRow[] {
  const rows = [...calendar.holidays.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, name]): SchemeHolidayRow => {
      const decision = recurrence !== null && matchesRecurrence(recurrence, date) ? holidayDecision(date, policy, calendar) : null
      const collection: HolidayCollection = decision === null ? "none" : decision.status === "skipped" ? "skipped" : decision.status === "shifted" ? "moved" : "collected"
      const past = date < today
      return {
        record: {
          id: date,
          name,
          context: "",
          status: "",
          owner: "",
          value: "",
          updated: "",
          description: formatShortDayWithYear(date),
          facts: { [HOLIDAY_COLLECTION_FACT]: HOLIDAY_COLLECTION_LABELS[collection], [HOLIDAY_WHEN_FACT]: past ? "Past" : "Upcoming", [HOLIDAY_YEAR_FACT]: date.slice(0, 4) },
          related: [],
          source: "",
          freshness: "",
        },
        date,
        name,
        week: isoWeek(date),
        collection,
        label: collection === "moved" && decision !== null ? `Moved to ${formatShortDay(decision.date)}` : HOLIDAY_COLLECTION_LABELS[collection],
        past,
      }
    })
  return [...rows.filter((row) => !row.past), ...rows.filter((row) => row.past)]
}

export const SCHEME_HOLIDAY_FILTER_READERS: FilterValueReaders = {
  collections: (record) => singleFilterValue(record.facts[HOLIDAY_COLLECTION_FACT]),
  whens: (record) => singleFilterValue(record.facts[HOLIDAY_WHEN_FACT]),
  years: (record) => singleFilterValue(record.facts[HOLIDAY_YEAR_FACT]),
}

export const SCHEME_ROUTE_FILTER_READERS: FilterValueReaders = {
  statuses: (record) => [record.status],
  wasteFractions: (record) => splitFilterValues(routeWasteFractionsLabel(record)),
  vehicles: (record) => singleFilterValue(record.facts.Vehicle),
  drivers: (record) => singleFilterValue(record.facts.Driver),
}

/** Stops tab: the columns, then Route and Service date so D9's route/date filters live in the shared popover. */
export const SCHEME_STOP_FILTER_READERS: FilterValueReaders = {
  containers: (record) => singleFilterValue(schemeStopContainerLabel(record)),
  containerTypes: (record) => singleFilterValue(schemeStopContainerType(record)),
  statuses: (record) => [record.status],
  wasteFractions: (record) =>
    splitFilterValues(record.facts["Waste fraction"] ?? record.facts["Waste fractions"]),
  drivers: (record) => singleFilterValue(record.facts.Driver),
  routes: (record) => singleFilterValue(record.facts.Route),
  serviceDates: (record) => singleFilterValue(record.facts[STOP_SERVICE_DATE_FACT]),
}
