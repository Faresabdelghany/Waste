// The native Driver App's session (ADR-0014) under a scripted Auth and a
// keeper in memory: it opens from what the phone kept, keeps every change,
// refreshes a token about to run out, stands through hours with no signal,
// and ends only when the driver signs out or the account is refused.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ApiSession } from "@waste/client/auth"
import { PasswordChangeRefused, SignInRefused } from "@waste/client/auth"
import { NO_ACTIVE_ACCOUNT } from "@waste/domain/access/accounts"

import { manualTimers } from "@waste/driver-app/testing/manual-timers"

import { AUTH_TIMEOUT_MS, createDriverSession, endingSentence, NOT_CONFIGURED, refusedPassword, type SessionKeeper } from "../session"

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const API = { baseUrl: "http://api.test" }
const AUTH = { supabaseUrl: "http://auth.test", anonKey: "anon" }

const held = (overrides: Partial<ApiSession> = {}): ApiSession => ({ accessToken: "access-1", refreshToken: "refresh-1", expiresAt: NOW + HOUR, email: "mads@kystbyen.test", userId: "user-1", ...overrides })

/** Auth's token answer for a session. */
const tokenBody = (n: number) => ({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3600, user: { id: "user-1", email: "mads@kystbyen.test" } })

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

type Call = { method: string; url: string; body: unknown; authorization: string | null }

function auth(answers: Array<(call: Call) => Response | Promise<Response>>) {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call: Call = { method: init.method ?? "GET", url: String(input), body: typeof init.body === "string" ? JSON.parse(init.body) : undefined, authorization: new Headers(init.headers).get("authorization") }
    calls.push(call)
    const next = answers.shift()
    if (next === undefined) throw new Error(`unexpected ${call.method} ${call.url}`)
    return next(call)
  }) as typeof fetch
  return { fetch: fetchImpl, calls }
}

function keeperOf(initial: ApiSession | null = null) {
  let kept = initial
  const writes: Array<ApiSession | null> = []
  const keeper: SessionKeeper = {
    read: async () => kept,
    write: async (session) => {
      kept = session
      writes.push(session)
    },
  }
  return { keeper, writes, kept: () => kept }
}

function phone({ kept = null, answers = [], configured = true }: { kept?: ApiSession | null; answers?: Array<(call: Call) => Response | Promise<Response>>; configured?: boolean } = {}) {
  const store = keeperOf(kept)
  const identity = auth(answers)
  let now = NOW
  const session = createDriverSession({ api: configured ? API : null, auth: configured ? AUTH : null, keeper: store.keeper, fetch: identity.fetch, now: () => now, log: () => undefined })
  return {
    session,
    ...store,
    calls: identity.calls,
    tick: (ms: number) => {
      now += ms
    },
  }
}

describe("opening", () => {
  test("nobody is signed in on a phone that kept nothing, and it says so only once it has looked", async () => {
    const { session, writes } = phone()
    assert.deepEqual(session.store.getSnapshot(), { session: null, opened: false, ended: null })
    await session.open()
    assert.deepEqual(session.store.getSnapshot(), { session: null, opened: true, ended: null })
    await session.kept()
    assert.deepEqual(writes, [])
  })

  test("the kept session is the open one, with a client for its token, and is not written back", async () => {
    const { session, writes } = phone({ kept: held() })
    await session.open()
    assert.deepEqual(session.store.getSnapshot().session, held())
    assert.equal(session.client()?.token, "access-1")
    assert.equal(session.client()?.baseUrl, "http://api.test")
    await session.kept()
    assert.deepEqual(writes, [])
  })

  test("a keeper that cannot be read leaves the phone signed out rather than stuck", async () => {
    const session = createDriverSession({ api: API, auth: AUTH, keeper: { read: () => Promise.reject(new Error("keystore locked")), write: async () => undefined }, log: () => undefined })
    await session.open()
    assert.deepEqual(session.store.getSnapshot(), { session: null, opened: true, ended: null })
  })
})

describe("signing in and out", () => {
  test("a sign-in opens the session and keeps it on the phone", async () => {
    const { session, writes, calls } = phone({ answers: [() => answer(tokenBody(1))] })
    await session.open()
    await session.signIn(" mads@kystbyen.test ", "secret")
    assert.equal(calls[0]?.url, "http://auth.test/auth/v1/token?grant_type=password")
    assert.deepEqual(calls[0]?.body, { email: "mads@kystbyen.test", password: "secret" })
    assert.equal(session.store.getSnapshot().session?.accessToken, "access-1")
    await session.kept()
    assert.equal(writes.at(-1)?.refreshToken, "refresh-1")
  })

  test("a sign-in Auth refuses throws its words and opens nothing", async () => {
    const { session, writes } = phone({ answers: [() => answer({ error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400)] })
    await session.open()
    await assert.rejects(session.signIn("mads@kystbyen.test", "wrong"), (error) => error instanceof SignInRefused && error.status === 400)
    assert.equal(session.store.getSnapshot().session, null)
    await session.kept()
    assert.deepEqual(writes, [])
  })

  test("a build that names no API refuses the sign-in with its own sentence", async () => {
    const { session } = phone({ configured: false })
    assert.equal(session.configured, false)
    await session.open()
    await assert.rejects(session.signIn("mads@kystbyen.test", "secret"), (error) => error instanceof SignInRefused && error.message === NOT_CONFIGURED)
  })

  test("a sign-out drops the session at once, forgets it on the phone and revokes it at Auth", async () => {
    const { session, writes, calls } = phone({ kept: held(), answers: [() => answer({}, 204)] })
    await session.open()
    const leaving = session.signOut()
    assert.deepEqual(session.store.getSnapshot(), { session: null, opened: true, ended: { reason: "signed-out" } })
    await leaving
    assert.equal(calls[0]?.url, "http://auth.test/auth/v1/logout?scope=local")
    assert.equal(calls[0]?.authorization, "Bearer access-1")
    await session.kept()
    assert.deepEqual(writes, [null])
    assert.equal(endingSentence(session.store.getSnapshot().ended), null)
  })
})

describe("a token that runs out", () => {
  test("is refreshed when it is about to expire, and the new one is what the phone keeps", async () => {
    const { session, writes, calls, tick } = phone({ kept: held(), answers: [() => answer(tokenBody(2))] })
    await session.open()
    await session.refreshIfDue()
    assert.equal(calls.length, 0)
    tick(HOUR - 30_000)
    assert.equal(session.client(), null)
    await session.refreshIfDue()
    assert.deepEqual(calls[0]?.body, { refresh_token: "refresh-1" })
    assert.equal(session.client()?.token, "access-2")
    await session.kept()
    assert.equal(writes.at(-1)?.refreshToken, "refresh-2")
  })

  test("a renewed session the phone could not keep — its keystore locked — is written at the next look at the token", async () => {
    const identity = auth([() => answer(tokenBody(2))])
    let locked = true
    let kept: ApiSession | null = held()
    const keeper: SessionKeeper = {
      read: async () => kept,
      write: async (session) => {
        if (locked) throw new Error("User interaction is not allowed")
        kept = session
      },
    }
    let now = NOW
    const session = createDriverSession({ api: API, auth: AUTH, keeper, fetch: identity.fetch, now: () => now, log: () => undefined })
    await session.open()
    now += HOUR
    await session.refreshIfDue()
    await session.kept()
    assert.equal(session.client()?.token, "access-2")
    assert.equal(kept?.refreshToken, "refresh-1", "the phone still holds the spent token")
    locked = false
    await session.refreshIfDue()
    await session.kept()
    assert.equal(kept?.refreshToken, "refresh-2")
    assert.equal(identity.calls.length, 1, "and Auth was asked once")
  })

  test("Auth is given a deadline: a refresh that is never answered counts as no signal, and the next one is asked", async () => {
    const timers = manualTimers()
    const aborted: boolean[] = []
    let asked = 0
    const hanging = ((_input: RequestInfo | URL, init?: RequestInit) => {
      asked += 1
      if (asked > 1) return Promise.resolve(answer(tokenBody(2)))
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted.push(true)
          reject(new DOMException("Aborted", "AbortError"))
        })
      })
    }) as typeof fetch
    let now = NOW
    const session = createDriverSession({ api: API, auth: AUTH, keeper: keeperOf(held()).keeper, fetch: hanging, now: () => now, timers, log: () => undefined })
    await session.open()
    now += HOUR
    const first = session.refreshIfDue()
    timers.advance(AUTH_TIMEOUT_MS)
    await first
    assert.deepEqual(aborted, [true])
    assert.notEqual(session.store.getSnapshot().session, null, "no answer ends nothing")
    assert.equal(session.client(), null)
    await session.refreshIfDue()
    assert.equal(session.client()?.token, "access-2")
  })

  test("is refreshed once however many ask at the same moment", async () => {
    const { session, calls, tick } = phone({ kept: held(), answers: [() => answer(tokenBody(2))] })
    await session.open()
    tick(HOUR)
    await Promise.all([session.refreshIfDue(), session.refreshIfDue(), session.refreshIfDue()])
    assert.equal(calls.length, 1)
  })

  test("with no signal the session stands with no client, for hours, and is refreshed when Auth answers again", async () => {
    const failing = () => {
      throw new TypeError("Network request failed")
    }
    const { session, writes, tick } = phone({ kept: held(), answers: [failing, failing, () => answer({}, 503), () => answer(tokenBody(2))] })
    await session.open()
    tick(HOUR)
    await session.refreshIfDue()
    tick(4 * HOUR)
    await session.refreshIfDue()
    await session.refreshIfDue()
    assert.deepEqual(session.store.getSnapshot().session, held())
    assert.equal(session.store.getSnapshot().ended, null)
    assert.equal(session.client(), null)
    await session.refreshIfDue()
    assert.equal(session.client()?.token, "access-2")
    await session.kept()
    assert.equal(writes.at(-1)?.accessToken, "access-2")
  })

  test("ends the session when Auth refuses the refresh, and says it ran out where Auth speaks of the token", async () => {
    const { session, writes, tick } = phone({ kept: held(), answers: [() => answer({ error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" }, 400)] })
    await session.open()
    tick(HOUR)
    await session.refreshIfDue()
    const { session: open, ended } = session.store.getSnapshot()
    assert.equal(open, null)
    assert.equal(ended?.reason, "refused")
    assert.equal(endingSentence(ended), "Your session ran out. Sign in again.")
    assert.equal(endingSentence({ reason: "refused", detail: "The account has no company", by: "auth" }), "The account has no company")
    await session.kept()
    assert.deepEqual(writes, [null])
  })

  test("with nothing to refresh it by, the session has expired", async () => {
    const { session, tick } = phone({ kept: held({ refreshToken: null }) })
    await session.open()
    tick(HOUR)
    await session.refreshIfDue()
    assert.deepEqual(session.store.getSnapshot().ended, { reason: "expired" })
    assert.equal(endingSentence({ reason: "expired" }), "Your session ran out. Sign in again.")
  })
})

describe("what the API says of the account", () => {
  test("the account's refusal ends the session from any call; the driver door's own 403 does not", async () => {
    const { session, writes } = phone({ kept: held() })
    await session.open()
    const client = session.client()
    client?.onRefused?.({ type: "about:blank", title: "Forbidden", status: 403, detail: "This account is not an active driver's login" })
    assert.deepEqual(session.store.getSnapshot().session, held())
    client?.onRefused?.({ type: NO_ACTIVE_ACCOUNT.type, title: NO_ACTIVE_ACCOUNT.title, status: 403, detail: "This account is deactivated" })
    assert.deepEqual(session.store.getSnapshot(), { session: null, opened: true, ended: { reason: "refused", detail: "This account is deactivated", by: "api" } })
    await session.kept()
    assert.deepEqual(writes, [null])
  })
})

describe("changing the password", () => {
  test("verifies the current one, sets the new one, and keeps the session the change ran under", async () => {
    const { session, writes, calls } = phone({ kept: held(), answers: [() => answer(tokenBody(3)), () => answer({ id: "user-1" })] })
    await session.open()
    await session.updatePassword("old-secret", "new-secret")
    assert.deepEqual(calls[0]?.body, { email: "mads@kystbyen.test", password: "old-secret" })
    assert.equal(calls[1]?.method, "PUT")
    assert.deepEqual(calls[1]?.body, { password: "new-secret" })
    assert.equal(calls[1]?.authorization, "Bearer access-3")
    assert.equal(session.client()?.token, "access-3")
    await session.kept()
    assert.equal(writes.at(-1)?.refreshToken, "refresh-3")
  })

  test("a current password that does not verify changes nothing", async () => {
    const { session } = phone({ kept: held(), answers: [() => answer({ error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400)] })
    await session.open()
    await assert.rejects(session.updatePassword("wrong", "new-secret"), (error) => error instanceof PasswordChangeRefused && error.message === "The current password is not right")
    assert.deepEqual(session.store.getSnapshot().session, held())
  })

  test("one Auth did not answer is said in the app's words, and as one that may have gone through where it had been sent", () => {
    assert.equal(refusedPassword(new PasswordChangeRefused(0, "The identity provider did not answer")), "No connection. Try again when you have signal.")
    assert.match(refusedPassword(new PasswordChangeRefused(0, "The identity provider did not answer", held())), /may have been changed/)
    assert.equal(refusedPassword(new PasswordChangeRefused(422, "Too short")), "Too short")
  })
})
