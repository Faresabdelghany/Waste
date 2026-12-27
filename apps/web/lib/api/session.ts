// The API session apart from React (Issue #150): who the browser is signed in
// as, and the one place that decides when that begins and ends. The provider
// (components/platform/api-session-store.tsx) holds one controller, binds it to
// the browser's storage (`attachStorage`), tells it of other tabs' writes
// (`storageChanged`), and ticks its refresh; everything else here is testable
// against a scripted `fetch` and in-memory storages, which is how its tests
// drive it. A sign-out in one tab signs the browser's other tabs out, since
// they share its access token.
//
// A session ends three ways, and `ended` says which, so /login can say why:
//
//   signed out  — the person asked; the session is dropped at once and
//                 revoked at Auth best-effort (auth.ts, `signOut`);
//   refused     — the account itself was refused: an API answer of the
//                 problem type `NO_ACTIVE_ACCOUNT` (the other beyond
//                 `about:blank`, O1's `NO_PROOF_STORAGE`, ends nothing), from
//                 `/me` or any other call (every client this hands out tells
//                 it of a refusal before throwing it, client.ts `onRefused`),
//                 or a refresh Auth would not honour, which is how the hook's
//                 "This account is deactivated" arrives mid-session; the
//                 sentence is kept to show;
//   expired     — the access token ran out and nobody could refresh it (no
//                 identity provider configured, or a tab that did not sign in
//                 itself and so holds no refresh token).
//
// Authentication and authorization stay apart: a 403 of `about:blank` is a
// role's grant refused, which the person sees in-session as before, and it
// ends nothing. Nor does a request that never reached the API.
//
// `me` is the caller as `/me` last answered for the open session: the
// landing (`landingOf`, landing.ts) and the sidebar's identity read it, and a
// new session starts without one.
import type { Me } from "@waste/contracts/me"

import { createExternalStore, type ExternalStore } from "../external-store"
import {
  choosePassword,
  isExpired,
  openPasswordLink,
  PasswordChangeRefused,
  PasswordLinkRefused,
  type PasswordLink,
  refreshSession,
  refusedAtRefresh,
  requestMagicLink,
  requestPasswordReset,
  type RedirectOutcome,
  signInWithPassword,
  SignInRefused,
  signOut as revokeSession,
  updatePassword as changePassword,
  type ApiSession,
  type AuthOptions,
  whoOf,
} from "./auth"
import { get, UNREACHABLE_STATUS, type ApiClient } from "./client"
import type { ApiConfig, AuthConfig } from "./config"
import { ApiProblem, genericProblem, isAccountRefusal, isUnanswered, problemOfError, problemSentence, type Problem } from "./problem"
import { PHONE_ONLY_SENTENCE, PhoneOnlyAccount, worksOnThePhoneAlone } from "./phone-only"
import { isPortalSession } from "./portal-session"
import { readStoredSession, writeStoredSession } from "./session-storage"

/**
 * How the last session ended: the person signed out; the account was
 * refused — by the API (`NO_ACTIVE_ACCOUNT`), by Auth at a refresh, or by
 * the web itself, which has no page for a driver (phone-only.ts); `by` says
 * which — with the sentence /login shows; or it ran out with nobody
 * able to refresh it.
 */
export type SessionEnding = { reason: "signed-out" } | { reason: "refused"; detail: string; by: "api" | "auth" | "web" } | { reason: "expired" }

export type SessionState = {
  session: ApiSession | null
  /** Flips to true once the browser's stored session has been read. */
  hydrated: boolean
  /** How the last session ended; null while one is open, and before any has ended. */
  ended: SessionEnding | null
  /** The caller as `/me` last answered for the open session; null until it has. */
  me: Me | null
  /** Why the open session's last read of `/me` failed short of the account's refusal, which ends the session instead: the API down or unreachable. Null once `/me` answers, and while no read has failed. */
  meProblem: Problem | null
}

/** Before the browser's storage is read: nobody signed in, and nothing known yet. The server renders this. */
export const UNREAD_SESSION: SessionState = { session: null, hydrated: false, ended: null, me: null, meProblem: null }

/**
 * What a pane says while the caller's grants are not known — `/me` still read,
 * or its read failed — in place of "not shown to your role", which only `/me`'s
 * answer can say; null once it has answered.
 */
export function accessUnknownSentence(state: Pick<SessionState, "me" | "meProblem">): string | null {
  if (state.me !== null) return null
  if (state.meProblem === null) return "Reading your access from the API…"
  // A proxy's text in place of the API's answer is nobody's to read (#679).
  if (isUnanswered(state.meProblem)) return "Your access could not be read because the API could not be reached. Reload the page to try again."
  return `Your access could not be read from the API (${problemSentence(state.meProblem)}). Reload the page to try again.`
}

// Who a session is, apart from its tokens: the client's rule, which every caller of this module reads from here.
export { whoOf }

export type ApiSessionOptions = {
  /** The API the clients call; null when the adapter is off. */
  api: ApiConfig | null
  /** The identity provider sign-in, refresh, password change and sign-out go to; null when none is configured. */
  auth: AuthConfig | null
  /** The `fetch` every call goes through, to Auth and to the API alike; the environment's when absent. */
  fetch?: typeof fetch
  now?: () => number
}

export type ApiSessionController = {
  readonly store: ExternalStore<SessionState>
  readonly api: ApiConfig | null
  readonly auth: AuthConfig | null
  /** The session read from the browser's storage, or null: the state is hydrated from here on. */
  hydrate: (session: ApiSession | null) => void
  /**
   * Binds the session to the browser's storage (session-storage.ts): reads
   * the stored session into the state, which is hydrated from here on, and
   * writes back every session held — except that a tab's own expiry leaves
   * the shared half alone, since another tab may have refreshed it. Answers
   * the unbinding.
   */
  attachStorage: (shared: Storage, tab: Storage) => () => void
  /**
   * Another tab wrote the shared half. Its removal — a sign-out or a refusal
   * there — signs this tab out too. A tab with no refresh token of its own,
   * one that borrowed the shared token, takes the token another tab
   * refreshed or signed in with; a tab that signed in itself keeps its own.
   */
  storageChanged: () => void
  /** Signs in and opens the session; the attempt clears why the last one ended. Throws `SignInRefused` in Auth's words. */
  signIn: (email: string, password: string) => Promise<ApiSession>
  /** Asks Auth to e-mail the portal's magic link to the address, to come back to `redirectTo` (#382); throws `SignInRefused` only when the request failed. */
  requestSignInLink: (email: string, redirectTo: string) => Promise<void>
  /** Opens the session a magic link brought back (`sessionOfRedirect`), as a sign-in does, or ends the attempt with Auth's refusal of the link. */
  adopt: (outcome: NonNullable<RedirectOutcome>) => void
  /**
   * Chooses a password by a link Auth e-mailed, an invitation's (ADR-0017) or
   * a forgotten password's (ADR-0018): opens the session the link's token
   * names, sets the Login's password and keeps that session, as a sign-in
   * does. The link is spent by the first step, so a password Auth refuses
   * keeps the opened session for the next try with the same link.
   * Throws `PasswordLinkRefused`.
   */
  choosePasswordByLink: (kind: PasswordLink, tokenHash: string, password: string) => Promise<void>
  /**
   * Asks Auth to e-mail a link to choose a new password (ADR-0018). Settles
   * alike whether the address has a Login or not; throws `SignInRefused` only
   * when the request itself failed.
   */
  requestPasswordReset: (email: string) => Promise<void>
  /** Drops the session at once, then revokes it at Auth best-effort; settles when Auth has answered or not. */
  signOut: () => Promise<void>
  /** Refreshes the token when it is about to expire; ends the session when Auth refuses or nobody can refresh it. */
  refreshIfDue: () => Promise<void>
  /** The client for the open session — null while the adapter is off, nobody is signed in, or the token has expired unrefreshed. */
  client: () => ApiClient | null
  /** The client for a given session, carrying the rule that ends it on the account's refusal. */
  clientFor: (session: ApiSession) => ApiClient | null
  /**
   * `GET /me` for the open session, kept in the state as `me`; one read in
   * flight per person, shared. An account refusal ends the session before
   * the promise rejects with it, and so does an account whose work is the
   * phone app's alone (`PhoneOnlyAccount`). A portal session (#382) has no office
   * account: it is refused here without asking, and reads `/portal/me`.
   */
  loadMe: () => Promise<Me>
  /** Changes the password (auth.ts, `updatePassword`) and keeps the fresh session it ran under; throws `PasswordChangeRefused`. */
  updatePassword: (currentPassword: string, newPassword: string) => Promise<void>
}

export function createApiSession({ api, auth, fetch: doFetch, now = Date.now }: ApiSessionOptions): ApiSessionController {
  const store = createExternalStore<SessionState>(UNREAD_SESSION)
  const authOptions: AuthOptions = { ...(doFetch === undefined ? {} : { fetch: doFetch }), now }
  let refreshing: Promise<void> | null = null
  let meInFlight: { who: string; read: Promise<Me> } | null = null
  let attached: { shared: Storage; tab: Storage } | null = null
  /** The session a password link opened while its password is still to be set: the link works once. */
  let linked: { tokenHash: string; session: ApiSession } | null = null

  const hydrate = (session: ApiSession | null) => store.set((state) => ({ ...state, session, hydrated: true }))

  const endWhen = (holds: (current: ApiSession) => boolean, ending: SessionEnding) => {
    store.set((state) => (state.session !== null && holds(state.session) ? { ...state, session: null, me: null, meProblem: null, ended: ending } : state))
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
  // answer belongs to whichever held session still carries the refresh token
  // it spent: a second read of the stored session is a new object with the
  // same tokens (React's development double mount does exactly that).
  const refreshIfDue = (): Promise<void> => {
    const { session, hydrated } = store.getSnapshot()
    if (!hydrated || session === null || !isExpired(session, now())) return Promise.resolve()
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
        // A refresh Auth refused ends the session; one it could not answer now is tried again on the next tick.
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
    api,
    auth,
    hydrate,
    attachStorage: (shared, tab) => {
      hydrate(readStoredSession(shared, tab))
      attached = { shared, tab }
      let written: ApiSession | null | undefined
      const persist = () => {
        const { session, ended } = store.getSnapshot()
        if (session === written) return
        written = session
        if (session === null && ended?.reason === "expired") return
        writeStoredSession(shared, tab, session)
      }
      // Written back once, so a shared half in an older shape takes this one — and a refresh token it carried leaves localStorage.
      persist()
      const unsubscribe = store.subscribe(persist)
      return () => {
        unsubscribe()
        if (attached?.shared === shared && attached.tab === tab) attached = null
      }
    },
    storageChanged: () => {
      if (attached === null) return
      // The shared half alone: this tab's refresh token, if it has one, belongs to its own session.
      const stored = readStoredSession(attached.shared, null)
      const { session } = store.getSnapshot()
      if (stored === null) {
        if (session !== null) endWhen((current) => current === session, { reason: "signed-out" })
        return
      }
      if (session !== null && (session.refreshToken !== null || session.accessToken === stored.accessToken)) return
      const samePerson = session !== null && whoOf(session) === whoOf(stored)
      store.set((state) => ({ ...state, session: stored, ended: null, me: samePerson ? state.me : null, meProblem: samePerson ? state.meProblem : null }))
    },
    signIn: async (email, password) => {
      if (auth === null) throw new SignInRefused(0, "Password sign-in is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY")
      // A new attempt answers for itself: why the last session ended is not said beside this one's refusal.
      store.set((state) => (state.ended === null ? state : { ...state, ended: null }))
      const session = await signInWithPassword(auth, email, password, authOptions)
      store.set((state) => ({ ...state, session, ended: null, me: null, meProblem: null }))
      return session
    },
    requestSignInLink: async (email, redirectTo) => {
      if (auth === null) throw new SignInRefused(0, "Sign-in is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY")
      store.set((state) => (state.ended === null ? state : { ...state, ended: null }))
      await requestMagicLink(auth, email, redirectTo, authOptions)
    },
    requestPasswordReset: async (email) => {
      if (auth === null) throw new SignInRefused(0, "Sign-in is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY")
      await requestPasswordReset(auth, email, authOptions)
    },
    adopt: (outcome) => {
      if ("session" in outcome) store.set((state) => ({ ...state, session: outcome.session, hydrated: true, ended: null, me: null, meProblem: null }))
      else store.set((state) => (state.session === null ? { ...state, ended: { reason: "refused", detail: outcome.refused, by: "auth" } } : state))
    },
    choosePasswordByLink: async (kind, tokenHash, password) => {
      if (auth === null) throw new PasswordLinkRefused("unanswered", "Sign-in is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY")
      const opened = linked?.tokenHash === tokenHash ? linked.session : await openPasswordLink(auth, kind, tokenHash, authOptions)
      linked = { tokenHash, session: opened }
      await choosePassword(auth, opened, password, authOptions)
      linked = null
      store.set((state) => ({ ...state, session: opened, hydrated: true, ended: null, me: null, meProblem: null }))
    },
    signOut: async () => {
      const { session } = store.getSnapshot()
      if (session === null) return
      endWhen((current) => current === session, { reason: "signed-out" })
      if (auth === null) return
      // Auth refuses to revoke under a token that has run out, which would
      // leave the refresh token live: a tab that holds one refreshes first.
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
    clientFor,
    loadMe: async () => {
      // A token that has run out is refreshed first — a reload after a laptop slept past the hour.
      await refreshIfDue()
      const { session } = store.getSnapshot()
      const client = session === null ? null : clientFor(session)
      if (session === null || client === null) throw new ApiProblem(genericProblem(UNREACHABLE_STATUS, "Nobody is signed in"))
      if (isPortalSession(session)) throw new ApiProblem(genericProblem(403, "A portal session has no office account: it reads /portal/me"))
      const who = whoOf(session)
      if (meInFlight !== null && meInFlight.who === who) return meInFlight.read
      const read = get<Me>(client, "/me").then(
        (me) => {
          if (worksOnThePhoneAlone(me)) {
            endWhen((current) => whoOf(current) === who, { reason: "refused", detail: PHONE_ONLY_SENTENCE, by: "web" })
            // This tab's session alone (`scope=local`), so the phone stays signed in.
            if (auth !== null) void revokeSession(auth, session.accessToken, authOptions)
            throw new PhoneOnlyAccount()
          }
          store.set((state) => (state.session !== null && whoOf(state.session) === who ? { ...state, me, meProblem: null } : state))
          return me
        },
        (error: unknown) => {
          // The account's refusal ends the session (`refused`); anything else leaves the grants unknown, and says why.
          const problem = problemOfError(error)
          if (!isAccountRefusal(problem)) store.set((state) => (state.session !== null && whoOf(state.session) === who ? { ...state, meProblem: problem } : state))
          throw error
        },
      )
      meInFlight = { who, read }
      const settled = () => {
        if (meInFlight?.read === read) meInFlight = null
      }
      read.then(settled, settled)
      return read
    },
    updatePassword: async (currentPassword, newPassword) => {
      const { session, me } = store.getSnapshot()
      const email = session?.email ?? me?.user.email ?? null
      if (auth === null || session === null || email === null) throw new PasswordChangeRefused(0, "Nobody is signed in")
      // Auth ends every other session of the Login when the password changes,
      // the one held a moment ago included, so the verification's is kept.
      const who = whoOf(session)
      const keep = (fresh: ApiSession) => store.set((state) => (state.session !== null && whoOf(state.session) === who ? { ...state, session: fresh } : state))
      try {
        keep(await changePassword(auth, email, currentPassword, newPassword, authOptions))
      } catch (error) {
        // An update whose answer was lost may have gone through: keep the verification's session all the same.
        if (error instanceof PasswordChangeRefused && error.session !== null) keep(error.session)
        throw error
      }
    },
  }
}
