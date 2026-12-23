import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { CLOSING_REASONS, OFFICE_CANCEL_REASON_CODES, PICKUP_REASONS, ROUTE_CANCEL_REASON_CODES, type PickupReason } from "../../execution/vocabulary"
import { OUTBOX_KINDS, type OutboxKind } from "../../outbox/vocabulary"
import {
  boundedDescription,
  boundedSubject,
  describe as described,
  missedCollectionSubject,
  PICKUP_EVENT_KINDS,
  PICKUP_REASON_LABELS,
  rejectedCommandSubject,
  reportedProblemSubject,
  skipMisses,
  ticketFor,
  WORK_KEPT_CANCEL_REASON_CODES,
  type CommandRejectedFacts,
  type EventFacts,
  type PickupEventFacts,
  type PickupEventKind,
  type RouteCancellationFacts,
  type RouteProblemFacts,
} from "../from-event"
import { LABEL_MAX, PARAGRAPH_MAX } from "../../text"

const ROUTE = "route"
const PICKUP = "pickup"
const CONTAINER = "container"
const PROPERTY = "property"
const MADS = "mads"
const KAREN = "karen"
const CUSTOMER = "customer"
const AGREEMENT = "agreement"

/** A pickup's event with everything the worker could read, but for what a test overrides: Mads ran the route Karen was planned for. */
const pickupEvent = (kind: PickupEventKind, values: Partial<PickupEventFacts> = {}): PickupEventFacts => ({
  kind,
  routeId: ROUTE,
  pickupId: PICKUP,
  containerId: CONTAINER,
  propertyId: PROPERTY,
  sharedCollectionPointId: null,
  reason: null,
  note: null,
  containerLabel: "BIN-82014",
  address: "Parkvej 18",
  actualDriverId: MADS,
  plannedDriverId: KAREN,
  agreementId: AGREEMENT,
  customerId: CUSTOMER,
  ...values,
})

const routeProblem = (values: Partial<RouteProblemFacts> = {}): RouteProblemFacts => ({ kind: "route-problem-reported", routeId: ROUTE, reason: null, note: null, actualDriverId: MADS, ...values })

const rejection = (values: Partial<CommandRejectedFacts> = {}): CommandRejectedFacts => ({ kind: "command-rejected", command: "complete-pickup", routeId: ROUTE, pickupId: PICKUP, driverId: MADS, detail: "Pickup 12 is already completed", ...values })

const stopLinks = (driverId: string | null) => ({ routeId: ROUTE, pickupId: PICKUP, containerId: CONTAINER, propertyId: PROPERTY, sharedCollectionPointId: null, driverId, customerId: CUSTOMER, agreementId: AGREEMENT })

describe("ticketFor", () => {
  test("a failed pickup is a high missed collection from the driver's device, naming the stop and the driver who ran the route", () => {
    for (const reason of PICKUP_REASONS) {
      assert.deepEqual(
        ticketFor(pickupEvent("pickup-failed", { reason, note: "Gate locked" })),
        {
          kind: "missed-collection",
          priority: "high",
          source: "driver-app",
          subject: "Missed collection: BIN-82014 at Parkvej 18",
          description: `The driver could not collect this stop. Reason: ${PICKUP_REASON_LABELS[reason]}. Note: Gate locked`,
          links: stopLinks(MADS),
        },
        reason,
      )
    }
  })

  test("a work order not done — failed, or closed by the route's end — is the office's task to book again, never a missed collection (O3 of #290)", () => {
    assert.deepEqual(ticketFor(pickupEvent("pickup-failed", { service: "wash", reason: "inaccessible", note: "Gate locked" })), {
      kind: "internal-task",
      priority: "high",
      source: "driver-app",
      subject: "Wash not done: BIN-82014 at Parkvej 18",
      description: "The driver could not do this stop's work. Reason: Inaccessible. Note: Gate locked",
      links: stopLinks(MADS),
    })
    const ended = ticketFor(pickupEvent("pickup-skipped", { service: "repair", reason: "route-ended" }))
    assert.deepEqual([ended?.kind, ended?.subject], ["internal-task", "Repair not done: BIN-82014 at Parkvej 18"])
    assert.equal(ticketFor(pickupEvent("pickup-failed", { service: "empty", reason: "inaccessible" }))?.kind, "missed-collection")
    assert.equal(ticketFor(pickupEvent("pickup-skipped", { service: "wash", reason: "not-presented" })), undefined, "a driver's own skip opens nothing, a work order's included")
  })

  test("a skipped pickup is a medium missed collection under each of Execution's closing reasons, and nothing for a reason outside them", () => {
    let tickets = 0
    for (const reason of PICKUP_REASONS) {
      const draft = ticketFor(pickupEvent("pickup-skipped", { reason }))
      if ((CLOSING_REASONS as readonly string[]).includes(reason)) {
        tickets += 1
        assert.deepEqual([draft?.kind, draft?.priority], ["missed-collection", "medium"], `${reason} closes the stop with nobody having looked at it`)
      } else {
        assert.equal(draft, undefined, `${reason} is a decision the proof or the note records`)
      }
      if (reason === "route-ended") {
        assert.deepEqual(draft, {
          kind: "missed-collection",
          priority: "medium",
          source: "driver-app",
          subject: "Missed collection: BIN-82014 at Parkvej 18",
          description: "The route ended before this stop was collected. Reason: Route ended.",
          links: stopLinks(MADS),
        })
      } else if (reason === "route-cancelled") {
        // The dispatcher's word, and the driver the planned one: nobody started the route.
        assert.deepEqual(draft, {
          kind: "missed-collection",
          priority: "medium",
          source: "dispatch",
          subject: "Missed collection: BIN-82014 at Parkvej 18",
          description: "The route was cancelled before this stop was collected. Reason: Route cancelled.",
          links: stopLinks(KAREN),
        })
      }
    }
    assert.equal(tickets, CLOSING_REASONS.length, "every closing reason makes a ticket, and only those")
    assert.equal(ticketFor(pickupEvent("pickup-skipped", { reason: null })), undefined, "a skip without a reason is not one the route closed")
    assert.equal(ticketFor(pickupEvent("pickup-skipped", { reason: "toString" as PickupReason })), undefined, "a reason outside the vocabulary finds nothing: the lookup is the list's, not the table's prototype's")
    // A cancelled route somebody had started keeps the planned driver on the ticket, since the source is the dispatcher's.
    assert.equal(ticketFor(pickupEvent("pickup-skipped", { reason: "route-cancelled", actualDriverId: MADS }))?.links.driverId, KAREN)
    assert.equal(ticketFor(pickupEvent("pickup-skipped", { reason: "route-ended", plannedDriverId: KAREN }))?.links.driverId, MADS)
  })

  describe("a stop the dispatcher's cancellation closed is missed only where the cancellation lost a collection that was due (#672)", () => {
    const DAY = "2026-11-19"
    /** A route of `DAY` cancelled on it with the given code, but for what a test overrides. */
    const cancelled = (cancellation: Partial<RouteCancellationFacts> = {}, values: Partial<PickupEventFacts> = {}) =>
      ticketFor(pickupEvent("pickup-skipped", { reason: "route-cancelled", cancellation: { cancelledOn: DAY, serviceDate: DAY, operatingDate: DAY, reasonCode: "vehicle-breakdown", ...cancellation }, ...values }))

    test("a route cancelled on its day, or after it, is a missed collection under every code but the ones that keep the work", () => {
      assert.deepEqual(cancelled(), {
        kind: "missed-collection",
        priority: "medium",
        source: "dispatch",
        subject: "Missed collection: BIN-82014 at Parkvej 18",
        description: "The route was cancelled before this stop was collected. Reason: Route cancelled.",
        links: stopLinks(KAREN),
      })
      assert.equal(cancelled({ cancelledOn: "2026-11-23" })?.kind, "missed-collection", "a route left uncancelled past its day missed its collections")
      for (const reasonCode of ROUTE_CANCEL_REASON_CODES) {
        const kept = (WORK_KEPT_CANCEL_REASON_CODES as readonly string[]).includes(reasonCode)
        assert.equal(cancelled({ reasonCode })?.kind, kept ? undefined : "missed-collection", reasonCode)
      }
      assert.equal(cancelled({ reasonCode: null })?.kind, "missed-collection", "a route cancelled before the codes says nothing of the work, so it was lost")
    })

    test("a route cancelled before its day misses nothing: the stops are the office's to plan again", () => {
      // The issue's case: a route of 19 January cancelled two months ahead.
      assert.equal(cancelled({ cancelledOn: DAY, serviceDate: "2027-01-19", operatingDate: "2027-01-19" }), undefined)
      assert.equal(cancelled({ cancelledOn: "2026-11-18" }), undefined, "the day before is before")
      assert.equal(cancelled({ cancelledOn: "2026-11-18" }, { service: "wash" }), undefined, "a work order on it is not done yet either, so no task to book it again")
    })

    test("the route's day is the earlier of its service date and the operating date the office moved it to", () => {
      // Moved earlier: cancelled on the day it was to be driven, before the day the collection was due.
      assert.equal(cancelled({ cancelledOn: DAY, serviceDate: "2026-11-20", operatingDate: DAY })?.kind, "missed-collection")
      // Moved later: the day the collection was due has passed, though the route was to be driven later still.
      assert.equal(cancelled({ cancelledOn: DAY, serviceDate: "2026-11-18", operatingDate: "2026-11-21" })?.kind, "missed-collection")
      assert.equal(cancelled({ cancelledOn: DAY, serviceDate: "2026-11-20", operatingDate: "2026-11-21" }), undefined)
    })

    test("the codes that keep the work are the duplicate and the merge, each of the office's codes; on one, nothing whatever the day", () => {
      assert.deepEqual(WORK_KEPT_CANCEL_REASON_CODES, ["duplicate", "merged"])
      for (const reasonCode of WORK_KEPT_CANCEL_REASON_CODES) {
        assert.ok((OFFICE_CANCEL_REASON_CODES as readonly string[]).includes(reasonCode), reasonCode)
        assert.equal(cancelled({ reasonCode, cancelledOn: "2026-11-23" }), undefined, `${reasonCode}, after the day`)
        assert.equal(cancelled({ reasonCode }, { service: "repair" }), undefined, `${reasonCode}, a work order`)
      }
    })

    test("a cancellation the worker could not read is taken as due, and the route's end is never judged by a cancellation", () => {
      assert.equal(ticketFor(pickupEvent("pickup-skipped", { reason: "route-cancelled" }))?.kind, "missed-collection", "the rule before #672")
      const ahead: RouteCancellationFacts = { cancelledOn: DAY, serviceDate: "2027-01-19", operatingDate: "2027-01-19", reasonCode: "duplicate" }
      assert.equal(ticketFor(pickupEvent("pickup-skipped", { reason: "route-ended", cancellation: ahead }))?.kind, "missed-collection")
      assert.equal(skipMisses("route-ended", ahead), true)
      assert.equal(skipMisses("route-cancelled", ahead), false)
      assert.equal(skipMisses("route-cancelled", undefined), true)
      for (const reason of PICKUP_REASONS) if (!(CLOSING_REASONS as readonly string[]).includes(reason)) assert.equal(skipMisses(reason, undefined), false, reason)
      assert.equal(skipMisses(null, undefined), false)
    })
  })

  test("a reported problem is a medium reported-problem, on the stop it named or on the route, with the reason and the note", () => {
    for (const reason of PICKUP_REASONS) {
      assert.deepEqual(ticketFor(pickupEvent("pickup-problem-reported", { reason, note: "Road closed" })), {
        kind: "reported-problem",
        priority: "medium",
        source: "driver-app",
        subject: `Problem reported: ${PICKUP_REASON_LABELS[reason]} at BIN-82014`,
        description: `The driver reported a problem. Reason: ${PICKUP_REASON_LABELS[reason]}. Note: Road closed`,
        links: stopLinks(MADS),
      })
    }
    // On the route: no stop, so no container and no place either — §3's "container and place then" — and no customer or agreement, and the subject names no place.
    assert.deepEqual(ticketFor(routeProblem({ reason: "safety", note: "Road closed" })), {
      kind: "reported-problem",
      priority: "medium",
      source: "driver-app",
      subject: "Problem reported: Safety",
      description: "The driver reported a problem. Reason: Safety. Note: Road closed",
      links: { routeId: ROUTE, pickupId: null, containerId: null, propertyId: null, sharedCollectionPointId: null, driverId: MADS, customerId: null, agreementId: null },
    })
    assert.equal(ticketFor(routeProblem({ actualDriverId: null }))?.links.driverId, null, "a route nobody started has nobody's problem")
    // Named a stop, the three travel with it.
    assert.deepEqual(ticketFor(pickupEvent("pickup-problem-reported", { sharedCollectionPointId: "point" }))?.links, { ...stopLinks(MADS), sharedCollectionPointId: "point" })
  })

  test("a rejected command is a low rejected-command of the driver's, naming the route and the pickup where the receipt has them", () => {
    assert.deepEqual(ticketFor(rejection()), {
      kind: "rejected-command",
      priority: "low",
      source: "driver-app",
      subject: "Rejected command: Pickup 12 is already completed",
      description: "The driver's device sent a command the server refused. Note: Pickup 12 is already completed",
      links: { routeId: ROUTE, pickupId: PICKUP, containerId: null, propertyId: null, sharedCollectionPointId: null, driverId: MADS, customerId: null, agreementId: null },
    })
    // A command refused because no such route is assigned to the driver names no route and no pickup, and is still the driver's case.
    const noRoute = ticketFor(rejection({ routeId: null, pickupId: null, detail: "No route x assigned to this driver" }))
    assert.deepEqual(noRoute?.links, { routeId: null, pickupId: null, containerId: null, propertyId: null, sharedCollectionPointId: null, driverId: MADS, customerId: null, agreementId: null })
  })

  test("a refused record-positions is no case: the phone's batch that reached the door after the route ended opens nothing (#719)", () => {
    assert.equal(ticketFor(rejection({ command: "record-positions", pickupId: null, detail: "Route RC-1041 is not active" })), undefined)
    assert.equal(ticketFor(rejection({ command: "record-positions", pickupId: null, detail: "Before the session started" })), undefined, "whatever the door answered it")
    assert.equal(ticketFor(rejection({ command: "end-route", pickupId: null, detail: "Route RC-1041 is not active" }))?.kind, "rejected-command", "a command the driver tapped is still the driver's case")
  })

  test("every other kind is news and not a case: the route's own events, the completions, the corrections and the unloads answer nothing", () => {
    const cases: OutboxKind[] = []
    for (const kind of OUTBOX_KINDS) {
      const event: EventFacts = (PICKUP_EVENT_KINDS as readonly string[]).includes(kind)
        ? pickupEvent(kind as PickupEventKind, { reason: "route-ended", note: "x" })
        : kind === "command-rejected"
          ? rejection()
          : kind === "route-problem-reported"
            ? routeProblem()
            : ({ kind } as EventFacts)
      if (ticketFor(event) !== undefined) cases.push(kind)
    }
    assert.deepEqual(cases, ["route-problem-reported", "pickup-failed", "pickup-skipped", "pickup-problem-reported", "command-rejected"], "these five are cases, and every other kind is news")
    // A completed or corrected pickup answers nothing whatever its reason.
    for (const kind of ["pickup-completed", "pickup-corrected"] as const) {
      for (const reason of [...PICKUP_REASONS, null] as (PickupReason | null)[]) assert.equal(ticketFor(pickupEvent(kind, { reason })), undefined, `${kind} ${reason}`)
    }
  })

  test("the subjects and the description are spelled from what the worker found, each part left out where it found nothing", () => {
    assert.equal(missedCollectionSubject("BIN-82014", "Parkvej 18"), "Missed collection: BIN-82014 at Parkvej 18")
    assert.equal(missedCollectionSubject("BIN-82014", null), "Missed collection: BIN-82014")
    assert.equal(missedCollectionSubject(null, "Parkvej 18"), "Missed collection at Parkvej 18")
    assert.equal(missedCollectionSubject(null, null), "Missed collection")
    assert.equal(reportedProblemSubject("inaccessible", "BIN-82014", "Parkvej 18"), "Problem reported: Inaccessible at BIN-82014")
    assert.equal(reportedProblemSubject("inaccessible", null, "Parkvej 18"), "Problem reported: Inaccessible at Parkvej 18")
    assert.equal(reportedProblemSubject(null, null, null), "Problem reported")
    assert.equal(rejectedCommandSubject("Route RC-1042 is not active"), "Rejected command: Route RC-1042 is not active")
    assert.equal(described("The driver could not collect this stop", "inaccessible", "Gate locked"), "The driver could not collect this stop. Reason: Inaccessible. Note: Gate locked")
    assert.equal(described("The driver could not collect this stop", "inaccessible", null), "The driver could not collect this stop. Reason: Inaccessible.")
    assert.equal(described("The driver could not collect this stop", null, null), "The driver could not collect this stop.")
  })

  test("a reason reads as its label, never its token: a hyphenated system reason and the driver's own words alike", () => {
    assert.equal(reportedProblemSubject("not-presented", "BIN-82014", null), "Problem reported: Not presented at BIN-82014")
    assert.equal(described("The driver could not collect this stop", "capacity", null), "The driver could not collect this stop. Reason: Over capacity.")
    for (const reason of PICKUP_REASONS) assert.doesNotMatch(PICKUP_REASON_LABELS[reason], /-/, reason)
  })

  test("a subject is cut to the wire's Label bound — at the last space with an ellipsis where a word would otherwise be cut in half — and a short one is left alone", () => {
    const words = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" ")
    assert.equal(words.length > 500, true)
    const cut = rejectedCommandSubject(words)
    assert.equal(cut.length <= LABEL_MAX, true)
    assert.equal(cut.endsWith("…"), true)
    assert.match(cut, /^Rejected command: word0 word1 .*\S…$/, "cut at a space, so the ellipsis follows a whole word")
    assert.equal(words.startsWith(cut.slice("Rejected command: ".length, -1)), true, "what stands before the ellipsis is the detail's own head")
    // A detail that is one long token: the only space is the prefix's, in the head's first half, so the head is kept to a character before the bound rather than cut back to "Rejected command:".
    const token = rejectedCommandSubject("x".repeat(500))
    assert.equal(token, `Rejected command: ${"x".repeat(LABEL_MAX - 1 - "Rejected command: ".length)}…`)
    assert.equal(token.length, LABEL_MAX)
    // Exactly the bound is whole; one over is cut.
    assert.equal(boundedSubject("z".repeat(LABEL_MAX)), "z".repeat(LABEL_MAX))
    assert.equal(boundedSubject("z".repeat(LABEL_MAX + 1)), `${"z".repeat(LABEL_MAX - 1)}…`)
    // Every door is bounded: the three builders and the draft.
    assert.equal(missedCollectionSubject("B".repeat(300), "Parkvej 18").length, LABEL_MAX)
    assert.equal(reportedProblemSubject("other", null, "A".repeat(300)).length, LABEL_MAX)
    assert.equal(ticketFor(rejection({ detail: words }))?.subject, cut)
    assert.equal(ticketFor(rejection({ detail: words }))?.description, `The driver's device sent a command the server refused. Note: ${words}`, "the description keeps a detail that fits its own bound")
  })

  test("a description is cut to the wire's Paragraph bound the same way, and a short one is left alone", () => {
    assert.equal(boundedDescription("z".repeat(PARAGRAPH_MAX)), "z".repeat(PARAGRAPH_MAX))
    assert.equal(boundedDescription("z".repeat(PARAGRAPH_MAX + 1)), `${"z".repeat(PARAGRAPH_MAX - 1)}…`)
    const words = Array.from({ length: 800 }, (_, i) => `word${i}`).join(" ")
    assert.equal(words.length > 5000, true)
    const cut = ticketFor(rejection({ detail: words }))?.description ?? ""
    assert.equal(cut.length <= PARAGRAPH_MAX, true)
    assert.match(cut, /^The driver's device sent a command the server refused\. Note: word0 word1 .*\S…$/, "cut at a space, so the ellipsis follows a whole word")
    assert.equal(ticketFor(rejection({ detail: "Pickup 12 is already completed" }))?.description, "The driver's device sent a command the server refused. Note: Pickup 12 is already completed")
  })
})
