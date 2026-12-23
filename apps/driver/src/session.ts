// The native Driver App's session apart from React and from the phone
// (ADR-0014): who is signed in on this phone, and the one place that decides
// when that begins and ends. It is the web's session (apps/web/lib/api/
// session.ts) cut to what a phone needs — one app, no tabs, no portal, no
// `/me` — over the same calls to Auth (@waste/client/auth) and under the same
// rules, so a driver is signed in and out on the phone as in the browser:
//
//   signed out  — the driver asked; the session is dropped at once and
//                 revoked at Auth best-effort;
//   refused     — the account itself was refused: an API answer of the
//                 problem type `NO_ACTIVE_ACCOUNT`, from any call (every
//                 client this hands out tells it of a refusal before
//                 throwing it), or a refresh Auth would not honour; the
//                 sentence is kept to show;
//   expired     — the access token ran out and the phone holds nothing to
//                 refresh it with.
//
// A phone is out of signal for hours where a browser rarely is, and the
// access token lasts one. A refresh Auth could not answer ends nothing: the
// session stands, `client()` is null until a refresh lands, and the Command
// Queue keeps every tap meanwhile, since a tap needs to know who made it and
// not a token (@waste/driver-app/driver-app). A 403 of `about:blank` — the
// driver door refusing a login that is not an active driver's — ends nothing
// either; the Driver App's frame says the door's sentence.
//
// The session is kept by a `SessionKeeper` (the phone's secure store,
// session-keeper.ts): read once by `open`, and written after every change,
// one write at a time and in order, so the refresh token a refresh just spent
// is never the one left on the phone.
import {
  isExpired,
  PasswordChangeRefused,
  refreshSession,
  refusedAtRefresh,
  signInWithPassword,
  SignInRefused,
  signOut as revokeSession,
  updatePassword as changePassword,
  whoOf,
  type ApiSession,
  type AuthOptions,
} from "@waste/client/auth"
import type { ApiClient } from "@waste/client/client"
import type { ApiConfig, AuthConfig } from "@waste/client/config"
import { createExternalStore, type ExternalStore } from "@waste/client/external-store"
import { isAccountRefusal, type Problem } from "@waste/client/problem"
import { BROWSER_TIMERS, type Timers } from "@waste/client/timers"

/** How the last session ended, so the sign-in screen can say why. */
export type SessionEnding = { reason: "signed-out" } | { reason: "refused"; detail: string; by: "api" | "auth" } | { reason: "expired" }

export type SessionState = {
  session: ApiSession | null
  /** Flips to true once the phone's kept session has been read. */
  opened: boolean
  /** How the last session ended; null while one is open, and before any has ended. */
  ended: SessionEnding | null
}

export const UNOPENED_SESSION: SessionState = { session: null, opened: false, ended: null }

/** Where the session is kept between launches; the phone's secure store in the app, a memory in the tests. */
export type SessionKeeper = {
  read: () => Promise<ApiSession | null>
  /** Writes the session, or forgets it (null). */
  write: (session: ApiSession | null) => Promise<void>
}

export type DriverSessionOptions = {
  /** The API the clients call; null in a build that names none. */
  api: ApiConfig | null
  /** The identity provider; null in a build that names none. */
  auth: AuthConfig | null
  keeper: SessionKeeper
  fetch?: typeof fetch
  now?: () => number
  timers?: Timers
  log?: (message: string, cause?: unknown) => void
}

export type DriverSessionController = {
  readonly store: ExternalStore<SessionState>
  /** Whether the build names both an API and an identity provider: without them there is nothing to sign in to. */
  readonly configured: boolean
  /** Reads the kept session into the state, which is `opened` from here on; a second call is the first. */
  open: () => Promise<void>
  /** Signs in and opens the session; the attempt clears why the last one ended. Throws `SignInRefused` in Auth's words. */
  signIn: (email: string, password: string) => Promise<ApiSession>
  /** Drops the session at once, then revokes it at Auth best-effort; settles when Auth has answered or not. */
  signOut: () => Promise<void>
  /** Refreshes the token when it is about to expire; ends the session only when Auth refuses, never when it does not answer. */
  refreshIfDue: () => Promise<void>
  /** The client for the open session — null while nobody is signed in or the token has expired unrefreshed. */
  client: () => ApiClient | null
  /** Changes the password and keeps the fresh session it ran under; throws `PasswordChangeRefused`. */
  updatePassword: (currentPassword: string, newPassword: string) => Promise<void>
  /** Settles once every write the session has asked of its keeper has landed: a test's seam, and a sign-out's. */
  kept: () => Promise<void>
}

/** How long Auth may take to answer a sign-in or a refresh before it counts as out of reach. */
export const AUTH_TIMEOUT_MS = 15_000

export const NOT_CONFIGURED = "This app is not connected to a Waste API."

export function createDriverSession({ api, auth, keeper, fetch: doFetch, now = Date.now, timers = BROWSER_TIMERS, log = console.warn }: DriverSessionOptions): DriverSessionController {
  const store = createExternalStore<SessionState>(UNOPENED_SESSION)
  // Auth under a deadline: a phone's request has none of its own, and one sent into a dead zone would hold every refresh, and the clock that asks for them, for as long as the connection took to give up.
  const authFetch: typeof fetch = async (input, init) => {
    const deadline = new AbortController()
    const handle = timers.set(() => deadline.abort(), AUTH_TIMEOUT_MS)
    try {
      return await (doFetch ?? fetch)(input, { ...init, signal: deadline.signal })
    } finally {
      timers.clear(handle)
    }
  }
  const authOptions: AuthOptions = { fetch: authFetch, now }
  let opening: Promise<void> | null = null
  let refreshing: Promise<void> | null = null
  /** The keeper's writes, one after another. */
  let keeping: Promise<void> = Promise.resolve()
  let written: ApiSession | null | undefined

  const keep = () => {
    const { session, opened } = store.getSnapshot()
    if (!opened || session === written) return
    written = session
    keeping = keeping.then(async () => {
      try {
        await keeper.write(session)
      } catch (error) {
        // Not written: the next change of the session, or the next look at the token, writes it again.
        if (written === session) written = undefined
        log("the session could not be kept on this phone; the next launch signs in again", error)
      }
    })
  }
  store.subscribe(keep)

  const endWhen = (holds: (current: ApiSession) => boolean, ending: SessionEnding) => {
    store.set((state) => (state.session !== null && holds(state.session) ? { ...state, session: null, ended: ending } : state))
  }

  const refused = (session: ApiSession, problem: Problem) => {
    if (!isAccountRefusal(problem)) return
    const who = whoOf(session)
    endWhen((current) => whoOf(current) === who, { reason: "refused", detail: problem.detail ?? problem.title, by: "api" })
  }

  const clientFor = (session: ApiSession): ApiClient | null => {
    if (api === null || isExpired(session, now())) return null
    return {
      baseUrl: api.baseUrl,
      token: session.accessToken,
      ...(doFetch === undefined ? {} : { fetch: doFetch }),
      onRefused: (problem) => refused(session, problem),
    }
  }

  // One refresh at a time, shared by whoever asks while it is in flight. Its
  // answer belongs to the held session that still carries the refresh token
  // it spent.
  const refreshIfDue = (): Promise<void> => {
    // A session the phone could not keep when it changed — its keystore locked — is written now.
    keep()
    const { session, opened } = store.getSnapshot()
    if (!opened || session === null || !isExpired(session, now())) return Promise.resolve()
    if (refreshing !== null) return refreshing
    const refreshToken = session.refreshToken
    if (auth === null || refreshToken === null) {
      endWhen((current) => current.accessToken === session.accessToken, { reason: "expired" })
      return Promise.resolve()
    }
    const spent = (current: ApiSession) => current.refreshToken === refreshToken
    refreshing = refreshSession(auth, refreshToken, authOptions).then(
      (next) => store.set((state) => (state.session !== null && spent(state.session) ? { ...state, session: next } : state)),
      (error: unknown) => {
        // A refresh Auth refused ends the session; one it could not answer now — no signal — is tried again on the next tick.
        if (refusedAtRefresh(error)) endWhen(spent, { reason: "refused", detail: error.message, by: "auth" })
      },
    )
    const settled = refreshing
    void settled.finally(() => {
      if (refreshing === settled) refreshing = null
    })
    return settled
  }

  return {
    store,
    configured: api !== null && auth !== null,
    open: () =>
      (opening ??= (async () => {
        let kept: ApiSession | null = null
        try {
          kept = await keeper.read()
        } catch (error) {
          log("the kept session could not be read; sign in again", error)
        }
        // What the keeper holds is what it was just read as: nothing to write back.
        written = kept
        // A sign-in that landed while the keeper was read stands; it is the newer.
        store.set((state) => (state.session !== null ? { ...state, opened: true } : { ...state, session: kept, opened: true }))
      })()),
    signIn: async (email, password) => {
      if (auth === null || api === null) throw new SignInRefused(0, NOT_CONFIGURED)
      // A new attempt answers for itself: why the last session ended is not said beside this one's refusal.
      store.set((state) => (state.ended === null ? state : { ...state, ended: null }))
      const session = await signInWithPassword(auth, email, password, authOptions)
      store.set((state) => ({ ...state, session, opened: true, ended: null }))
      return session
    },
    signOut: async () => {
      const { session } = store.getSnapshot()
      if (session === null) return
      endWhen((current) => current === session, { reason: "signed-out" })
      if (auth === null) return
      // Auth refuses to revoke under a token that has run out, which would
      // leave the refresh token live: it is refreshed first.
      let token = session.accessToken
      if (isExpired(session, now()) && session.refreshToken !== null) {
        try {
          token = (await refreshSession(auth, session.refreshToken, authOptions)).accessToken
        } catch {
          // Best-effort, like the revocation itself.
        }
      }
      await revokeSession(auth, token, authOptions)
    },
    refreshIfDue,
    client: () => {
      const { session } = store.getSnapshot()
      return session === null ? null : clientFor(session)
    },
    updatePassword: async (currentPassword, newPassword) => {
      const { session } = store.getSnapshot()
      const email = session?.email ?? null
      if (auth === null || session === null || email === null) throw new PasswordChangeRefused(0, "Nobody is signed in")
      // Auth ends every other session of the Login when the password changes,
      // the one held a moment ago included, so the verification's is kept.
      const who = whoOf(session)
      const adopt = (fresh: ApiSession) => store.set((state) => (state.session !== null && whoOf(state.session) === who ? { ...state, session: fresh } : state))
      try {
        adopt(await changePassword(auth, email, currentPassword, newPassword, authOptions))
      } catch (error) {
        // An update whose answer was lost may have gone through: keep the verification's session all the same.
        if (error instanceof PasswordChangeRefused && error.session !== null) adopt(error.session)
        throw error
      }
    },
    kept: () => keeping,
  }
}

const NO_ANSWER = "No connection. Try again when you have signal."

/** A refused sign-in for the driver: a wrong pair and no answer in the app's own words, which say what to check, and anything else in Auth's. */
export function refusedSignIn(error: unknown): string {
  if (!(error instanceof SignInRefused)) return "Sign-in failed"
  if (error.status === 0) return NO_ANSWER
  return error.message === "Invalid login credentials" ? "Wrong e-mail or password. Check both." : error.message
}

/** A password not changed, for the driver. Where the change went out and its answer was lost, it may have gone through. */
export function refusedPassword(error: unknown): string {
  if (!(error instanceof PasswordChangeRefused)) return "The password could not be changed"
  if (error.status !== 0) return error.message
  return error.session === null ? NO_ANSWER : "The connection was lost. The password may have been changed."
}

const RAN_OUT = "Your session ran out. Sign in again."

/** What the sign-in screen says of how the last session ended; null when there is nothing to say (a first launch, a sign-out the driver asked for). */
export function endingSentence(ended: SessionEnding | null): string | null {
  if (ended === null || ended.reason === "signed-out") return null
  if (ended.reason === "expired") return RAN_OUT
  // Auth's words for a refresh token it no longer honours are about the token, which a driver never sees.
  if (ended.by === "auth" && ended.detail.startsWith("Invalid Refresh Token")) return RAN_OUT
  return ended.detail
}
