// Signing in, as the web does it (Issue #81): Supabase Auth's endpoints,
// spoken directly. The API verifies a Supabase access token (ADR-0001; the
// hook puts the home company into it), so the web needs one, and the calls
// that get, keep and end one are small enough that a client library would
// weigh more than it carries into the bundle:
//
//   POST {supabaseUrl}/auth/v1/token?grant_type=password       { email, password }
//   POST {supabaseUrl}/auth/v1/token?grant_type=refresh_token  { refresh_token }
//   PUT  {supabaseUrl}/auth/v1/user                            { password }       (bearer)
//   POST {supabaseUrl}/auth/v1/logout?scope=local                                 (bearer)
//
// all under the project's publishable key as `apikey`; the two token grants
// answer the same session body: the access token, when it expires, and the
// refresh token that gets the next one. The last two are Issue #150's: a
// person changes the temporary password they were handed, and a sign-out
// revokes the session. Sign-up is not here: it is off (supabase/config.toml).
// On the Pilot a Login is made by the Supabase organisation's Owner in the
// dashboard (supabase/README.md) or, for a new Company's administrator, by
// the invitation the API has Auth e-mail (ADR-0017), whose link this file
// opens:
//
//   POST {supabaseUrl}/auth/v1/verify   { type: "invite", token_hash }
//
// Either way the access token hook binds the Login to the person's User
// Account on its first token. A person who forgot their password asks for a
// link the same way (ADR-0018), and it is opened the same way:
//
//   POST {supabaseUrl}/auth/v1/recover  { email }
//   POST {supabaseUrl}/auth/v1/verify   { type: "recovery", token_hash }
//
// The functions take `fetch` from the environment (a test hands its own) and
// know nothing of the browser or of storage: session.ts keeps the session and
// decides when to refresh and when it has ended.
import type { AuthConfig } from "./config"

export type ApiSession = {
  accessToken: string
  /**
   * What gets the next access token; null in a tab that did not sign in
   * itself — the refresh token is kept tab-scoped (api-session-store.tsx),
   * so such a tab has the access token's remaining life and then signs in.
   */
  refreshToken: string | null
  /** The instant the access token stops being accepted, in epoch milliseconds. */
  expiresAt: number
  /** Whose session this is, as Auth spelled it; shown, never trusted for anything else. */
  email: string | null
  /** Auth's id for the account (`user.id`), the same across every refresh: what a consumer keys on to know the person has not changed. */
  userId: string | null
}

/** A sign-in the identity provider refused, in its own words. */
export class SignInRefused extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = "SignInRefused"
    this.status = status
  }
}

/**
 * Whether a refresh that failed was Auth refusing the session — a 4xx: the
 * refresh token spent or revoked, the hook refusing the account — rather
 * than Auth not answering now, which is tried again: no answer at all, a
 * timeout (408), a rate limit (429) or a failure of its own (5xx).
 */
export function refusedAtRefresh(error: unknown): error is SignInRefused {
  return error instanceof SignInRefused && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429
}

/**
 * Who a session is, apart from its tokens: Auth's user id, the same across
 * every refresh, else the e-mail, else the token itself (the older, never
 * worse behaviour of reloading on a refresh).
 */
export function whoOf(session: ApiSession): string {
  return session.userId ?? session.email ?? session.accessToken
}

/**
 * How long before its expiry a token is treated as expired, so a request sent
 * a moment before the deadline does not arrive after it. One minute.
 */
export const EXPIRY_MARGIN_MS = 60_000

export function isExpired(session: Pick<ApiSession, "expiresAt">, now = Date.now()): boolean {
  return session.expiresAt - EXPIRY_MARGIN_MS <= now
}

type TokenResponse = {
  access_token?: unknown
  refresh_token?: unknown
  expires_in?: unknown
  expires_at?: unknown
  user?: { id?: unknown; email?: unknown } | null
}

export function sessionOf(body: unknown, now = Date.now()): ApiSession | null {
  if (typeof body !== "object" || body === null) return null
  const token = body as TokenResponse
  if (typeof token.access_token !== "string" || typeof token.refresh_token !== "string") return null
  // `expires_in` is seconds from now, which this device's clock can count;
  // `expires_at`, epoch seconds on Auth's clock, only when that is all there
  // is, since a device clock that is off would read it as long past or far off.
  const expiresAt =
    typeof token.expires_in === "number"
      ? now + token.expires_in * 1000
      : typeof token.expires_at === "number"
        ? token.expires_at * 1000
        : null
  if (expiresAt === null) return null
  const email = token.user && typeof token.user.email === "string" ? token.user.email : null
  const userId = token.user && typeof token.user.id === "string" ? token.user.id : null
  return { accessToken: token.access_token, refreshToken: token.refresh_token, expiresAt, email, userId }
}

/**
 * The sentence an Auth refusal carries, or null when its body carries none.
 * Auth has spelled its errors two ways over time — `{ msg }` with a `code`,
 * and OAuth's `{ error, error_description }` — so both are read.
 */
function authSentence(body: unknown): string | null {
  if (typeof body === "object" && body !== null) {
    const candidate = body as Record<string, unknown>
    for (const key of ["msg", "error_description", "message", "error"]) {
      const value = candidate[key]
      if (typeof value === "string" && value !== "") return value
    }
  }
  return null
}

export function refusalMessage(body: unknown, status: number): string {
  return authSentence(body) ?? (status === 400 || status === 401 ? "The e-mail address or the password is not right" : `Sign-in failed (HTTP ${status})`)
}

type AuthAnswer = { status: number; ok: boolean; body: unknown }

/**
 * One request to Auth under the publishable key, and under the person's
 * access token when one is given. Resolves with whatever Auth answered, its
 * body parsed where it is JSON (a 204 is not); rejects only when Auth did not
 * answer at all, with the sentence `unreachable` spells.
 */
async function callAuth(config: AuthConfig, path: string, { method, token, body }: { method: string; token?: string; body?: unknown }, doFetch: typeof fetch): Promise<AuthAnswer> {
  let response: Response
  try {
    response = await doFetch(`${config.supabaseUrl}${path}`, {
      method,
      headers: {
        apikey: config.anonKey,
        accept: "application/json",
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch (cause) {
    throw new Error(`The identity provider at ${config.supabaseUrl} did not answer${cause instanceof Error && cause.message ? ` (${cause.message})` : ""}`)
  }
  let parsed: unknown = null
  try {
    parsed = await response.json()
  } catch {
    parsed = null
  }
  return { status: response.status, ok: response.ok, body: parsed }
}

const unreachable = (error: unknown): string => (error instanceof Error ? error.message : "The identity provider did not answer")

async function token(config: AuthConfig, grant: string, body: unknown, doFetch: typeof fetch, now: number): Promise<ApiSession> {
  let answer: AuthAnswer
  try {
    answer = await callAuth(config, `/auth/v1/token?grant_type=${grant}`, { method: "POST", body }, doFetch)
  } catch (error) {
    throw new SignInRefused(0, unreachable(error))
  }
  if (!answer.ok) throw new SignInRefused(answer.status, refusalMessage(answer.body, answer.status))
  const session = sessionOf(answer.body, now)
  if (session === null) throw new SignInRefused(answer.status, "The identity provider answered without a session")
  return session
}

export type AuthOptions = { fetch?: typeof fetch; now?: () => number }

export function signInWithPassword(config: AuthConfig, email: string, password: string, { fetch: doFetch = fetch, now = Date.now }: AuthOptions = {}): Promise<ApiSession> {
  return token(config, "password", { email: email.trim(), password }, doFetch, now())
}

/** The next session from a refresh token; throws `SignInRefused` when Auth no longer honours it. */
export function refreshSession(config: AuthConfig, refreshToken: string, { fetch: doFetch = fetch, now = Date.now }: AuthOptions = {}): Promise<ApiSession> {
  return token(config, "refresh_token", { refresh_token: refreshToken }, doFetch, now())
}

/** A password change Auth refused, in words for the person making it: the current password did not verify, or the new one will not do. */
export class PasswordChangeRefused extends Error {
  readonly status: number
  /**
   * The session the verification opened, when the change may have gone
   * through all the same — Auth did not answer the update, or failed at it —
   * so the caller keeps it: it is valid whichever way the change went, and
   * the session held before may not be. Null otherwise.
   */
  readonly session: ApiSession | null

  constructor(status: number, message: string, session: ApiSession | null = null) {
    super(message)
    this.name = "PasswordChangeRefused"
    this.status = status
    this.session = session
  }
}

/**
 * Sets a new password for the person signed in as `email` (Issue #150), in
 * two steps. The current password is verified by signing in with it —
 * Supabase's "secure password change" would ask for a nonce it mails, and no
 * mail is sent on the Pilot — and the new one is set by `PUT /auth/v1/user`
 * under the access token that sign-in answered, never before it. Auth ends
 * every other session of the Login when its password changes, the one the
 * web held included, so the session the update ran under is the one to keep:
 * it is answered, and the caller adopts it. Refused with
 * `PasswordChangeRefused`: the current password not right (400); the new one
 * in Auth's words (a 422 for one too short or unchanged), the verification's
 * session revoked, since nobody would hold it; or the update unanswered
 * (status 0) or failed (5xx), when the change may have gone through and the
 * verification's session is handed back to keep.
 */
export async function updatePassword(
  config: AuthConfig,
  email: string,
  currentPassword: string,
  newPassword: string,
  { fetch: doFetch = fetch, now = Date.now }: AuthOptions = {},
): Promise<ApiSession> {
  let verified: ApiSession
  try {
    verified = await signInWithPassword(config, email, currentPassword, { fetch: doFetch, now })
  } catch (error) {
    if (!(error instanceof SignInRefused)) throw error
    throw new PasswordChangeRefused(error.status, error.status === 400 ? "The current password is not right" : error.message)
  }
  let answer: AuthAnswer
  try {
    answer = await callAuth(config, "/auth/v1/user", { method: "PUT", token: verified.accessToken, body: { password: newPassword } }, doFetch)
  } catch (error) {
    throw new PasswordChangeRefused(0, unreachable(error), verified)
  }
  if (answer.ok) return verified
  const refusal = authSentence(answer.body) ?? `The new password was not accepted (HTTP ${answer.status})`
  if (answer.status >= 500) throw new PasswordChangeRefused(answer.status, refusal, verified)
  await signOut(config, verified.accessToken, { fetch: doFetch })
  throw new PasswordChangeRefused(answer.status, refusal)
}

/** The shortest password Auth takes (`minimum_password_length`, supabase/config.toml), said before Auth is asked. */
export const MINIMUM_PASSWORD_LENGTH = 8

/**
 * The two links Auth e-mails that end in a password chosen on a page of this
 * web: an `invite`, a new Login's first password (ADR-0017), and a
 * `recovery`, a new one for a person who forgot theirs (ADR-0018). The word
 * is Auth's own, the `type` its `verify` takes.
 */
export type PasswordLink = "invite" | "recovery"

/**
 * A password link that did not end in a password, by what refused it: the
 * `link`, which Auth no longer takes (spent, replaced by a newer one, or run
 * out); the `password`, in Auth's words, with the link already spent and its
 * session still good for another try; or `unanswered`, Auth not answering or
 * failing, which trying again may get past.
 */
export class PasswordLinkRefused extends Error {
  readonly kind: "link" | "password" | "unanswered"

  constructor(kind: PasswordLinkRefused["kind"], message: string) {
    super(message)
    this.name = "PasswordLinkRefused"
    this.kind = kind
  }
}

/** What a person is told when their link no longer opens anything, and who has the next one. */
export const PASSWORD_LINK_SPENT: Record<PasswordLink, string> = {
  invite: "This invitation link has expired or was already used. Ask the person who invited you to send a new one.",
  recovery: "This link has expired or was already used.",
}

/**
 * Opens the session a password link names: `POST /auth/v1/verify` with the
 * link's one-time token. An invitation's confirms the Login the invitation
 * made and answers its first session, the access token hook binding it to the
 * invited User Account as it is issued (ADR-0017); a recovery's answers a
 * session of the Login whose password was forgotten (ADR-0018). A POST the
 * page makes when the person presses its button, never a GET the link itself
 * makes, so a mail scanner that opens the link spends nothing. The token
 * works once, and only as the kind it was made as.
 */
export async function openPasswordLink(config: AuthConfig, kind: PasswordLink, tokenHash: string, { fetch: doFetch = fetch, now = Date.now }: AuthOptions = {}): Promise<ApiSession> {
  let answer: AuthAnswer
  try {
    answer = await callAuth(config, "/auth/v1/verify", { method: "POST", body: { type: kind, token_hash: tokenHash } }, doFetch)
  } catch (error) {
    throw new PasswordLinkRefused("unanswered", unreachable(error))
  }
  if (answer.status === 429 || answer.status >= 500) throw new PasswordLinkRefused("unanswered", refusalMessage(answer.body, answer.status))
  if (!answer.ok) throw new PasswordLinkRefused("link", PASSWORD_LINK_SPENT[kind])
  const session = sessionOf(answer.body, now())
  if (session === null) throw new PasswordLinkRefused("unanswered", "The identity provider answered without a session")
  return session
}

/**
 * Sets the password of the Login a password link opened, under the session
 * `openPasswordLink` answered: `PUT /auth/v1/user`. No current password is
 * asked: an invited Login has none, and a forgotten one cannot be given.
 * Auth judges the new one in its own words, and the session stays the one to
 * keep.
 */
export async function choosePassword(config: AuthConfig, session: ApiSession, password: string, { fetch: doFetch = fetch }: AuthOptions = {}): Promise<void> {
  let answer: AuthAnswer
  try {
    answer = await callAuth(config, "/auth/v1/user", { method: "PUT", token: session.accessToken, body: { password } }, doFetch)
  } catch (error) {
    throw new PasswordLinkRefused("unanswered", unreachable(error))
  }
  if (answer.ok) return
  const refusal = authSentence(answer.body) ?? `The password was not accepted (HTTP ${answer.status})`
  throw new PasswordLinkRefused(answer.status === 429 || answer.status >= 500 ? "unanswered" : "password", refusal)
}

/**
 * Asks Auth to e-mail a link to choose a new password (ADR-0018):
 * `POST /auth/v1/recover`. Auth's own mailer sends it, from the project's
 * Reset password template, whose link opens this web's page with the
 * one-time token in its fragment (`openPasswordLink`).
 *
 * Resolves the same way whether the address has a Login or not: Auth answers
 * an unknown one as it answers a known one, and the person is told the same
 * either way, so the page does not say who holds an account. Throws
 * `SignInRefused` only when the request itself failed: Auth did not answer,
 * asked to slow down (429), or failed (5xx), a mail that could not be sent
 * among them.
 */
export async function requestPasswordReset(config: AuthConfig, email: string, { fetch: doFetch = fetch }: AuthOptions = {}): Promise<void> {
  let answer: AuthAnswer
  try {
    answer = await callAuth(config, "/auth/v1/recover", { method: "POST", body: { email: email.trim() } }, doFetch)
  } catch (error) {
    throw new SignInRefused(0, unreachable(error))
  }
  if (answer.ok) return
  if (answer.status === 429) throw new SignInRefused(429, "Too many e-mails were asked for; wait a few minutes and try again")
  if (answer.status >= 500) throw new SignInRefused(answer.status, "The e-mail could not be sent; try again in a few minutes")
}

/**
 * Revokes a session at Auth (`POST /auth/v1/logout`, Issue #150), so its
 * refresh token is spent whatever becomes of the browser's copy. The scope
 * is `local`, this session alone: Auth's default would end every session of
 * the Login, and a person signed in on a phone and a laptop signs out of the
 * one in their hand. Best-effort, so nothing is thrown — an expired token, a
 * refusal and a lost network all leave the caller doing what it does next
 * anyway, which is dropping the session it holds.
 */
export async function signOut(config: AuthConfig, accessToken: string, { fetch: doFetch = fetch }: AuthOptions = {}): Promise<void> {
  try {
    await callAuth(config, "/auth/v1/logout?scope=local", { method: "POST", token: accessToken }, doFetch)
  } catch {
    // Best-effort: Auth did not answer, and the session is dropped all the same.
  }
}

/**
 * Asks Auth to e-mail a magic link for the citizen portal (#382):
 * `POST /auth/v1/otp?redirect_to=…` with `create_user: false`, so a link goes
 * only to a Login that already exists — sign-up stays off (supabase/config.toml)
 * and a Login is made, and bound to its Portal Account, as every Login is.
 * The link comes back to `redirectTo` with the session in its fragment
 * (`sessionOfRedirect`). Auth's own mailer sends it; where the Pilot's Logins
 * and its mail come from is the owner's decision (#382), not this function's.
 *
 * Resolves the same way whether the address has a Login or not: Auth refuses
 * an unknown one (`create_user: false`, a 4xx), and the person is told the
 * same either way, so the page does not say who holds an account. Throws
 * `SignInRefused` only when the request itself failed: Auth did not answer,
 * asked to slow down (429), or failed (5xx).
 */
export async function requestMagicLink(config: AuthConfig, email: string, redirectTo: string, { fetch: doFetch = fetch }: AuthOptions = {}): Promise<void> {
  let answer: AuthAnswer
  try {
    answer = await callAuth(config, `/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`, { method: "POST", body: { email: email.trim(), create_user: false } }, doFetch)
  } catch (error) {
    throw new SignInRefused(0, unreachable(error))
  }
  if (answer.ok) return
  if (answer.status === 429) throw new SignInRefused(429, authSentence(answer.body) ?? "Too many links were asked for; wait a minute and try again")
  if (answer.status >= 500) throw new SignInRefused(answer.status, refusalMessage(answer.body, answer.status))
}

/** What a magic link brought back in the address's fragment: a session, Auth's refusal of the link, or nothing of either. */
export type RedirectOutcome = { session: ApiSession } | { refused: string } | null

/** The claims of an access token's payload, unverified: for the web to tell a session's kind apart, never to trust. Null for anything that is not a JWT. */
export function claimsOf(accessToken: string): Record<string, unknown> | null {
  const payload = accessToken.split(".")[1]
  if (payload === undefined || payload === "") return null
  try {
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "="))
    const claims: unknown = JSON.parse(decodeURIComponent(Array.from(json, (char) => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")))
    return typeof claims === "object" && claims !== null && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * The session a magic link brought back (#382): Auth's verify redirects to
 * `redirect_to` with `#access_token=…&refresh_token=…&expires_in=…` (the
 * implicit flow; this web holds no PKCE verifier), or with `#error=…` and its
 * description when the link was spent or ran out. The person's id and
 * address are read off the token's own claims, since the fragment carries no
 * user object.
 */
export function sessionOfRedirect(hash: string, now = Date.now()): RedirectOutcome {
  const fields = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash)
  const error = fields.get("error_description") ?? fields.get("error")
  if (error !== null && error !== "") return { refused: error }
  const accessToken = fields.get("access_token")
  if (accessToken === null) return null
  const claims = claimsOf(accessToken)
  const expiresIn = Number(fields.get("expires_in"))
  const session = sessionOf(
    {
      access_token: accessToken,
      refresh_token: fields.get("refresh_token"),
      ...(Number.isFinite(expiresIn) && expiresIn > 0 ? { expires_in: expiresIn } : {}),
      ...(fields.get("expires_at") === null ? {} : { expires_at: Number(fields.get("expires_at")) }),
      user: { id: claims?.sub, email: claims?.email },
    },
    now,
  )
  return session === null ? { refused: "The sign-in link came back without a session; ask for a new one" } : { session }
}
