// A Company's administrator is invited by e-mail (ADR-0017): Supabase Auth's
// admin API, under the secret key the API alone holds, server-side, never the
// web's and never logged. Two calls, spoken directly as the web speaks Auth's
// public ones (@waste/client/auth):
//
//   POST {supabaseUrl}/auth/v1/invite                { email }
//   POST {supabaseUrl}/auth/v1/admin/generate_link   { type: "invite", email }
//
// The first makes the address's Login where there is none, unconfirmed and
// without a password, and has Auth mail its invitation through whatever mailer
// the Supabase project is set to (a dashboard setting, so no provider is named
// here). The second makes the same Login and answers the link's one-time
// token without mailing anything: what "Copy invitation link" hands over when
// mail is not set up or did not arrive. Either ends the token of an earlier
// invitation to the address.
//
// Neither touches a Login that is already confirmed: Auth refuses both for
// one (`email_exists`), which is answered `has-login`, so a password somebody
// already has is never changed here. Nothing is called inside a database
// transaction (apps/api/CLAUDE.md), and a deployment without the key has no
// inviter: adding a company works as before and the routes say why.

/** How long one call to Auth may go unanswered: `invite` waits on the mailer's own conversation with its SMTP host. */
export const INVITE_TIMEOUT_MS = 20_000

export type LoginInviter = {
  /** Has Auth e-mail the address its invitation; `has-login` where the address has a confirmed Login already, which is left as it is. */
  send(email: string): Promise<"sent" | "has-login">
  /** A fresh one-time token for the address's invitation link, nothing mailed; `has-login` as above. */
  link(email: string): Promise<{ tokenHash: string } | "has-login">
}

/** Auth did not send the invitation or make its link; `message` is a sentence for the operator's screen, in Auth's own words where it gave any. */
export class InvitationFailed extends Error {
  override name = "InvitationFailed"
}

export type SupabaseInviterOptions = {
  /** The project's URL, `SUPABASE_URL`: Auth is its `/auth/v1`. */
  url: string
  serviceKey: string
  fetch?: typeof globalThis.fetch
  timeoutMs?: number
}

/** Auth's code for an address that has a confirmed Login. */
const EMAIL_EXISTS = "email_exists"

/** The sentence an Auth refusal carries (`msg`, or OAuth's `error_description`), or null. */
function said(answer: unknown): string | null {
  if (typeof answer !== "object" || answer === null) return null
  for (const key of ["msg", "error_description", "message", "error"]) {
    const value = (answer as Record<string, unknown>)[key]
    if (typeof value === "string" && value !== "") return value
  }
  return null
}

export function supabaseInviter({ url, serviceKey, fetch = globalThis.fetch, timeoutMs = INVITE_TIMEOUT_MS }: SupabaseInviterOptions): LoginInviter {
  const base = `${url.replace(/\/+$/, "")}/auth/v1`
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "content-type": "application/json", accept: "application/json" }

  /** One admin call: Auth's parsed answer, `has-login` for a confirmed Login, or `InvitationFailed` saying what Auth did. */
  async function call(path: string, body: unknown, doing: string): Promise<unknown> {
    let response: Response
    try {
      response = await fetch(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
    } catch (cause) {
      throw new InvitationFailed(`The identity provider did not answer while ${doing}`, { cause })
    }
    let answer: unknown = null
    try {
      answer = await response.json()
    } catch {
      answer = null
    }
    if (response.ok) return answer
    const code = (answer as { error_code?: unknown } | null)?.error_code
    if (response.status === 422 && code === EMAIL_EXISTS) return "has-login"
    // The key is the deployment's, not the operator's: say so, never Auth's "User not allowed".
    if (response.status === 401 || response.status === 403) throw new InvitationFailed(`The identity provider refused this deployment's secret key while ${doing}`)
    throw new InvitationFailed(`The identity provider answered ${response.status} while ${doing}${said(answer) === null ? "" : `: ${said(answer)}`}`)
  }

  return {
    async send(email) {
      const answer = await call("/invite", { email }, "sending the invitation")
      return answer === "has-login" ? "has-login" : "sent"
    },
    async link(email) {
      const answer = await call("/admin/generate_link", { type: "invite", email }, "making the invitation link")
      if (answer === "has-login") return "has-login"
      const tokenHash = (answer as { hashed_token?: unknown } | null)?.hashed_token
      if (typeof tokenHash !== "string" || tokenHash === "") throw new InvitationFailed("The identity provider answered without a link")
      return { tokenHash }
    },
  }
}

/** What the routes say where the deployment holds no key. */
export const NO_INVITER = "This deployment holds no Supabase secret key (SUPABASE_SERVICE_ROLE_KEY), so it can neither e-mail an invitation nor make its link. A Login for the address is made in the Supabase dashboard instead."

/** And where the address has a confirmed Login already. */
export const HAS_LOGIN = "This address has a Login already, so no invitation is sent and none is needed: its holder signs in with the password they have."

/**
 * The invitation a new company's administrator is sent, after the company
 * has committed: never a throw, since the company stands whatever becomes of
 * the mail, and the answer says which.
 */
export async function deliverInvitation(inviter: LoginInviter | null, email: string, log: (error: unknown) => void): Promise<{ sent: boolean; reason: string | null }> {
  if (inviter === null) return { sent: false, reason: NO_INVITER }
  try {
    return (await inviter.send(email)) === "sent" ? { sent: true, reason: null } : { sent: false, reason: HAS_LOGIN }
  } catch (error) {
    if (!(error instanceof InvitationFailed)) log(error)
    return { sent: false, reason: error instanceof InvitationFailed ? error.message : "The invitation could not be sent" }
  }
}
