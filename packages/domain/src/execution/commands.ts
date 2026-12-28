// The pure half of the driver command applier (Issue #104, ADR-0004): a
// command, the driver sending it and what the applier read of the rows in,
// a decision out — the effects to run, or the rejection to record. Every rule
// of #104 §3 is judged here, in this order: the route is one of the driver's,
// the clock, the route's status, the session, the pickup, the body. The API
// (`POST /driver/commands`) reads the rows the command names, asks here, runs
// the effects as statements and writes the receipt; the driver app runs the
// same function over its local rows, so the device refuses what the server
// would refuse and the two agree by construction — which is why this module
// knows no row, no request and no clock of its own. The clock bounds are
// arguments: the request's instant, how far ahead of it a device's clock may
// run (five minutes), and how far behind (forty-eight hours: a device that
// was offline for two days is a device whose day is over, and its queue is
// answered as rejections Resolution reads rather than as facts, #104 §7.8).
//
// A rejection is a status and a sentence, with the fields a 400 names: what
// the API stores in the receipt as the contracts' `Problem` and answers in
// the batch's outcomes. A 404 is a route or a pickup that is not there for
// this driver, in the route's own words, so the device learns nothing about
// rows it was not given; a 400 is a body the driver can change — an instant
// out of bounds, a vehicle that is not a powered vehicle of the project, an
// object key naming another route; a 409 is a state the body cannot mend — a
// route not dispatched, a driver already on a route, a pickup already
// decided, a vehicle that is not active (in the workshop or unavailable is
// planned with for next month, not driven today; the status is named, since
// each is corrected differently). The sentences are the transitions', the
// licence rule's (resources/licence.ts) and this module's own, spelled once.
//
// An effect is one thing the applier writes, named for what happened and
// carrying what the row needs beyond what the applier already has (the
// route, the session, the driver, the device, the request's clock): a proof
// appended with the command's id, a pickup's outcome, an unload, a session
// opened, paused, resumed or ended, and the outbox event each of those is
// worth. `start-route` opens the session and moves the route in one effect,
// since the two are one fact, and appends a `route-started` proof with what
// the device said — where it stood — so nothing of the body is discarded;
// `end-route` appends a `route-ended` proof (the note, the place) and closes
// the open pickups, the route and the session in one, and the applier emits
// one `pickup-skipped` per pickup it closes from its own `returning`, since
// only it knows how many there were. A `pause` on a paused session and a
// `resume` on a running one decide to apply nothing: idempotent, like
// `confirm` (#101), and the receipt is still written; so does an `end-route`
// on a route the office cancelled meanwhile, whose session
// `routeCancellation` already ended — applied as nothing with a note for the
// log, never refused, so the driver is not locked out of the next route and
// a `start-route` on it goes through. The applier moves
// `session.last_seen_at` on every applied command whatever the effects say;
// that is its rule, not an effect.
//
// The body types below are the shapes the contracts' command schemas
// (@waste/contracts/driver-commands) parse to, spelled here without zod
// because this package depends on nothing; a body that failed its schema
// never reaches `decide`, since the route records that rejection itself with
// the schema's issues.
import { combinationOf, licenceRefusal, licenceSentence, type Licence } from "../resources/licence"
import { doesNotServe, servesProject, UNLOAD_STATION_RULE } from "../resources/places"
import { ACTIVE_VEHICLE_STATUSES, RECEIVING_STATION_STATUSES, type LicenceClass, type UnloadingStationStatus, type VehicleKind, type VehicleStatus } from "../resources/vocabulary"
import { takesReference } from "../status-gates"
import type { PositionFix } from "./positions"
import { alreadyDecided, notActive, PICKUP_OUTCOME_OF, routeTransition, type PickupCommand, type PickupOutcome } from "./transitions"
import { subjectOf, type OutboxKind, type OutboxSubject } from "../outbox/vocabulary"
import { objectKeyNames } from "../storage-objects"
import type { DriverCommandKind, DriverPickupReason, FillLevel, IdentificationMethod, PickupReason, PickupStatus, ProofKind, RouteStatus, UnloadRefusalReason } from "./vocabulary"

/** A point as the device recorded it: `[longitude, latitude]`. */
export type FlatPoint = { type: "Point"; coordinates: [number, number] }

export type Located = { location?: FlatPoint; accuracyM?: number }

/** A code the driver read off the bin to confirm the stop's container (O19 of #290), and how it was read. */
export type Identification = { code: string; method: IdentificationMethod }

/** The bodies of the seventeen commands, as their contracts parse them. */
export type CommandBodies = {
  "start-route": Located & { vehicleId: string; trailerId?: string; appVersion?: string }
  /** An arrival, which may confirm the stop's container by the code read off it (O19 of #290). */
  arrive: Located & { pickupId: string; identification?: Identification }
  "complete-pickup": Located & { pickupId: string; note?: string }
  "skip-pickup": Located & { pickupId: string; reason: DriverPickupReason; note?: string }
  "fail-pickup": Located & { pickupId: string; reason: DriverPickupReason; note?: string }
  "report-problem": Located & { pickupId?: string; reason: DriverPickupReason; note: string }
  "add-photo": Located & { pickupId?: string; objectKey: string }
  "add-weight": { pickupId: string; weightKg: number }
  "add-signature": Located & { pickupId: string; objectKey: string }
  "add-note": { pickupId?: string; note: string }
  "record-unload": Located & { unloadingStationId: string; wasteFractionId: string; netKg: number; grossKg?: number; tareKg?: number; weighbridgeTicket?: string; objectKey?: string; note?: string; refusal?: { reason: UnloadRefusalReason; note?: string } }
  pause: Record<string, never>
  resume: Record<string, never>
  "end-route": Located & { note?: string }
  /** Where the vehicle was while the session ran (O8 of #290): the fixes the device kept, oldest first. */
  "record-positions": { points: PositionFix[] }
  /** How full the stop's container was (M23 of #293): the driver's estimate, the latest standing. */
  "record-fill": { pickupId: string; fill: FillLevel }
  /** The litres a tank was emptied of at the stop (M11 of #293). */
  "record-volume": { pickupId: string; volumeLitres: number }
}

export type Command<Kind extends DriverCommandKind = DriverCommandKind> = {
  [K in Kind]: {
    /** Minted by the device: the idempotency key, and the id of the row the command makes. */
    id: string
    kind: K
    routeId: string
    /** The device's clock, RFC 3339. */
    occurredAt: string
    deviceId: string
    body: CommandBodies[K]
  }
}[Kind]

/** The driver sending the batch: the profile the principal's login resolved to, with the licence the start rule reads. */
/**
 * The driver a command is from: their licence, and the Service Provider that
 * employs them (`employer`), whose fleet a `start-route` is held to
 * (`takesOutVehicle`); null or absent for the company's own driver.
 */
export type CommandDriver = Licence & { id: string; name: string; employer?: { id: string; name: string } | null }

/** The route as the applier read it under the driver's assignment. */
export type RouteState = {
  id: string
  /** `RC-1042`, for the sentences. */
  label: string
  status: RouteStatus
  plannedDriverId: string | null
  actualDriverId: string | null
  /** The day the route runs, `YYYY-MM-DD`: the day the licence is judged on. */
  operatingDate: string
}

/** The open session on the route, as read. */
export type SessionState = { id: string; driverId: string; startedAt: string; endedAt: string | null; pausedAt: string | null }

/** The pickup the body names, as read on the route. */
export type PickupState = { id: string; position: number; status: PickupStatus; arrivedAt: string | null; containerId: string | null }

/** A vehicle or a trailer the body names, as read in the route's project. */
export type VehicleState = { id: string; label: string; kind: VehicleKind; status: VehicleStatus; requiredLicenceClass: LicenceClass; serviceProviderId: string | null }

/**
 * Whether a driver may take this vehicle or trailer out (#801): the
 * company's own driver any of the project's, a Service Provider's driver one
 * of that provider's own fleet or one the office planned on the route in
 * front of them (`plannedIds`), which is the office's to decide. The one rule
 * the Driver App's pick list (`GET /driver/me`) and `start-route` both read,
 * so the list never offers what the command refuses.
 */
export function takesOutVehicle(employerId: string | null | undefined, vehicle: { id: string; serviceProviderId: string | null }, plannedIds: readonly string[]): boolean {
  if (employerId == null) return true
  return vehicle.serviceProviderId === employerId || plannedIds.includes(vehicle.id)
}
/** The station a `record-unload` names, as its status gate reads it, with the projects it names (none: it serves every project, #759) and the route's project it is judged against. */
export type StationState = { name: string; status: UnloadingStationStatus; projectIds: readonly string[]; routeProject: { id: string; name: string } }

/**
 * What the applier read for this command, each lookup bounded the way the
 * door bounds it: the route by the driver's assignment (`planned_driver_id`
 * or `actual_driver_id`), the session and the pickup by the route, the
 * vehicle and the trailer by the route's project, the station and the
 * fraction by the company. `undefined` is a row that is not there within
 * those bounds, which the rules answer in the route's own words.
 */
export type Lookups = {
  companyId: string
  route: RouteState | undefined
  /** The open session on the route, whoever's. */
  session: SessionState | undefined
  /** The label of the route the driver has an open session on, any route; undefined when none. */
  driverOpenOn: string | undefined
  /** The pickup the body names, on this route. */
  pickup: PickupState | undefined
  /** The vehicle a `start-route` names, of the route's project. */
  vehicle: VehicleState | undefined
  /** The trailer a `start-route` names, of the route's project. */
  trailer: VehicleState | undefined
  /** For a `start-route`, the vehicle and trailer the office planned on the route, which a Service Provider's driver may take out whoever owns them (`takesOutVehicle`). */
  plannedVehicleIds?: readonly string[]
  /**
   * For a `start-route`, the fleet rules' sentence (`firstMisfit`,
   * resources/fleet-fit) where the vehicle it names cannot serve a stop of the
   * route still planned — a fraction no compartment carries, a container its
   * type does not lift, a stop heavier than one trip — as the office's
   * `assign` refuses the same pair. Absent where it fits, and for every other
   * command.
   */
  vehicleMisfit?: string
  /** The station a `record-unload` names, of the company; undefined where it names none of the company's. */
  station: StationState | undefined
  /** Whether the fraction a `record-unload` names is the company's. */
  fractionKnown: boolean
  /** For an `arrive` that confirms its container (O19 of #290): the container the pickup names (null for an address-only stop), and the company's containers the code names. Absent for every other command. */
  identification?: { containerId: string | null; identifiedContainerIds: readonly string[] }
}

export type Clock = {
  /** The request's instant, RFC 3339. */
  now: string
  /** How far ahead of the request `occurredAt` may run: a device's clock being a device's. */
  skewAheadMs: number
  /** How far behind: a queue older than this is answered as rejections, not facts. */
  backdateMs: number
}

/** One field a 400 names, in the command: `occurredAt`, `body.vehicleId`. */
export type FieldError = { path: string; message: string }

/** Why a command was refused: the status the problem carries, its sentence, and the fields where a 400 says which. */
export type Rejection = { status: 400 | 404 | 409; detail: string; errors?: FieldError[] }

/** A proof to append, with the command's id: what the applier adds is the route, the session, the source, who recorded it and the device. */
export type ProofDraft = {
  id: string
  kind: ProofKind
  pickupId: string | null
  occurredAt: string
  reason: PickupReason | null
  note: string | null
  weightKg: number | null
  volumeLitres: number | null
  objectKey: string | null
  location: FlatPoint | null
  locationAccuracyM: number | null
}

/** An unload to append, with the command's id. */
export type UnloadDraft = {
  id: string
  unloadingStationId: string
  wasteFractionId: string
  occurredAt: string
  netKg: number
  grossKg: number | null
  tareKg: number | null
  weighbridgeTicket: string | null
  objectKey: string | null
  note: string | null
  location: FlatPoint | null
  /** Why the station refused the load (O9 of #290), null for one it took; the applier tells the office of a taken load of a fraction the station does not take. */
  refusalReason: UnloadRefusalReason | null
  refusalNote: string | null
}

export type Effect =
  /** The route `ready → active` at the instant, its actual assignment copied from the session opened with the command's id. */
  | { kind: "start-route"; sessionId: string; vehicleId: string; trailerId: string | null; appVersion: string | null; at: string }
  | { kind: "append-proof"; proof: ProofDraft }
  /** The pickup's first arrival: `arrived_at` set. A second arrival appends its proof and moves nothing, so it decides no such effect. */
  | { kind: "arrive"; pickupId: string; at: string }
  /** The pickup leaves `planned`: the status, the reason where the outcome takes one, `outcome_at`. */
  | { kind: "pickup-outcome"; pickupId: string; status: PickupOutcome; reason: PickupReason | null; at: string }
  | { kind: "append-unload"; unload: UnloadDraft }
  | { kind: "pause"; at: string }
  | { kind: "resume" }
  /** Every planned pickup `→ skipped · route-ended` at the instant, the route `active → completed`, the session ended; the applier emits one `pickup-skipped` per pickup it closed. */
  | { kind: "end-route"; at: string }
  /** The session's positions appended, one row per fix (O8 of #290); no event, since nothing consumes a position and a running day would flood the outbox. */
  | { kind: "append-positions"; points: PositionFix[] }
  /** The stop's fill estimate set (M23 of #293): a later estimate of the same stop replaces it, and no event, as no consumer reads one yet. */
  | { kind: "estimate-fill"; pickupId: string; fill: FillLevel }
  /** An outbox event to write after the rows it describes, its payload the resource the route would answer. */
  | { kind: "event"; event: OutboxSubject<DriverEventKind> }

export type DriverEventKind = "route-started" | "route-completed" | "route-problem-reported" | "pickup-completed" | "pickup-skipped" | "pickup-failed" | "pickup-problem-reported" | "unload-recorded"

/** The effects to run — with a note for the log where applying nothing is the right answer — or the rejection to record. */
export type Decision = { apply: Effect[]; note?: string } | { reject: Rejection }

/** A route the driver is not assigned to, or that is not there: one sentence, so the device learns nothing about rows it was not given. */
export const noRouteAssigned = (routeId: string): string => `No route ${routeId} assigned to this driver`
export const noPickupOnRoute = (pickupId: string, label: string): string => `No pickup ${pickupId} on route ${label}`
/** `occurredAt` further ahead of the request's clock than a device's clock accounts for. */
export const RECORDED_AFTER_IT_HAPPENED = "Recorded after it happened"
/**
 * How far ahead of the request's clock a recorded instant may run: a driver's
 * device keeps its own time, and a scan stamped a minute or two ahead of the
 * server is a scan, not a prophecy. Beyond it the instant is refused as
 * recorded before it happened.
 */
export const OCCURRED_AT_SKEW_MS = 5 * 60_000
export const aheadOfClock = (instant: Date, at: Date): boolean => instant.getTime() > at.getTime() + OCCURRED_AT_SKEW_MS
/** `occurredAt` further behind the request's clock than the backdate bound: the day is over. */
export const recordedTooLate = (backdateMs: number): string => `Recorded more than ${Math.round(backdateMs / 3_600_000)} hours after it happened`
/** A command after `start-route` whose instant precedes the session it belongs to. */
export const BEFORE_THE_SESSION_STARTED = "Before the session started"
/** A driver starting a second route. */
export const alreadyOnRoute = (driver: string, label: string): string => `${driver} is already on route ${label}; end it first`
export const NOT_A_POWERED_VEHICLE = "Not a powered vehicle of this project"
export const NOT_A_TRAILER = "Not a trailer of this project"
/** A Service Provider's driver starting a route with a vehicle or trailer of another fleet: neither the provider's own nor the one the office planned on the route. */
export const notTheProvidersFleet = (label: string, provider: string): string => `${label} is not ${provider}'s; a driver of ${provider} takes out its own fleet or what the office planned on the route`
/** A `start-route` naming a vehicle or trailer that is not `active`: the fleet's status gate in the route's words, the status named since each is corrected differently. */
export const notInService = (label: string, status: VehicleStatus, as: "vehicle" | "trailer"): string => `${label} is ${status}; a route needs a ${as} in service`
/** A device ending a route the office cancelled meanwhile: applied as nothing, so the driver is not locked out, and the log says why. */
export const ROUTE_CANCELLED_NOTHING_TO_END = "The route was cancelled; nothing to end"
export const NOT_A_STATION = "Not an unloading station of this company"
/** A `record-unload` naming a station that receives no load (#759): a draft is not open yet, a closed one no longer takes loads. */
export const stationNotReceiving = (name: string, status: UnloadingStationStatus): string => `${name} is ${status}; an unload is recorded at a station that is active or seasonal`
export const NOT_A_FRACTION = "Not a waste fraction of this company"
/** An `objectKey` outside the command's own prefix. */
export const OBJECT_KEY_NAMES_ANOTHER = "The object key names another route or another command"
/** An arrival confirming a container at a stop that names none: an address-only stop has nothing to scan. */
export const noContainerToConfirm = (position: number): string => `Pickup ${position} names no container to confirm`
/** A fill estimate of a stop with no container: an address-only stop, whose sacks have no container to estimate. */
export const noContainerToEstimate = (position: number): string => `Pickup ${position} names no container whose fill to estimate`
/** An arrival whose code names no container of the stop: another bin, or a misread. */
export const notTheStopsContainer = (code: string, position: number): string => `${code} is not the container of pickup ${position}`

/** What the licence sentence's last clause says the judged day was. */
export const THE_OPERATING_DATE = "the operating date"

/** Whether the route is the driver's — planned for them, or started by them: the assignment, the driver door's one fence (the API spells the same in SQL for its reads, and asks this before it reads anything else of a route for a command). */
export const assignedTo = (route: Pick<RouteState, "plannedDriverId" | "actualDriverId">, driverId: string): boolean => route.plannedDriverId === driverId || route.actualDriverId === driverId

const reject = (status: Rejection["status"], detail: string, errors?: FieldError[]): Decision => ({ reject: errors ? { status, detail, errors } : { status, detail } })
const invalid = (path: string, message: string): Decision => reject(400, message, [{ path, message }])

const OUTCOME_COMMANDS: Readonly<Partial<Record<DriverCommandKind, PickupCommand>>> = { "complete-pickup": "complete", "skip-pickup": "skip", "fail-pickup": "fail" }

/** The commands whose result is the proof `decide` appends under the command's id: an arrival, a stop's outcome, a problem and each kind of evidence. `start-route` and `end-route` append one too, but answer the session and the route. */
export const PROOF_COMMAND_KINDS = ["arrive", "complete-pickup", "skip-pickup", "fail-pickup", "report-problem", "add-photo", "add-weight", "add-signature", "add-note", "record-volume"] as const satisfies readonly DriverCommandKind[]
const OUTCOME_PROOFS: Readonly<Record<PickupCommand, ProofKind>> = { complete: "completion", skip: "skip", fail: "failure" }
const OUTCOME_EVENTS = { completed: "pickup-completed", skipped: "pickup-skipped", failed: "pickup-failed" } as const satisfies Record<PickupOutcome, OutboxKind>

function proof(command: Command, kind: ProofKind, fields: Partial<Omit<ProofDraft, "id" | "kind" | "occurredAt">> & Located): ProofDraft {
  return {
    id: command.id,
    kind,
    occurredAt: command.occurredAt,
    pickupId: fields.pickupId ?? null,
    reason: fields.reason ?? null,
    note: fields.note ?? null,
    weightKg: fields.weightKg ?? null,
    volumeLitres: fields.volumeLitres ?? null,
    objectKey: fields.objectKey ?? null,
    location: fields.location ?? null,
    locationAccuracyM: fields.accuracyM ?? null,
  }
}

const event = (kind: DriverEventKind, aggregateId: string): Effect => ({ kind: "event", event: subjectOf(kind, aggregateId) })

/**
 * The decision: the effects to run, or the rejection to record. Judged in
 * §3's order — the route is the driver's, the clock, the route's status, the
 * session, the pickup, the body — each rule answering its own sentence.
 */
export function decide(command: Command, driver: CommandDriver, state: Lookups, clock: Clock): Decision {
  const { route } = state
  if (route === undefined || !assignedTo(route, driver.id)) return reject(404, noRouteAssigned(command.routeId))
  const occurred = Date.parse(command.occurredAt)
  const now = Date.parse(clock.now)
  if (occurred > now + clock.skewAheadMs) return invalid("occurredAt", RECORDED_AFTER_IT_HAPPENED)
  if (occurred < now - clock.backdateMs) return invalid("occurredAt", recordedTooLate(clock.backdateMs))

  if (command.kind === "start-route") return decideStart(command, driver, route, state)

  // The office cancelled the route while the device was out: its session is already ended (routeCancellation), and the day's end has nothing to end. Applied, not refused, so the driver is not locked out of the next route.
  if (command.kind === "end-route" && route.status === "cancelled") return { apply: [], note: ROUTE_CANCELLED_NOTHING_TO_END }

  if (route.status !== "active") return reject(409, notActive(route.label))
  const { session } = state
  if (session === undefined || session.endedAt !== null || session.driverId !== driver.id) return reject(409, notActive(route.label))
  if (occurred < Date.parse(session.startedAt)) return invalid("occurredAt", BEFORE_THE_SESSION_STARTED)

  const named = "pickupId" in command.body ? command.body.pickupId : undefined
  const pickup = named === undefined ? undefined : state.pickup
  if (named !== undefined && (pickup === undefined || pickup.id !== named)) return reject(404, noPickupOnRoute(named, route.label))

  const outcomeCommand = OUTCOME_COMMANDS[command.kind]
  if (outcomeCommand !== undefined && pickup !== undefined) {
    if (pickup.status !== "planned") return reject(409, alreadyDecided(pickup.position, pickup.status))
    const body = command.body as CommandBodies["complete-pickup"] & { reason?: DriverPickupReason }
    const status = PICKUP_OUTCOME_OF[outcomeCommand]
    const reason = body.reason ?? null
    return {
      apply: [
        { kind: "append-proof", proof: proof(command, OUTCOME_PROOFS[outcomeCommand], { pickupId: pickup.id, reason, note: body.note, location: body.location, accuracyM: body.accuracyM }) },
        { kind: "pickup-outcome", pickupId: pickup.id, status, reason, at: command.occurredAt },
        event(OUTCOME_EVENTS[status], pickup.id),
      ],
    }
  }

  switch (command.kind) {
    case "arrive": {
      // The body names a pickup, so the check above found it; the guard keeps the type honest.
      if (pickup === undefined) return reject(404, noPickupOnRoute(command.body.pickupId, route.label))
      // A confirmation is judged against the stop's own container: an arrival with the wrong bin's code is refused at the code, so the receipt of an applied one is the confirmation.
      const { identification } = command.body
      if (identification !== undefined) {
        const read = state.identification
        if (read === undefined || read.containerId === null) return invalid("body.identification", noContainerToConfirm(pickup.position))
        if (!read.identifiedContainerIds.includes(read.containerId)) return invalid("body.identification.code", notTheStopsContainer(identification.code.trim(), pickup.position))
      }
      const effects: Effect[] = [{ kind: "append-proof", proof: proof(command, "arrival", { pickupId: pickup.id, location: command.body.location, accuracyM: command.body.accuracyM }) }]
      if (pickup.arrivedAt === null) effects.push({ kind: "arrive", pickupId: pickup.id, at: command.occurredAt })
      return { apply: effects }
    }
    case "report-problem":
      return {
        apply: [
          { kind: "append-proof", proof: proof(command, "problem", { pickupId: pickup?.id, reason: command.body.reason, note: command.body.note, location: command.body.location, accuracyM: command.body.accuracyM }) },
          pickup === undefined ? event("route-problem-reported", route.id) : event("pickup-problem-reported", pickup.id),
        ],
      }
    case "add-photo":
    case "add-signature": {
      if (!objectKeyNames(command.body.objectKey, { companyId: state.companyId, routeId: route.id, commandId: command.id })) return invalid("body.objectKey", OBJECT_KEY_NAMES_ANOTHER)
      const kind: ProofKind = command.kind === "add-photo" ? "photo" : "signature"
      return { apply: [{ kind: "append-proof", proof: proof(command, kind, { pickupId: pickup?.id, objectKey: command.body.objectKey, location: command.body.location, accuracyM: command.body.accuracyM }) }] }
    }
    case "add-weight":
      return { apply: [{ kind: "append-proof", proof: proof(command, "weight", { pickupId: pickup?.id, weightKg: command.body.weightKg }) }] }
    case "record-fill":
      if (pickup === undefined) return reject(404, noPickupOnRoute(command.body.pickupId, route.label))
      if (pickup.containerId === null) return invalid("body.pickupId", noContainerToEstimate(pickup.position))
      return { apply: [{ kind: "estimate-fill", pickupId: pickup.id, fill: command.body.fill }] }
    case "record-volume":
      return { apply: [{ kind: "append-proof", proof: proof(command, "volume", { pickupId: pickup?.id, volumeLitres: command.body.volumeLitres }) }] }
    case "add-note":
      return { apply: [{ kind: "append-proof", proof: proof(command, "note", { pickupId: pickup?.id, note: command.body.note }) }] }
    case "record-unload": {
      const { body } = command
      if (state.station === undefined) return invalid("body.unloadingStationId", NOT_A_STATION)
      if (!state.fractionKnown) return invalid("body.wasteFractionId", NOT_A_FRACTION)
      if (body.objectKey !== undefined && !objectKeyNames(body.objectKey, { companyId: state.companyId, routeId: route.id, commandId: command.id })) return invalid("body.objectKey", OBJECT_KEY_NAMES_ANOTHER)
      // The station's status after every 400 (#759): a status gates a new reference, and an unload is one.
      if (!takesReference(state.station.status, RECEIVING_STATION_STATUSES)) return reject(409, stationNotReceiving(state.station.name, state.station.status))
      // And it serves the route's project (#759): a station that names projects is no other project's.
      if (!servesProject(state.station.projectIds, state.station.routeProject.id)) return reject(409, doesNotServe(state.station.name, state.station.routeProject.name, UNLOAD_STATION_RULE))
      const unload: UnloadDraft = {
        id: command.id,
        unloadingStationId: body.unloadingStationId,
        wasteFractionId: body.wasteFractionId,
        occurredAt: command.occurredAt,
        netKg: body.netKg,
        grossKg: body.grossKg ?? null,
        tareKg: body.tareKg ?? null,
        weighbridgeTicket: body.weighbridgeTicket ?? null,
        objectKey: body.objectKey ?? null,
        note: body.note ?? null,
        location: body.location ?? null,
        refusalReason: body.refusal?.reason ?? null,
        refusalNote: body.refusal?.note ?? null,
      }
      return { apply: [{ kind: "append-unload", unload }, event("unload-recorded", command.id)] }
    }
    case "pause":
      return { apply: session.pausedAt === null ? [{ kind: "pause", at: command.occurredAt }] : [] }
    case "resume":
      return { apply: session.pausedAt === null ? [] : [{ kind: "resume" }] }
    case "record-positions":
      return decidePositions(command, session, clock)
    case "end-route":
      return {
        apply: [
          { kind: "append-proof", proof: proof(command, "route-ended", { note: command.body.note, location: command.body.location, accuracyM: command.body.accuracyM }) },
          { kind: "end-route", at: command.occurredAt },
          event("route-completed", route.id),
        ],
      }
    default:
      return reject(409, notActive(route.label))
  }
}

/**
 * `record-positions` (O8 of #290): every fix is judged by the rules the
 * envelope's instant is — at most the skew ahead of the request, at most the
 * backdate behind it, and not before the session started — since each is a
 * fact of its own instant, and the first that fails is the command's 400 at
 * its field. A paused session still takes them: fixes kept before the pause
 * reach the server after it.
 */
function decidePositions(command: Command<"record-positions">, session: SessionState, clock: Clock): Decision {
  const now = Date.parse(clock.now)
  const started = Date.parse(session.startedAt)
  for (const [index, point] of command.body.points.entries()) {
    const at = Date.parse(point.at)
    const path = `body.points.${index}.at`
    if (at > now + clock.skewAheadMs) return invalid(path, RECORDED_AFTER_IT_HAPPENED)
    if (at < now - clock.backdateMs) return invalid(path, recordedTooLate(clock.backdateMs))
    if (at < started) return invalid(path, BEFORE_THE_SESSION_STARTED)
  }
  return { apply: [{ kind: "append-positions", points: command.body.points }] }
}

/** `start-route`: the route is ready, the driver is on no other route, the vehicle and the trailer are the project's — for a Service Provider's driver, its own fleet's or the route's planned ones — and active, the driver holds the class the vehicle — with the trailer, the combination — requires on the operating date, and the vehicle serves the route's planned stops. */
function decideStart(command: Command<"start-route">, driver: CommandDriver, route: RouteState, state: Lookups): Decision {
  const transition = routeTransition(route.status, "start", route.label)
  if (transition.kind !== "move") return reject(409, transition.kind === "refuse" ? transition.sentence : notActive(route.label))
  if (state.driverOpenOn !== undefined) return reject(409, alreadyOnRoute(driver.name, state.driverOpenOn))
  const { vehicle, trailer } = state
  const { body } = command
  if (vehicle === undefined || vehicle.id !== body.vehicleId || vehicle.kind !== "powered-vehicle") return invalid("body.vehicleId", NOT_A_POWERED_VEHICLE)
  if (body.trailerId !== undefined && (trailer === undefined || trailer.id !== body.trailerId || trailer.kind !== "trailer")) return invalid("body.trailerId", NOT_A_TRAILER)
  // A Service Provider's driver takes out its own fleet, or what the office planned on the route: the pick list's rule, so a vehicle it never offered is refused by name.
  const { employer } = driver
  const planned = state.plannedVehicleIds ?? []
  if (employer != null && !takesOutVehicle(employer.id, vehicle, planned)) return invalid("body.vehicleId", notTheProvidersFleet(vehicle.label, employer.name))
  if (employer != null && trailer !== undefined && body.trailerId !== undefined && !takesOutVehicle(employer.id, trailer, planned)) return invalid("body.trailerId", notTheProvidersFleet(trailer.label, employer.name))
  // The driver holds the class of what they take out (#756): the vehicle, and with a trailer the higher of the two — refused at the trailer where it is the trailer that raises it.
  const combination = combinationOf(vehicle, body.trailerId === undefined ? null : trailer)
  const refusal = licenceRefusal(driver, combination.requiredLicenceClass, route.operatingDate)
  if (refusal !== undefined) {
    const path = licenceRefusal(driver, vehicle.requiredLicenceClass, route.operatingDate) === undefined ? "body.trailerId" : "body.vehicleId"
    return invalid(path, licenceSentence(refusal, { driver: driver.name, vehicle: combination.label }, THE_OPERATING_DATE))
  }
  // Only an active vehicle goes out: one in the workshop or otherwise unavailable is planned with for next month, not driven today.
  if (!takesReference(vehicle.status, ACTIVE_VEHICLE_STATUSES)) return reject(409, notInService(vehicle.label, vehicle.status, "vehicle"))
  if (trailer !== undefined && body.trailerId !== undefined && !takesReference(trailer.status, ACTIVE_VEHICLE_STATUSES)) return reject(409, notInService(trailer.label, trailer.status, "trailer"))
  // The vehicle serves the stops it is taken out to: the office's assign refuses a vehicle that does not, and a start is no way around it.
  if (state.vehicleMisfit !== undefined) return reject(409, state.vehicleMisfit)
  return {
    apply: [
      { kind: "start-route", sessionId: command.id, vehicleId: vehicle.id, trailerId: body.trailerId ?? null, appVersion: body.appVersion ?? null, at: command.occurredAt },
      { kind: "append-proof", proof: proof(command, "route-started", { location: body.location, accuracyM: body.accuracyM }) },
      event("route-started", route.id),
    ],
  }
}
