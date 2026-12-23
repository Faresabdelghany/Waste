// Execution's closed lists (Issue #104): where a dated Route and its Pickups
// stand, why a stop was not collected, what a Proof of Service is evidence
// of, who recorded it, what a driver's device may say, what became of what it
// said. Like the Registry's,
// Planning's and Resources' (registry/vocabulary.ts, planning/vocabulary.ts,
// resources/vocabulary.ts), the database reads each list into its `CHECK`
// (`oneOf` in packages/db/src/schema/checks.ts) and the contracts read the
// same list into a `z.enum`, so the check at the API boundary and the check
// in the column cannot drift.
//
// Two lists are #97 part B's, spelled here first because part A of #104
// lands before part B has a host: `ROUTE_STATUSES` and `PICKUP_STATUSES`,
// verbatim as #97 §2 gives them, so generation writes what these rows read.
// The prototype's `Draft` folds into `planned` (a generated route is never a
// draft), Live's `Paused` is a reading of the session's `paused_at`, a
// pickup's `Next` and `Attention` are readings (the first open pickup by
// position; a failed one), and its `Rescheduled` is a Ticket's outcome and no
// status here. `skipped` is a stop nobody attempted — regeneration, a
// cancelled or ended route, a dispatcher's removal, a driver passing it by —
// and `failed` a stop the driver worked and could not collect; both carry a
// reason, and `PICKUP_REASONS` is the prototype's six driver reasons and the
// four the system writes. `DRIVER_PICKUP_REASONS` beside it is the six a
// device may send, a value of the list like Planning's `DEFAULT_WEEKEND`, so
// a command cannot claim a stop was skipped by regeneration. `PICKUP_OUTCOMES`
// is the statuses minus `planned`: what a correction gives and a correction
// proof carries, a list of its own since a column's check and an enum read it
// (nothing moves a pickup back to planned). `PICKUP_ORIGINS` says who put a
// stop on its route (#111): generation, or the office by hand — an extra stop
// on a generated route or a stop of a route the office made — which
// generation's refresh then leaves where the office put it.
// `ROUTE_CANCEL_REASON_CODES` says why a route was cancelled (O5 of #290):
// the office's eight — `OFFICE_CANCEL_REASON_CODES`, the value a cancel's
// body reads — and `regeneration`, which a run writes on a route its scheme
// no longer plans; the free note beside the code stays the route's note.
// `PROOF_KINDS` is the glossary's
// "time, GPS, photo, weight, signature, or driver event": seven driver events
// — `arrival`, `completion`, `skip`, `failure`, `problem` about a stop,
// `route-started` and `route-ended` about the route, so what the device said
// when it started and ended the day is a row and not a discarded body — four
// kinds of evidence and the litres a tank was emptied of (`volume`, M11 of #293),
// and `correction`, the dispatcher's audited change of an
// outcome; execution/proof-shapes.ts says what each carries.
// `DRIVER_COMMAND_KINDS` is the prototype's ten driver actions less
// `retry-sync` (the device's, not a command) and `reschedule-stop` (a
// Ticket's), plus `arrive`, the four evidence commands, `record-unload`, and
// `pause`/`resume` in place of breaks, and `record-positions`, where the
// vehicle was while the session ran (O8 of #290), and
// `record-fill`, how full a stop's container was (M23 of #293), and
// `record-volume`, the litres a tank was emptied of (M11 of #293). `COMMAND_OUTCOMES` is what the receipt
// stores; `replayed` is the wire's word for the first outcome answered again
// and is never stored. What the outbox carries is every context's news, and
// its vocabulary is outbox/vocabulary.ts's.
//
// `CONTAMINANT_CODE_STATUSES` is a contaminant code's (M5 of #293): a
// company's own codes for the wrong waste in a bin, which the office retires
// rather than deletes, since a stop names the code it was tagged with.
//
// A value is a kebab-case token: it goes into a migration as a SQL literal
// and onto the wire as an enum member, and those are the same string. A list
// is a `readonly` tuple with a type read off it; `EXECUTION_VOCABULARIES`
// names them all for the test that walks them.
import { isOneOf, without } from "../lists"

/** Where a dated Route stands: #97 B's five, verbatim. */
export const ROUTE_STATUSES = ["planned", "ready", "active", "completed", "cancelled"] as const
/** Where a Pickup stands: #97 B's four, verbatim; `skipped` was not attempted, `failed` was. */
export const PICKUP_STATUSES = ["planned", "completed", "skipped", "failed"] as const
/** The statuses a pickup may be moved to: every one but `planned`, which nothing moves a pickup back to. What a correction gives and a correction proof carries. */
export const PICKUP_OUTCOMES = without(PICKUP_STATUSES, "planned")
/** Why a stop was skipped or failed: the driver's six, then the four the system writes. */
export const PICKUP_REASONS = ["inaccessible", "contamination", "not-presented", "capacity", "safety", "other", "route-ended", "route-cancelled", "removed-by-dispatcher", "regeneration"] as const
/** Who put a stop on its route (#111): generation, or the office by hand, whose stop a refresh never skips or moves. */
export const PICKUP_ORIGINS = ["generation", "office"] as const
/** What a stop is for (O3 of #290): emptying its container — generation's only service, and the office's too — or one of the office's work orders: a container delivered, removed or swapped, repaired or washed where it stands; or, since O11, a Bulky Booking's collection, the office's stop at an address with no container; and, since M12 of #293, a fly-tipping ticket's clearance, the office's stop at the ticket's point with no container. */
export const PICKUP_SERVICES = ["empty", "deliver", "remove", "swap", "repair", "wash", "bulky", "clear"] as const
/** Where a Bulky Booking stands (O11 of #290): a reading of its cancel stamp and the stop that names it, never stored. */
export const BULKY_BOOKING_STATUSES = ["booked", "routed", "collected", "cancelled"] as const
/** Why a route was cancelled (O5 of #290): the office's eight, then the one the system writes when a run no longer plans the route. */
export const ROUTE_CANCEL_REASON_CODES = ["vehicle-breakdown", "crew-unavailable", "weather", "road-closure", "holiday", "duplicate", "merged", "other", "regeneration"] as const
/** What a Proof of Service is: seven driver events — five about a stop, two about the route — five kinds of evidence, and the dispatcher's correction. */
export const PROOF_KINDS = ["arrival", "completion", "skip", "failure", "problem", "route-started", "route-ended", "photo", "weight", "volume", "signature", "note", "correction"] as const
/** Who recorded a proof or an unload. */
export const EXECUTION_SOURCES = ["driver-app", "dispatch", "integration"] as const
/** What a driver's device may say, one contract each. */
export const DRIVER_COMMAND_KINDS = ["start-route", "arrive", "complete-pickup", "skip-pickup", "fail-pickup", "report-problem", "add-photo", "add-weight", "add-signature", "add-note", "record-unload", "pause", "resume", "end-route", "record-positions", "record-fill", "record-volume"] as const
/** How full a container was when the driver emptied it (M23 of #293): the driver's estimate by eye, a quarter at a time, and past full. What right-sizing reads. */
export const FILL_LEVELS = ["empty", "quarter", "half", "three-quarters", "full", "overflowing"] as const
/** How a driver read the code that confirms a stop's container (O19 of #290): the phone's camera reading a barcode, or the code typed in — off the bin's label, or off a hand-held RFID reader's screen. */
export const IDENTIFICATION_METHODS = ["camera", "typed"] as const
/** What the receipt stores of a command; a replay answers the stored one again and stores nothing. */
export const COMMAND_OUTCOMES = ["applied", "rejected"] as const
/** Why a station refused a load (O9 of #290): the facility's side of an unload, apart from weight review's `rejected`, which is the office rejecting a weighbridge reading. */
export const UNLOAD_REFUSAL_REASONS = ["contamination", "fraction-not-accepted", "hazardous", "overweight", "other"] as const
/** Where a Weighbridge Ticket stands (O27 of #290): matched to a route and written as its Unload, unmatched with the reason, or dismissed by the office with a note. */
export const WEIGHBRIDGE_TICKET_STATUSES = ["matched", "unmatched", "dismissed"] as const
/** Why a Weighbridge Ticket found no route on its own (O27 of #290): what the office reads in the queue before it matches the ticket by hand. */
export const WEIGHBRIDGE_UNMATCHED_REASONS = ["unknown-vehicle", "no-route", "several-routes", "unknown-fraction", "fraction-not-accepted"] as const
/** What a ticket of an ingest batch came to that is not kept (O27 of #290): a station not registered, or an instant ahead of the server's clock. */
export const WEIGHBRIDGE_REFUSALS = ["unknown-station", "ahead-of-clock"] as const
/** Who wrote a Route Message (O24 of #290): the office, to the route's driver, or the driver, to the office. */
export const ROUTE_MESSAGE_AUTHORS = ["office", "driver"] as const
/** A contaminant code's: in use, or retired from new tags while the stops tagged with it keep it. */
export const CONTAMINANT_CODE_STATUSES = ["active", "inactive"] as const

export type RouteStatus = (typeof ROUTE_STATUSES)[number]
export type PickupStatus = (typeof PICKUP_STATUSES)[number]
export type PickupOutcome = (typeof PICKUP_OUTCOMES)[number]
export type PickupReason = (typeof PICKUP_REASONS)[number]
export type PickupOrigin = (typeof PICKUP_ORIGINS)[number]
export type PickupService = (typeof PICKUP_SERVICES)[number]
export type BulkyBookingStatus = (typeof BULKY_BOOKING_STATUSES)[number]
export type RouteCancelReasonCode = (typeof ROUTE_CANCEL_REASON_CODES)[number]
export type ProofKind = (typeof PROOF_KINDS)[number]
export type ExecutionSource = (typeof EXECUTION_SOURCES)[number]
export type WeighbridgeTicketStatus = (typeof WEIGHBRIDGE_TICKET_STATUSES)[number]
export type WeighbridgeUnmatchedReason = (typeof WEIGHBRIDGE_UNMATCHED_REASONS)[number]
export type WeighbridgeRefusal = (typeof WEIGHBRIDGE_REFUSALS)[number]
export type DriverCommandKind = (typeof DRIVER_COMMAND_KINDS)[number]
export type IdentificationMethod = (typeof IDENTIFICATION_METHODS)[number]
export type FillLevel = (typeof FILL_LEVELS)[number]
export type CommandOutcome = (typeof COMMAND_OUTCOMES)[number]
export type UnloadRefusalReason = (typeof UNLOAD_REFUSAL_REASONS)[number]
export type ContaminantCodeStatus = (typeof CONTAMINANT_CODE_STATUSES)[number]
export type RouteMessageAuthor = (typeof ROUTE_MESSAGE_AUTHORS)[number]

/**
 * The reasons a driver's device may give for a skip, a failure or a problem:
 * the prototype's six. Not a vocabulary but a value of one, like Planning's
 * `DEFAULT_WEEKEND` — the four the system writes (`route-ended`,
 * `route-cancelled`, `removed-by-dispatcher`, `regeneration`) are the
 * server's and the contracts' command bodies read this list, so a device
 * cannot say a stop was removed by the dispatcher.
 */
export const DRIVER_PICKUP_REASONS = ["inaccessible", "contamination", "not-presented", "capacity", "safety", "other"] as const satisfies readonly PickupReason[]
export type DriverPickupReason = (typeof DRIVER_PICKUP_REASONS)[number]

/**
 * The services the office books on a stop it adds: every one. An emptying —
 * an extra one, of a container on the route already, included — a repair and
 * a wash, each of a container where it stands, and since O3b a delivery, a
 * removal and a swap, which move a container through the ledger as the stop
 * is completed (execution/work-orders.ts), and since O11 a Bulky Booking's
 * collection, at the booking's address with no container, and since M12 of
 * #293 a fly-tipping ticket's clearance, at the ticket's point with no
 * container. Generation's stops are emptyings alone. A value beside the lists, like the driver's six reasons.
 */
export const OFFICE_STOP_SERVICES = PICKUP_SERVICES
export type OfficeStopService = (typeof OFFICE_STOP_SERVICES)[number]

/**
 * The office's work orders (O3 of #290): every office service but an
 * emptying, which is a collection, a bulky collection, which is a
 * booking's, and a clearance, which is a fly-tipping ticket's. A value beside the lists, like the office's services it is drawn
 * from.
 */
export const WORK_ORDER_SERVICES = without(OFFICE_STOP_SERVICES, "empty", "bulky", "clear")
export type WorkOrderService = (typeof WORK_ORDER_SERVICES)[number]

/**
 * The codes the office may give a cancel (O5 of #290): every one but
 * `regeneration`, which a generation run writes when the scheme no longer
 * plans the route — a value of the list, like the driver's six, so the
 * office's body cannot say a run cancelled it.
 */
export const OFFICE_CANCEL_REASON_CODES = ["vehicle-breakdown", "crew-unavailable", "weather", "road-closure", "holiday", "duplicate", "merged", "other"] as const satisfies readonly RouteCancelReasonCode[]
export type OfficeCancelReasonCode = (typeof OFFICE_CANCEL_REASON_CODES)[number]

/** The code a generation run writes on a route its scheme no longer plans. */
export const REGENERATION_CANCEL = "regeneration" satisfies RouteCancelReasonCode

/**
 * The reasons a Pickup Exception is missed for (M5 of #293): the driver's
 * reasons the customer caused — the wrong waste, a bin not out, a bin that
 * could not be reached, and the driver's `other` — never the operator's own
 * (`capacity`, `safety`) nor one the system writes. A value beside the lists,
 * like the driver's six.
 */
export const PICKUP_EXCEPTION_REASONS = ["contamination", "not-presented", "inaccessible", "other"] as const satisfies readonly DriverPickupReason[]
export type PickupExceptionReason = (typeof PICKUP_EXCEPTION_REASONS)[number]

/** The proofs that may name a contaminant code: the ones that record an outcome, the office's correction among them. */
export const CODED_PROOF_KINDS = ["completion", "skip", "failure", "correction"] as const satisfies readonly ProofKind[]

/** The proofs added to a stop beside its outcome: what the driver's own read of a stop lists as recorded there. */
export const ADDED_PROOF_KINDS = ["weight", "volume", "photo", "note", "problem"] as const satisfies readonly ProofKind[]
export type AddedProofKind = (typeof ADDED_PROOF_KINDS)[number]

/** The two reasons the system writes when a route's end or cancellation closes its open pickups; a value beside the lists, like the driver's six. */
export const CLOSING_REASONS = ["route-ended", "route-cancelled"] as const satisfies readonly PickupReason[]
export type ClosingReason = (typeof CLOSING_REASONS)[number]

/**
 * Where an Outbound Load stands (M17 of #293, row 28.3): `departed` from the
 * transfer station with our out-weighing, `received` once the receiving
 * site's ticket is recorded, then `reconciled` when the office accepts the two
 * or `disputed` when it does not. A load that never left is `cancelled`. A
 * disputed load is reconciled once the difference is settled.
 */
export const OUTBOUND_LOAD_STATUSES = ["departed", "received", "reconciled", "disputed", "cancelled"] as const
export type OutboundLoadStatus = (typeof OUTBOUND_LOAD_STATUSES)[number]

/** The statuses that carry the receiving site's ticket: every one the load reaches once received. A value beside the lists. */
export const RECEIVED_LOAD_STATUSES = without(OUTBOUND_LOAD_STATUSES, "departed", "cancelled")

/** A stop that was missed: skipped or failed, so nothing was collected there — what a re-collection may not name, and what an outcome gives a reason for. A value of `PICKUP_STATUSES`, not a vocabulary. */
export const MISSED_PICKUP_STATUSES = ["skipped", "failed"] as const satisfies readonly PickupStatus[]
export type MissedPickupStatus = (typeof MISSED_PICKUP_STATUSES)[number]

/** Whether a stop in this status was missed: skipped or failed. Takes a status read as text too, as a form's value is. */
export const pickupMissed = (status: string): status is MissedPickupStatus => isOneOf(status, MISSED_PICKUP_STATUSES)

/** A stop not missed: planned or completed, so a Bulky Booking's stop in one of them is its live stop — one per booking, which the database holds too. A value of `PICKUP_STATUSES`, not a vocabulary. */
export const LIVE_STOP_STATUSES = without(PICKUP_STATUSES, ...MISSED_PICKUP_STATUSES)

/** The statuses a contaminant code is named by a new tag or a new rule in (`@waste/domain/status-gates`); a stop tagged before keeps its tag. */
export const ACTIVE_CONTAMINANT_CODE_STATUSES = ["active"] as const satisfies readonly ContaminantCodeStatus[]

// Where a route is in its day, as the rules that ask read it. Values of
// `ROUTE_STATUSES`, not vocabularies: a status a route gains is placed in each.

/** A route not yet started: its order, its day and its assignment still move. */
export const NOT_STARTED_ROUTE_STATUSES = ["planned", "ready"] as const satisfies readonly RouteStatus[]
/** A route dispatched and not yet ended: the driver's, and kept by a scheme's archive. */
export const DISPATCHED_ROUTE_STATUSES = ["ready", "active"] as const satisfies readonly RouteStatus[]
/** A route that has not ended: planned, dispatched or under way. */
export const OPEN_ROUTE_STATUSES = without(ROUTE_STATUSES, "completed", "cancelled")
/** A route that went out: under way or completed, so a vehicle drove it and a load came from it. */
export const RAN_ROUTE_STATUSES = ["active", "completed"] as const satisfies readonly RouteStatus[]

/** Every list of this module by its name, for a test that walks them and for a reader looking for the whole vocabulary at once. */
export const EXECUTION_VOCABULARIES = {
  ROUTE_STATUSES,
  PICKUP_STATUSES,
  PICKUP_OUTCOMES,
  PICKUP_REASONS,
  PICKUP_ORIGINS,
  PICKUP_SERVICES,
  BULKY_BOOKING_STATUSES,
  ROUTE_CANCEL_REASON_CODES,
  PROOF_KINDS,
  EXECUTION_SOURCES,
  DRIVER_COMMAND_KINDS,
  IDENTIFICATION_METHODS,
  FILL_LEVELS,
  COMMAND_OUTCOMES,
  UNLOAD_REFUSAL_REASONS,
  WEIGHBRIDGE_TICKET_STATUSES,
  WEIGHBRIDGE_UNMATCHED_REASONS,
  WEIGHBRIDGE_REFUSALS,
  CONTAMINANT_CODE_STATUSES,
  ROUTE_MESSAGE_AUTHORS,
  OUTBOUND_LOAD_STATUSES,
} as const satisfies Record<string, readonly [string, ...string[]]>
