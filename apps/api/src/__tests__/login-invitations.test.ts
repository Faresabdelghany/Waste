// The invitation e-mail's two calls to Auth's admin API (ADR-0017), over a
// scripted fetch: what is asked under which key, and how each of Auth's
// answers is read. The shapes are the ones the local stack's Auth gives.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { deliverInvitation, HAS_LOGIN, InvitationFailed, NO_INVITER, supabaseInviter, type LoginInviter } from "../login-invitations"

type Asked = { url: string; method?: string; headers: Record<string, string>; body: unknown }

function scripted(status: number, body: unknown): { asked: Asked[]; fetch: typeof fetch } {
  const asked: Asked[] = []
  return {
    asked,
    fetch: (async (url: string, init: RequestInit) => {
      asked.push({ url, method: init.method, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) })
      return new Response(body === null ? "" : JSON.stringify(body), { status })
    }) as unknown as typeof fetch,
  }
}

const inviterOver = (status: number, body: unknown) => {
  const { asked, fetch } = scripted(status, body)
  return { asked, inviter: supabaseInviter({ url: "https://ref.supabase.co/", serviceKey: "secret", fetch }) }
}

const EXISTS = { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" }

describe("the invitation's calls to Auth", () => {
  test("an invitation is one POST to /invite under the secret key, naming the address alone", async () => {
    const { asked, inviter } = inviterOver(200, { id: "u", email: "ida@fjordby.example" })
    assert.equal(await inviter.send("ida@fjordby.example"), "sent")
    assert.deepEqual(
      asked.map(({ url, method, body, headers }) => [url, method, body, headers.apikey, headers.authorization]),
      [["https://ref.supabase.co/auth/v1/invite", "POST", { email: "ida@fjordby.example" }, "secret", "Bearer secret"]],
    )
  })

  test("a link is the hashed token of generate_link, asked as an invitation; an answer without one is a failure", async () => {
    const { asked, inviter } = inviterOver(200, { hashed_token: "abc123", action_link: "https://ref.supabase.co/auth/v1/verify?token=abc123&type=invite" })
    assert.deepEqual(await inviter.link("ida@fjordby.example"), { tokenHash: "abc123" })
    assert.deepEqual([asked[0]?.url, asked[0]?.body], ["https://ref.supabase.co/auth/v1/admin/generate_link", { type: "invite", email: "ida@fjordby.example" }])
    await assert.rejects(inviterOver(200, {}).inviter.link("ida@fjordby.example"), InvitationFailed)
  })

  test("an address with a confirmed Login is has-login from both, and nothing is thrown", async () => {
    assert.equal(await inviterOver(422, EXISTS).inviter.send("ida@fjordby.example"), "has-login")
    assert.equal(await inviterOver(422, EXISTS).inviter.link("ida@fjordby.example"), "has-login")
  })

  test("a mail Auth could not send, a rate limit and a refused key each fail in a sentence, the key never in it", async () => {
    const failed = (status: number, body: unknown) => inviterOver(status, body).inviter.send("ida@fjordby.example")
    await assert.rejects(failed(500, { code: 500, error_code: "unexpected_failure", msg: "Error sending invite email" }), /answered 500 while sending the invitation: Error sending invite email/)
    await assert.rejects(failed(429, { code: 429, error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" }), /answered 429.*email rate limit exceeded/)
    await assert.rejects(failed(403, { code: 403, error_code: "not_admin", msg: "User not allowed" }), (error: Error) => error instanceof InvitationFailed && /refused this deployment's secret key/.test(error.message) && !error.message.includes("secret\""))
    await assert.rejects(failed(502, null), /answered 502 while sending the invitation$/)
  })

  test("an Auth that does not answer fails as silent", async () => {
    const inviter = supabaseInviter({ url: "https://ref.supabase.co", serviceKey: "secret", fetch: (() => Promise.reject(new Error("socket hang up"))) as unknown as typeof fetch })
    await assert.rejects(inviter.send("ida@fjordby.example"), /did not answer while sending the invitation/)
  })
})

describe("a new company's invitation", () => {
  const sending = (send: LoginInviter["send"]): LoginInviter => ({ send, link: () => Promise.reject(new Error("not asked")) })

  test("is sent, or says why it was not, and never throws", async () => {
    const logged: unknown[] = []
    const log = (error: unknown) => void logged.push(error)
    assert.deepEqual(await deliverInvitation(null, "ida@fjordby.example", log), { sent: false, reason: NO_INVITER })
    assert.deepEqual(await deliverInvitation(sending(() => Promise.resolve("sent")), "ida@fjordby.example", log), { sent: true, reason: null })
    assert.deepEqual(await deliverInvitation(sending(() => Promise.resolve("has-login")), "ida@fjordby.example", log), { sent: false, reason: HAS_LOGIN })
    assert.deepEqual(await deliverInvitation(sending(() => Promise.reject(new InvitationFailed("The identity provider answered 500"))), "ida@fjordby.example", log), { sent: false, reason: "The identity provider answered 500" })
    assert.deepEqual(logged, [])
    const bug = new TypeError("boom")
    assert.deepEqual(await deliverInvitation(sending(() => Promise.reject(bug)), "ida@fjordby.example", log), { sent: false, reason: "The invitation could not be sent" })
    assert.deepEqual(logged, [bug])
  })
})
