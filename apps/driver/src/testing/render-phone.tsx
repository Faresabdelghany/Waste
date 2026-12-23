// A screen rendered on a phone of the test's own: the real session over a
// scripted Auth, the real controller (@waste/driver-app/driver-app) over the
// shared fake door (@waste/driver-app/testing/driver-fixtures) and stores in
// memory, under the app's provider. A test scripts the door, renders, and
// reads the screen as a driver does; nothing is stubbed between the screen
// and the door.
import { render } from "@testing-library/react-native"
import type { ReactElement } from "react"

import type { ApiSession } from "@waste/client/auth"
import { BROWSER_TIMERS } from "@waste/client/timers"
import { createDriverApp } from "@waste/driver-app/driver-app"
import { createMessageOutbox } from "@waste/driver-app/message-outbox"
import { commandsOf, driverMe, fakeDoor, fakeGeolocation, json, NOW, outcomes } from "@waste/driver-app/testing/driver-fixtures"

import { PhoneProvider } from "../providers/phone-provider"
import { createDriverSession, type SessionKeeper } from "../session"
import { wirePhone } from "../wiring"
import { memoryMessages, memoryQueue, memorySnapshot } from "./memory-stores"

export const SIGNED_IN: ApiSession = { accessToken: "access-1", refreshToken: "refresh-1", expiresAt: NOW + 3_600_000, email: "mads@kystbyen.test", userId: "user-1" }

export type TestPhoneOptions = {
  /** The session the phone kept: signed in by default; null for a phone nobody is signed in on. */
  kept?: ApiSession | null
  /** Whether the build names an API and an identity provider. */
  configured?: boolean
  /** Whether the phone's settings keep the position from the app. */
  positionRefused?: boolean
}

/**
 * A phone for one test. Its door answers `GET /driver/me` with the shared
 * fixture and every batch as applied until the test scripts otherwise
 * (`door.always`, `door.next`); a route's read is the test's to script. Auth
 * answers what the test queues on `auth`, and nothing otherwise, as a phone
 * with no signal.
 */
export function testPhone({ kept = SIGNED_IN, configured = true, positionRefused = false }: TestPhoneOptions = {}) {
  let stored = kept
  const keeper: SessionKeeper = { read: async () => stored, write: async (session) => void (stored = session) }
  const door = fakeDoor()
  const queue = memoryQueue()
  const words = memoryMessages()
  const auth: Array<(call: { path: string; body: unknown }) => Response> = []
  const authCalls: Array<{ path: string; body: unknown }> = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.origin !== "http://auth.test") return door.fetch(input, init)
    const call = { path: `${init?.method ?? "GET"} ${url.pathname}${url.search}`, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined }
    authCalls.push(call)
    const next = auth.shift()
    if (next === undefined) throw new TypeError("Network request failed")
    return next(call)
  }) as typeof fetch
  const session = createDriverSession({ api: configured ? { baseUrl: "http://api.test" } : null, auth: configured ? { supabaseUrl: "http://auth.test", anonKey: "anon" } : null, keeper, fetch: fetchImpl, now: () => NOW, log: () => undefined })
  const position = fakeGeolocation()
  const app = createDriverApp({ openQueue: async () => queue, openSnapshot: async () => memorySnapshot(), geolocation: position.geolocation, now: () => NOW, mintDeviceId: () => "test-device", fill: (bytes) => bytes.fill(7), log: () => undefined })
  // On the test's own clock, which a test moves by `Date.now`.
  const messages = createMessageOutbox({ openStore: async () => words, fill: (bytes) => bytes.fill(7), log: () => undefined })
  made.push(app, messages)
  const phone = { session, app, messages, resumePositions: null, positionRefused: async () => positionRefused }
  door.always("GET /driver/me", () => json(driverMe()))
  door.always("POST /driver/commands", ({ body }) => outcomes(commandsOf(body)))
  return {
    phone: { ...phone, wiring: wirePhone(phone, BROWSER_TIMERS) },
    session,
    app,
    door,
    queue,
    /** What the phone's disk holds of the driver's unsent messages. */
    words,
    position,
    /** Auth's next answers, in order. */
    auth,
    authCalls,
    /** What the phone's keystore holds now. */
    stored: () => stored,
  }
}

export type TestPhone = ReturnType<typeof testPhone>

/** The controllers this test file made, disposed after each test so no timer of theirs outlives it. */
const made: Array<{ dispose: () => void }> = []
afterEach(() => {
  for (const app of made.splice(0)) app.dispose()
})

/** Renders under the app's provider, on the phone given or a signed-in one. */
export async function renderOnPhone(ui: ReactElement, device: TestPhone = testPhone()) {
  const view = await render(<PhoneProvider phone={device.phone}>{ui}</PhoneProvider>)
  return { ...view, ...device }
}
