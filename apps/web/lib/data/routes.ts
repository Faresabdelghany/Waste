/** The submitted value a route record carries the wire's `activePlan` under, as JSON; the routes adapter writes it, the map's legs layer reads it (#173, #179). */
export const ROUTE_ACTIVE_PLAN_KEY = "activePlan"

// The route's and the stop's dialogs on the Pilot (Issue #179, slice 6 of
// #81): what Route Studio › Routes and › Pickups offer once they read the
// API — the dispatcher's commands on a route (assign, reschedule, cancel;
// dispatch and the stop order need no form) and on a stop (remove, correct
// its outcome) — for the command surfaces
// (components/waste/commands/route-surfaces.tsx) to render. Fixture mode
// keeps the registry's route forms and the route details page untouched.
//
// Every field id is a key the command's `toBody` reads (lib/api/records/
// routes.ts, pickups.ts); lib/data/__tests__/route-forms.test.ts holds the two
// together through the adapters. The pickers name rows by web id: the
// vehicle, the trailer and the driver (fleet), the depot and the unloading
// station (the places), and a dialog opens on what the route holds.
//
// Since #111 the office makes routes and stops of its own: New route is the
// module's create — an ad-hoc route on a project's day with what is known of
// its crew and its ends — and Add stop a route's command, a container or an
// address of the route's project with the fraction collected there.
//
// Since O5 of #290: Assign names the service provider too; Reschedule asks
// whether a move onto a day the project rests on is meant (the API refuses
// one unasked, in the domain's sentence); Cancel takes one of the office's
// reason codes beside the free reason; and a day's routes, or a selection of
// them, are dispatched together (`dispatchDayRows`).
//
// Since O23 of #290 a route's open stops move onto another route of its
// project, split off onto a new one of its day, or come over from a route
// merged into it: the other route is one `routesToJoin` offers.
//
// Since #678 a route and a stop offer only the commands their status takes,
// by the domain's two machines (`routeCommandsTaken`, `pickupCommandsTaken`),
// so nothing is offered that the API can only refuse; Dispatch waits on a
// planned driver (`dispatchHeldBack`) and asks before it sends, an empty
// route asked as such (`dispatchQuestion`).
import { activeAnd, doesNotChange, hasNotRun, orderIsOpen, pickupCorrection, pickupTransition, routeTransition } from "@waste/domain/execution/transitions"
import { MISSED_PICKUP_STATUSES, OFFICE_CANCEL_REASON_CODES, PICKUP_OUTCOMES, PICKUP_REASONS, PICKUP_STATUSES, RAN_ROUTE_STATUSES, ROUTE_STATUSES, type PickupStatus, type RouteStatus } from "@waste/domain/execution/vocabulary"
import { takesMovedStops } from "@waste/domain/execution/stop-moves"
import { count } from "@waste/domain/text"

import { moduleAt } from "@/lib/modules/keys"
import { NAME_AWAITED, statusLabel } from "@/lib/records/fields"
import { CONTAINERS_MODULE } from "@/lib/data/containers"
import { DEPOTS_MODULE } from "./allocations"
import type { BusinessRecord } from "./business-modules"
import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import { AGREEMENTS_MODULE } from "./agreements"
import { BULKY_BOOKINGS_MODULE } from "./bulky"
import { mintedRecord, ORGANISATION_MODULE } from "./containers"
import { MASTER_DATA_MODULE } from "./master-data"
import { OFFICE_STOP_SERVICE_OPTIONS } from "./pickup-services"
import { pickupReasonLabel } from "./route-labels"
import { NO_ONE } from "./properties"
import { SERVICE_PROVIDERS_MODULE } from "./provider-money"
import { NO_SERVED_PROPERTY, NO_SERVING_POINT, NO_STOCKING_WAREHOUSE, RECEIVING_STATIONS, ROUTE_DRIVERS, ROUTE_VEHICLES, SERVED_PROPERTIES, SERVING_POINTS, STOCKING_WAREHOUSES } from "./referable"

export const ROUTES_MODULE = moduleAt("route-studio.routes")

export const PICKUPS_MODULE = moduleAt("route-studio.pickups")

export type RouteCommandWithForm = "assign" | "reschedule" | "cancel" | "add-stop"
export type PickupCommandWithForm = "remove" | "correct"

const commandForm = (key: BusinessFormSchema["key"], recordKind: string, title: string, description: string, submitLabel: string, fields: readonly BusinessFormField[], warning?: string): BusinessFormSchema => ({
  key,
  mode: "action",
  recordKind,
  title,
  description,
  ...(warning === undefined ? {} : { warning }),
  submitLabel,
  sections: [{ id: "command", title, fields }],
  execution: { kind: "append-event", completionMessage: `${title} recorded.` },
})

/**
 * The box that takes the crew beside another route of the day (O7 of #290),
 * ending in the words the API's refusal tells the office to do — "…; confirm
 * the same day to plan WH-24 on both" (`sameDayUnconfirmed`) — so the refusal
 * points at it.
 */
export const SAME_DAY_LABEL = "Plan the crew beside another route of the day: confirm the same day"

const routeForm = (title: string, description: string, submitLabel: string, fields: readonly BusinessFormField[], warning?: string) => commandForm("route-studio.routes", "Route", title, description, submitLabel, fields, warning)

/** What an added stop collects at (#111): a container, or an address — a property or a shared collection point — with its fraction. */
export const STOP_AT_CONTAINER = "container"
export const STOP_AT_PROPERTY = "property"
export const STOP_AT_POINT = "shared-point"
/** A Bulky Booking's collection (O11 of #290): at the booking's place, of its fraction, on a route of its day. */
export const STOP_AT_BULKY_BOOKING = "bulky-booking"
const STOP_AT_OPTIONS = [
  { value: STOP_AT_CONTAINER, label: "A container" },
  { value: STOP_AT_PROPERTY, label: "A property" },
  { value: STOP_AT_POINT, label: "A shared collection point" },
  { value: STOP_AT_BULKY_BOOKING, label: "A bulky booking" },
]
const AT_A_CONTAINER = { fieldId: "stopAt", equals: STOP_AT_CONTAINER } as const
const AT_A_PROPERTY = { fieldId: "stopAt", equals: STOP_AT_PROPERTY } as const
const AT_A_POINT = { fieldId: "stopAt", equals: STOP_AT_POINT } as const
const AT_AN_ADDRESS = { fieldId: "stopAt", oneOf: [STOP_AT_PROPERTY, STOP_AT_POINT] } as const
const AT_A_BOOKING = { fieldId: "stopAt", equals: STOP_AT_BULKY_BOOKING } as const
/** A bulky booking's stop is its booking's collection: no service to pick. */
const NOT_A_BOOKING = { fieldId: "stopAt", notIn: [STOP_AT_BULKY_BOOKING] } as const
/** What a ledger work order books beside its container (O3b of #290): a delivery its subscription, a swap its replacement, a removal and a swap the warehouse. */
const A_DELIVERY = { fieldId: "service", equals: "deliver" } as const
const A_SWAP = { fieldId: "service", equals: "swap" } as const
const BACK_TO_STOCK = { fieldId: "service", oneOf: ["remove", "swap"] } as const
const pickupForm = (title: string, description: string, submitLabel: string, fields: readonly BusinessFormField[], warning?: string) => commandForm("route-studio.pickups", "Pickup", title, description, submitLabel, fields, warning)

/** The office's cancel reason codes as a select offers them (O5 of #290): "Vehicle breakdown" for `vehicle-breakdown`. */
export const CANCEL_REASON_OPTIONS: readonly BusinessFormOption[] = OFFICE_CANCEL_REASON_CODES.map((value) => ({ value, label: statusLabel(value) }))

/** Each route command's dialog, its fields the keys its `toBody` reads. */
export const ROUTE_COMMAND_FORMS: Readonly<Record<RouteCommandWithForm, BusinessFormSchema>> = {
  assign: routeForm("Assign", "The Planned Assignment: what is expected to run the route. Only what you change is sent; a cleared field is cleared.", "Assign", [
    { id: "vehicleId", label: "Vehicle", type: "select", relation: ROUTE_VEHICLES },
    { id: "driverId", label: "Driver", type: "select", relation: ROUTE_DRIVERS, description: "A route is dispatched to its planned driver." },
    { id: "trailerId", label: "Trailer", type: "select", relation: ROUTE_VEHICLES },
    { id: "serviceProviderId", label: "Service provider", type: "select", relation: SERVICE_PROVIDERS_MODULE, description: "The company that runs the route, where it is not your own." },
    { id: "depotId", label: "Depot", type: "select", relation: DEPOTS_MODULE },
    { id: "unloadingStationId", label: "Unloading station", type: "select", relation: RECEIVING_STATIONS },
    {
      id: "acceptSameDay",
      label: SAME_DAY_LABEL,
      type: "checkbox",
      defaultValue: false,
      description: "A driver, vehicle or trailer on another route of the day whose times are not both known — a planned start and a measured Plan — is taken only when you say so. Two routes whose times overlap are refused whatever you say.",
    },
  ]),
  reschedule: routeForm("Reschedule", "The day the route runs, or its planned start. Its service date, the day its scheme named, never moves.", "Reschedule", [
    { id: "operatingDate", label: "Operating date", type: "date", required: true },
    { id: "plannedStartTime", label: "Planned start", type: "time", description: "On the project's clock; blank clears it." },
    {
      id: "acceptNonWorkingDay",
      label: "Run it on a non-working day",
      type: "checkbox",
      defaultValue: false,
      description: "A holiday on the project's calendar, or a weekend day its scheme does not serve, is taken only when you say so; without it such a move is refused with the day named.",
    },
    {
      id: "acceptSameDay",
      label: SAME_DAY_LABEL,
      type: "checkbox",
      defaultValue: false,
      description: "A driver, vehicle or trailer on another route of the day whose times are not both known — a planned start and a measured Plan — is taken only when you say so. Two routes whose times overlap are refused whatever you say.",
    },
  ]),
  cancel: routeForm("Cancel route", "The route will not run. Its open stops are skipped, an active route's session ends, and the reason becomes its deviation.", "Cancel route", [
    { id: "reasonCode", label: "Why", type: "select", required: true, options: CANCEL_REASON_OPTIONS },
    { id: "reason", label: "Reason", type: "textarea", required: true, description: "What happened, in your words: it becomes the route's note." },
  ], "The route will not run: its open stops are skipped, and an active route's session ends. Cancelled on or after its day, each open stop opens a missed-collection ticket, unless the route is a duplicate or merged."),
  "add-stop": routeForm(
    "Add stop",
    "A stop the office adds after the route's last one, on a route that has not started. A container is collected where it is placed on the route's service date, and may be one the route stops at already — an extra emptying, or a repair or a wash beside its collection; an address is collected with the fraction you name, and a bulky booking at its place on the day it was booked for. A delivery, a removal or a swap moves the container in its ledger when the driver completes the stop. Generation never moves or skips it.",
    "Add stop",
    [
      { id: "service", label: "Service", type: "select", defaultValue: "empty", options: OFFICE_STOP_SERVICE_OPTIONS, visibleWhen: NOT_A_BOOKING, requiredWhen: NOT_A_BOOKING, description: "Every work order is of a container." },
      { id: "stopAt", label: "Collect", type: "select", required: true, defaultValue: STOP_AT_CONTAINER, options: STOP_AT_OPTIONS },
      { id: "bulkyBookingId", label: "Bulky booking", type: "select", relation: BULKY_BOOKINGS_MODULE, visibleWhen: AT_A_BOOKING, requiredWhen: AT_A_BOOKING, description: "A booked booking of the route's project for the day it runs: its place, fraction, items and note are the stop's." },
      { id: "containerId", label: "Container", type: "select", relation: CONTAINERS_MODULE, visibleWhen: AT_A_CONTAINER, requiredWhen: AT_A_CONTAINER, description: "Its place and fraction are its placement's on the route's service date; a delivery's, its subscription's." },
      { id: "subscriptionId", label: "Subscription", type: "select", relation: AGREEMENTS_MODULE, visibleWhen: A_DELIVERY, requiredWhen: A_DELIVERY, description: "The subscription the container serves under once delivered, at the place it is delivered at." },
      { id: "deliveryFractionId", label: "Waste fraction", type: "select", relation: MASTER_DATA_MODULE, visibleWhen: A_DELIVERY, description: "Blank takes the subscription's product's." },
      { id: "replacementContainerId", label: "Replacement", type: "select", relation: CONTAINERS_MODULE, visibleWhen: A_SWAP, requiredWhen: A_SWAP, description: "The container from stock the driver brings in its place." },
      { id: "warehouseId", label: "Back to warehouse", type: "select", relation: STOCKING_WAREHOUSES, emptyLabel: NO_STOCKING_WAREHOUSE, visibleWhen: BACK_TO_STOCK, requiredWhen: BACK_TO_STOCK, description: "Where the container taken goes back into stock." },
      { id: "propertyId", label: "Property", type: "select", relation: SERVED_PROPERTIES, emptyLabel: NO_SERVED_PROPERTY, visibleWhen: AT_A_PROPERTY, requiredWhen: AT_A_PROPERTY },
      { id: "sharedCollectionPointId", label: "Shared collection point", type: "select", relation: SERVING_POINTS, emptyLabel: NO_SERVING_POINT, visibleWhen: AT_A_POINT, requiredWhen: AT_A_POINT },
      { id: "wasteFractionId", label: "Waste fraction", type: "select", relation: MASTER_DATA_MODULE, visibleWhen: AT_AN_ADDRESS, requiredWhen: AT_AN_ADDRESS },
      { id: "note", label: "Note for the driver", type: "textarea" },
    ],
  ),
}

/** What New route makes (#111): an ad-hoc route, the office's own, on one of the caller's projects. Every field id is a key the routes adapter's `toCreateBody` reads. */
export const ROUTE_CREATE_FORM: BusinessFormSchema = {
  key: "route-studio.routes",
  mode: "create",
  recordKind: "Route",
  title: "New route",
  description: "An ad-hoc route the office makes, with no route scheme: it runs on the day you pick, is planned until it is dispatched, and its stops are the ones you add. No generation run changes it.",
  submitLabel: "Create route",
  contextFieldIds: ["projectId", "operatingDate"],
  sections: [
    {
      id: "route",
      title: "Route",
      fields: [
        { id: "projectId", label: "Project", type: "select", required: true, relation: ORGANISATION_MODULE },
        { id: "operatingDate", label: "Operating date", type: "date", required: true, description: "The day it runs, and its service date." },
        { id: "depotId", label: "Depot", type: "select", relation: DEPOTS_MODULE },
        { id: "unloadingStationId", label: "Unloading station", type: "select", relation: RECEIVING_STATIONS },
        { id: "vehicleId", label: "Vehicle", type: "select", relation: ROUTE_VEHICLES },
        { id: "driverId", label: "Driver", type: "select", relation: ROUTE_DRIVERS, description: "A route is dispatched to its planned driver." },
        { id: "note", label: "Note", type: "textarea" },
        {
          id: "acceptSameDay",
          label: SAME_DAY_LABEL,
          type: "checkbox",
          defaultValue: false,
          description: "A driver, vehicle or trailer on another route of the day whose times are not both known — a planned start and a measured Plan — is taken only when you say so. Two routes whose times overlap are refused whatever you say.",
        },
      ],
    },
  ],
  execution: { kind: "create-record", completionMessage: "The route was created." },
}

/**
 * A route New route has just made, before the API has answered: the generic
 * create path's id and the form's kind, which the routes adapter owns it by.
 * The id is the module's and the kind's, never the workspace's: a
 * `route-studio-…` id would read as a route's `route-<uuid>` handle.
 */
export function createRouteRecord(values: BusinessFormValues, { now }: { now: number }): BusinessRecord {
  const day = typeof values.operatingDate === "string" ? values.operatingDate : ""
  return mintedRecord({ id: `routes-route-${now}`, name: day === "" ? "New route" : `Route on ${day}`, status: "Planned", recordKind: "Route", values })
}

const MISSED = { fieldId: "outcome", oneOf: MISSED_PICKUP_STATUSES } as const

export const PICKUP_COMMAND_FORMS: Readonly<Record<PickupCommandWithForm, BusinessFormSchema>> = {
  remove: pickupForm("Remove stop", "The stop comes off a route that has not started: skipped, removed by the dispatcher, never deleted.", "Remove stop", [
    { id: "reason", label: "Reason", type: "textarea", required: true },
  ], "The stop comes off the route, skipped."),
  correct: pickupForm("Correct outcome", "The audited correction after the fact: the stop's outcome moves and a correction proof is appended.", "Correct outcome", [
    { id: "outcome", label: "Outcome", type: "select", required: true, options: PICKUP_OUTCOMES.map((value) => ({ value, label: statusLabel(value) })) },
    { id: "reason", label: "Reason", type: "select", options: PICKUP_REASONS.map((value) => ({ value, label: pickupReasonLabel(value) })), visibleWhen: MISSED, requiredWhen: MISSED },
    { id: "note", label: "Why it is corrected", type: "textarea", required: true },
    {
      id: "contaminantCodeId",
      label: "Contaminant code",
      type: "select",
      relation: MASTER_DATA_MODULE,
      description: "The wrong waste the stop is tagged with, with contamination or a collection made all the same. None untags it.",
    },
  ]),
}

/**
 * The codes a stop may be tagged with (M5 of #293), after None: the active
 * master data codes that apply to its fraction — a code for every fraction,
 * or one naming the stop's — and the stop's own code whatever has happened to
 * it since, since a stop keeps the code it was tagged with.
 */
export function contaminantCodeOptions(codes: readonly BusinessRecord[], stop: Pick<BusinessRecord, "submittedValues">): BusinessFormOption[] {
  const fraction = stop.submittedValues?.wasteFractionId
  const own = stop.submittedValues?.contaminantCodeId
  const offered = codes.filter((code) => {
    if (code.id === own) return true
    if (code.submittedValues?.status === "inactive") return false
    const fractions = String(code.submittedValues?.wasteFractionIds ?? "")
    return fractions === "" || fractions.split(",").includes(String(fraction))
  })
  return [{ value: NO_ONE, label: "None" }, ...offered.map((code) => ({ value: code.id, label: code.submittedValues?.status === "inactive" ? `${code.name} · Retired` : code.name }))]
}

/** What the route's dialogs open on: the fields of its assign and reschedule forms as the route holds them — its Planned Assignment by web id, the day it runs and its planned start. A cancel and an added stop open empty. */
export function routeCommandValues(record: BusinessRecord): BusinessFormValues {
  const fieldIds = new Set([ROUTE_COMMAND_FORMS.assign, ROUTE_COMMAND_FORMS.reschedule].flatMap((form) => form.sections.flatMap((section) => section.fields.map((field) => field.id))))
  return Object.fromEntries(Object.entries(record.submittedValues ?? {}).filter(([key, value]) => fieldIds.has(key) && typeof value === "string"))
}

/** Dispatch day's first question (O5 of #290): which project's day. The routes it runs follow, each ticked, in the dialog after it. */
export const DISPATCH_DAY_FORM: BusinessFormSchema = {
  key: "route-studio.routes",
  mode: "action",
  recordKind: "Route",
  title: "Dispatch day",
  description: "The project's planned routes running on the day, dispatched to their drivers together. Pick the day; untick a route to leave it planned.",
  submitLabel: "Show the routes",
  sections: [
    {
      id: "day",
      title: "Day",
      fields: [
        { id: "projectId", label: "Project", type: "select", required: true, relation: ORGANISATION_MODULE },
        { id: "operatingDate", label: "Operating date", type: "date", required: true },
      ],
    },
  ],
  execution: { kind: "append-event", completionMessage: "Routes dispatched." },
}

/** Balance day (O15 of #290): the project's day whose routes the API weighs, before it proposes any move. */
export const BALANCE_DAY_FORM: BusinessFormSchema = {
  ...DISPATCH_DAY_FORM,
  title: "Balance day",
  description: "The project's routes of the day that have not started, weighed against their vehicles' payload and their drivers' shifts. Pick the day; nothing moves until you apply what the balance proposes.",
  submitLabel: "Propose a balance",
  execution: { kind: "append-event", completionMessage: "Day balanced." },
}

/**
 * The routes Dispatch day offers (O5 of #290): the project's routes running
 * on the day that are still planned, by their number — a ready one is
 * dispatched already, and an active or ended one past dispatching. The
 * dialog lists them all, each ticked as `dispatchDayRow` says, so the office
 * dispatches the day or the selection it leaves ticked.
 */
export function dispatchDayRows(records: readonly BusinessRecord[], projectId: string | undefined, day: string): BusinessRecord[] {
  if (projectId === undefined || projectId === "" || day === "") return []
  return records
    .filter((record) => record.recordKind === "Route" && (record.projectIds ?? []).includes(projectId) && record.submittedValues?.operatingDate === day && record.submittedValues?.status === "planned")
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))
}

/**
 * The routes a route's stops may move onto, or a route merged into it may
 * come from (O23 of #290): the project's other routes that have not started,
 * planned or ready — the API refuses any other — by day, then by number.
 */
export function routesToJoin(records: readonly BusinessRecord[], route: BusinessRecord): BusinessRecord[] {
  const projectId = route.projectIds?.[0]
  if (projectId === undefined) return []
  const day = (record: BusinessRecord) => (typeof record.submittedValues?.operatingDate === "string" ? record.submittedValues.operatingDate : "")
  return records
    .filter((record) => record.recordKind === "Route" && record.id !== route.id && (record.projectIds ?? []).includes(projectId) && (record.submittedValues?.status === "planned" || record.submittedValues?.status === "ready"))
    .sort((a, b) => day(a).localeCompare(day(b)) || a.name.localeCompare(b.name, "en", { numeric: true }))
}

/**
 * The routes a route's stops may be moved onto: of `routesToJoin`, the ones
 * the domain's `takesMovedStops` takes on the project's `today` — a route
 * whose day is over runs no more, and the API refuses a move onto it.
 */
export function moveTargets(records: readonly BusinessRecord[], route: BusinessRecord, today: string): BusinessRecord[] {
  return routesToJoin(records, route).filter((record) => isRouteStatus(record.submittedValues?.status) && takesMovedStops({ status: record.submittedValues.status, operatingDate: String(record.submittedValues?.operatingDate ?? "") }, today))
}

const isRouteStatus = (value: unknown): value is RouteStatus => typeof value === "string" && (ROUTE_STATUSES as readonly string[]).includes(value)

const isPickupStatus = (value: unknown): value is PickupStatus => typeof value === "string" && (PICKUP_STATUSES as readonly string[]).includes(value)

/** What a route's status takes of its commands (#678). */
export type RouteCommandsTaken = {
  /** Dispatch: where the machine moves the route, a planned one. A ready route is dispatched already, which the API answers unchanged. */
  dispatch: boolean
  /** Cancel route: where the machine moves the route, one that has not ended. */
  cancel: boolean
  /** Assign, Reschedule, Add stop, the stops' moves, Reorder stops and Optimise: a route that has not started, the API's `requireNotStarted`. */
  notStarted: boolean
}

/**
 * Which of a route's commands its status takes (#678), by the domain's route
 * machine (`routeTransition`, `orderIsOpen`) as the API judges each, so a
 * route offers nothing the API can only refuse: no Dispatch on a ready route,
 * and nothing at all on a completed or cancelled one. A status not read takes
 * none.
 */
export function routeCommandsTaken(status: unknown): RouteCommandsTaken {
  if (!isRouteStatus(status)) return { dispatch: false, cancel: false, notStarted: false }
  // The machine's sentences name the route; only whether it moves is asked here.
  return { dispatch: routeTransition(status, "dispatch", "").kind === "move", cancel: routeTransition(status, "cancel", "").kind === "move", notStarted: orderIsOpen(status) }
}

/** Whether a route names a planned driver, which its dispatch demands: the driver door reaches a route through its assignment. */
export const hasPlannedDriver = (record: Pick<BusinessRecord, "submittedValues">): boolean => typeof record.submittedValues?.driverId === "string" && record.submittedValues.driverId !== ""

/** Why Dispatch waits on a planned route, or undefined where it may go: a route is dispatched to its planned driver, and the API refuses one with none. */
export function dispatchHeldBack(record: Pick<BusinessRecord, "name" | "submittedValues">): string | undefined {
  return hasPlannedDriver(record) ? undefined : `${record.name} has no planned driver: assign one, then dispatch it`
}

/** The open stops a route's read counted (`openStops`, its progress's planned stops), or undefined for a route not read from the API. */
export function openStopsOf(record: Pick<BusinessRecord, "submittedValues">): number | undefined {
  const value = record.submittedValues?.openStops
  return typeof value === "string" && /^\d+$/.test(value) ? Number(value) : undefined
}

/**
 * What Dispatch asks before it sends (#678): one click released a route to
 * its driver. The route goes to the driver's device with its open stops, and
 * one with none is asked about as such, since the API takes it all the same.
 */
export function dispatchQuestion(record: Pick<BusinessRecord, "name" | "facts">, openStops: number): { title: string; description: string; confirm: string } {
  const driver = record.facts.Driver ?? "its planned driver"
  if (openStops === 0) return { title: `Dispatch ${record.name}`, description: `${record.name} has no open stop: ${driver} is sent a route with nothing to collect. Dispatch it all the same?`, confirm: "Dispatch with no stops" }
  return { title: `Dispatch ${record.name}`, description: `${record.name} goes to ${driver}'s device with its ${count(openStops, "open stop")}, and from here no generation run changes it.`, confirm: "Dispatch" }
}

/**
 * How Dispatch day lists a planned route of its day (#678): ticked where its
 * dispatch can go; with no planned driver unticked, and not to be ticked,
 * since the API refuses it; with no open stop unticked, to be ticked only
 * knowingly, since the API sends an empty route all the same.
 */
export function dispatchDayRow(record: Pick<BusinessRecord, "name" | "facts" | "submittedValues">): { line: string; ticked: boolean; tickable: boolean } {
  const crewed = hasPlannedDriver(record)
  const empty = openStopsOf(record) === 0
  const line = [record.name, crewed ? record.facts.Driver : "No planned driver", record.facts.Vehicle, empty ? "No open stop" : undefined].filter(Boolean).join(" · ")
  return { line, ticked: crewed && !empty, tickable: crewed }
}

/**
 * Whether Dispatch day would list a route by a name still being read (#720):
 * a planned driver or vehicle the fleet has not answered for yet, "…". The
 * dialog opens once every route is named, or "—" where the role reads no fleet.
 */
export function dispatchDayAwaitsNames(records: readonly Pick<BusinessRecord, "facts">[]): boolean {
  return records.some((record) => record.facts.Driver === NAME_AWAITED || record.facts.Vehicle === NAME_AWAITED)
}

/** The consequence the API names for a stop of a route that runs: the driver's to skip, not the office's to remove. */
const A_STOP_IS_THE_DRIVERS = "a stop is skipped by the driver"

/** What a stop's status and its route's take of the stop's commands (#678); `heldBack` says why where it takes neither. */
export type PickupCommandsTaken = { remove: boolean; correct: boolean; heldBack?: string }

/**
 * Which of a stop's commands its status and its route's take (#678), by the
 * domain's pickup machine as the API judges each: Remove stop on a planned
 * stop (`pickupTransition` skips it) of a route that has not started, Correct
 * outcome on a decided stop (`pickupCorrection` moves it) of a route that ran
 * (`RAN_ROUTE_STATUSES`). Where it takes neither, `heldBack` is the machine's
 * sentence. A route not read leaves the stop judged by its own status.
 */
export function pickupCommandsTaken(stop: { status: unknown; position: number }, route: { status: unknown; label: string } | undefined): PickupCommandsTaken {
  if (!isPickupStatus(stop.status)) return { remove: false, correct: false }
  const routeStatus = route !== undefined && isRouteStatus(route.status) ? route.status : undefined
  const open = pickupTransition(stop.status, "skip", stop.position).kind === "move"
  // Any outcome moves a decided stop and none a planned one: the outcome asked for is the dialog's, not the offer's.
  const decided = pickupCorrection(stop.status, "completed", stop.position).kind === "move"
  const remove = open && (routeStatus === undefined || orderIsOpen(routeStatus))
  const correct = decided && (routeStatus === undefined || (RAN_ROUTE_STATUSES as readonly RouteStatus[]).includes(routeStatus))
  if (remove || correct || route === undefined || routeStatus === undefined) return { remove, correct }
  const heldBack =
    routeStatus === "cancelled" || routeStatus === "completed" ? doesNotChange(route.label, routeStatus) : open ? activeAnd(route.label, A_STOP_IS_THE_DRIVERS) : hasNotRun(route.label)
  return { remove, correct, heldBack }
}
