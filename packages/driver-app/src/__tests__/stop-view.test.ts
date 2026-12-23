// What the route screen shows one stop at a time (stop-view.ts): the steps of
// a route and the next one, and the words of a stop, its job and its end.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { DriverRouteDetail } from "@waste/contracts/driver-commands"

import type { QueueEntry } from "../command-queue"
import { actionLine, bringLine, discardQuestion, finishedNote, isJobRoute, nextStep, noteToDriver, outcomeChips, outcomeLine, outcomesLine, phoneNumberIn, recordedAt, routeSteps, sendingLine, splitAddress, stopChips, stopJobs, stopLine, stopLines, stopsClosed, stopsLeft, tankNote, volumeLine, weightLine, whenLine } from "../stop-view"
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

  test("a number that stands by itself after the note is the button's alone", () => {
    assert.deepEqual(noteToDriver("Ring if the gate is locked. 20 31 45 67"), { text: "Ring if the gate is locked.", call: "20314567" })
    for (const note of ["Ring 20 31 45 67 if the gate is locked.", "Lid is broken. Call 20 31 45 67", "20 31 45 67"]) assert.deepEqual(noteToDriver(note), { text: note, call: "20314567" })
    assert.deepEqual(noteToDriver("Gate code 4711."), { text: "Gate code 4711.", call: null })
  })

  test("its job where it is more than a collection: a work order by its service, an office emptying beside generation's its extra emptying (O3 of #290)", () => {
    const collected = pickup(1)
    const extra = pickup(4, { containerId: collected.containerId, origin: "office" })
    const older = { ...pickup(9), service: undefined } as unknown as typeof collected
    const jobs = stopJobs([collected, extra, pickup(5, { service: "swap", replacementContainerLabel: "BIN-7", replacementContainerSize: { name: "660 L four-wheeled", volumeLitres: null } }), pickup(6, { service: "wash", containerLabel: null, containerSize: null }), pickup(7, { service: "bulky", bulkyItems: [{ description: "Sofa", quantity: 1 }, { description: "Chair", quantity: 2 }] }), pickup(8, { origin: "office" }), older])
    assert.deepEqual([...jobs.keys()], [4, 5, 6, 7].map(pickupId), "a collection, an office emptying nothing else empties, and a stop from before the service have none")
    assert.equal(jobs.get(pickupId(4))?.title, "Extra emptying")
    assert.deepEqual(jobs.get(pickupId(5))?.rows, [{ label: "Bring", value: "BIN-7" }, { label: "Take away", value: "BIN-91005" }, { label: "Size", value: "660 L four-wheeled, residual" }])
    assert.deepEqual(jobs.get(pickupId(6))?.rows, [])
    assert.deepEqual([5, 6].map((n) => jobs.get(pickupId(n))?.noContainer), [false, true])
    assert.deepEqual(jobs.get(pickupId(7))?.items, ["1 Sofa", "2 Chair"])
    // Beside a stop the dispatcher took off, the office's emptying is the collection.
    assert.equal(stopJobs([pickup(1, { status: "skipped", reason: "removed-by-dispatcher" }), extra]).size, 0)
  })

  test("two chips at the most, one found overflowing before the others", () => {
    const labels = (...given: Parameters<typeof stopChips>) => stopChips(...given).map((chip) => chip.label)
    assert.deepEqual(labels(pickup(1), undefined), ["Residual", "BIN-91001"])
    assert.deepEqual(labels(pickup(1, { fill: "half" }), undefined), ["Residual", "BIN-91001"])
    assert.deepEqual(stopChips(pickup(1, { fill: "overflowing" }), undefined), [{ label: "Overflowing", tone: "alert" }, { label: "Residual", tone: "plain" }])
    assert.deepEqual(labels(pickup(1), stopJobs([pickup(1, { service: "wash" })]).get(pickupId(1))), [], "the job's card says both")
    assert.deepEqual(labels(pickup(1, { service: "wash", fill: "overflowing" }), stopJobs([pickup(1, { service: "wash" })]).get(pickupId(1))), ["Overflowing"])
  })

  test("a repair says what is broken in place of a size, as an API from before both does", () => {
    const repair = pickup(1, { service: "repair", fault: "The hinge on the lid is broken." })
    assert.deepEqual(stopJobs([repair]).get(pickupId(1))?.rows, [{ label: "Container", value: "BIN-91001" }])
    assert.equal(stopJobs([repair]).get(pickupId(1))?.fault, "The hinge on the lid is broken.")
    const older = { ...pickup(2, { service: "deliver" }), containerSize: undefined, fault: undefined } as unknown as typeof repair
    assert.deepEqual(stopJobs([older]).get(pickupId(2)), { kind: "deliver", title: "Deliver a container", chip: "Deliver", rows: [{ label: "Bring", value: "BIN-91002" }], noContainer: false, items: [], fault: null })
  })

  test("a line beneath its street in the list: its place, its job, or what became of it, also where two stops share an address", () => {
    const shared = "Istedgade 79, 1650 København V"
    const stops = [
      pickup(1),
      pickup(2, { address: shared }),
      pickup(3, { address: shared }),
      pickup(4, { service: "deliver", containerLabel: "BIN-93304" }),
      pickup(5, { service: "bulky", containerId: null, containerLabel: null, containerSize: null, bulkyItems: [{ description: "Sofa", quantity: 1 }, { description: "Chair", quantity: 2 }] }),
      pickup(6, { service: "clear", containerId: null, containerLabel: null, containerSize: null }),
      pickup(7, { service: "repair" }),
      pickup(8, { status: "skipped", reason: "not-presented" }),
      pickup(9, { service: "swap", replacementContainerLabel: "BIN-93310" }),
    ]
    const jobs = stopJobs(stops)
    assert.deepEqual([...stopLines(stops, jobs).values()], ["2100 København Ø", "1650 København V", "1650 København V", "Bring BIN-93304", "2 kinds of items", "No container", "BIN-91007", "Skipped, not presented", "Bring BIN-93310"])
    assert.equal(bringLine(stops, jobs), "Bring 2 containers: BIN-93304 and BIN-93310.")
    assert.equal(bringLine([pickup(1)], stopJobs([pickup(1)])), null)
    assert.equal(isJobRoute(stops), false, "a route that collects too is not one of jobs alone")
    assert.equal(isJobRoute([pickup(1, { service: "deliver" }), pickup(2, { origin: "office" })]), true, "the office's own emptying is one of its jobs")
    assert.equal(isJobRoute([pickup(1, { origin: "office" })]), false)
    assert.equal(isJobRoute([]), false)
  })

  test("what was added to it, the last weight standing, and how many things that is", () => {
    const proof = (id: string, kind: "weight" | "volume" | "photo" | "note" | "problem", weightKg: number | null = null, volumeLitres: number | null = null) => ({ id, kind, weightKg, volumeLitres })
    assert.deepEqual(recordedAt(pickup(1)), { count: 0 })
    const stop = pickup(1, { fill: "half", recorded: [proof("a", "weight", 90), proof("b", "weight", 120), proof("c", "photo"), proof("d", "photo"), proof("e", "note"), proof("f", "problem"), proof("g", "volume", null, 1800)] })
    assert.deepEqual(recordedAt(stop), { weight: "120 kg", volume: "1800 L", fill: "Half full", photo: "2 photos", note: "1 note", count: 6 })
    assert.deepEqual(stopChips(stop, undefined), [{ label: "Problem reported", tone: "alert" }, { label: "Residual", tone: "plain" }])
  })

  test("its tank, and an action that waits", () => {
    assert.equal(tankNote({ kind: "septic-tank", volumeLitres: 3000, outlet: "soakaway" }), "Septic tank, 3000 L. Outlet to a soakaway.")
    const waits = (kind: string, n: number) => ({ owner: "mads", state: "ready", command: { id: `${kind}-${n}`, kind, routeId: ROUTE_ID, occurredAt: at(2), deviceId: "x", body: { pickupId: pickupId(n) } } }) as unknown as QueueEntry
    assert.equal(actionLine(waits("complete-pickup", 2), 2, "Europe/Copenhagen"), "Stop 2, completed at 09:02")
    assert.equal(actionLine(waits("pause", 2), undefined, "Europe/Copenhagen"), "Pause route at 09:02")
    const numberOf = (id: string) => (id === pickupId(4) ? 4 : 5)
    assert.equal(sendingLine([waits("arrive", 4), waits("complete-pickup", 4)], numberOf), "Sending stop 4")
    assert.equal(sendingLine([waits("arrive", 4), waits("arrive", 5)], numberOf), "Sending 2 actions")
  })

  test("how it stands, and how the route does", () => {
    assert.equal(finishedNote(pickup(1, { status: "completed" })), "Completed. Ask the office to correct it.")
    assert.equal(finishedNote(pickup(1, { status: "skipped", reason: "not-presented" })), null, "its chips say it")
    assert.equal(outcomeLine(pickup(1, { status: "skipped", reason: "not-presented" })), "Skipped, not presented")
    const failed = pickup(1, { status: "failed", reason: "contamination" })
    assert.equal(finishedNote(failed), "The office has a ticket for this stop.")
    assert.deepEqual(stopChips(failed, undefined), [{ label: "Failed", tone: "refused" }, { label: "Contamination", tone: "plain" }])
    const progress = { planned: 1, completed: 8, skipped: 1, failed: 0, total: 10, fraction: 0.9 }
    assert.equal(stopsLeft(progress), "1 stop left")
    assert.equal(outcomesLine(progress), "8 completed, 1 skipped")
    assert.deepEqual(outcomeChips(progress).map((chip) => chip.label), ["8 completed", "1 skipped"])
    assert.equal(whenLine("2026-12-20", "06:00:00"), "Sunday 20 December, 06:00")
  })
})

test("a page over a stop names it by its street, or by what is weighed or pumped there", () => {
  const stop = pickup(2)
  assert.equal(stopLine(stop, 2), "Stop 2, Strandvejen 2")
  assert.equal(weightLine({ ...stop, containerLabel: "BIN-91002" }, 2), "Stop 2, BIN-91002")
  assert.equal(weightLine({ containerLabel: null, wasteFractionName: "Residual" }, 2), "Stop 2, residual")
  assert.equal(volumeLine({ ...stop, tank: { kind: "holding-tank", volumeLitres: 6000, outlet: "none" } }, 2), "Stop 2, holding tank 6000 L")
  assert.equal(volumeLine({ ...stop, tank: null }, 2), "Stop 2, Strandvejen 2")
})

test("an early end names the next three stops it closes, the last of them counting the rest", () => {
  const closed = (total: number) => {
    const pickups = [pickup(1, { status: "completed" }), ...Array.from({ length: total }, (_, index) => pickup(index + 2))]
    return stopsClosed(routeSteps(routeDetail({ pickups }), []), new Map(pickups.map((stop) => [stop.id, "line"]))).map(({ step, line }) => [step.number, line])
  }
  assert.deepEqual(closed(5), [[2, "line"], [3, "line"], [4, "And 2 more after it"]])
  assert.deepEqual(closed(3), [[2, "line"], [3, "line"], [4, "line"]])
  assert.deepEqual(closed(0), [])
})

test("giving up what waits is asked in its number", () => {
  assert.deepEqual(discardQuestion(1), { title: "Discard this action?", sub: "It will never be sent. This cannot be undone." })
  assert.deepEqual(discardQuestion(2), { title: "Discard 2 actions?", sub: "They will never be sent. This cannot be undone." })
})
