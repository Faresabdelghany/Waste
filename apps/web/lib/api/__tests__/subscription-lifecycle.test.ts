// A subscription's and an agreement's lifecycle on the wire (#291, slice
// 10c): the actions the agreements module's rows answer another resource to
// — a change of service, a pause written, resumed or cancelled, a
// termination — each the request the API takes, the dialog's days turned
// into the wire's (a pause's and a termination's last day in, the first day
// out on the wire), and a body that cannot be sent refused at its field
// before the API sees it.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Agreement, AgreementTerminated, Subscription, SubscriptionPause, SubscriptionPaused } from "@waste/contracts/agreements"

import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "../records/adapter"
import {
  agreementAdapter,
  agreementsModule,
  CANCEL_PAUSE,
  CHANGE_NAMES_NOTHING,
  CHANGE_SERVICE,
  MOVE_CONTAINERS,
  MOVE_PAUSE,
  PAUSE,
  pauseOutlasts,
  QUANTITY_REFUSAL,
  subscriptionAdapter,
  subscriptionPauses,
  TERMINATE,
} from "../records/agreements"
import { actOnRecord, loaded, type ServerRecordsState } from "../records/server-records"
import { BODY_INVALID, problemSentence } from "../problem"
import { bodyOf, clientOver, json, problem, scripted } from "./scripted-fetch"

const NOW = new Date("2026-10-24T10:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }
const context: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }

const PRODUCT = "01a0d2a4-a280-700a-8000-000000000001"
const OTHER_PRODUCT = "01a0d2a4-a280-700a-8000-000000000002"
const PAUSE_ID = "01a0d2a4-a280-7030-8000-000000000001"
const agreement: Agreement = { id: "01a0d2a4-a280-7012-8000-000000000001", ...STAMPS, projectId: "01a0d2a4-a280-7002-8000-000000000001", number: "AGR-2408", customerId: "01a0d2a4-a280-700b-8000-000000000002", payerCustomerId: "01a0d2a4-a280-700b-8000-000000000002", status: "active", billingCadence: "monthly", currency: "DKK", notes: null, priceListId: null, serviceWindow: null, validFrom: "2026-01-01", validTo: null }
const subscription: Subscription = { id: "01a0d2a4-a280-7013-8000-000000000001", ...STAMPS, projectId: agreement.projectId, agreementId: agreement.id, productId: PRODUCT, propertyId: "01a0d2a4-a280-700c-8000-000000000001", sharedCollectionPointId: null, quantity: 1, validFrom: "2026-01-01", validTo: null }
const pause: SubscriptionPause = { id: PAUSE_ID, ...STAMPS, projectId: agreement.projectId, subscriptionId: subscription.id, validFrom: "2026-11-02", validTo: "2026-11-16" }

const agreementRecord = recordFrom(agreementAdapter, agreement, context)
const subscriptionRecord = recordFrom(subscriptionAdapter, subscription, context)
const current = loaded({ records: [agreementRecord, subscriptionRecord], serverIds: new Map([[agreementRecord.id, agreement.id], [subscriptionRecord.id, subscription.id]]) }, 1)
const state: ServerRecordsState = new Map([["customers.agreements", current]])

/** One action on one row against a scripted API, answering what the API answered and what it was asked. */
async function act(record: typeof agreementRecord, name: string, input: Record<string, unknown>, answer: unknown) {
  const { fetch, calls } = scripted([() => json(answer, 200)])
  const outcome = await actOnRecord(clientOver(fetch), agreementsModule, current, record, name, input, { state, now: NOW })
  return { outcome, calls }
}
const sent = (calls: { url: string; init: RequestInit }[]) => calls.map((call) => [call.init.method, call.url.replace("http://api.test", ""), bodyOf(call)])

describe("a change of service", () => {
  test("is the change command on the subscription: its first day, and the product or the quantity, a blank field the subscription's own", async () => {
    const replacement: Subscription = { ...subscription, id: "01a0d2a4-a280-7013-8000-000000000002", quantity: 2, validFrom: "2026-11-01" }
    const { outcome, calls } = await act(subscriptionRecord, CHANGE_SERVICE, { from: "2026-11-01", productId: "", quantity: "2" }, replacement)
    assert.deepEqual(sent(calls), [["POST", `/subscriptions/${subscription.id}/change`, { on: "2026-11-01", quantity: 2 }]])
    assert.deepEqual(outcome, { kind: "done", answer: replacement })
    const product = await act(subscriptionRecord, CHANGE_SERVICE, { from: "2026-11-01", productId: `product-${OTHER_PRODUCT}`, quantity: "" }, replacement)
    assert.deepEqual(sent(product.calls), [["POST", `/subscriptions/${subscription.id}/change`, { on: "2026-11-01", productId: OTHER_PRODUCT }]], "a product by the row it names")
  })

  test("is refused at its field before the API sees it: no first day, nothing named, a quantity that is not a whole number", async () => {
    for (const [input, path, message] of [
      [{ quantity: "2" }, "from", "Pick the first day of the new service"],
      [{ from: "2026-11-01" }, "productId", CHANGE_NAMES_NOTHING],
      [{ from: "2026-11-01", quantity: "0" }, "quantity", QUANTITY_REFUSAL],
    ] as const) {
      const { outcome, calls } = await act(subscriptionRecord, CHANGE_SERVICE, input, {})
      assert.equal(calls.length, 0, JSON.stringify(input))
      assert.equal(outcome.kind, "refused")
      if (outcome.kind === "refused") assert.deepEqual(outcome.problem.errors, [{ path, message }])
    }
  })
})

describe("a pause", () => {
  test("is written under the subscription from its first day through its last, the wire's end the day after; blank, until it is resumed", async () => {
    const answer: SubscriptionPaused = { pause, stopsToRemove: [] }
    const bounded = await act(subscriptionRecord, PAUSE, { from: "2026-11-02", lastDay: "2026-11-15" }, answer)
    assert.deepEqual(sent(bounded.calls), [["POST", `/subscriptions/${subscription.id}/pauses`, { validFrom: "2026-11-02", validTo: "2026-11-16" }]])
    assert.deepEqual(bounded.outcome, { kind: "done", answer })
    const open = await act(subscriptionRecord, PAUSE, { from: "2026-11-02", lastDay: "" }, answer)
    assert.deepEqual(sent(open.calls), [["POST", `/subscriptions/${subscription.id}/pauses`, { validFrom: "2026-11-02" }]])
  })

  test("is resumed by moving its end to the day collections resume, and cancelled before it begins, each by the pause's own id", async () => {
    const resumed = await act(subscriptionRecord, MOVE_PAUSE, { pauseId: PAUSE_ID, resumeOn: "2026-11-09" }, { pause: { ...pause, validTo: "2026-11-09" }, stopsToRemove: [] })
    assert.deepEqual(sent(resumed.calls), [["PATCH", `/subscription-pauses/${PAUSE_ID}`, { validTo: "2026-11-09" }]])
    const cancelled = await act(subscriptionRecord, CANCEL_PAUSE, { pauseId: PAUSE_ID }, pause)
    assert.deepEqual(sent(cancelled.calls), [["POST", `/subscription-pauses/${PAUSE_ID}/cancel`, {}]])
    const nameless = await act(subscriptionRecord, MOVE_PAUSE, { resumeOn: "2026-11-09" }, {})
    assert.equal(nameless.calls.length, 0)
  })

  test("of a subscription that ends is refused at its field when it would outlast it, as the API would by the wire's validTo", async () => {
    const ending = recordFrom(subscriptionAdapter, { ...subscription, validTo: "2027-01-01" }, context)
    for (const [input, path] of [
      [{ from: "2026-12-20", lastDay: "" }, "lastDay"],
      [{ from: "2026-12-20", lastDay: "2027-01-01" }, "lastDay"],
      [{ from: "2027-01-01", lastDay: "2027-01-02" }, "from"],
    ] as const) {
      const { outcome, calls } = await act(ending, PAUSE, input, {})
      assert.equal(calls.length, 0, JSON.stringify(input))
      assert.equal(outcome.kind, "refused")
      if (outcome.kind === "refused") assert.deepEqual(outcome.problem.errors, [{ path, message: pauseOutlasts("2026-12-31") }])
    }
    const answer: SubscriptionPaused = { pause, stopsToRemove: [] }
    const onItsLastDay = await act(ending, PAUSE, { from: "2026-12-20", lastDay: "2026-12-31" }, answer)
    assert.deepEqual(sent(onItsLastDay.calls), [["POST", `/subscriptions/${subscription.id}/pauses`, { validFrom: "2026-12-20", validTo: "2027-01-01" }]], "through the subscription's last day")
  })

  test("of a subscription is listed by the subscription", async () => {
    const { fetch, calls } = scripted([() => json({ items: [pause], nextCursor: null })])
    assert.deepEqual(await subscriptionPauses(clientOver(fetch), subscription.id), [pause])
    assert.match(calls[0].url, new RegExp(`/subscription-pauses\\?limit=\\d+&subscriptionId=${subscription.id}$`))
  })
})

describe("a termination", () => {
  test("is the terminate command on the agreement: its last day in, the wire's day the one after; the answer carries the stops left to remove", async () => {
    const answer: AgreementTerminated = { agreement: { ...agreement, validTo: "2027-01-01" }, stopsToRemove: [{ routeId: "r1", routeLabel: "RC-1042", operatingDate: "2027-01-04", pickupId: "p1", containerId: "c1" }] }
    const { outcome, calls } = await act(agreementRecord, TERMINATE, { lastDay: "2026-12-31" }, answer)
    assert.deepEqual(sent(calls), [["POST", `/agreements/${agreement.id}/terminate`, { on: "2027-01-01" }]])
    assert.deepEqual(outcome, { kind: "done", answer })
    const undated = await act(agreementRecord, TERMINATE, {}, answer)
    assert.equal(undated.calls.length, 0)
  })

  test("refused by the API at the wire's day is told by the form's field, the last day of service, not the wire's name", async () => {
    const { fetch } = scripted([() => problem(400, BODY_INVALID, [{ path: "on", message: "After the agreement's first day and before its end" }])])
    const outcome = await actOnRecord(clientOver(fetch), agreementsModule, current, agreementRecord, TERMINATE, { lastDay: "2026-08-01" }, { state, now: NOW })
    assert.equal(outcome.kind, "refused")
    if (outcome.kind === "refused") assert.equal(problemSentence(outcome.problem), "Last day of service: After the agreement's first day and before its end")
    const undated = await act(agreementRecord, TERMINATE, {}, {})
    assert.equal(undated.outcome.kind === "refused" ? problemSentence(undated.outcome.problem) : undated.outcome.kind, "Last day of service: Pick the agreement's last day")
  })

  test("a pause refused at the wire's period is told by the pause form's fields", async () => {
    const { fetch } = scripted([() => problem(400, BODY_INVALID, [{ path: "validFrom", message: "Begins today or later" }])])
    const outcome = await actOnRecord(clientOver(fetch), agreementsModule, current, subscriptionRecord, PAUSE, { from: "2026-11-02", lastDay: "" }, { state, now: NOW })
    if (outcome.kind === "refused") assert.equal(problemSentence(outcome.problem), "Paused from: Begins today or later")
    else assert.fail(outcome.kind)
  })
})

describe("a bulk move to another subscription (#771)", () => {
  const TARGET = "01a0d2a4-a280-7013-8000-000000000009"
  const answer = { placements: [] }

  test("is the move-containers command on the subscription or the agreement: the subscription by its server id and the first day under it", async () => {
    const fromSubscription = await act(subscriptionRecord, MOVE_CONTAINERS, { from: "2026-12-14", toSubscriptionId: `subscription-${TARGET}` }, answer)
    assert.deepEqual(sent(fromSubscription.calls), [["POST", `/subscriptions/${subscription.id}/move-containers`, { subscriptionId: TARGET, on: "2026-12-14" }]])
    assert.deepEqual(fromSubscription.outcome, { kind: "done", answer })
    const fromAgreement = await act(agreementRecord, MOVE_CONTAINERS, { from: "2026-12-14", toSubscriptionId: `subscription-${TARGET}` }, answer)
    assert.deepEqual(sent(fromAgreement.calls), [["POST", `/agreements/${agreement.id}/move-containers`, { subscriptionId: TARGET, on: "2026-12-14" }]])
  })

  test("is refused at its field before the API sees it, and the API's refusal is told by the form's fields", async () => {
    const undated = await act(subscriptionRecord, MOVE_CONTAINERS, { toSubscriptionId: `subscription-${TARGET}` }, answer)
    assert.equal(undated.calls.length, 0)
    const unpicked = await act(subscriptionRecord, MOVE_CONTAINERS, { from: "2026-12-14" }, answer)
    assert.equal(unpicked.outcome.kind === "refused" ? problemSentence(unpicked.outcome.problem) : unpicked.outcome.kind, "New subscription: Pick a subscription the API holds")
    const { fetch } = scripted([() => problem(400, BODY_INVALID, [{ path: "subscriptionId", message: "Not at the place BIN-0003 serves; a container that changes place is returned and issued again" }])])
    const outcome = await actOnRecord(clientOver(fetch), agreementsModule, current, subscriptionRecord, MOVE_CONTAINERS, { from: "2026-12-14", toSubscriptionId: `subscription-${TARGET}` }, { state, now: NOW })
    assert.equal(outcome.kind === "refused" ? problemSentence(outcome.problem) : outcome.kind, "New subscription: Not at the place BIN-0003 serves; a container that changes place is returned and issued again")
  })
})
