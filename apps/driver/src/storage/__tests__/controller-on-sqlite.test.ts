// The one controller (@waste/driver-app/driver-app) over the phone's two
// SQLite stores (ADR-0014): what its own tests hold over the web's IndexedDB
// — a tap kept until the server answers, a queue that outlives the app, a
// photo's bytes put to Storage before its command, the open batch of
// positions closed by the next launch, the day read with no signal — holds
// on the phone's storage too.
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"

import type { QueueEntry } from "@waste/driver-app/command-queue"
import { createDriverApp, type DriverAppOptions } from "@waste/driver-app/driver-app"
import { commandsOf, DRIVER_ID, driverMe, eventually, fakeDoor, fakeGeolocation, json, NOW, objectKey, offline, outcomes, pickupId, PROJECT_ID, ROUTE_ID, routeDetail, settle, signedUpload, STORAGE_ORIGIN, uploadPath, VEHICLE_ID } from "@waste/driver-app/testing/driver-fixtures"
import { manualTimers } from "@waste/driver-app/testing/manual-timers"

import { openCommandQueue } from "../command-queue"
import { openReadSnapshot } from "../read-snapshot"
import { nodeSql } from "./node-sql"

const WHO = "mads-login"
const DEVICE = "android-test-device"

function phone() {
  const folder = mkdtempSync(join(tmpdir(), "waste-driver-app-"))
  const door = fakeDoor()
  const position = fakeGeolocation()
  const timers = manualTimers()
  let now = NOW
  const options: DriverAppOptions = {
    openQueue: () => openCommandQueue(nodeSql(join(folder, "queue.db")), { mintDeviceId: () => DEVICE }),
    openSnapshot: () => openReadSnapshot(nodeSql(join(folder, "snapshot.db"))),
    geolocation: position.geolocation,
    now: () => now,
    timers,
    mintDeviceId: () => DEVICE,
    log: () => undefined,
  }
  return {
    door,
    position,
    timers,
    /** The app launched: a controller of its own over the same files. */
    launch: (signedIn = true) => {
      const app = createDriverApp(options)
      if (signedIn) app.setSession({ who: WHO, client: door.client() })
      return app
    },
    tick: (ms: number) => {
      now += ms
    },
    /** What the queue's file holds now, as the next launch would read it. */
    stored: async (): Promise<QueueEntry[]> => {
      const queue = await openCommandQueue(nodeSql(join(folder, "queue.db")), { mintDeviceId: () => DEVICE })
      const rows = await queue.list()
      queue.close()
      return rows
    },
  }
}

/** The driver's Session open on the route, not paused: what the recorder records for. */
const openSession = {
  id: "01950000-0000-7000-8000-0000000000f9",
  createdAt: "2027-01-15T07:00:00.000Z",
  updatedAt: "2027-01-15T07:00:00.000Z",
  projectId: PROJECT_ID,
  routeId: ROUTE_ID,
  driverId: DRIVER_ID,
  vehicleId: VEHICLE_ID,
  trailerId: null,
  deviceId: DEVICE,
  appVersion: null,
  startedAt: "2027-01-15T07:00:00.000Z",
  pausedAt: null,
  endedAt: null,
  lastSeenAt: "2027-01-15T07:00:00.000Z",
}

const answering = (door: ReturnType<typeof fakeDoor>) => {
  door.always("GET /driver/me", () => json(driverMe()))
  door.always(`GET /driver/routes/${ROUTE_ID}`, () => json(routeDetail({ status: "active" })))
}

describe("the controller over the phone's SQLite stores", () => {
  test("a tap is kept on the phone at once, sent in its batch, and leaves the queue once the server answers", async () => {
    const device = phone()
    answering(device.door)
    device.door.next("POST /driver/commands", () => new Promise<Response>(() => undefined))
    const app = device.launch()
    app.watchRoute(ROUTE_ID)
    await app.load()
    const id = await app.tap({ kind: "add-note", routeId: ROUTE_ID, body: { pickupId: pickupId(1), note: "Gate code 4711" } })
    assert.deepEqual(
      (await device.stored()).map((row) => [row.command.id, row.command.kind, row.owner, row.command.deviceId]),
      [[id, "add-note", WHO, DEVICE]],
    )
    app.dispose()

    // The next launch finds the row and sends it.
    device.door.always("POST /driver/commands", ({ body }) => outcomes(commandsOf(body)))
    const next = device.launch()
    await next.load()
    await eventually(async () => assert.deepEqual(await device.stored(), []))
    assert.deepEqual(device.door.batches().at(-1)?.map((command) => [command.id, command.kind, command.body]), [[id, "add-note", { pickupId: pickupId(1), note: "Gate code 4711" }]])
    assert.deepEqual(next.store.getSnapshot().waiting, [])
    next.dispose()
  })

  test("with no signal every tap waits in order, and the lot goes as one batch when the server is back", async () => {
    const device = phone()
    answering(device.door)
    const app = device.launch()
    app.watchRoute(ROUTE_ID)
    await app.load()
    device.door.always("POST /driver/commands", offline)
    const first = await app.tap({ kind: "pause", routeId: ROUTE_ID, body: {} })
    device.tick(1_000)
    const second = await app.tap({ kind: "resume", routeId: ROUTE_ID, body: {} })
    await eventually(() => assert.equal(app.store.getSnapshot().unreachable, true))
    assert.deepEqual(
      (await device.stored()).map((row) => row.command.id),
      [first, second],
    )

    device.door.always("POST /driver/commands", ({ body }) => outcomes(commandsOf(body)))
    app.online()
    await eventually(async () => assert.deepEqual(await device.stored(), []))
    assert.deepEqual(device.door.batches().at(-1)?.map((command) => command.id), [first, second])
    assert.equal(app.store.getSnapshot().unreachable, false)
    app.dispose()
  })

  test("a photo's bytes are kept in the queue's file, put to Storage, and only then is its command sent, naming the key", async () => {
    const device = phone()
    answering(device.door)
    const app = device.launch()
    app.watchRoute(ROUTE_ID)
    await app.load()
    const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).buffer
    let put: Uint8Array | null = null
    device.door.always("POST /driver/uploads", offline)
    const id = await app.tap({ kind: "add-photo", routeId: ROUTE_ID, body: { pickupId: pickupId(1) }, object: { extension: "jpg", contentType: "image/jpeg", bytes } })
    // A photo carries a position where the phone has one in time; here it gives up after its three seconds.
    device.timers.advance(3_000)
    await eventually(() => assert.equal(app.store.getSnapshot().unreachable, true))
    const [kept] = await device.stored()
    assert.deepEqual([...new Uint8Array(kept?.object?.bytes ?? new ArrayBuffer(0))], [...new Uint8Array(bytes)])
    app.dispose()

    // The next launch reads the bytes back out of the file and sends them.
    device.door.always("POST /driver/uploads", signedUpload)
    device.door.always(`PUT ${uploadPath(id, "jpg")}`, ({ raw, origin }) => {
      assert.equal(origin, STORAGE_ORIGIN)
      put = new Uint8Array(raw as ArrayBuffer)
      return json({ Key: "proofs" })
    })
    device.door.always("POST /driver/commands", ({ body }) => outcomes(commandsOf(body)))
    const next = device.launch()
    await next.load()
    await eventually(async () => assert.deepEqual(await device.stored(), []))
    assert.deepEqual([...(put ?? [])], [...new Uint8Array(bytes)])
    assert.deepEqual(device.door.batches().at(-1)?.map((command) => [command.kind, command.body]), [["add-photo", { pickupId: pickupId(1), objectKey: objectKey(id, "jpg") }]])
    next.dispose()
  })

  test("the open batch of positions the last launch left is closed into a command by the next", async () => {
    const device = phone()
    answering(device.door)
    device.door.always(`GET /driver/routes/${ROUTE_ID}`, () => json(routeDetail({ status: "active", session: openSession, sessions: [openSession] })))
    device.door.always("POST /driver/commands", offline)
    const app = device.launch()
    app.watchRoute(ROUTE_ID)
    await app.load()
    await eventually(() => assert.equal(device.position.watches.size, 1))
    device.tick(1_000)
    device.position.move(NOW + 1_000)
    await eventually(async () => assert.deepEqual((await device.stored()).map((row) => row.state), ["collecting"]))
    // The app goes without closing anything: the row is the next launch's.
    app.dispose()

    device.door.always("POST /driver/commands", ({ body }) => outcomes(commandsOf(body)))
    const next = device.launch()
    await next.load()
    await eventually(() => assert.equal(device.door.batches().some((batch) => batch.some((command) => command.kind === "record-positions")), true))
    const sent = device.door.batches().flat().find((command) => command.kind === "record-positions")
    assert.equal((sent?.body.points as unknown[]).length, 1)
    await eventually(async () => assert.deepEqual((await device.stored()).filter((row) => row.state !== "collecting"), []))
    next.dispose()
  })

  test("with no signal at launch the day is read from the phone's kept answers, marked with when the server gave them", async () => {
    const device = phone()
    answering(device.door)
    const app = device.launch()
    app.watchRoute(ROUTE_ID)
    await app.load()
    await eventually(() => assert.equal(app.store.getSnapshot().routes[ROUTE_ID]?.status, "ready"))
    await settle()
    app.dispose()

    device.door.always("GET /driver/me", offline)
    device.door.always(`GET /driver/routes/${ROUTE_ID}`, offline)
    device.tick(60_000)
    const next = device.launch()
    next.watchRoute(ROUTE_ID)
    await next.load()
    const state = next.store.getSnapshot()
    assert.equal(state.status, "ready")
    assert.equal(state.me?.driver.id, driverMe().driver.id)
    assert.equal(state.routes[ROUTE_ID]?.status, "ready")
    assert.equal(state.shownFrom.me, new Date(NOW).toISOString())
    assert.equal(state.shownFrom.routes[ROUTE_ID], new Date(NOW).toISOString())
    assert.equal(state.unreachable, true)
    next.dispose()
  })

  test("a phone handed on shows the next driver nothing of the last one's queue or day", async () => {
    const device = phone()
    answering(device.door)
    device.door.always("POST /driver/commands", offline)
    const app = device.launch()
    app.watchRoute(ROUTE_ID)
    await app.load()
    await app.tap({ kind: "add-note", routeId: ROUTE_ID, body: { pickupId: pickupId(1), note: "Mine" } })
    await eventually(() => assert.equal(app.store.getSnapshot().waiting.length, 1))
    await settle()

    device.door.always("GET /driver/me", offline)
    device.door.always(`GET /driver/routes/${ROUTE_ID}`, offline)
    app.setSession({ who: "freja-login", client: device.door.client("other") })
    await settle()
    const state = app.store.getSnapshot()
    assert.deepEqual(state.waiting, [])
    assert.equal(state.me, null)
    assert.deepEqual(state.routes, {})
    // The last driver's tap is still on the phone, theirs to send when they sign in again.
    assert.deepEqual((await device.stored()).map((row) => row.owner), [WHO])
    app.dispose()
  })
})
