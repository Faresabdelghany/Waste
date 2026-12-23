// The citizen portal's sign-in on the web (#382): the magic-link request to
// Auth, the session its redirect brings back, how a portal session is told
// from the office's by its token, where the gate keeps it, and that it never
// asks the office's `/me`.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { claimsOf, requestMagicLink, SignInRefused, sessionOfRedirect } from "../auth"
import { gateOf, isPublicPath, signInTarget } from "../landing"
import { isPortalPath, isPortalSession, linkRefusedSentence, portalCustomerOf, portalRedirectOf, portalRolesSentence, PORTAL_SIGN_IN_PATH } from "../portal-session"
import { createApiSession } from "../session"
import { bodyOf, json, scripted } from "./scripted-fetch"

const AUTH = { supabaseUrl: "https://project.supabase.co", anonKey: "anon" }
const API = { baseUrl: "http://api.test" }
const NOW = 1_800_000_000_000
const CUSTOMER = "01a0d2a4-a280-7019-8000-0000000000c1"

const base64url = (value: string) => Buffer.from(value, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
/** An unsigned token in a JWT's shape: the web reads its claims and never verifies them. */
const tokenWith = (claims: Record<string, unknown>) => `${base64url(JSON.stringify({ alg: "ES256" }))}.${base64url(JSON.stringify(claims))}.signature`
const portalToken = tokenWith({ sub: "login-ida", email: "ida.jensen@example.dk", app_metadata: { provider: "email", company_id: "c-1", customer_id: CUSTOMER } })
const officeToken = tokenWith({ sub: "login-olivia", email: "olivia@example.dk", app_metadata: { provider: "email", company_id: "c-1" } })

describe("requestMagicLink", () => {
  test("asks Auth's /otp for an existing Login only, under the publishable key, to come back to the portal's sign-in", async () => {
    const script = scripted([() => json({})])
    await requestMagicLink(AUTH, "  ida.jensen@example.dk ", "https://waste.example/portal/sign-in", { fetch: script.fetch })
    const [call] = script.calls
    assert.equal(call?.url, "https://project.supabase.co/auth/v1/otp?redirect_to=https%3A%2F%2Fwaste.example%2Fportal%2Fsign-in")
    assert.equal(call?.init.method, "POST")
    assert.equal((call?.init.headers as Record<string, string>).apikey, "anon")
    assert.deepEqual(bodyOf(call!), { email: "ida.jensen@example.dk", create_user: false })
  })

  test("answers an address with no Login as it answers one with, so the page says nothing of who holds an account", async () => {
    const script = scripted([() => json({ code: "otp_disabled", msg: "Signups not allowed for otp" }, 422)])
    await requestMagicLink(AUTH, "nobody@example.dk", "https://waste.example/portal/sign-in", { fetch: script.fetch })
  })

  test("throws only when the request failed: a rate limit, Auth's own failure, or no answer", async () => {
    await assert.rejects(requestMagicLink(AUTH, "a@b.dk", "x", { fetch: scripted([() => json({ msg: "For security purposes, you can only request this after 52 seconds." }, 429)]).fetch }), (error: unknown) => {
      assert.ok(error instanceof SignInRefused)
      assert.equal(error.status, 429)
      assert.match(error.message, /52 seconds/)
      return true
    })
    await assert.rejects(requestMagicLink(AUTH, "a@b.dk", "x", { fetch: scripted([() => json({}, 500)]).fetch }), SignInRefused)
    const unreachable = (async () => {
      throw new TypeError("fetch failed")
    }) as typeof fetch
    await assert.rejects(requestMagicLink(AUTH, "a@b.dk", "x", { fetch: unreachable }), (error: unknown) => error instanceof SignInRefused && error.status === 0)
  })
})

describe("sessionOfRedirect", () => {
  test("opens the session a link's fragment carries, whose person is read off the token's claims", () => {
    const outcome = sessionOfRedirect(`#access_token=${portalToken}&expires_in=3600&refresh_token=r-1&token_type=bearer&type=magiclink`, NOW)
    assert.deepEqual(outcome, { session: { accessToken: portalToken, refreshToken: "r-1", expiresAt: NOW + 3_600_000, email: "ida.jensen@example.dk", userId: "login-ida" } })
  })

  test("says Auth's refusal of a spent or expired link, and reads nothing from an address with neither", () => {
    assert.deepEqual(sessionOfRedirect("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"), { refused: "Email link is invalid or has expired" })
    assert.match(linkRefusedSentence("Email link is invalid or has expired"), /run out or was used already/)
    assert.equal(sessionOfRedirect(""), null)
    assert.equal(sessionOfRedirect("#section-2"), null)
    assert.deepEqual(sessionOfRedirect(`#access_token=${portalToken}&expires_in=3600`), { refused: "The sign-in link came back without a session; ask for a new one" })
  })

  test("reads no claims from what is not a JWT", () => {
    assert.equal(claimsOf("opaque"), null)
    assert.equal(claimsOf("a.!!!.c"), null)
    assert.deepEqual(claimsOf(tokenWith({ sub: "s", name: "Søren Ærø" })), { sub: "s", name: "Søren Ærø" })
  })
})

describe("a portal session", () => {
  test("is told by the Customer its token names; an office token names none", () => {
    assert.equal(portalCustomerOf({ accessToken: portalToken }), CUSTOMER)
    assert.equal(isPortalSession({ accessToken: portalToken }), true)
    assert.equal(isPortalSession({ accessToken: officeToken }), false)
    assert.equal(isPortalSession({ accessToken: "opaque" }), false)
    assert.equal(isPortalSession(null), false)
  })

  test("is kept to the portal's pages, and a visitor to them signs in at the portal's sign-in, which needs no session", () => {
    assert.equal(portalRedirectOf(true, "/operate"), "/portal")
    assert.equal(portalRedirectOf(true, "/login"), "/portal")
    assert.equal(portalRedirectOf(true, "/portalx"), "/portal")
    assert.equal(portalRedirectOf(true, "/portal"), null)
    assert.equal(portalRedirectOf(true, PORTAL_SIGN_IN_PATH), null)
    assert.equal(portalRedirectOf(false, "/operate"), null)
    assert.equal(isPortalPath("/portal/sign-in"), true)
    assert.equal(isPublicPath(PORTAL_SIGN_IN_PATH), true)
    assert.equal(isPublicPath("/portal"), false)
    assert.equal(gateOf({ configured: true, hydrated: true, signedIn: false }, PORTAL_SIGN_IN_PATH), "show")
    assert.equal(gateOf({ configured: true, hydrated: true, signedIn: false }, "/portal"), "sign-in")
    assert.equal(signInTarget(null, "/portal"), PORTAL_SIGN_IN_PATH)
    assert.equal(signInTarget(null, "/portal?tab=1"), PORTAL_SIGN_IN_PATH)
    assert.equal(signInTarget(null, "/operate"), "/login?next=%2Foperate")
  })

  test("a link's refusal is said as the session's end, its session is opened as a sign-in's, and it never asks the office's /me", async () => {
    const script = scripted([])
    const controller = createApiSession({ api: API, auth: AUTH, fetch: script.fetch, now: () => NOW })
    controller.hydrate(null)
    controller.adopt({ refused: "This sign-in link has run out" })
    assert.deepEqual(controller.store.getSnapshot().ended, { reason: "refused", detail: "This sign-in link has run out", by: "auth" })
    controller.adopt({ session: { accessToken: portalToken, refreshToken: "r-1", expiresAt: NOW + 3_600_000, email: "ida.jensen@example.dk", userId: "login-ida" } })
    assert.equal(controller.store.getSnapshot().ended, null)
    assert.equal(controller.store.getSnapshot().session?.userId, "login-ida")
    await assert.rejects(controller.loadMe())
    assert.equal(script.calls.length, 0)
    assert.equal(controller.store.getSnapshot().session?.userId, "login-ida", "the session stands")
  })

  test("lists a property's roles in words", () => {
    assert.equal(portalRolesSentence(["owner"]), "Owner")
    assert.equal(portalRolesSentence(["owner", "payer"]), "Owner and payer")
    assert.equal(portalRolesSentence(["tenant", "payer", "service-contact"]), "Tenant, payer and service contact")
    assert.equal(portalRolesSentence([]), "")
  })
})
