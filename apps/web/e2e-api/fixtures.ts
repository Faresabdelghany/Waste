// The suite's fixtures (Issue #151): the browser's own API session as a
// request context, so a spec can read back through the API what it just did
// in the browser — a `Location` the browser followed, a row's shape — under
// the very token the page holds, and can prepare what the product's surfaces
// do not yet write.
import { test as baseTest, request, type APIRequestContext, type APIResponse, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test"

import { API_SESSION_STORAGE_KEY } from "../lib/storage-keys"
import { E2E } from "./env"

export { expect } from "@playwright/test"

/** The access token a browser context holds, as lib/api/session-storage.ts persisted it, or null when nobody is signed in there. */
export async function accessTokenOf(context: BrowserContext): Promise<string | null> {
  const state = await context.storageState()
  for (const origin of state.origins) {
    const entry = origin.localStorage.find((item) => item.name === API_SESSION_STORAGE_KEY)
    if (entry === undefined) continue
    try {
      const parsed = JSON.parse(entry.value) as { accessToken?: unknown }
      return typeof parsed.accessToken === "string" ? parsed.accessToken : null
    } catch {
      return null
    }
  }
  return null
}

/**
 * A request context to the API or the worker that opens a connection for each request (`Connection: close`).
 * Playwright pools keep-alive sockets across every request context of a worker, and the API closes an idle one
 * at its keep-alive timeout: a request that reuses it as it closes reads ECONNRESET (CI run 40063489426, on
 * `GET /drivers`). A fresh loopback connection costs nothing measurable, and no request lands on a socket the
 * API is closing. Every context a spec opens on the API goes through here, since one that keeps its sockets
 * alive leaves them in the pool the others draw from.
 */
export function newApiRequestContext(options: NonNullable<Parameters<typeof request.newContext>[0]> = {}): Promise<APIRequestContext> {
  return request.newContext({ ...options, extraHTTPHeaders: { ...options.extraHTTPHeaders, connection: "close" } })
}

export function apiAs(token: string): Promise<APIRequestContext> {
  return newApiRequestContext({
    baseURL: E2E.apiUrl,
    extraHTTPHeaders: { authorization: `Bearer ${token}`, accept: "application/json" },
  })
}

/** An RFC 9457 problem as the API answers one. */
export type Problem = { type?: string; title?: string; status?: number; detail?: string; errors?: { path: string; message: string }[] }

export async function problemOf(response: APIResponse): Promise<Problem> {
  return (await response.json()) as Problem
}

/**
 * A browser context nobody is signed in on. `browser.newContext()` in a test
 * takes the project's `use` options, the administrator's storage state
 * among them, so a second person's context has to say so.
 */
export function freshContext(browser: Browser, options: BrowserContextOptions = {}): Promise<BrowserContext> {
  return browser.newContext({ ...options, storageState: { cookies: [], origins: [] } })
}

/**
 * Signs a person in through the real form on /login and lands them; the page
 * ends up wherever `/me` sends them. A refusal — Auth's, or the landing's —
 * fails at once with the form's own sentence, rather than as a timeout that
 * says nothing about credentials.
 */
export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login")
  await page.getByLabel("E-mail").fill(email)
  await page.getByLabel("Password").fill(password)
  await page.getByRole("button", { name: "Sign in" }).click()
  const alert = page.locator("form, main").getByRole("alert").filter({ hasText: /\S/ }).first()
  const outcome = await Promise.race([
    page.waitForURL((url) => url.pathname !== "/login").then(() => null),
    alert.waitFor().then(() => alert.textContent()),
  ])
  if (outcome !== null) throw new Error(`sign-in as ${email} was refused: ${outcome.trim()}`)
}

/**
 * Records every toast a context's pages show, from the first paint on, so
 * one raised and dismissed before an assertion still counts: sonner's
 * `[data-sonner-toast]` items, as they are added. Read with `toastsOf`
 * before the page navigates away, since a new document starts a new record.
 */
export async function recordToasts(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const shown: string[] = []
    Object.assign(window, { __e2eToasts: shown })
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue
          for (const toast of [node, ...node.querySelectorAll("[data-sonner-toast]")]) {
            if (toast.matches("[data-sonner-toast]")) shown.push(toast.textContent ?? "")
          }
        }
      }
    }).observe(document, { childList: true, subtree: true })
  })
}

/** The toasts the page's document has shown so far; undefined where `recordToasts` was not set up, so no assertion passes on nothing. */
export function toastsOf(page: Page): Promise<string[] | undefined> {
  return page.evaluate(() => (window as unknown as { __e2eToasts?: string[] }).__e2eToasts)
}

/**
 * Waits for the record store's chain of switched modules to land after a
 * page load (business-record-store.tsx loads them one after another once a
 * person is signed in). A spec that then acts on the account — deactivates
 * it, ages its session — acts on a page with no read in flight, since a read
 * still out would meet the refusal first and end the session before the
 * test asks for it; and a page that has settled shows every switched
 * module's server rows. Every slice of #81 lengthens the chain, so a spec
 * waits here rather than for one module's list.
 */
export async function chainLanded(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle")
}

/**
 * The record store's watcher (`watchReads`, record-store.ts) reads a module
 * again a second after what its mapping read has moved, so a page that has
 * gone quiet for `networkidle`'s half second can still send a read after it
 * (#793: `/properties` some 700 ms on). A quiet stretch longer than that
 * second, with no API or Auth call out, leaves no read armed.
 */
export const STORE_QUIET_MS = 2_000

/**
 * Waits until the page has had no `/waste-api` or `/auth/v1` request out for
 * `STORE_QUIET_MS`: what a spec that then refuses the account itself waits
 * for, since any read still to come would meet the refusal first and end the
 * session before the test asks for it (account-refusal.spec.ts).
 */
export async function storeSettled(page: Page, quietMs: number = STORE_QUIET_MS, budgetMs: number = 30_000): Promise<void> {
  await chainLanded(page)
  const watched = (url: string) => {
    const path = new URL(url).pathname
    return path.startsWith("/waste-api/") || path.startsWith("/auth/v1/")
  }
  const out = new Set<unknown>()
  let lastActivity = Date.now()
  const began = (request: { url(): string }) => {
    if (!watched(request.url())) return
    out.add(request)
    lastActivity = Date.now()
  }
  const ended = (request: { url(): string }) => {
    if (!out.delete(request)) return
    lastActivity = Date.now()
  }
  page.on("request", began)
  page.on("requestfinished", ended)
  page.on("requestfailed", ended)
  try {
    const deadline = Date.now() + budgetMs
    while (out.size > 0 || Date.now() - lastActivity < quietMs) {
      if (Date.now() > deadline) throw new Error(`the page's API reads did not settle within ${budgetMs} ms (${out.size} still out)`)
      await page.waitForTimeout(100)
    }
  } finally {
    page.off("request", began)
    page.off("requestfinished", ended)
    page.off("requestfailed", ended)
  }
}

type Fixtures = {
  /** The API as the administrator the setup project signed in: the token the browser under test holds. */
  api: APIRequestContext
}

export const test = baseTest.extend<Fixtures>({
  api: async ({ context }, use) => {
    const token = await accessTokenOf(context)
    if (token === null) throw new Error("the browser context holds no API session: did the setup project run?")
    const api = await apiAs(token)
    await use(api)
    await api.dispose()
  },
})
