// The driver's commands on the wire (Issue #104, ADR-0004): seventeen kinds,
// one contract each, every one a `z.strictObject` under a common envelope —
// `{ id, kind, routeId, occurredAt, deviceId, body }` — where `id` is minted
// by the device (a UUIDv7 from the device's clock, through
// @waste/domain/ids) and is the command's idempotency key and, where the
// command makes a row, that row's id. `DriverCommand` is the discriminated
// union over the seventeen, so a client that imports this package as the
// Expo app does builds a typed command per kind.
//
// The door, `POST /driver/commands`, takes `DriverCommandBatch`: one to two
// hundred envelopes, each id once (`EACH_COMMAND_ONCE`), applied in body
// order, each in its own savepoint, answering 200 with
// `DriverCommandBatchOutcome` — one `CommandOutcomeRow` per command, in body
// order — whenever the envelope parses, and a 400 only for an envelope that
// does not, with nothing applied and nothing recorded.
// So the batch is parsed loosely first, `DriverCommandEnvelope` with `body:
// z.unknown()`, and each body against its kind's schema afterwards
// (`COMMAND_BODIES`), a body that fails being a rejection recorded like any
// other, with the schema's issues as its `problem`, so a device never blocks
// its queue on a shape mistake. The outcome is `applied`, `replayed` — the
// first outcome answered again for an id already received, stored nowhere —
// or `rejected`, with the row the command made or the problem the applier
// answered. `DriverCommandReceipt` is the stored receipt — its `routeId`
// null on a rejection for a route the driver does not reach, which is
// recorded in the driver's project with the claimed id kept in `body` as
// `{ routeId, body }` — and `DriverMe` the connected client's start screen,
// with the three lists its commands pick from (#144): the active vehicles
// and trailers of the driver profile's project a `start-route` names, and
// the company's stations that receive loads, with what each accepts, and
// its fractions, which a `record-unload` names — narrowed from the rows the
// synced client reads in its `company` bucket (#104 §3), which a browser
// has no bucket for.
// `DriverRouteDetail` is the driver's read of one route (#104 §5): a
// `RouteDetail` whose pickups are `DriverPickup`s, each with its place
// joined — the address and the point of the property or the shared
// collection point it names, the container's label, the waste fraction's
// name — the one read that denormalises for the wire what the device
// otherwise gets by sync.
//
// The rules the bodies hold: a reason is one of the driver's six
// (`DriverPickupReason`; the system's four are the server's), a
// `record-unload`'s weights carry the unload's own rule (unloads.ts), an
// object key has the agreed shape (execution.ts; which ids it names is the
// applier's), `pause`, `resume` carry nothing at all, and `record-positions`
// (O8 of #290) carries one to `POSITIONS_MAX` fixes in the order they were
// taken, each judged by the door on the envelope's own clock rules, and
// `record-fill` (M23 of #293) names a stop and how full its container was. What each command
// does when applied is #104 §3's table and the domain's `decide`.
import { BATCH_MAX, EACH_COMMAND_ONCE, PROBLEM_WITH_A_REJECTION, WIRE_OUTCOMES } from "@waste/domain/execution/command-batches"
import { FIX_BOUNDS, FIXES_IN_ORDER, POSITION_RULES } from "@waste/domain/execution/positions"
import { ADDED_PROOF_KINDS } from "@waste/domain/execution/vocabulary"
import { weightsAddUp, weightsPaired } from "@waste/domain/execution/unloads"
import { eachOnce } from "@waste/domain/requests"
import * as z from "zod"

import { WasteFraction } from "./catalogue"
import { Timezone } from "./codes"
import { ContainerIdentifier } from "./containers"
import { IsoDateTime } from "./dates"
import { CommandOutcome, DriverCommandKind, DriverPickupReason, FillLevel, IdentificationMethod, ObjectKey } from "./execution"
import { Driver, Vehicle } from "./fleet"
import { FlatPoint, LineString } from "./geojson"
import { Id } from "./ids"
import { Pickup } from "./pickups"
import { UnloadingStation } from "./places"
import { Problem } from "./problem"
import { ProofOfService } from "./proofs"
import { PositiveInt, recorded } from "./resource"
import { ActivePlan } from "./plans"
import { labelIsTheNumber, labelMatches, Route, routeFields } from "./routes"
import { Session } from "./sessions"
import { TankKind, TankOutlet } from "./tanks"
import { Label, Paragraph } from "./text"
import { bothGrossAndTare, netIsGrossLessTare, Unload, UnloadRefusal } from "./unloads"

const envelope = {
  /** Minted by the device: the idempotency key, and the id of the row the command makes. */
  id: Id,
  routeId: Id,
  /** The device's clock. */
  occurredAt: IsoDateTime,
  /** The installation's stable id the app mints once. */
  deviceId: Label,
}

/** Where the device stood when it said so, and how well it knew. */
const located = {
  location: FlatPoint.optional(),
  accuracyM: PositiveInt.optional(),
}

const commandOf = <Kind extends DriverCommandKind, Body extends z.ZodType>(kind: Kind, body: Body) => z.strictObject({ ...envelope, kind: z.literal(kind), body })

/**
 * Whole kilograms, positive: `PositiveInt`, whose bound is the `integer`
 * every weight column is (`proof_of_service.weight_kg`, `unload.net_kg` and
 * its pair), so a larger weight is the command's own refusal at its field,
 * never a failed write (22003) that would fail the batch and hold the
 * device's whole queue.
 */
const Kilograms = PositiveInt

/** The most fixes one `record-positions` carries: the batch the Driver App closes (@waste/domain/execution/positions), sixty fixes or two minutes, whichever comes first. */
export const POSITIONS_MAX = POSITION_RULES.batchMax

/**
 * One fix as the device kept it (O8 of #290): its own instant, the point, how
 * well the phone knew it in whole metres, and — where the phone gave them —
 * the speed in whole kilometres an hour and the heading in whole degrees from
 * true north. Bounded by what a road vehicle and a compass can say, so a
 * phone's nonsense is the command's 400 at its field and never a failed write.
 */
export const PositionFix = z.strictObject({
  at: IsoDateTime,
  location: FlatPoint,
  accuracyM: PositiveInt,
  speedKmh: z.int().min(FIX_BOUNDS.speedKmh.min).max(FIX_BOUNDS.speedKmh.max).optional(),
  headingDeg: z.int().min(FIX_BOUNDS.headingDeg.min).max(FIX_BOUNDS.headingDeg.max).optional(),
})
export type PositionFix = z.infer<typeof PositionFix>

const inOrder = (points: readonly { at: string }[]): boolean => points.every((point, index) => index === 0 || Date.parse(point.at) > Date.parse(points[index - 1].at))

/**
 * The code a driver read off the bin to confirm the stop's container (O19 of
 * #290) — its label, barcode, RFID tag or serial number — and how it was
 * read. The door judges it against the stop's own container and refuses an
 * arrival whose code names another at `body.identification.code`, so the
 * receipt of an applied one is the confirmation.
 */
export const Identification = z.strictObject({ code: Label, method: IdentificationMethod })
export type Identification = z.infer<typeof Identification>

/** The seventeen bodies, by kind, for the route to parse a loosely read envelope's body against. */
export const COMMAND_BODIES = {
  "start-route": z.strictObject({ vehicleId: Id, trailerId: Id.optional(), appVersion: Label.optional(), ...located }),
  arrive: z.strictObject({ pickupId: Id, identification: Identification.optional(), ...located }),
  "complete-pickup": z.strictObject({ pickupId: Id, note: Paragraph.optional(), ...located }),
  "skip-pickup": z.strictObject({ pickupId: Id, reason: DriverPickupReason, note: Paragraph.optional(), ...located }),
  "fail-pickup": z.strictObject({ pickupId: Id, reason: DriverPickupReason, note: Paragraph.optional(), ...located }),
  "report-problem": z.strictObject({ pickupId: Id.optional(), reason: DriverPickupReason, note: Paragraph, ...located }),
  "add-photo": z.strictObject({ pickupId: Id.optional(), objectKey: ObjectKey, ...located }),
  "add-weight": z.strictObject({ pickupId: Id, weightKg: Kilograms }),
  "add-signature": z.strictObject({ pickupId: Id, objectKey: ObjectKey, ...located }),
  "add-note": z.strictObject({ pickupId: Id.optional(), note: Paragraph }),
  "record-unload": z
    .strictObject({
      unloadingStationId: Id,
      wasteFractionId: Id,
      netKg: Kilograms,
      grossKg: Kilograms.optional(),
      tareKg: Kilograms.optional(),
      weighbridgeTicket: Label.optional(),
      objectKey: ObjectKey.optional(),
      note: Paragraph.optional(),
      /** The station refused the load (O9 of #290); a load the station does not take is recorded all the same, and the office is told. */
      refusal: UnloadRefusal.optional(),
      ...located,
    })
    .refine(weightsPaired, bothGrossAndTare)
    .refine(weightsAddUp, netIsGrossLessTare),
  pause: z.strictObject({}),
  resume: z.strictObject({}),
  "end-route": z.strictObject({ note: Paragraph.optional(), ...located }),
  "record-positions": z.strictObject({
    points: z.array(PositionFix).min(1).max(POSITIONS_MAX).refine(inOrder, { message: FIXES_IN_ORDER }),
  }),
  "record-fill": z.strictObject({ pickupId: Id, fill: FillLevel }),
  /** The litres a tank was emptied of at the stop (M11 of #293), whole litres: `PositiveInt`, bounded like the column. */
  "record-volume": z.strictObject({ pickupId: Id, volumeLitres: PositiveInt }),
} as const satisfies Record<DriverCommandKind, z.ZodType>

export const StartRoute = commandOf("start-route", COMMAND_BODIES["start-route"])
export const Arrive = commandOf("arrive", COMMAND_BODIES.arrive)
export const CompletePickup = commandOf("complete-pickup", COMMAND_BODIES["complete-pickup"])
export const SkipPickup = commandOf("skip-pickup", COMMAND_BODIES["skip-pickup"])
export const FailPickup = commandOf("fail-pickup", COMMAND_BODIES["fail-pickup"])
export const ReportProblem = commandOf("report-problem", COMMAND_BODIES["report-problem"])
export const AddPhoto = commandOf("add-photo", COMMAND_BODIES["add-photo"])
export const AddWeight = commandOf("add-weight", COMMAND_BODIES["add-weight"])
export const AddSignature = commandOf("add-signature", COMMAND_BODIES["add-signature"])
export const AddNote = commandOf("add-note", COMMAND_BODIES["add-note"])
export const RecordUnload = commandOf("record-unload", COMMAND_BODIES["record-unload"])
export const Pause = commandOf("pause", COMMAND_BODIES.pause)
export const Resume = commandOf("resume", COMMAND_BODIES.resume)
export const EndRoute = commandOf("end-route", COMMAND_BODIES["end-route"])
export const RecordPositions = commandOf("record-positions", COMMAND_BODIES["record-positions"])
export const RecordFill = commandOf("record-fill", COMMAND_BODIES["record-fill"])

export const RecordVolume = commandOf("record-volume", COMMAND_BODIES["record-volume"])

export const DriverCommand = z.discriminatedUnion("kind", [StartRoute, Arrive, CompletePickup, SkipPickup, FailPickup, ReportProblem, AddPhoto, AddWeight, AddSignature, AddNote, RecordUnload, Pause, Resume, EndRoute, RecordPositions, RecordFill, RecordVolume])
export type DriverCommand = z.infer<typeof DriverCommand>

/** The envelope read loosely, its body unparsed, so a body that fails its kind is one command's rejection and not the batch's 400. */
export const DriverCommandEnvelope = z.strictObject({
  ...envelope,
  kind: DriverCommandKind,
  body: z.unknown(),
})
export type DriverCommandEnvelope = z.infer<typeof DriverCommandEnvelope>

/** `POST /driver/commands`: one to two hundred envelopes, each id once, applied in this order. */
export const DriverCommandBatch = z.strictObject({
  commands: z
    .array(DriverCommandEnvelope)
    .min(1)
    .max(BATCH_MAX)
    .refine((commands) => eachOnce(commands, (command) => command.id), { message: EACH_COMMAND_ONCE }),
})
export type DriverCommandBatch = z.infer<typeof DriverCommandBatch>

/** What the door answers per command: the stored outcomes, and `replayed` for an id already received. */
export const WireOutcome = z.enum(WIRE_OUTCOMES)
export type WireOutcome = z.infer<typeof WireOutcome>

/** The row a command made, read back and tagged with what it is — a session for `start-route`, a proof for the evidence and outcome commands, an unload for `record-unload`, the route for `end-route`, the stop for `record-fill` — so a device never takes a stripped object of one resource for another. */
export const CommandResult = z.discriminatedUnion("resource", [
  z.object({ resource: z.literal("session"), value: Session }),
  z.object({ resource: z.literal("proof"), value: ProofOfService }),
  z.object({ resource: z.literal("unload"), value: Unload }),
  z.object({ resource: z.literal("route"), value: Route }),
  z.object({ resource: z.literal("pickup"), value: Pickup }),
])
export type CommandResult = z.infer<typeof CommandResult>

/** One command's outcome in the batch's answer, in body order. */
export const CommandOutcomeRow = z.object({
  commandId: Id,
  outcome: WireOutcome,
  /** The row the command made, when it made one and was applied or replayed. */
  result: CommandResult.optional(),
  /** Why it was rejected, when it was. */
  problem: Problem.optional(),
})
export type CommandOutcomeRow = z.infer<typeof CommandOutcomeRow>

/** What `POST /driver/commands` answers: the outcomes, one per command of the batch in body order — as many as the batch carried, so one to `BATCH_MAX` — and nothing else. */
export const DriverCommandBatchOutcome = z.strictObject({
  outcomes: z.array(CommandOutcomeRow).min(1).max(BATCH_MAX),
})
export type DriverCommandBatchOutcome = z.infer<typeof DriverCommandBatchOutcome>

const problemWithARejection = { message: PROBLEM_WITH_A_REJECTION, path: ["problem"] }

/** The receipt: one row per command a device ever sent, applied or rejected, keyed by the device's id for it. */
export const DriverCommandReceipt = z
  .object({
    ...recorded,
    projectId: Id,
    /** The route the command named, where the driver reaches it; null on a rejection for one they do not — another company's, another project's, or none — recorded in the driver's project with the claimed id kept in `body` as `{ routeId, body }`. */
    routeId: Id.nullable(),
    /** What the command named or made; null on a rejected start-route, and on a receipt without a route. */
    sessionId: Id.nullable(),
    pickupId: Id.nullable(),
    driverId: Id,
    deviceId: Label,
    kind: DriverCommandKind,
    /** The device's clock, as sent, even when refused. */
    occurredAt: IsoDateTime,
    /** The command's body as received, verbatim — except a `record-positions`'s, which keeps the count of its fixes and none of their points (`{ points: <count> }`), since a receipt outlives a position's retention. */
    body: z.json(),
    outcome: CommandOutcome,
    /** The problem the applier answered, exactly when rejected. */
    problem: Problem.nullable(),
  })
  .refine((receipt) => (receipt.outcome === "rejected") === (receipt.problem !== null), problemWithARejection)
export type DriverCommandReceipt = z.infer<typeof DriverCommandReceipt>

/** A vehicle or a trailer a `start-route` names, as the start screen offers it: the `Vehicle`'s id, kind and required licence class, the one label a person names it by — the callsign where it has one, the plate otherwise. */
export const DriverVehicle = Vehicle.pick({ id: true, kind: true, requiredLicenceClass: true }).extend({ label: Label })
export type DriverVehicle = z.infer<typeof DriverVehicle>

/** A station a `record-unload` names, as the unload screen offers it: the `UnloadingStation`'s id, name, point and weighbridge, and the fractions it accepts, sorted by id — none on record, an empty list. */
export const DriverUnloadingStation = UnloadingStation.pick({ id: true, name: true, location: true, weighbridge: true, wasteFractionIds: true })
export type DriverUnloadingStation = z.infer<typeof DriverUnloadingStation>

/** A waste fraction a `record-unload` names: the `WasteFraction`'s id, key and name. */
export const DriverWasteFraction = WasteFraction.pick({ id: true, key: true, name: true })
export type DriverWasteFraction = z.infer<typeof DriverWasteFraction>

/** `GET /driver/me`: the connected client's start screen, and what its commands pick from. */
export const DriverMe = z.object({
  driver: Driver,
  openSession: Session.nullable(),
  /** The routes assigned to the driver that are ready or active, or completed today. */
  routes: z.array(Route),
  /** The `active` powered vehicles and trailers of the driver profile's project, by id. */
  vehicles: z.array(DriverVehicle),
  /** The company's stations that receive loads, `active` or `seasonal`, by id. */
  unloadingStations: z.array(DriverUnloadingStation),
  /** The company's, by id. */
  wasteFractions: z.array(DriverWasteFraction),
  /** The driver profile's project's clock (#781): the timezone the start screen tells a time on, never the phone's. */
  timezone: Timezone,
})
export type DriverMe = z.infer<typeof DriverMe>

/** How large a container is, as its Container Type says it. */
export const ContainerSize = z.object({ name: Label, volumeLitres: PositiveInt.nullable() })
export type ContainerSize = z.infer<typeof ContainerSize>

/** The proofs a driver adds to a stop beside its outcome (@waste/domain/execution/vocabulary): what the Driver App's Add shows again. */
export const DriverRecordedKind = z.enum(ADDED_PROOF_KINDS)

/** One proof added to a stop: its kind and what was measured. A note's words and a photo's object stay with the office's read. */
export const DriverRecorded = z.object({ id: Id, kind: DriverRecordedKind, weightKg: PositiveInt.nullable(), volumeLitres: PositiveInt.nullable() })
export type DriverRecorded = z.infer<typeof DriverRecorded>

/**
 * A pickup as the driver's route read answers it (#104 §5): the `Pickup`
 * with its place joined — the `address` and `location` of the property or
 * the shared collection point the pickup names on the service date, the
 * container's `label` and the waste fraction's `name` — the four things a
 * device shows at a stop, which the synced client joins from its own buckets
 * and the connected client reads here. `location` is null for a property not
 * yet geocoded; a shared collection point always has one. `containerLabel`
 * is null on an address-only stop the office added (#111), which names no
 * container and is driven to by its address alone.
 */
export const DriverPickup = Pickup.extend({
  /** The service address as one text, the property's or the point's. */
  address: Paragraph,
  /** What the driver is told at the place, the property's or the point's; never the office's own notes. */
  driverInstructions: Paragraph.nullable(),
  location: FlatPoint.nullable(),
  containerLabel: Label.nullable(),
  wasteFractionName: Label,
  /** A swap's replacement by its label (O3b of #290): what the driver brings; null for any other service. Absent from an answer before it, read as null. */
  replacementContainerLabel: Label.nullable().default(null),
  /** A bulky collection's items (O11 of #290): what the driver takes away, as the booking lists them; empty for any other service, and absent from an answer before it, read as none. */
  bulkyItems: z.array(z.object({ description: Label, quantity: PositiveInt })).default([]),
  /** When the driver last confirmed the stop's container by its code (O19 of #290): the device's instant of the latest applied `arrive` that carried an identification, or null. Absent from an answer before it, read as null. */
  containerConfirmedAt: IsoDateTime.nullable().default(null),
  /** The tank the stop's container stands for on the route's day (M11 of #293): what it is, what it holds and where it lets its water out, so the driver knows what to pump; null for any other container. Absent from an answer before it, read as null. */
  tank: z.object({ kind: TankKind, volumeLitres: PositiveInt, outlet: TankOutlet }).nullable().default(null),
  /** The container's size: its type's name, and what it holds where somebody recorded it. Null on a stop with no container, and absent from an answer before it, read as null. */
  containerSize: ContainerSize.nullable().default(null),
  /** The size of a swap's replacement; null for any other service, and absent from an answer before it, read as null. */
  replacementContainerSize: ContainerSize.nullable().default(null),
  /** What is broken, on a repair booked for a ticket: that ticket's description, in its opener's words; null on any other stop. Absent from an answer before it, read as null. */
  fault: Paragraph.nullable().default(null),
  /** What was recorded at the stop beside its outcome, oldest first. A driver's own carries its command's id, so a device that still holds the command counts it once. Absent from an answer before it, read as none. */
  recorded: z.array(DriverRecorded).default([]),
})
export type DriverPickup = z.infer<typeof DriverPickup>

/** `GET /driver/routes/:id/path`: the road of the route's active Plan, a leg at a time in driving order. */
export const DriverRoutePath = z.object({
  /** The active Plan the road is of; null for a route with none. A device keeps the answer until the route names another. */
  planId: Id.nullable(),
  /** Empty for a Plan not measured yet. */
  legs: z.array(
    z.object({
      path: LineString,
      /** The stop or the unload visit the leg leads to — a visit named by the stop it follows, as `activePlan.unloads` names it — or `home`, the way to the station and the depot after the last stop. Null where the Plan's legs no longer fit its stops. */
      to: z.discriminatedUnion("kind", [z.object({ kind: z.literal("pickup"), pickupId: Id }), z.object({ kind: z.literal("unload"), afterPickupId: Id.nullable() }), z.object({ kind: z.literal("home") })]).nullable(),
    }),
  ),
})
export type DriverRoutePath = z.infer<typeof DriverRoutePath>

/** `GET /driver/routes/:id/identify?code=`: a code read off a bin (O19 of #290). */
export const DriverIdentifyQuery = z.object({ code: Label })
export type DriverIdentifyQuery = z.infer<typeof DriverIdentifyQuery>

/** A stop of the route whose container — or, on a swap, whose replacement — the code names, and by which of its identifiers. */
export const DriverIdentifiedStop = z.object({
  pickupId: Id,
  position: PositiveInt,
  containerId: Id,
  containerLabel: Label,
  matchedBy: ContainerIdentifier,
  /** Whether the code names the replacement a swap brings rather than the container standing there. */
  replacement: z.boolean(),
})
export type DriverIdentifiedStop = z.infer<typeof DriverIdentifiedStop>

/**
 * What a code names on one of the driver's routes: the stops it names, by
 * position — none when it names no container on this route, which is all a
 * device learns of a code, since the door reads only the route's own
 * containers.
 */
export const DriverIdentification = z.object({
  code: Label,
  stops: z.array(DriverIdentifiedStop),
})
export type DriverIdentification = z.infer<typeof DriverIdentification>

/** `GET /driver/routes/:id`: `RouteDetail` with the pickups' places joined — the one read that denormalises for the wire what the device otherwise gets by sync. */
export const DriverRouteDetail = z
  .object({
    ...routeFields,
    /** By `sequence` (#170): the active Plan's order where there is one, each with its place. */
    pickups: z.array(DriverPickup),
    /** The active Plan's reading, or null: the driver door reads only the active Plan of a route assigned to them (#124 §5). */
    activePlan: ActivePlan.nullable(),
    session: Session.nullable(),
    /** Every session, oldest first. */
    sessions: z.array(Session),
    /** Oldest first. */
    unloads: z.array(Unload),
    /** The route's project's clock (#781): the timezone the route's screen tells a time on — a kept answer's, a message's — never the phone's. */
    timezone: Timezone,
  })
  .refine(labelMatches, labelIsTheNumber)
export type DriverRouteDetail = z.infer<typeof DriverRouteDetail>
