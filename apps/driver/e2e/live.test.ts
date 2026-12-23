// The phone's whole logic against a real stack, with no emulator: the
// session, the wiring, the controller, the two SQLite stores, the position
// source and the pictures exactly as phone.ts composes them, with Node's
// SQLite, a keystore in memory and a scripted location service in place of
// the native modules — signing in at the real Auth and driving a dispatched
// route through the real driver door, Storage included. What only a phone
// can show — the screens, the camera, the foreground service — is the
// Maestro flows' beside this file.
//
// It needs the local stack, the API and the worker running, and a route
// readied by prepare.ts; without `E2E_API_URL` it is skipped, so the
// workspace's `test` never runs it.
//
//   E2E_API_URL=… E2E_SUPABASE_URL=… E2E_SUPABASE_ANON_KEY=… \
//     node --import tsx --test e2e/live.test.ts
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomFillSync, randomUUID } from "node:crypto"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { BROWSER_TIMERS } from "@waste/client/timers"
import type { DriverPickup, DriverRouteDetail } from "@waste/contracts/driver-commands"
import { createDriverApp, type DriverAppController, type Tap } from "@waste/driver-app/driver-app"
import { createMessageOutbox } from "@waste/driver-app/message-outbox"

import { createPhoneGeolocation, type PhoneFix, type PhoneLocation } from "../src/device/geolocation"
import { photoOf } from "../src/device/photo"
import { createPositionDeliveries } from "../src/device/position-feed"
import { createSessionKeeper, type SecureStore } from "../src/device/session-keeper"
import { createDriverSession } from "../src/session"
import { openCommandQueue } from "../src/storage/command-queue"
import { openMessageOutbox } from "../src/storage/message-outbox"
import { openReadSnapshot } from "../src/storage/read-snapshot"
import { nodeSql } from "../src/storage/__tests__/node-sql"
import { wirePhone } from "../src/wiring"

const API = process.env.E2E_API_URL?.replace(/\/+$/, "")
const AUTH = process.env.E2E_SUPABASE_URL?.replace(/\/+$/, "")
const ANON_KEY = process.env.E2E_SUPABASE_ANON_KEY
const DRIVER_EMAIL = process.env.E2E_DRIVER_EMAIL ?? "mads.jensen@kystbyen.example"
const ADMIN_EMAIL = process.env.E2E_LOGIN_EMAIL ?? "fares.abdelghany@kystbyen.example"
const PASSWORD = process.env.E2E_LOGIN_PASSWORD ?? "local-waste-password"

const configured = API !== undefined && AUTH !== undefined && ANON_KEY !== undefined

/** Retries an assertion until it holds, or fails with its last error: the door, Storage and the worker answer on their own clocks. */
async function eventually<Result>(assertion: () => Result | Promise<Result>, withinMs = 20_000): Promise<Result> {
  const deadline = Date.now() + withinMs
  for (;;) {
    try {
      return await assertion()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
}

/** A smallest JPEG a camera could hand over, as the base64 the phone's image tools answer. */
const JPEG = Buffer.from("ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffda0008010100003f00fbfcffd9", "hex")

test("a driver's day on the phone's logic, against the real driver door", { skip: configured ? false : "E2E_API_URL, E2E_SUPABASE_URL and E2E_SUPABASE_ANON_KEY are not set", timeout: 180_000 }, async () => {
  assert.ok(API !== undefined && AUTH !== undefined && ANON_KEY !== undefined)
  const prepared = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", join(import.meta.dirname, "prepare.ts")], { encoding: "utf8" }).trim().split("\n").at(-1) ?? "{}") as { routeId: string; label: string; stops: number }
  const routeId = prepared.routeId

  // ── The phone, as phone.ts composes it ──
  const folder = mkdtempSync(join(tmpdir(), "waste-driver-live-"))
  const keystore = new Map<string, string>()
  const secureStore: SecureStore = { getItemAsync: async (key) => keystore.get(key) ?? null, setItemAsync: async (key, value) => void keystore.set(key, value), deleteItemAsync: async (key) => void keystore.delete(key) }
  /** The network, which a test takes away and gives back. */
  let signal = true
  const calls: string[] = []
  const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!signal) throw new TypeError("Network request failed")
    calls.push(`${init?.method ?? "GET"} ${new URL(String(input)).pathname}`)
    return fetch(input, init)
  }) as typeof fetch
  const here = (): PhoneFix => ({ coords: { latitude: 55.6761, longitude: 12.5683, accuracy: 6, speed: 8.3, heading: 90 }, timestamp: Date.now() })
  const started: string[] = []
  const location: PhoneLocation = {
    getForegroundPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
    requestForegroundPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
    getLastKnownPositionAsync: async () => here(),
    getCurrentPositionAsync: async () => here(),
    watchPositionAsync: async () => ({ remove: () => undefined }),
    startLocationUpdatesAsync: async (task) => void started.push(task),
    stopLocationUpdatesAsync: async (task) => void started.splice(started.indexOf(task), 1),
    hasStartedLocationUpdatesAsync: async (task) => started.includes(task),
  }
  const deliveries = createPositionDeliveries()
  const geolocation = createPhoneGeolocation({ location, feed: deliveries.feed, taskName: "positions", notificationColor: "#0044c0", log: () => undefined })
  const session = createDriverSession({ api: { baseUrl: API }, auth: { supabaseUrl: AUTH, anonKey: ANON_KEY }, keeper: createSessionKeeper(secureStore), fetch: network })
  const mintDeviceId = () => `test-${randomUUID()}`
  const launch = (): DriverAppController =>
    createDriverApp({
      openQueue: async () => openCommandQueue(nodeSql(join(folder, "queue.db")), { mintDeviceId }),
      openSnapshot: async () => openReadSnapshot(nodeSql(join(folder, "snapshot.db"))),
      geolocation,
      fill: (bytes) => randomFillSync(bytes),
      mintDeviceId,
      appVersion: "1.0.0 (live test)",
    })
  let app = launch()
  const launchWords = () => createMessageOutbox({ openStore: async () => openMessageOutbox(nodeSql(join(folder, "messages.db"))), fill: (bytes) => randomFillSync(bytes) })
  let words = launchWords()
  let wiring = wirePhone({ session, app, messages: words, positionRefused: null, resumePositions: geolocation.resume }, BROWSER_TIMERS)
  let stop = wiring.start()

  const route = (): DriverRouteDetail => {
    const read = app.store.getSnapshot().routes[routeId]
    assert.equal(read?.status, "ready", "the route has been read")
    return (read as { detail: DriverRouteDetail }).detail
  }
  const stopAt = (index: number): DriverPickup => {
    const pickups = [...route().pickups].sort((a, b) => (a.sequence ?? a.position) - (b.sequence ?? b.position))
    const found = pickups[index]
    assert.ok(found !== undefined, `the route has a stop ${index + 1}`)
    return found
  }
  const stopNow = (id: string): DriverPickup => route().pickups.find((candidate) => candidate.id === id) as DriverPickup
  /** A tap, and the wait until the server has answered it: nothing waiting, nothing rejected. */
  const tap = async (command: Tap) => {
    const id = await app.tap(command)
    await eventually(() => {
      const state = app.store.getSnapshot()
      assert.deepEqual(state.rejections.map((rejection) => rejection.sentence), [], "no command was rejected")
      assert.equal(state.refused, null)
      assert.equal(state.waiting.some((entry) => entry.command.id === id), false, `${command.kind} was answered`)
    })
    return id
  }

  try {
    // ── Sign in, read the day ──
    await session.signIn(DRIVER_EMAIL, PASSWORD)
    await eventually(() => assert.equal(app.store.getSnapshot().status, "ready"))
    const me = app.store.getSnapshot().me
    assert.equal(me?.driver.name, "Mads Jensen")
    const mine = me?.routes.find((candidate) => candidate.id === routeId)
    assert.equal(mine?.status, "ready", "the dispatched route is on the start screen")
    assert.ok(keystore.size === 2, "the session is in the keystore, under its two keys")

    // ── Start the route: the session opens, and the phone's positions are followed from no screen at all ──
    const vehicle = me?.vehicles.find((candidate) => candidate.id === mine?.planned.vehicleId) ?? me?.vehicles.find((candidate) => candidate.kind !== "trailer")
    assert.ok(vehicle !== undefined, "the project has a vehicle to start with")
    await tap({ kind: "start-route", routeId, body: { vehicleId: vehicle.id } })
    await eventually(() => assert.equal(app.store.getSnapshot().me?.openSession?.routeId, routeId))
    await eventually(() => assert.equal(route().status, "active"))
    assert.equal(route().session?.appVersion, "1.0.0 (live test)")
    assert.match(route().session?.deviceId ?? "", /^test-/)
    await eventually(() => assert.deepEqual(started, ["positions"]), 5_000)

    // ── A fix from the background task is kept; pausing closes the batch and sends it before the pause ──
    deliveries.deliver({ locations: [here()] }, null)
    await tap({ kind: "pause", routeId, body: {} })
    await eventually(() => assert.notEqual(route().session?.pausedAt, null))
    await eventually(() => assert.deepEqual(started, []), 5_000)
    await tap({ kind: "resume", routeId, body: {} })
    await eventually(() => assert.equal(route().session?.pausedAt, null))

    // ── Stop 1: arrive, weigh, estimate, note, photograph, complete ──
    const first = stopAt(0)
    await tap({ kind: "arrive", routeId, body: { pickupId: first.id } })
    await eventually(() => assert.notEqual(stopNow(first.id).arrivedAt, null))
    await tap({ kind: "add-weight", routeId, body: { pickupId: first.id, weightKg: 120 } })
    if (first.containerId !== null) await tap({ kind: "record-fill", routeId, body: { pickupId: first.id, fill: "three-quarters" } })
    await tap({ kind: "add-note", routeId, body: { pickupId: first.id, note: "Gate code 4711" } })
    const photo = await photoOf({ uri: "file:///camera/stop-1.jpg", width: 4000, height: 3000 }, async () => JPEG.toString("base64"))
    await tap({ kind: "add-photo", routeId, body: { pickupId: first.id }, object: photo })
    await tap({ kind: "complete-pickup", routeId, body: { pickupId: first.id } })
    await eventually(() => assert.equal(stopNow(first.id).status, "completed"))
    assert.equal(calls.filter((call) => call === "POST /driver/uploads").length, 1, "the picture asked the door for its upload")
    assert.equal(calls.filter((call) => call.startsWith("PUT /storage/v1/object/upload/sign/")).length, 1, "and was put to Storage")

    // ── Stops 2 and 3: an exception each, and a problem reported on the route ──
    const second = stopAt(1)
    await tap({ kind: "skip-pickup", routeId, body: { pickupId: second.id, reason: "not-presented", note: "Nothing at the kerb" } })
    await eventually(() => assert.equal(stopNow(second.id).status, "skipped"))
    const third = stopAt(2)
    await tap({ kind: "fail-pickup", routeId, body: { pickupId: third.id, reason: "inaccessible", note: "Parked car across the gate" } })
    await eventually(() => assert.equal(stopNow(third.id).status, "failed"))
    await tap({ kind: "report-problem", routeId, body: { reason: "safety", note: "Road works on Strandvejen" } })

    // ── No signal: two taps and a message wait on the phone, the app is killed, and the next launch sends them ──
    const fourth = stopAt(3)
    signal = false
    const arriveId = await app.tap({ kind: "arrive", routeId, body: { pickupId: fourth.id } })
    const completeId = await app.tap({ kind: "complete-pickup", routeId, body: { pickupId: fourth.id } })
    await eventually(() => assert.equal(app.store.getSnapshot().unreachable, true))
    assert.deepEqual(app.store.getSnapshot().waiting.map((entry) => entry.command.id), [arriveId, completeId])
    await words.send({ id: routeId, label: route().label }, "No signal at stop 4")
    await eventually(() => assert.equal(words.store.getSnapshot().unreachable, true))
    stop()
    app.dispose()
    words.dispose()

    app = launch()
    words = launchWords()
    wiring = wirePhone({ session, app, messages: words, positionRefused: null, resumePositions: geolocation.resume }, BROWSER_TIMERS)
    stop = wiring.start()
    // Still no signal: the day is the phone's kept copy, the two taps still wait.
    await eventually(() => assert.equal(app.store.getSnapshot().status, "ready"))
    assert.notEqual(app.store.getSnapshot().shownFrom.me, null, "the start screen is the kept copy, said so")
    assert.deepEqual(app.store.getSnapshot().waiting.map((entry) => entry.command.id), [arriveId, completeId])
    const unwatch = app.watchRoute(routeId)
    signal = true
    await wiring.woke()
    await eventually(() => assert.deepEqual(app.store.getSnapshot().waiting, []))
    await eventually(() => assert.equal(stopNow(fourth.id).status, "completed"))
    assert.deepEqual(app.store.getSnapshot().rejections, [])
    await eventually(() => assert.equal(words.store.getSnapshot().sent[routeId]?.body, "No signal at stop 4"))
    assert.deepEqual(words.store.getSnapshot().unsent, [])

    // ── An unload at the station, then the end of the route ──
    const station = me?.unloadingStations[0]
    assert.ok(station !== undefined, "the company has an unloading station")
    const fractionId = station.wasteFractionIds[0] ?? me?.wasteFractions[0]?.id
    assert.ok(fractionId !== undefined)
    await tap({ kind: "record-unload", routeId, body: { unloadingStationId: station.id, wasteFractionId: fractionId, netKg: 1840, grossKg: 9840, tareKg: 8000, weighbridgeTicket: "WB-20261218-01" } })
    await eventually(() => assert.equal(route().unloads.length, 1))
    await tap({ kind: "end-route", routeId, body: { note: "Done for the day" } })
    await eventually(() => assert.equal(route().status, "completed"))
    await eventually(() => assert.equal(app.store.getSnapshot().me?.openSession, null))
    assert.equal(route().pickups.every((pickup) => pickup.status !== "planned"), true, "the end closed every stop left")
    unwatch()

    // ── What the office reads of the day ──
    const signedIn = await fetch(`${AUTH}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "content-type": "application/json" }, body: JSON.stringify({ email: ADMIN_EMAIL, password: PASSWORD }) })
    const office = { authorization: `Bearer ${((await signedIn.json()) as { access_token: string }).access_token}` }
    const officeRoute = (await (await fetch(`${API}/routes/${routeId}`, { headers: office })).json()) as { status: string; pickups: Array<{ id: string; status: string; reason: string | null }> }
    assert.equal(officeRoute.status, "completed")
    assert.equal(officeRoute.pickups.find((pickup) => pickup.id === first.id)?.status, "completed")
    assert.deepEqual(
      [second.id, third.id].map((id) => officeRoute.pickups.find((pickup) => pickup.id === id)).map((pickup) => [pickup?.status, pickup?.reason]),
      [
        ["skipped", "not-presented"],
        ["failed", "inaccessible"],
      ],
    )
    const track = (await (await fetch(`${API}/routes/${routeId}/positions`, { headers: office })).json()) as { points: unknown[] }
    assert.ok(track.points.length >= 1, "the office has the route's track")

    // ── Sign out: the session and the day leave the phone ──
    await wiring.signOut()
    await session.kept()
    assert.equal(session.store.getSnapshot().session, null)
    assert.equal(keystore.size, 0)
    assert.equal(app.store.getSnapshot().me, null)
  } finally {
    stop()
    app.dispose()
  }
})
