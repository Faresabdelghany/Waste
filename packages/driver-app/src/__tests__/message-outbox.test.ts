// The driver's unsent words (O24 of #290) over a scripted door and a store
// that outlives the outbox, as the phone's disk outlives the app: kept from
// the press, sent in order under the ids they were first given, tried again
// on the clock and on a new token, and a refused one kept until the driver
// has done something about it.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { DriverRouteMessageCreate } from "@waste/contracts/route-messages"

import { DRAIN_RETRY_MS, REQUEST_TIMEOUT_MS } from "../driver-app"
import { createMessageOutbox, type MessageOutboxStore, type UnsentMessage } from "../message-outbox"
import { eventually, fakeDoor, json, NOW, offline, problem, ROUTE_ID, settle } from "../testing/driver-fixtures"
import { manualTimers } from "../testing/manual-timers"

const ROUTE = { id: ROUTE_ID, label: "RC-1042" }
const OTHER = { id: "01950000-0000-7000-8000-000000000002", label: "RC-2001" }
const POST = (id = ROUTE_ID) => `POST /driver/routes/${id}/messages`

function phone() {
  const door = fakeDoor()
  const timers = manualTimers()
  const rows = new Map<string, UnsentMessage>()
  const disk: MessageOutboxStore = {
    list: async () => [...rows.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
    put: async (message) => void rows.set(message.id, message),
    remove: async (id) => void rows.delete(id),
    close: () => undefined,
  }
  let now = NOW
  const takes = () => {
    for (const id of [ROUTE_ID, OTHER.id]) door.always(POST(id), ({ body }) => json({ ...(body as object), routeId: id, author: "driver" }, 201))
  }
  takes()
  return {
    door,
    timers,
    takes,
    rows: () => [...rows.values()],
    /** The app launched: an outbox of its own over the same disk. */
    launch: (who = "mads", openStore = async () => disk) => {
      const outbox = createMessageOutbox({ openStore, now: () => now, timers, fill: (bytes) => bytes.fill(7), log: () => undefined })
      outbox.setSession({ who, client: door.client() })
      return outbox
    },
    tick: (ms: number) => void (now += ms),
    sends: () => door.calls.filter((call) => call.method === "POST").map((call) => call.body as { id: string; body: string }),
  }
}
type Outbox = ReturnType<ReturnType<typeof phone>["launch"]>
const unsent = (outbox: Outbox) => outbox.store.getSnapshot().unsent.map((message) => message.text)

describe("the driver's unsent messages", () => {
  test("a message is on the disk before it is sent, goes trimmed under an id the API takes, and leaves once it is answered", async () => {
    const device = phone()
    let answer: (response: Response) => void = () => undefined
    device.door.next(POST(), () => new Promise<Response>((resolve) => (answer = resolve)))
    const outbox = device.launch()
    await outbox.send(ROUTE, "  Gate is locked ")
    await eventually(() => assert.equal(device.sends().length, 1))
    assert.deepEqual(device.rows().map((row) => [row.owner, row.route, row.text, row.refused]), [["mads", "RC-1042", "Gate is locked", null]])
    assert.deepEqual(unsent(outbox), ["Gate is locked"])
    assert.equal(outbox.store.getSnapshot().unreachable, false)
    const [sent] = device.sends()
    assert.ok(DriverRouteMessageCreate.safeParse(sent).success)
    answer(json({ ...sent, author: "driver" }, 201))
    await eventually(() => assert.deepEqual(device.rows(), []))
    assert.deepEqual(unsent(outbox), [])
    assert.equal(outbox.store.getSnapshot().sent[ROUTE_ID]?.id, sent?.id)
  })

  test("one written with no signal outlives the app, and the next launch sends it under the same id with no screen asking", async () => {
    const device = phone()
    device.door.always(POST(), offline)
    const first = device.launch()
    await first.send(ROUTE, "Running late")
    await eventually(() => assert.equal(first.store.getSnapshot().unreachable, true))
    first.dispose()

    device.takes()
    const second = device.launch()
    await second.load()
    assert.deepEqual(device.sends().map((sent) => sent.body), ["Running late", "Running late"])
    assert.equal(new Set(device.sends().map((sent) => sent.id)).size, 1)
    assert.deepEqual(device.rows(), [])
    assert.equal(second.store.getSnapshot().unreachable, false)
  })

  test("with the server out of reach it is tried again on the clock, and two routes' words go in the order they were written", async () => {
    const device = phone()
    device.door.always(POST(), () => problem(503, "Down"))
    const outbox = device.launch()
    await outbox.send(ROUTE, "First")
    device.tick(1000)
    await outbox.send(OTHER, "Second")
    await settle()
    assert.deepEqual(unsent(outbox), ["First", "Second"])
    assert.equal(device.sends().some((sent) => sent.body === "Second"), false)
    device.takes()
    const before = device.sends().length
    device.timers.advance(DRAIN_RETRY_MS)
    await eventually(() => assert.deepEqual(unsent(outbox), []))
    assert.deepEqual(device.sends().slice(before).map((sent) => sent.body), ["First", "Second"])
    assert.deepEqual(device.timers.pending(), [])
  })

  test("a request nothing answers is let go after its time, and the message waits", async () => {
    const device = phone()
    device.door.next(POST(), ({ signal }: { signal?: AbortSignal | null }) => new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason as Error))))
    const outbox = device.launch()
    await outbox.send(ROUTE, "Running late")
    await eventually(() => assert.equal(device.sends().length, 1))
    device.timers.advance(REQUEST_TIMEOUT_MS)
    await eventually(() => assert.equal(outbox.store.getSnapshot().unreachable, true))
    assert.deepEqual(unsent(outbox), ["Running late"])
  })

  test("with no token, or one the API no longer takes, it waits for the next one", async () => {
    const device = phone()
    const outbox = device.launch()
    outbox.setSession({ who: "mads", client: null })
    await outbox.send(ROUTE, "Running late")
    await eventually(() => assert.equal(outbox.store.getSnapshot().unreachable, true))
    assert.deepEqual(device.sends(), [])
    device.door.next(POST(), () => problem(401, "Token expired"))
    outbox.setSession({ who: "mads", client: device.door.client("old") })
    await eventually(() => assert.equal(device.sends().length, 1))
    await settle()
    assert.deepEqual(device.rows().map((row) => row.refused), [null])
    outbox.setSession({ who: "mads", client: device.door.client("new") })
    await eventually(() => assert.deepEqual(device.rows(), []))
  })

  test("one refused stays on the disk with the sentence, holds nothing back, and the same words again are the same message", async () => {
    const device = phone()
    device.door.always(POST(), () => problem(404, "No such route"))
    const first = device.launch()
    await first.send(ROUTE, "Running late")
    device.tick(1000)
    await first.send(OTHER, "On my way")
    await eventually(() => assert.deepEqual(device.rows().map((row) => [row.text, row.refused]), [["Running late", "No such route"]]))
    first.dispose()

    const outbox = device.launch()
    await outbox.load()
    assert.deepEqual(outbox.store.getSnapshot().unsent.map((message) => message.refused), ["No such route"])
    // It is the driver's to deal with: nothing sends it by itself.
    assert.equal(device.sends().length, 2)
    device.takes()
    await outbox.send(ROUTE, "Running late")
    await eventually(() => assert.deepEqual(device.rows(), []))
    assert.equal(device.sends()[2]?.id, device.sends()[0]?.id)
  })

  test("other words take a refused one's place under an id of their own, and a dismissed one is gone", async () => {
    const device = phone()
    device.door.always(POST(), () => problem(409, "Not now"))
    const outbox = device.launch()
    await outbox.send(ROUTE, "Running late")
    await eventually(() => assert.equal(device.rows()[0]?.refused, "Not now"))
    device.tick(1000)
    await outbox.send(ROUTE, "Running very late")
    await eventually(() => assert.deepEqual(device.rows().map((row) => [row.text, row.refused]), [["Running very late", "Not now"]]))
    assert.equal(new Set(device.sends().map((sent) => sent.id)).size, 2)
    await outbox.dismiss(device.rows()[0]?.id ?? "")
    assert.deepEqual(device.rows(), [])
    assert.deepEqual(unsent(outbox), [])
  })

  test("another driver on the phone neither sees nor sends the last one's words, which go when their writer is back", async () => {
    const device = phone()
    device.door.always(POST(), offline)
    const outbox = device.launch()
    await outbox.send(ROUTE, "Running late")
    await eventually(() => assert.equal(outbox.store.getSnapshot().unreachable, true))
    device.takes()
    const before = device.sends().length
    outbox.setSession({ who: "freja", client: device.door.client("freja") })
    await settle()
    assert.deepEqual([unsent(outbox), outbox.store.getSnapshot().unreachable, device.sends().length], [[], false, before])
    outbox.setSession({ who: "mads", client: device.door.client("mads") })
    await eventually(() => assert.deepEqual(device.rows(), []))
    assert.equal(device.sends().length, before + 1)
  })

  test("a disk that cannot be opened still sends", async () => {
    const device = phone()
    const outbox = device.launch("mads", () => Promise.reject(new Error("no disk")))
    await outbox.send(ROUTE, "Running late")
    await eventually(() => assert.deepEqual(unsent(outbox), []))
    assert.deepEqual(device.sends().map((sent) => sent.body), ["Running late"])
  })
})
