// What the route screen shows one stop at a time (stop-view.ts): the steps of
// a route and the next one, and the words of a stop, its job and its end.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { DriverRouteDetail } from "@waste/contracts/driver-commands"

import type { QueueEntry } from "../command-queue"
import { finishedNote, nextStep, outcomesLine, phoneNumberIn, routeSteps, splitAddress, stopChips, stopJobs, stopsLeft } from "../stop-view"
import { pickup, pickupId, ROUTE_ID, routeDetail, STATION_ID } from "../testing/driver-fixtures"

const NONE = new Set<string>()
const at = (minute: number) => `2027-01-15T08:${String(minute).padStart(2, "0")}:00.000Z`
const unloadsAfter = (...stops: number[]) => ({ unloads: stops.map((n) => ({ afterPickupId: pickupId(n), unloadingStationId: STATION_ID })) }) as unknown as DriverRouteDetail["activePlan"]
const taken = (id: string, refusal: object | null = null) => ({ id, refusal }) as unknown as DriverRouteDetail["unloads"][number]
const unloading = (id: string, refusal?: object) => ({ owner: "mads", state: "ready", command: { id, kind: "record-unload", routeId: ROUTE_ID, occurredAt: at(0), deviceId: "x", body: { netKg: 10, ...(refusal === undefined ? {} : { refusal }) } } }) as unknown as QueueEntry
const nextKey = (route: DriverRouteDetail, waiting: QueueEntry[] = []) => nextStep(routeSteps(route, waiting), NONE)?.key ?? null

describe("a route's steps", () => {
  const done = (n: number, minute: number) => pickup(n, { status: "completed", outcomeAt: at(minute) })

  test("number the stops alone, and the next is the first not done", () => {
    const route = routeDetail({ pickups: [done(1, 1), pickup(2), pickup(3)], activePlan: unloadsAfter(1) })
    assert.deepEqual(routeSteps(route, []).map((step) => (step.kind === "stop" ? [step.number, step.done] : ["unload", step.done])), [[1, true], ["unload", false], [2, false], [3, false]])
    assert.equal(nextKey(route), "unload-1")
    assert.equal(nextKey(routeDetail({ pickups: [done(1, 1)] })), null)
  })

  test("an unload on the way is done once a station took a load, counted once while its read and its queue both carry it; a refused load is still on board", () => {
    const route = routeDetail({ pickups: [done(1, 1), done(2, 2), pickup(3)], activePlan: unloadsAfter(1, 2), unloads: [taken("a")] })
    assert.equal(nextKey(routeDetail({ ...route, pickups: [done(1, 1), pickup(2), pickup(3)] })), pickupId(2))
    assert.equal(nextKey(routeDetail({ ...route, pickups: [done(1, 1), pickup(2), pickup(3)], unloads: [] }), [unloading("a")]), pickupId(2))
    assert.equal(nextKey(route, [unloading("a")]), "unload-2")
    assert.equal(nextKey(route, [unloading("b")]), pickupId(3))
    assert.equal(nextKey(routeDetail({ ...route, unloads: [taken("a"), taken("b", { reason: "other" })] }), [unloading("c", { reason: "other" })]), "unload-2")
  })

  test("an unload the driver drove past is behind them: a later stop decided after the one it follows, not one done out of order before it", () => {
    const plan = unloadsAfter(1)
    assert.equal(nextKey(routeDetail({ pickups: [done(1, 5), done(2, 9), pickup(3)], activePlan: plan })), pickupId(3))
    assert.equal(nextKey(routeDetail({ pickups: [done(1, 5), done(2, 2), pickup(3)], activePlan: plan })), "unload-1")
    const removed = pickup(2, { status: "skipped", reason: "removed-by-dispatcher", outcomeAt: at(9) })
    assert.equal(nextKey(routeDetail({ pickups: [done(1, 5), removed, pickup(3)], activePlan: plan })), "unload-1", "the office took it off; the driver went nowhere")
  })

  test("a stop the server refused an outcome of is not next again while there is another", () => {
    const steps = routeSteps(routeDetail({ pickups: [pickup(1), pickup(2)] }), [])
    assert.equal(nextStep(steps, new Set([pickupId(1)]))?.key, pickupId(2))
    assert.equal(nextStep(steps, new Set([pickupId(1), pickupId(2)]))?.key, pickupId(1))
  })
})

describe("the words of a stop", () => {
  test("its street apart from its place, and a point left whole", () => {
    assert.deepEqual(splitAddress("Strandvejen 1, 2100 København Ø"), { street: "Strandvejen 1", place: "2100 København Ø" })
    assert.deepEqual(splitAddress("Strandvejen 1, st. tv, 2100 København Ø"), { street: "Strandvejen 1", place: "st. tv, 2100 København Ø" })
    assert.deepEqual(splitAddress("55.67610, 12.56830"), { street: "55.67610, 12.56830", place: null })
    assert.deepEqual(splitAddress("Strandvejen 1"), { street: "Strandvejen 1", place: null })
  })

  test("the phone number in the note, however it is grouped, and never a code, a date or an amount", () => {
    for (const [note, number] of [
      ["Ring 20 30 40 50 first", "20304050"],
      ["Call 2030 4050.", "20304050"],
      ["tlf.20304050", "20304050"],
      ["Porter: +45 20 30 40 50", "+4520304050"],
      ["Call 01012345678", "01012345678"],
      ["Gate code 4711", null],
      ["Closed from 20261224", null],
      ["Closed 24.12.2026 to 02.01.2027", null],
      ["Codes 11 22 33 44", null],
      ["Meter 123456789012", null],
      ["Key 4711 2030 4050", null],
    ] as const)
      assert.equal(phoneNumberIn(note), number, note)
  })

  test("its job where it is more than a collection: a work order by its service, an office emptying beside generation's its extra emptying (O3 of #290)", () => {
    const collected = pickup(1)
    const extra = pickup(4, { containerId: collected.containerId, origin: "office" })
    const older = { ...pickup(9), service: undefined } as unknown as typeof collected
    const jobs = stopJobs([collected, extra, pickup(5, { service: "swap", replacementContainerLabel: "BIN-7" }), pickup(6, { service: "wash", containerLabel: null }), pickup(7, { service: "bulky", bulkyItems: [{ description: "Sofa", quantity: 1 }, { description: "Chair", quantity: 2 }] }), pickup(8, { origin: "office" }), older])
    assert.deepEqual([...jobs.keys()], [4, 5, 6, 7].map(pickupId), "a collection, an office emptying nothing else empties, and a stop from before the service have none")
    assert.equal(jobs.get(pickupId(4))?.title, "Extra emptying")
    assert.deepEqual(jobs.get(pickupId(5))?.rows, [{ label: "Bring", value: "BIN-7" }, { label: "Take away", value: "BIN-91005" }])
    assert.deepEqual(jobs.get(pickupId(6))?.rows, [{ label: "Container", value: "No container at this stop" }])
    assert.deepEqual(jobs.get(pickupId(7))?.items, ["Sofa", "2 × Chair"])
    // Beside a stop the dispatcher took off, the office's emptying is the collection.
    assert.equal(stopJobs([pickup(1, { status: "skipped", reason: "removed-by-dispatcher" }), extra]).size, 0)
  })

  test("two chips at the most, one found overflowing before the others", () => {
    const labels = (...given: Parameters<typeof stopChips>) => stopChips(...given).map((chip) => chip.label)
    assert.deepEqual(labels(pickup(1), undefined), ["Residual", "BIN-91001"])
    assert.deepEqual(labels(pickup(1, { fill: "half" }), undefined), ["Residual", "BIN-91001"])
    assert.deepEqual(stopChips(pickup(1, { fill: "overflowing" }), undefined), [{ label: "Overflowing", alert: true }, { label: "Residual", alert: false }])
    assert.deepEqual(labels(pickup(1), stopJobs([pickup(1, { service: "wash" })]).get(pickupId(1))), ["Residual"], "the job's card names the container")
  })

  test("how it stands, and how the route does", () => {
    assert.equal(finishedNote(pickup(1, { status: "completed" })), "Completed. Ask the office to correct it.")
    assert.equal(finishedNote(pickup(1, { status: "skipped", reason: "not-presented" })), "Skipped · Not presented. Ask the office to correct it.")
    const progress = { planned: 1, completed: 8, skipped: 1, failed: 0, total: 10, fraction: 0.9 }
    assert.equal(stopsLeft(progress), "1 stop left")
    assert.equal(outcomesLine(progress), "8 completed, 1 skipped")
  })
})
