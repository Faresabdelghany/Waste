// The routes the office's specs move (Issue #179): generated from a Route
// Scheme made for the run through the API — uniquely named and never cleaned
// up — so a spec moves routes of its own and never one the Driver App's flow
// (dispatched-route.ts) or another run stands on. The scheme is validated
// with one rule group, Residual inside Indre By Operations on weekdays, in
// force from tomorrow on Copenhagen's clock, and names neither a vehicle nor
// a driver: a route it generates is planned and unassigned, with the seeded
// containers the rule matches as its stops. It names a depot only where a
// spec asks for one, and a route of one inside the horizon is ordered by the
// optimiser rather than measured in the generated order (#172).
import type { APIRequestContext, Locator, Page, Response } from "@playwright/test"
import type { ActivePlan } from "@waste/contracts/plans"

import { addDays, dayIn, generate, type Pickup, type Route } from "./dispatched-route"
import { chainLanded, expect } from "./fixtures"
import { listAll, projectNamed } from "./tester"

type Named = { id: string; name: string }

/** A route and a stop as these specs read them: dispatched-route.ts's shapes, with what the office's surfaces show. */
export type ApiPickup = Pickup & { containerId: string; reason: string | null; note: string | null }
/** `activePlan` is the list's and the route's read's (#173), null while the generated order stands unmeasured; a command's answer leaves it out. */
export type ApiRoute = Route & { routeSchemeId: string; note: string | null; plannedStartTime: string | null; cancelledAt: string | null; heldAt: string | null; progress: { planned: number; total: number }; activePlan?: ActivePlan | null }
export type ApiRouteDetail = ApiRoute & { pickups: ApiPickup[]; session: { startedAt: string } | null; sessions: { startedAt: string; endedAt: string | null }[] }

/** An instant on Copenhagen's clock as the office's surfaces show it: "2026-10-01 06:31". */
export const onCopenhagenClock = (instant: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(instant))
export type Scheme = { id: string; name: string; projectId: string; editPolicy: string; plannedStartTime: string | null; status: string }

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const

export async function createScheme(api: APIRequestContext, name: string, { serviceDays, validFrom, depot, vehicleType }: { serviceDays: readonly string[]; validFrom: string; depot?: string; vehicleType?: string }): Promise<Scheme> {
  const [project, areas, fractions, depots, types] = await Promise.all([
    projectNamed(api, "Copenhagen Central"),
    listAll<Named>(api, "/planning-areas"),
    listAll<Named>(api, "/waste-fractions"),
    depot === undefined ? Promise.resolve<Named[]>([]) : listAll<Named>(api, "/depots"),
    vehicleType === undefined ? Promise.resolve<Named[]>([]) : listAll<Named>(api, "/vehicle-types"),
  ])
  const area = areas.find((row) => row.name === "Indre By Operations")
  const residual = fractions.find((row) => row.name === "Residual")
  expect(area && residual, "the seed holds Indre By Operations and Residual").toBeTruthy()
  const depotId = depots.find((row) => row.name === depot)?.id
  if (depot !== undefined) expect(depotId, `the seed holds ${depot}`).toBeTruthy()
  // A rule asking for a vehicle type matches only the containers that type lifts, so a vehicle of it can serve every stop (O7 of #290).
  const vehicleTypeId = types.find((row) => row.name === vehicleType)?.id ?? null
  if (vehicleType !== undefined) expect(vehicleTypeId, `the seed holds ${vehicleType}`).toBeTruthy()
  const created = await api.post("/route-schemes", {
    data: {
      projectId: project.id,
      name,
      planningAreaId: area?.id,
      serviceType: "container-collection",
      frequency: "weekly",
      serviceDays,
      plannedStartTime: "06:30",
      status: "validated",
      validFrom,
      ...(depotId === undefined ? {} : { depotId }),
      collectionGroups: [{ name, days: serviceDays, stopSource: "rule", rule: { wasteFractionIds: [residual?.id], containerTypeIds: [], vehicleTypeId } }],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  return (await created.json()) as Scheme
}

export async function schemeWithRoutes(api: APIRequestContext, name: string, days = 14, { depot, vehicleType }: { depot?: string; vehicleType?: string } = {}): Promise<{ scheme: Scheme; routes: ApiRoute[] }> {
  const from = addDays(dayIn("Europe/Copenhagen"), 1)
  const scheme = await createScheme(api, name, { serviceDays: WEEKDAYS, validFrom: from, depot, vehicleType })
  await generate(api, scheme.id, { from, to: addDays(from, days - 1) })
  const routes = (await listAll<ApiRoute>(api, "/routes", { routeSchemeId: scheme.id })).sort((a, b) => a.operatingDate.localeCompare(b.operatingDate) || a.number - b.number)
  expect(routes.length, `${name} generated routes`).toBeGreaterThan(0)
  expect(routes.map((route) => [route.status, route.routeSchemeId, route.planned.driverId])).toEqual(routes.map(() => ["planned", scheme.id, null]))
  return { scheme, routes }
}

/**
 * The first of the routes on a day its crew runs no other route of (O7 of
 * #290): the API refuses one driver or truck on two routes at once, and every
 * scheme these tests generate starts at the same time, so two tests crewing
 * the first route of theirs with the seeded crew would book it twice.
 */
export async function routeWithCrewFree(api: APIRequestContext, routes: readonly ApiRoute[], crew: { driverId?: string; vehicleId?: string }): Promise<ApiRoute> {
  const window = { from: routes[0].operatingDate, to: routes[routes.length - 1].operatingDate }
  const busy = new Set<string>()
  for (const [field, id] of [["plannedDriverId", crew.driverId], ["plannedVehicleId", crew.vehicleId]] as const) {
    if (id === undefined) continue
    for (const other of await listAll<ApiRoute>(api, "/routes", { [field]: id, ...window })) {
      if (other.status === "planned" || other.status === "ready" || other.status === "active") busy.add(other.operatingDate)
    }
  }
  const free = routes.find((route) => !busy.has(route.operatingDate))
  expect(free, `a day between ${window.from} and ${window.to} the crew runs no other route of`).toBeTruthy()
  return free as ApiRoute
}

export async function pick(within: Locator, page: Page, label: string, option: string) {
  await within.getByRole("combobox", { name: new RegExp(`^${label}`) }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

/** Has a customer notice sent from a template in its own dialog (Settings › Message templates › Customer notices), and answers the save. */
export async function sendFrom(page: Page, notice: string, template: string, rulesPath: string, also: (dialog: Locator) => Promise<void> = async () => {}): Promise<Response> {
  await page.getByTestId("customer-notices").getByRole("button", { name: `Edit ${notice}` }).click()
  const dialog = page.getByRole("dialog", { name: notice })
  await pick(dialog, page, "Template", template)
  await also(dialog)
  const [saved] = await Promise.all([answerOf(page, "PUT", rulesPath), dialog.getByRole("button", { name: "Save" }).click()])
  await expect(dialog).toBeHidden()
  return saved
}

/** Opens a scheme's page from Route Studio's list once every switched module's rows have landed (a scheme's question counts the routes, read after the schemes), narrowed to its name first: a developer's stack accumulates schemes across runs. */
export async function openScheme(page: Page, name: string) {
  const loaded = page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === "/waste-api/route-schemes")
  await page.goto("/route-studio?module=schemes")
  expect((await loaded).status()).toBe(200)
  await chainLanded(page)
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(name)
  await page.getByRole("button", { name: `Open ${name}` }).click()
  await expect(page.getByRole("tab", { name: "Details" })).toBeVisible()
}

export async function openEdit(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Actions", exact: true }).click()
  await page.getByRole("menuitem", { name: "Edit scheme" }).click()
  const dialog = page.getByRole("dialog", { name: "Edit route scheme" })
  await expect(dialog).toBeVisible()
  return dialog
}

/** A route as its own read gives it: its pickups in sequence. */
export async function routeRead(api: APIRequestContext, id: string): Promise<ApiRouteDetail> {
  const response = await api.get(`/routes/${id}`)
  expect(response.status(), `GET /routes/${id}`).toBe(200)
  return (await response.json()) as ApiRouteDetail
}

export const answerOf = (page: Page, method: string, path: string) =>
  page.waitForResponse((response) => response.request().method() === method && new URL(response.url()).pathname === `/waste-api${path}`)

export const toasts = (page: Page) => page.getByRole("region", { name: "Notifications alt+T" })

/** A route's own page on the Pilot: the region named for the route, which holds its commands, its stops and its facts. */
export const routePage = (page: Page, route: Pick<Route, "label">): Locator => page.getByRole("region", { name: route.label, exact: true })

/** A route's stops, one table row each, in the order they will be visited. */
export const stopRows = (details: Locator): Locator => details.getByTestId("route-stops").locator("tbody tr")

/** Opens the route page's Actions menu and answers the command: Dispatch is the page's own button, every other command an item of the menu. */
export async function routeCommand(page: Page, details: Locator, name: string): Promise<Locator> {
  if (name === "Dispatch") return details.getByTestId("route-commands").getByRole("button", { name })
  await routeMenu(details).click()
  return page.getByRole("menuitem", { name, exact: true })
}

export const routeMenu = (details: Locator): Locator => details.getByTestId("route-commands").getByRole("button", { name: "Actions", exact: true })

export async function openRoute(page: Page, route: Pick<Route, "id" | "label">) {
  await page.goto(`/route-studio?module=routes&record=route-${route.id}`)
  const details = routePage(page, route)
  // The route's reads have answered: the routes module (its status, so its commands) and its stops, whose count heads them.
  // Waits on what every route's page shows whatever its status: a completed or cancelled route offers no command at all (#678),
  // so its commands' row stands empty and hidden.
  await expect(details.getByText(/^\d+ stops?, \d+ open$/)).toBeVisible({ timeout: 30_000 })
  await expect(details.getByText(/^The routes are being read from the API;/)).toHaveCount(0, { timeout: 30_000 })
  return details
}

/** Dispatch from a route's page: the page's own button, then the question it asks before it sends (#678) answered yes — "Dispatch", or "Dispatch with no stops" for an empty route. */
export async function dispatchFromPage(page: Page, details: Locator, route: Pick<Route, "id" | "label">) {
  await details.getByTestId("route-commands").getByRole("button", { name: "Dispatch" }).click()
  const question = page.getByRole("dialog", { name: `Dispatch ${route.label}` })
  const [answer] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/dispatch`), question.getByRole("button", { name: /^Dispatch/ }).click()])
  await expect(question).toBeHidden()
  return answer
}
