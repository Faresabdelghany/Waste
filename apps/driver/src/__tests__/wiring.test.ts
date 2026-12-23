// The session and the controller kept in step (ADR-0014), with no screen: a
// real session over a scripted Auth, a real controller over a scripted door.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ApiSession } from "@waste/client/auth"
import { createDriverApp } from "@waste/driver-app/driver-app"
import { createMessageOutbox } from "@waste/driver-app/message-outbox"
import { commandsOf, DRIVER_ID, driverMe, eventually, fakeDoor, fakeGeolocation, json, NOW, offline, outcomes, pickupId, PROJECT_ID, ROUTE_ID, routeDetail, settle, VEHICLE_ID } from "@waste/driver-app/testing/driver-fixtures"
import { manualTimers } from "@waste/driver-app/testing/manual-timers"

import { createDriverSession, type SessionKeeper } from "../session"
import { memoryMessages, memoryQueue, memorySnapshot } from "../testing/memory-stores"
import { LOAD_WAIT_MS, TOKEN_CHECK_MS, wirePhone } from "../wiring"

const HOUR = 3_600_000
const tokenBody = (n: number) => ({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3600, user: { id: "user-1", email: "mads@kystbyen.test" } })
const held = (): ApiSession => ({ accessToken: "access-1", refreshToken: "refresh-1", expiresAt: NOW + HOUR, email: "mads@kystbyen.test", userId: "user-1" })

const openSession = { id: "01950000-0000-7000-8000-0000000000f9", createdAt: "2027-01-15T07:00:00.000Z", updatedAt: "2027-01-15T07:00:00.000Z", projectId: PROJECT_ID, routeId: ROUTE_ID, driverId: DRIVER_ID, vehicleId: VEHICLE_ID, trailerId: null, deviceId: "test-device", appVersion: null, startedAt: "2027-01-15T07:00:00.000Z", pausedAt: null, endedAt: null, lastSeenAt: "2027-01-15T07:00:00.000Z" }

function phone({ kept = held() as ApiSession | null, snapshot = memorySnapshot() } = {}) {
  let now = NOW
  let stored = kept
  const keeper: SessionKeeper = { read: async () => stored, write: async (session) => void (stored = session) }
  const door = fakeDoor()
  const queue = memoryQueue()
  const words = memoryMessages()
  /** Auth and the API behind one fetch: Auth's paths are scripted here, the door's by the test. */
  const auth: Array<() => Response> = []
  const authCalls: string[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.origin !== "http://auth.test") return door.fetch(input, init)
    authCalls.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`)
    const next = auth.shift()
    if (next === undefined) throw new TypeError("Network request failed")
    return next()
  }) as typeof fetch
  const session = createDriverSession({ api: { baseUrl: "http://api.test" }, auth: { supabaseUrl: "http://auth.test", anonKey: "anon" }, keeper, fetch: fetchImpl, now: () => now, log: () => undefined })
  const position = fakeGeolocation()
  const timers = manualTimers()
  const app = createDriverApp({ openQueue: async () => queue, openSnapshot: async () => snapshot, geolocation: position.geolocation, now: () => now, timers, mintDeviceId: () => "test-device", fill: (bytes) => bytes.fill(7), log: () => undefined })
  const resumed: number[] = []
  const messages = createMessageOutbox({ openStore: async () => words, now: () => now, timers, fill: (bytes) => bytes.fill(7), log: () => undefined })
  const wiring = wirePhone({ session, app, messages, positionRefused: null, resumePositions: () => resumed.push(now) }, timers)
  door.always("GET /driver/me", () => json(driverMe()))
  door.always(`GET /driver/routes/${ROUTE_ID}`, () => json(routeDetail({ status: "active" })))
  door.always("POST /driver/commands", ({ body }) => outcomes(commandsOf(body)))
  return { session, app, messages, words, wiring, door, queue, auth, authCalls, timers, position, resumed, stored: () => stored, tick: (ms: number) => void (now += ms) }
}

const tokensSent = (door: ReturnType<typeof fakeDoor>, path: string) => door.calls.filter((call) => call.path === path).map((call) => call.headers.get("authorization"))

describe("the phone's wiring", () => {
  test("a launch with a kept session reads the day under its token, with no sign-in", async () => {
    const device = phone()
    const stop = device.wiring.start()
    await eventually(() => assert.equal(device.app.store.getSnapshot().status, "ready"))
    assert.deepEqual(tokensSent(device.door, "/driver/me"), ["Bearer access-1"])
    assert.deepEqual(device.authCalls, [])
    stop()
  })

  test("a launch with nobody signed in reads nothing, and a sign-in reads the day", async () => {
    const device = phone({ kept: null })
    const stop = device.wiring.start()
    await settle()
    assert.deepEqual(device.door.calls, [])
    device.auth.push(() => json(tokenBody(5)))
    await device.session.signIn("mads@kystbyen.test", "secret")
    await eventually(() => assert.equal(device.app.store.getSnapshot().me?.driver.id, DRIVER_ID))
    assert.deepEqual(tokensSent(device.door, "/driver/me"), ["Bearer access-5"])
    stop()
  })

  test("the token is refreshed on the clock when it is about to run out, and what follows is sent under the new one", async () => {
    const device = phone()
    const stop = device.wiring.start()
    await eventually(() => assert.equal(device.app.store.getSnapshot().status, "ready"))
    device.tick(HOUR - 30_000)
    device.auth.push(() => json(tokenBody(2)))
    device.timers.advance(TOKEN_CHECK_MS)
    await eventually(() => assert.equal(device.session.client()?.token, "access-2"))
    await device.app.tap({ kind: "add-note", routeId: ROUTE_ID, body: { pickupId: pickupId(1), note: "Gate code 4711" } })
    await eventually(() => assert.equal(device.door.batches().length, 1))
    assert.equal(tokensSent(device.door, "/driver/commands").at(-1), "Bearer access-2")
    assert.equal(device.stored()?.refreshToken, "refresh-2")
    stop()
  })

  test("with no signal past the token's end the taps are kept under the driver's name, and go once the app wakes with signal", async () => {
    const device = phone()
    const stop = device.wiring.start()
    await eventually(() => assert.equal(device.app.store.getSnapshot().status, "ready"))
    device.tick(2 * HOUR)
    // Auth does not answer: the session stands, with no client.
    device.timers.advance(TOKEN_CHECK_MS)
    await settle()
    assert.notEqual(device.session.store.getSnapshot().session, null)
    assert.equal(device.session.client(), null)
    const id = await device.app.tap({ kind: "add-note", routeId: ROUTE_ID, body: { pickupId: pickupId(1), note: "No signal here" } })
    await settle()
    assert.deepEqual(device.queue.rows().map((row) => [row.command.id, row.owner]), [[id, "user-1"]])
    assert.deepEqual(device.door.batches(), [])

    device.auth.push(() => json(tokenBody(3)))
    await device.wiring.woke()
    await eventually(() => assert.deepEqual(device.queue.rows(), []))
    assert.equal(tokensSent(device.door, "/driver/commands").at(-1), "Bearer access-3")
    assert.equal(device.resumed.length, 1)
    stop()
  })

  test("a message the last run left is sent at launch, and one written with no signal goes as the app wakes", async () => {
    const device = phone()
    const path = `/driver/routes/${ROUTE_ID}/messages`
    const takes = () => device.door.always(`POST ${path}`, ({ body }) => json({ ...(body as object), author: "driver" }, 201))
    const said = () => device.door.calls.filter((call) => call.path === path).map((call) => (call.body as { body: string }).body)
    await device.words.put({ id: "01950000-0000-7000-8000-000000000601", owner: "user-1", routeId: ROUTE_ID, route: "RC-1042", text: "Gate is locked", refused: null })
    takes()
    const stop = device.wiring.start()
    await eventually(() => assert.deepEqual([said(), device.words.rows()], [["Gate is locked"], []]))

    device.door.always(`POST ${path}`, offline)
    await device.messages.send({ id: ROUTE_ID, label: "RC-1042" }, "Running late")
    await eventually(() => assert.equal(device.messages.store.getSnapshot().unreachable, true))
    takes()
    await device.wiring.woke()
    await eventually(() => assert.deepEqual(device.words.rows(), []))
    assert.deepEqual(said(), ["Gate is locked", "Running late", "Running late"])
    stop()
  })

  test("the route this driver's session is open on is watched from any screen, so its positions are recorded, and let go when the session ends", async () => {
    const device = phone()
    device.door.always("GET /driver/me", () => json(driverMe({ openSession })))
    device.door.always(`GET /driver/routes/${ROUTE_ID}`, () => json(routeDetail({ status: "active", session: openSession, sessions: [openSession] })))
    const stop = device.wiring.start()
    // No screen watches the route; the wiring does.
    await eventually(() => assert.equal(device.position.watches.size, 1))

    device.door.always("GET /driver/me", () => json(driverMe({ openSession: null })))
    device.door.always(`GET /driver/routes/${ROUTE_ID}`, () => json(routeDetail({ status: "completed", session: null })))
    await device.app.refresh()
    await eventually(() => assert.equal(device.position.watches.size, 0))
    stop()
  })

  test("a token that runs out where there is no signal to renew it does not stop the recording", async () => {
    const device = phone()
    device.door.always("GET /driver/me", () => json(driverMe({ openSession })))
    device.door.always(`GET /driver/routes/${ROUTE_ID}`, () => json(routeDetail({ status: "active", session: openSession, sessions: [openSession] })))
    const stop = device.wiring.start()
    await eventually(() => assert.equal(device.position.watches.size, 1))
    const watch = [...device.position.watches.keys()][0]
    // The token's hour ends in a dead zone: Auth does not answer, the session stands with no client.
    device.tick(2 * HOUR)
    device.timers.advance(TOKEN_CHECK_MS)
    await settle()
    assert.equal(device.session.client(), null)
    // The same watch, never let go: a phone in a pocket could not start it again.
    assert.deepEqual([...device.position.watches.keys()], [watch])
    stop()
  })

  test("a launch where Auth is slow to renew the token shows the kept day after a moment, and reads under the new token when it comes", async () => {
    // Yesterday evening's answer, kept on the phone.
    const snapshot = memorySnapshot()
    await snapshot.write("user-1", { me: { answer: driverMe(), readAt: new Date(NOW).toISOString() }, routes: {} })
    const device = phone({ snapshot })
    device.tick(2 * HOUR)
    let renew: (response: Response) => void = () => undefined
    device.auth.push(() => new Promise<Response>((resolve) => (renew = resolve)) as unknown as Response)
    const stop = device.wiring.start()
    await settle()
    // Nothing yet: the token is being renewed, and the first read gives it a moment.
    assert.equal(device.app.store.getSnapshot().me, null)
    device.timers.advance(LOAD_WAIT_MS)
    await eventually(() => assert.equal(device.app.store.getSnapshot().me?.driver.id, DRIVER_ID))
    assert.notEqual(device.app.store.getSnapshot().shownFrom.me, null, "the kept copy, said so")
    assert.deepEqual(device.door.calls, [])
    renew(json(tokenBody(4)))
    await eventually(() => assert.deepEqual(tokensSent(device.door, "/driver/me"), ["Bearer access-4"]))
    await eventually(() => assert.equal(device.app.store.getSnapshot().shownFrom.me, null))
    stop()
  })

  test("signing out forgets the driver's day on the phone before the session goes, and the next launch reads nothing", async () => {
    const device = phone()
    const stop = device.wiring.start()
    await eventually(() => assert.equal(device.app.store.getSnapshot().status, "ready"))
    device.auth.push(() => json({}, 204))
    await device.wiring.signOut()
    await device.session.kept()
    assert.equal(device.session.store.getSnapshot().session, null)
    assert.equal(device.stored(), null)
    assert.equal(device.app.store.getSnapshot().me, null)
    assert.deepEqual(device.authCalls, ["POST /auth/v1/logout?scope=local"])
    stop()
  })

  test("starting twice is starting once, and stopping stops the clock", async () => {
    const device = phone()
    const stop = device.wiring.start()
    assert.equal(device.wiring.start(), stop)
    await eventually(() => assert.equal(device.app.store.getSnapshot().status, "ready"))
    assert.deepEqual(tokensSent(device.door, "/driver/me"), ["Bearer access-1"])
    stop()
    device.tick(2 * HOUR)
    device.timers.advance(10 * TOKEN_CHECK_MS)
    await settle()
    assert.deepEqual(device.authCalls, [])
  })
})
