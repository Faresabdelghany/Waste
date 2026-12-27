// The API session (Issue #150), against one scripted `fetch` that answers for
// Auth and the API alike: the landing `/me` decides after sign-in, the
// session-ending rule — the account's problem type ends the session, a
// permission refusal does not, a refresh Auth refuses does — a sign-out that
// drops the session whatever Auth answers, and a password change that keeps
// the session it ran under.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { NO_ACTIVE_ACCOUNT } from "@waste/domain/access/accounts"
import { PROBLEM_MEDIA_TYPE } from "@waste/domain/requests"

import { PasswordChangeRefused, PasswordLinkRefused, SignInRefused, type ApiSession } from "../auth"
import { get } from "../client"
import { landingOf } from "../landing"
import { PHONE_ONLY_SENTENCE, PhoneOnlyAccount } from "../phone-only"
import { ApiProblem } from "../problem"
import { accessUnknownSentence, createApiSession } from "../session"
import { memoryStorage } from "./memory-storage"

type Call = { url: string; init: RequestInit }

function scripted(answers: Array<(call: Call) => Response | Promise<Response>>): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init }
    calls.push(call)
    const answer = answers.shift()
    if (!answer) throw new Error(`unexpected call to ${call.url}`)
    return answer(call)
  }) as typeof fetch
  return { fetch: fetchImpl, calls }
}

const API = { baseUrl: "http://api.test" }
const AUTH = { supabaseUrl: "https://project.supabase.co", anonKey: "anon" }
const NOW = 1_800_000_000_000
const EMAIL = "mads.jensen@kystbyen.example"
const DRIVER_ID = "01a0d2a4-a280-7019-8000-000000000001"

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const tokens = (accessToken: string, userId = "auth-mads") => json({ access_token: accessToken, refresh_token: `refresh-${accessToken}`, expires_in: 3600, user: { id: userId, email: EMAIL } })
const refused = (type: string, title: string, status: number, detail: string) =>
  new Response(JSON.stringify({ type, title, status, detail }), { status, headers: { "content-type": PROBLEM_MEDIA_TYPE } })
const accountRefused = (detail: string) => refused(NO_ACTIVE_ACCOUNT.type, NO_ACTIVE_ACCOUNT.title, 403, detail)
const me = (driver: { id: string } | null, roleKey = "dispatcher") =>
  json({
    user: { id: "01a0d2a4-a280-7005-8000-000000000003", email: EMAIL, fullName: "Mads Jensen", status: "active", allProjects: false, primaryAdministrator: false, platformOperator: false },
    company: { id: "01a0d2a4-a280-7001-8000-000000000001", name: "Kystbyen Renovation" },
    role: { id: "01a0d2a4-a280-7004-8000-000000000009", key: roleKey, name: "Driver", scope: "Assigned projects", system: true, grants: [] },
    projects: [{ id: "01a0d2a4-a280-7002-8000-000000000001", name: "Copenhagen Central", timezone: "Europe/Copenhagen", currency: "DKK" }],
    serviceProvider: null,
    driver,
  })

/** A session signed in as Mads through the script's first answer, the rest of the script after it. */
async function signedIn(answers: Array<(call: Call) => Response | Promise<Response>>) {
  const script = scripted([() => tokens("a1"), ...answers])
  const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
  session.hydrate(null)
  await session.signIn(EMAIL, "the temporary one")
  return { session, calls: script.calls }
}

const stored = (overrides: Partial<ApiSession>): ApiSession => ({ accessToken: "a0", refreshToken: "r0", expiresAt: NOW + 3_600_000, email: EMAIL, userId: "auth-mads", ...overrides })

describe("the landing, by /me after sign-in", () => {
  test("a driver's account opens no session on the web: it ends as /me answers, /login is told why, and only this session is revoked", async () => {
    const { session, calls } = await signedIn([() => me({ id: DRIVER_ID }, "driver"), () => new Response(null, { status: 204 })])
    await assert.rejects(() => session.loadMe(), PhoneOnlyAccount)
    const state = session.store.getSnapshot()
    assert.deepEqual([state.session, state.me], [null, null])
    assert.deepEqual(state.ended, { reason: "refused", detail: PHONE_ONLY_SENTENCE, by: "web" })
    assert.equal(calls[1].url, "http://api.test/me")
    assert.equal((calls[1].init.headers as Record<string, string>).authorization, "Bearer a1")
    assert.match(calls[2].url, /\/auth\/v1\/logout\?scope=local$/)
  })

  test("an office account no active profile is bound to lands on operations, and /me is kept for the sidebar", async () => {
    const { session } = await signedIn([() => me(null, "dispatcher")])
    const read = await session.loadMe()
    assert.equal(landingOf(read), "/operate")
    assert.equal(session.store.getSnapshot().me?.user.fullName, "Mads Jensen")
  })

  test("someone who drives and holds an office role signs in by that role", async () => {
    const { session } = await signedIn([() => me({ id: DRIVER_ID }, "dispatcher")])
    assert.equal(landingOf(await session.loadMe()), "/operate")
  })

  test("a /me the API does not answer leaves the grants unknown and says why, never that the role is refused; its next answer clears it", async () => {
    const { session } = await signedIn([() => new Response("", { status: 503 }), () => me(null)])
    assert.equal(accessUnknownSentence(session.store.getSnapshot()), "Reading your access from the API…")
    await assert.rejects(() => session.loadMe())
    const failed = session.store.getSnapshot()
    assert.equal(failed.session?.accessToken, "a1", "the session stays open")
    assert.equal(failed.meProblem?.status, 503)
    // #679: a 503 that is no problem is a proxy's, whose text nobody can read.
    assert.equal(accessUnknownSentence(failed), "Your access could not be read because the API could not be reached. Reload the page to try again.")
    await session.loadMe()
    assert.equal(session.store.getSnapshot().meProblem, null)
    assert.equal(accessUnknownSentence(session.store.getSnapshot()), null)
  })

  test("a /me the API refused in its own words says them", () => {
    const meProblem = { type: "about:blank", title: "Internal Server Error", status: 500 }
    assert.equal(accessUnknownSentence({ me: null, meProblem }), "Your access could not be read from the API (Internal Server Error). Reload the page to try again.")
  })
})

describe("the session-ending rule", () => {
  test("an account refusal from any call ends the session and keeps the API's sentence for /login", async () => {
    const { session } = await signedIn([() => accountRefused("No active account in this company is bound to this login")])
    const client = session.client()
    assert.ok(client)
    await assert.rejects(() => get(client, "/projects"), (error: unknown) => error instanceof ApiProblem && error.status === 403)
    const state = session.store.getSnapshot()
    assert.equal(state.session, null)
    assert.deepEqual(state.ended, { reason: "refused", detail: "No active account in this company is bound to this login", by: "api" })
    assert.equal(session.client(), null, "nothing calls the API as the refused account again")
  })

  test("the same refusal from /me ends it, and the next sign-in clears why the last session ended", async () => {
    const { session } = await signedIn([() => accountRefused("The token names no company: this login has no account here"), () => tokens("a2")])
    await assert.rejects(() => session.loadMe())
    assert.deepEqual(session.store.getSnapshot().ended, { reason: "refused", detail: "The token names no company: this login has no account here", by: "api" })
    await session.signIn(EMAIL, "again")
    assert.equal(session.store.getSnapshot().ended, null)
    assert.equal(session.store.getSnapshot().session?.accessToken, "a2")
  })

  test("a sign-in Auth refuses clears the old reason too: the form says what went wrong this time", async () => {
    const { session } = await signedIn([() => accountRefused("No active account in this company is bound to this login"), () => json({ code: 403, msg: "This account is deactivated" }, 403)])
    await assert.rejects(() => session.loadMe())
    await assert.rejects(() => session.signIn(EMAIL, "the temporary one"), SignInRefused)
    assert.equal(session.store.getSnapshot().ended, null)
    assert.equal(session.store.getSnapshot().session, null)
  })

  test("a permission refusal, a 403 of about:blank, leaves the session alive", async () => {
    const { session } = await signedIn([() => refused("about:blank", "Forbidden", 403, "This account's role does not allow edit on configure.access")])
    const client = session.client()
    assert.ok(client)
    await assert.rejects(() => get(client, "/users"), (error: unknown) => error instanceof ApiProblem && error.problem.type === "about:blank")
    const state = session.store.getSnapshot()
    assert.equal(state.session?.accessToken, "a1")
    assert.equal(state.ended, null)
    assert.notEqual(session.client(), null)
  })

  test("a refresh Auth refuses ends the session in Auth's words", async () => {
    const script = scripted([() => json({ code: 403, error_code: "unexpected_failure", msg: "This account is deactivated" }, 403)])
    const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
    session.hydrate(stored({ expiresAt: NOW + 30_000 }))
    await session.refreshIfDue()
    assert.equal(script.calls[0].url, "https://project.supabase.co/auth/v1/token?grant_type=refresh_token")
    const state = session.store.getSnapshot()
    assert.equal(state.session, null)
    assert.deepEqual(state.ended, { reason: "refused", detail: "This account is deactivated", by: "auth" }, "Auth's refusal at a refresh, told apart from the API's")
  })

  test("a refresh the network lost keeps the session and is tried again; a token not yet due is left alone", async () => {
    const script = scripted([
      () => {
        throw new TypeError("Failed to fetch")
      },
      () => tokens("a2"),
    ])
    const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
    session.hydrate(stored({ expiresAt: NOW + 30_000 }))
    await session.refreshIfDue()
    assert.equal(session.store.getSnapshot().session?.accessToken, "a0")
    assert.equal(session.store.getSnapshot().ended, null)
    await session.refreshIfDue()
    assert.equal(session.store.getSnapshot().session?.accessToken, "a2")
    await session.refreshIfDue()
    assert.equal(script.calls.length, 2, "the fresh token is an hour from expiry")
  })

  test("a refresh Auth cannot answer right now — rate-limited, failing, timed out — keeps the session and is tried again", async () => {
    for (const status of [408, 429, 500, 502, 503, 504]) {
      const script = scripted([() => json({ code: status, msg: `HTTP ${status}` }, status), () => tokens("a2")])
      const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
      session.hydrate(stored({ expiresAt: NOW + 30_000 }))
      await session.refreshIfDue()
      assert.equal(session.store.getSnapshot().session?.accessToken, "a0", `${status}: kept`)
      assert.equal(session.store.getSnapshot().ended, null, `${status}: nothing ended`)
      await session.refreshIfDue()
      assert.equal(session.store.getSnapshot().session?.accessToken, "a2", `${status}: tried again`)
    }
  })

  test("a refresh in flight across a second read of the same stored session lands, and is sent once", async () => {
    // React's development double mount reads the stored session twice: a new object, the same tokens.
    let answer: (response: Response) => void = () => {}
    const script = scripted([() => new Promise<Response>((resolve) => (answer = resolve))])
    const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
    session.hydrate(stored({ expiresAt: NOW + 30_000 }))
    const first = session.refreshIfDue()
    session.hydrate(stored({ expiresAt: NOW + 30_000 }))
    const second = session.refreshIfDue()
    answer(tokens("a2"))
    await Promise.all([first, second])
    assert.equal(script.calls.length, 1)
    assert.equal(session.store.getSnapshot().session?.accessToken, "a2")
  })

  test("/me with a token that has run out refreshes it first, then reads", async () => {
    const script = scripted([() => tokens("a2"), () => me(null)])
    const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
    session.hydrate(stored({ expiresAt: NOW - 1 }))
    assert.equal((await session.loadMe()).user.fullName, "Mads Jensen")
    assert.deepEqual(
      script.calls.map((call) => call.url),
      ["https://project.supabase.co/auth/v1/token?grant_type=refresh_token", "http://api.test/me"],
    )
    assert.equal((script.calls[1].init.headers as Record<string, string>).authorization, "Bearer a2")
  })

  test("a session nobody can refresh — a tab that did not sign in itself — ends as expired once its token runs out", async () => {
    const session = createApiSession({ api: API, auth: AUTH, fetch: scripted([]).fetch, now: () => NOW })
    session.hydrate(stored({ refreshToken: null, expiresAt: NOW - 1 }))
    await session.refreshIfDue()
    assert.deepEqual(session.store.getSnapshot(), { session: null, hydrated: true, ended: { reason: "expired" }, me: null, meProblem: null })
  })

  test("a refusal that arrives for a session already over does not end the one signed in since", async () => {
    const { session } = await signedIn([() => new Response(null, { status: 204 }), () => tokens("b1", "auth-lars"), () => accountRefused("No active account in this company is bound to this login")])
    const stale = session.client()
    assert.ok(stale)
    await session.signOut()
    await session.signIn("lars.mikkelsen@nordren.example", "his own")
    await assert.rejects(() => get(stale, "/projects"))
    assert.equal(session.store.getSnapshot().session?.accessToken, "b1")
    assert.equal(session.store.getSnapshot().ended, null)
  })
})

describe("signing out", () => {
  test("drops the session at once and revokes it at Auth under its own token", async () => {
    const { session, calls } = await signedIn([() => new Response(null, { status: 204 })])
    const pending = session.signOut()
    assert.equal(session.store.getSnapshot().session, null, "dropped before Auth has answered")
    await pending
    assert.equal(calls[1].url, "https://project.supabase.co/auth/v1/logout?scope=local")
    assert.equal((calls[1].init.headers as Record<string, string>).authorization, "Bearer a1")
    assert.deepEqual(session.store.getSnapshot().ended, { reason: "signed-out" })
  })

  test("with a token that has run out, refreshes first, so the revocation is one Auth honours", async () => {
    const script = scripted([() => tokens("a2"), () => new Response(null, { status: 204 })])
    const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
    session.hydrate(stored({ expiresAt: NOW - 1 }))
    await session.signOut()
    assert.deepEqual(
      script.calls.map((call) => call.url),
      ["https://project.supabase.co/auth/v1/token?grant_type=refresh_token", "https://project.supabase.co/auth/v1/logout?scope=local"],
    )
    assert.equal((script.calls[1].init.headers as Record<string, string>).authorization, "Bearer a2")
    assert.deepEqual(session.store.getSnapshot().ended, { reason: "signed-out" })
    assert.equal(session.store.getSnapshot().session, null)
  })

  test("a revocation Auth refuses, or never answers, drops the session all the same", async () => {
    const refusing = await signedIn([() => json({ code: 401, msg: "invalid JWT: unable to parse or verify signature" }, 401)])
    await refusing.session.signOut()
    assert.equal(refusing.session.store.getSnapshot().session, null)
    const lost = await signedIn([
      () => {
        throw new TypeError("Failed to fetch")
      },
    ])
    await lost.session.signOut()
    assert.equal(lost.session.store.getSnapshot().session, null)
    assert.deepEqual(lost.session.store.getSnapshot().ended, { reason: "signed-out" })
  })
})

describe("changing the password", () => {
  test("verifies the current password, sets the new one, and keeps the fresh session it ran under for the same person", async () => {
    const { session, calls } = await signedIn([() => tokens("fresh"), () => json({ id: "auth-mads", email: EMAIL })])
    await session.updatePassword("the temporary one", "a password of my own")
    assert.deepEqual(
      calls.slice(1).map((call) => `${call.init.method} ${call.url}`),
      ["POST https://project.supabase.co/auth/v1/token?grant_type=password", "PUT https://project.supabase.co/auth/v1/user"],
    )
    assert.equal(calls[1].init.body, JSON.stringify({ email: EMAIL, password: "the temporary one" }))
    const state = session.store.getSnapshot()
    assert.equal(state.session?.accessToken, "fresh")
    assert.equal(state.session?.userId, "auth-mads")
  })

  test("a change whose answer was lost keeps the verification's session, which Auth may have left the only one", async () => {
    const { session } = await signedIn([
      () => tokens("fresh"),
      () => {
        throw new TypeError("Failed to fetch")
      },
    ])
    await assert.rejects(() => session.updatePassword("the temporary one", "a password of my own"), PasswordChangeRefused)
    assert.equal(session.store.getSnapshot().session?.accessToken, "fresh")
  })

  test("a refused change leaves the session as it was", async () => {
    const { session } = await signedIn([() => json({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400)])
    await assert.rejects(() => session.updatePassword("not it", "a password of my own"), PasswordChangeRefused)
    assert.equal(session.store.getSnapshot().session?.accessToken, "a1")
  })
})

describe("choosing a password by an e-mailed link (ADR-0017, ADR-0018)", () => {
  const starting = (answers: Array<(call: Call) => Response | Promise<Response>>) => {
    const script = scripted(answers)
    const session = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
    session.hydrate(null)
    return { session, calls: script.calls }
  }
  const asked = (calls: Call[]) => calls.map((call) => `${call.init.method} ${call.url}`)

  test("opens the link's session, sets the password under it, and is signed in as that person from then on", async () => {
    const { session, calls } = starting([() => tokens("first", "auth-ida"), () => json({ id: "auth-ida" })])
    await session.choosePasswordByLink("invite", "hashed-token", "a password of mine")
    assert.deepEqual(asked(calls), ["POST https://project.supabase.co/auth/v1/verify", "PUT https://project.supabase.co/auth/v1/user"])
    assert.equal((calls[1].init.headers as Record<string, string>).authorization, "Bearer first")
    const state = session.store.getSnapshot()
    assert.deepEqual([state.session?.accessToken, state.session?.userId, state.ended], ["first", "auth-ida", null])
  })

  test("a forgotten password's link is opened as a recovery and signs the person in on the password they chose", async () => {
    const { session, calls } = starting([() => tokens("back", "auth-ida"), () => json({ id: "auth-ida" })])
    await session.choosePasswordByLink("recovery", "hashed-token", "a new password of mine")
    assert.equal(calls[0].init.body, JSON.stringify({ type: "recovery", token_hash: "hashed-token" }))
    assert.equal(calls[1].init.body, JSON.stringify({ password: "a new password of mine" }))
    assert.equal(session.store.getSnapshot().session?.accessToken, "back")
  })

  test("asking for that link signs nobody in and ends nobody's session", async () => {
    const { session, calls } = await signedIn([() => json({})])
    await session.requestPasswordReset("ida@fjordby.example")
    assert.equal(calls.at(-1)?.url, "https://project.supabase.co/auth/v1/recover")
    assert.equal(session.store.getSnapshot().session?.accessToken, "a1")
  })

  test("a link Auth no longer takes signs nobody in, and leaves whoever was signed in as they were", async () => {
    const { session } = await signedIn([() => json({ code: 403, error_code: "otp_expired", msg: "Email link is invalid or has expired" }, 403)])
    await assert.rejects(session.choosePasswordByLink("invite", "hashed-token", "a password of mine"), (error: unknown) => error instanceof PasswordLinkRefused && error.kind === "link")
    assert.equal(session.store.getSnapshot().session?.accessToken, "a1")
  })

  test("a password Auth refuses keeps the session the link opened, so the next try sets it without spending the link again", async () => {
    const { session, calls } = starting([
      () => tokens("first", "auth-ida"),
      () => json({ code: 422, error_code: "weak_password", msg: "Password should contain at least one digit." }, 422),
      () => json({ id: "auth-ida" }),
    ])
    await assert.rejects(session.choosePasswordByLink("invite", "hashed-token", "no digits here"), (error: unknown) => error instanceof PasswordLinkRefused && error.kind === "password")
    assert.equal(session.store.getSnapshot().session, null, "nobody is signed in on a Login with no password")
    await session.choosePasswordByLink("invite", "hashed-token", "with 1 digit now")
    assert.deepEqual(asked(calls), ["POST https://project.supabase.co/auth/v1/verify", "PUT https://project.supabase.co/auth/v1/user", "PUT https://project.supabase.co/auth/v1/user"])
    assert.equal(session.store.getSnapshot().session?.accessToken, "first")
  })
})

describe("across the browser's tabs", () => {
  // The shared half — the access token, its expiry, who — is localStorage's,
  // every tab's; the refresh token is sessionStorage's, the tab that signed in.
  // `storageChanged` is what the provider calls on another tab's write.
  const tabOver = (shared: Storage, answers: Array<(call: Call) => Response | Promise<Response>>, clock: { now: number }) => {
    const script = scripted(answers)
    const controller = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => clock.now })
    const tab = memoryStorage()
    controller.attachStorage(shared, tab)
    return { controller, calls: script.calls, tab }
  }

  test("a sign-out in one tab signs the others out, the tab that signed in and the ones that borrowed its token alike", async () => {
    const shared = memoryStorage()
    const clock = { now: NOW }
    const a = tabOver(shared, [() => tokens("a1"), () => new Response(null, { status: 204 })], clock)
    await a.controller.signIn(EMAIL, "the temporary one")
    const b = tabOver(shared, [], clock)
    assert.equal(b.controller.store.getSnapshot().session?.accessToken, "a1", "a second tab is signed in too")
    assert.equal(b.controller.store.getSnapshot().session?.refreshToken, null, "with no refresh token of its own")
    await b.controller.signOut()
    a.controller.storageChanged()
    assert.equal(a.controller.store.getSnapshot().session, null)
    assert.deepEqual(a.controller.store.getSnapshot().ended, { reason: "signed-out" })
    assert.equal(a.tab.length, 0, "the signing tab's refresh token is gone, so nothing writes the session back")
  })

  test("a borrowing tab takes the token the signing tab refreshed; a tab that signed in itself keeps its own", async () => {
    const shared = memoryStorage()
    const clock = { now: NOW }
    const a = tabOver(shared, [() => tokens("a1"), () => tokens("a2")], clock)
    await a.controller.signIn(EMAIL, "the temporary one")
    const b = tabOver(shared, [], clock)
    clock.now = NOW + 3_600_000 - 30_000
    await a.controller.refreshIfDue()
    b.controller.storageChanged()
    assert.equal(b.controller.store.getSnapshot().session?.accessToken, "a2")
    const c = tabOver(shared, [() => tokens("c1")], clock)
    await c.controller.signIn(EMAIL, "the temporary one")
    a.controller.storageChanged()
    assert.equal(a.controller.store.getSnapshot().session?.accessToken, "a2", "its own session, whose refresh token it holds")
  })

  test("a borrowing tab that takes another person's session drops the last person's failed /me with their /me", async () => {
    const shared = memoryStorage()
    const clock = { now: NOW }
    const a = tabOver(shared, [() => tokens("a1")], clock)
    await a.controller.signIn(EMAIL, "the temporary one")
    const b = tabOver(shared, [() => new Response("", { status: 503 })], clock)
    await assert.rejects(() => b.controller.loadMe())
    assert.equal(b.controller.store.getSnapshot().meProblem?.status, 503)
    const c = tabOver(shared, [() => tokens("c1", "auth-another")], clock)
    await c.controller.signIn(EMAIL, "another one's")
    b.controller.storageChanged()
    assert.equal(b.controller.store.getSnapshot().session?.accessToken, "c1")
    assert.equal(b.controller.store.getSnapshot().meProblem, null, "the new person's access is being read, not failed")
    assert.equal(accessUnknownSentence(b.controller.store.getSnapshot()), "Reading your access from the API…")
  })

  test("a borrowing tab whose token runs out leaves the shared half alone: another tab may have refreshed it", async () => {
    const shared = memoryStorage()
    const clock = { now: NOW }
    const a = tabOver(shared, [() => tokens("a1"), () => tokens("a2")], clock)
    await a.controller.signIn(EMAIL, "the temporary one")
    const b = tabOver(shared, [], clock)
    clock.now = NOW + 3_600_000 - 30_000
    await a.controller.refreshIfDue()
    // B missed the write; its own copy, a1, runs out.
    clock.now = NOW + 3_600_000
    await b.controller.refreshIfDue()
    assert.deepEqual(b.controller.store.getSnapshot().ended, { reason: "expired" })
    const reloaded = createApiSession({ api: API, auth: AUTH, fetch: scripted([]).fetch, now: () => clock.now })
    reloaded.attachStorage(shared, a.tab)
    assert.equal(reloaded.store.getSnapshot().session?.accessToken, "a2", "the signing tab's reload is still signed in")
    assert.equal(reloaded.store.getSnapshot().session?.refreshToken, "refresh-a2")
  })
})

