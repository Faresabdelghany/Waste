// What the emulator flows need before they start: a route of the seeded
// scheme, dispatched today to the seeded driver, as the office's own commands
// leave it — the API e2e suite's `dispatchedRouteFor` (apps/web/e2e-api/
// dispatched-route.ts) without a browser. It signs in as the seeded
// administrator against the local stack and prints the route it readied.
//
//   pnpm --filter @waste/driver exec tsx e2e/prepare.ts
//
// Loopback only: it refuses any other API or Auth, since it cancels a route
// an interrupted run left active and dispatches another.
import { dayInTimezone } from "@waste/domain/clock"

const API = (process.env.E2E_API_URL ?? "http://127.0.0.1:3001").replace(/\/+$/, "")
const AUTH = (process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54321").replace(/\/+$/, "")
const ANON_KEY = process.env.E2E_SUPABASE_ANON_KEY ?? ""
const ADMIN = process.env.E2E_LOGIN_EMAIL ?? "fares.abdelghany@kystbyen.example"
const PASSWORD = process.env.E2E_LOGIN_PASSWORD ?? "local-waste-password"
const SCHEME = "RS-Central · Week A"
const DRIVER = "Mads Jensen"
// Each run dispatches one route, so a stack many runs have used has none left in the first windows: the search goes on, window by window, for about a year.
const WINDOW_DAYS = 28
const WINDOWS = 13

for (const origin of [API, AUTH]) {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname)) throw new Error(`${origin} is not this machine: the flows' preparation runs against a local stack alone`)
}
if (ANON_KEY === "") throw new Error("E2E_SUPABASE_ANON_KEY is not set: the local stack's publishable key, from `supabase status -o env`")

type Page<Item> = { items: Item[]; nextCursor?: string | null }
type Route = { id: string; label: string; number: number; status: string; operatingDate: string; planned: { driverId: string | null; vehicleId: string | null } }
type Window = { from: string; to: string }
type Run = { id: string; windowFrom: string; windowTo: string; status: string; error: string | null }

async function signIn(): Promise<string> {
  const response = await fetch(`${AUTH}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "content-type": "application/json" }, body: JSON.stringify({ email: ADMIN, password: PASSWORD }) })
  if (!response.ok) throw new Error(`signing in as ${ADMIN}: ${response.status} ${await response.text()}`)
  return ((await response.json()) as { access_token: string }).access_token
}

let token = ""

async function call<Answer>(method: string, path: string, body?: unknown): Promise<Answer> {
  const response = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  return (await response.json()) as Answer
}

async function listAll<Item>(path: string, query: Record<string, string> = {}): Promise<Item[]> {
  const items: Item[] = []
  let cursor: string | undefined
  do {
    const page = await call<Page<Item>>("GET", `${path}?${new URLSearchParams({ ...query, limit: "200", ...(cursor === undefined ? {} : { cursor }) })}`)
    items.push(...page.items)
    cursor = page.nextCursor ?? undefined
  } while (cursor !== undefined)
  return items
}

const addDays = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** Generates the scheme over the window. While a job of the scheme is held, the API answers that job's run, whose window may be another: it is waited for, and the window asked again. */
async function generate(schemeId: string, window: Window): Promise<void> {
  for (let waited = 0; waited < 60; waited += 1) {
    const asked = await call<Run>("POST", `/route-schemes/${schemeId}/generate`, window)
    for (; waited < 60; waited += 1) {
      const run = await call<Run>("GET", `/generation-runs/${asked.id}`)
      if (run.status === "failed") throw new Error(`generation run ${run.id} failed: ${run.error}`)
      if (run.status === "succeeded") {
        if (run.windowFrom === window.from && run.windowTo === window.to) return
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000))
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  throw new Error(`the generation of ${window.from} to ${window.to} did not finish in a minute: is the worker running?`)
}

/** The planned route to dispatch: today's, else the earliest of the first window that has one. */
async function plannedRoute(schemeId: string, today: string): Promise<Route> {
  for (let index = 0; index < WINDOWS; index += 1) {
    const from = addDays(today, index * WINDOW_DAYS)
    const window = { from, to: addDays(from, WINDOW_DAYS - 1) }
    await generate(schemeId, window)
    const planned = (await listAll<Route>("/routes", { routeSchemeId: schemeId, ...window, status: "planned" })).sort((a, b) => a.operatingDate.localeCompare(b.operatingDate) || a.number - b.number)
    if (planned[0] !== undefined) return planned[0]
  }
  throw new Error(`${SCHEME} has no planned route left between ${today} and ${addDays(today, WINDOWS * WINDOW_DAYS - 1)}, as far as this looks: earlier runs dispatched them all, or the scheme ends before; reset the stack`)
}

async function main(): Promise<void> {
  token = await signIn()
  const scheme = (await listAll<{ id: string; name: string; projectId: string }>("/route-schemes")).find((candidate) => candidate.name === SCHEME)
  const driver = (await listAll<{ id: string; name: string }>("/drivers")).find((candidate) => candidate.name === DRIVER)
  if (scheme === undefined || driver === undefined) throw new Error(`the stack holds no scheme named ${SCHEME} or no driver named ${DRIVER}: is it seeded?`)
  const { timezone } = await call<{ timezone: string }>("GET", `/projects/${scheme.projectId}`)
  const today = dayInTimezone(new Date(), timezone)

  // A route an interrupted run left running would hold the driver's one open session.
  for (const stale of await listAll<Route>("/routes", { plannedDriverId: driver.id, status: "active" })) {
    await call("POST", `/routes/${stale.id}/cancel`, { reasonCode: "other", reason: "Left active by an interrupted end-to-end run" })
  }
  // And one left ready would stand beside the new one on the start screen.
  for (const stale of await listAll<Route>("/routes", { plannedDriverId: driver.id, status: "ready" })) {
    await call("POST", `/routes/${stale.id}/cancel`, { reasonCode: "other", reason: "Left ready by an earlier end-to-end run" })
  }

  const chosen = await plannedRoute(scheme.id, today)
  await call("POST", `/routes/${chosen.id}/assign`, { driverId: driver.id, acceptSameDay: true })
  if (chosen.operatingDate !== today) await call("POST", `/routes/${chosen.id}/reschedule`, { operatingDate: today, acceptNonWorkingDay: true, acceptSameDay: true })
  const route = await call<Route & { pickups: unknown[] }>("POST", `/routes/${chosen.id}/dispatch`)
  if (route.status !== "ready") throw new Error(`route ${route.id} is ${route.status} after dispatch, not ready`)
  console.log(JSON.stringify({ routeId: route.id, label: route.label, number: route.number, operatingDate: route.operatingDate, stops: route.pickups.length, driver: DRIVER }))
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
