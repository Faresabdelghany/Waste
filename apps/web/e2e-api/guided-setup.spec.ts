import type { APIRequestContext, Page } from "@playwright/test"
import { dayInTimezone, timeInTimezone } from "@waste/domain/clock"
import { addDays, formatDayMonth } from "@waste/domain/days"

import { expect, test } from "./fixtures"
import { uniqueName } from "./env"
import { addGroup, answerOf, dayFromToday, fillScope, fleetOfItsOwn, nextButton, openGroupEditor, openSchemes, optionTexts, pick, startGuided, stepHeading, toasts, toGroups, wizard } from "./guided-setup"
import { listAll, projectNamed } from "./tester"

// Slice 4 of #81 (Issue #178): the guided setup on the API, and the
// generation trigger. The wizard's fixture specs (step1-scope-and-gate,
// step2-holidays, step3-groups, step4-step5-create, retired with this slice)
// port by behaviour, one test each: step 1 is a labelled dialog offering the
// API's rows and gating on the scope; step 2 applies the project's holidays
// as the API holds them; step 3's group names the API's fleet and judges a
// licence on the day the API judges it on (Lars Møller's ran out on
// 2026-09-05); step 5 creates the scheme in one POST. The fifth is the
// generation scenario as far as the run: Generate on the scheme's page asks
// the API for a run, and the page watches it until the worker has finished
// it — the routes it wrote are read with slice 6 (#179). The last two are
// step 4's preview through the API (#173's pair, added here since #173 merged
// first).
// Schemes the tests make are uniquely named and never cleaned up.
type Named = { id: string; name: string }
type Scheme = { id: string; name: string; status: string; collectionGroups: { name: string; rule: { wasteFractionIds: string[]; containerTypeIds: string[] } | null; vehicleId: string | null; driverId: string | null }[] }
type GenerationRun = { id: string; createdAt: string; status: string; routeSchemeId: string; trigger: string; windowFrom: string; windowTo: string; routesCreated: number; pickupsWritten: number }
type Route = { id: string; label: string; progress: { total: number } }

const NO_MATCH = "No containers currently match the stop rule"
/** Step 3's Containers cell of a group: its stop count, then its fractions and container types. */
const groupContainers = (page: Page, group: string) => wizard(page).getByRole("row").filter({ hasText: group }).getByRole("cell").nth(4)

async function schemeThroughApi(api: APIRequestContext, name: string): Promise<Scheme> {
  const project = await projectNamed(api, "Copenhagen Central")
  const area = (await listAll<Named>(api, "/planning-areas")).find((row) => row.name === "Indre By Operations")
  const residual = (await listAll<Named>(api, "/waste-fractions")).find((row) => row.name === "Residual")
  expect(area && residual, "the seed holds Indre By Operations and Residual").toBeTruthy()
  const response = await api.post("/route-schemes", {
    data: {
      projectId: project.id,
      name,
      planningAreaId: area?.id,
      serviceType: "container-collection",
      frequency: "weekly",
      serviceDays: ["monday", "thursday"],
      plannedStartTime: "06:30",
      status: "validated",
      validFrom: dayFromToday(1),
      collectionGroups: [{ name, days: ["monday", "thursday"], stopSource: "rule", rule: { wasteFractionIds: [residual?.id], containerTypeIds: [], vehicleTypeId: null } }],
    },
  })
  expect(response.status(), await response.text()).toBe(201)
  return (await response.json()) as Scheme
}

test("the wizard is a labelled dialog whose first step offers the API's rows and gates on the scope", async ({ api, page }) => {
  await openSchemes(page)
  await startGuided(page)
  const root = wizard(page)
  await expect(root).toHaveAccessibleName("New route scheme")
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)
  await page.keyboard.press("Tab")
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)

  const fractions = (await listAll<Named>(api, "/waste-fractions")).map((row) => row.name)
  expect((await optionTexts(page, root, "Waste fraction")).sort()).toEqual([...fractions].sort())
  expect(await optionTexts(page, root, "Service type")).toEqual(["Container collection", "Underground collection", "Kerbside collection", "Crane collection", "Tank emptying"])

  await expect(nextButton(page)).toBeDisabled()
  await root.getByLabel("Route scheme name").fill(uniqueName("E2E Gate"))
  // The planning areas are the picked project's alone (#249), and a project changed away from the area clears it.
  const areas = await listAll<Named & { projectId: string }>(api, "/planning-areas")
  const areasOf = async (project: string) => {
    const { id } = await projectNamed(api, project)
    return areas.filter((area) => area.projectId === id).map((area) => area.name).sort()
  }
  await pick(page, root, "Project", "Harbor Commercial")
  expect((await optionTexts(page, root, "Operational planning area")).sort()).toEqual(await areasOf("Harbor Commercial"))
  await pick(page, root, "Operational planning area", "Nordhavn Harbor Area")
  await pick(page, root, "Project", "Copenhagen Central")
  await expect(root.getByLabel("Operational planning area", { exact: true })).toContainText("Select planning area")
  expect((await optionTexts(page, root, "Operational planning area")).sort()).toEqual(await areasOf("Copenhagen Central"))
  await pick(page, root, "Operational planning area", "Indre By Operations")
  await expect(nextButton(page)).toBeDisabled()
  await pick(page, root, "Waste fraction", "Residual")
  await expect(nextButton(page)).toBeDisabled()
  await pick(page, root, "Service type", "Kerbside collection")
  await expect(nextButton(page)).toBeEnabled()

  await page.keyboard.press("Escape")
  await expect(root).toBeHidden()
})

test("a master-data read lost on the way is asked again, so step 1 still offers the master data's fractions", async ({ page }) => {
  // CI's flake of step 4's quota test (run 40058616985): the proxy answered the page's service-frequencies read 500
  // (ECONNRESET), the master data failed whole, and step 1's Waste fraction offered no Residual for the rest of the test.
  let lost = 0
  await page.route("**/waste-api/service-frequencies**", async (route) => {
    if (lost === 0) {
      lost += 1
      await route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" })
      return
    }
    await route.continue()
  })
  await openSchemes(page)
  await startGuided(page)
  await pick(page, wizard(page), "Waste fraction", "Residual")
  await expect(wizard(page).getByLabel("Waste fraction", { exact: true })).toContainText("Residual")
  expect(lost, "the first read was lost").toBe(1)
})

test("step 2 reads the project's holiday list from the API, and the next dates apply it per policy", async ({ page }) => {
  await openSchemes(page)
  await startGuided(page)
  await fillScope(page, uniqueName("E2E Holidays"))
  await nextButton(page).click()
  const root = wizard(page)
  await expect(root.getByTestId("project-calendar")).toContainText("Danish public holidays · Sat–Sun weekend")
  await root.getByLabel("Effective from").fill("2026-12-21")
  await root.getByLabel("Effective to (optional)").fill("2026-12-31")
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await root.getByRole("button", { name: day, exact: true }).click()
  await pick(page, root, "On a public holiday", "Shift to the next working day")
  const rows = root.getByRole("row").filter({ has: page.locator("td") })
  // Fri 25 Dec, the seeded holiday list's Christmas Day: Sat 26 is a holiday and a weekend, Sun 27 a weekend — Mon 28 Dec.
  const shifted = rows.filter({ hasText: "Shifted from Fri 25 Dec · Christmas Day" })
  await expect(shifted).toHaveCount(1)
  await expect(shifted).toContainText("28 Dec 2026")
  await pick(page, root, "On a public holiday", "Skip the collection")
  await expect(rows.filter({ hasText: "Skipped · Christmas Day" })).toContainText("25 Dec 2026")
})

test("step 3's group names the API's fleet, and a driver whose licence ran out before the scheme starts is listed but cannot be picked", async ({ api, page }) => {
  const fleet = await fleetOfItsOwn(api)
  await openSchemes(page)
  await toGroups(page, uniqueName("E2E Licence"))
  const editor = await openGroupEditor(page)
  await expect(editor.getByLabel("Default driver", { exact: true })).toBeDisabled()
  await pick(page, editor, "Vehicle", new RegExp(`^${fleet.vehicle.callsign}`))
  await editor.getByLabel("Default driver", { exact: true }).click()
  // The seeded Lars Møller, in the API's own sentence (the rule it refuses a group's driver by), judged on the scheme's first day.
  const lars = page.getByRole("option", { name: /^Lars Møller/ })
  await expect(lars).toContainText("Lars Møller's licence expires on 2026-09-05, before the scheme starts")
  await expect(lars).toHaveAttribute("aria-disabled", "true")
  await expect(page.getByRole("option", { name: /^Jonas Lind/ })).toContainText("No licence on record")
  await expect(page.getByRole("option", { name: /^Jonas Lind/ })).toHaveAttribute("aria-disabled", "true")
  const own = page.getByRole("option", { name: new RegExp(`^${fleet.driver.name}`) })
  await expect(own).not.toHaveAttribute("aria-disabled", "true")
  await own.click()
  await expect(editor.getByLabel("Default driver", { exact: true })).toContainText(fleet.driver.name)
})

test("a day step 2 takes off the scheme leaves its group too, so step 3 names the group to fix and its editor can (#250)", async ({ api, page }) => {
  const fleet = await fleetOfItsOwn(api)
  await openSchemes(page)
  await toGroups(page, uniqueName("E2E Days"))
  await addGroup(page, fleet)
  await wizard(page).getByRole("button", { name: "Back", exact: true }).click()
  await expect(stepHeading(page)).toHaveText("When does this scheme collect?")
  await wizard(page).getByRole("button", { name: "Monday", exact: true }).click()
  await wizard(page).getByRole("button", { name: "Thursday", exact: true }).click()
  await nextButton(page).click()
  await expect(stepHeading(page)).toHaveText("Who collects what on which service days?")
  await expect(wizard(page)).toContainText("Residual · bins runs on no service day")
  await expect(wizard(page)).not.toContainText("which is not a service day")

  await wizard(page).getByRole("button", { name: "Edit Residual · bins" }).click()
  const editor = page.getByRole("dialog", { name: "Edit collection group" })
  await editor.getByRole("button", { name: "Thursday", exact: true }).click()
  await editor.getByRole("button", { name: "Save group" }).click()
  await expect(editor).toBeHidden()
  await expect(wizard(page)).not.toContainText("runs on no service day")
  await expect(wizard(page)).not.toContainText("has no collection group")
})

test("the scheme is created at step 5 in one POST the API takes, a validated scheme of the API's rows", async ({ api, page }) => {
  const name = uniqueName("E2E Guided")
  const fleet = await fleetOfItsOwn(api)
  await openSchemes(page)
  await toGroups(page, name)
  await addGroup(page, fleet)
  // The preview's matcher places the API's containers (#207): the seed's Residual two-wheel bins served today inside Indre By are the group's stops.
  await expect(groupContainers(page, "Residual · bins")).toHaveText(/^[1-9]\d*Residual/)
  await expect(wizard(page).getByText(NO_MATCH)).toHaveCount(0)
  await nextButton(page).click()
  await expect(stepHeading(page)).toHaveText("How do the generated routes look?")
  await nextButton(page).click()
  await expect(stepHeading(page)).toHaveText("Ready to create this scheme?")

  const [created] = await Promise.all([answerOf(page, "POST", "/route-schemes"), wizard(page).getByRole("button", { name: "Create route scheme" }).click()])
  expect(created.status(), await created.text()).toBe(201)
  await expect(wizard(page)).toBeHidden()
  await expect(toasts(page)).toContainText(`Route scheme created — ${name}`)

  const body = (await created.json()) as Scheme
  const stored = (await (await api.get(`/route-schemes/${body.id}`)).json()) as Scheme
  const [residual, bin240] = await Promise.all([
    listAll<Named>(api, "/waste-fractions").then((rows) => rows.find((row) => row.name === "Residual")),
    listAll<Named>(api, "/container-types").then((rows) => rows.find((row) => row.name === "Two-wheel bin · 240 L")),
  ])
  expect(stored.status).toBe("validated")
  expect(stored.collectionGroups.map((group) => ({ name: group.name, rule: group.rule, vehicleId: group.vehicleId, driverId: group.driverId }))).toEqual([
    // The group keeps the name typed for it, even as the scheme's one group on every service day; no planning area of its own (O30 of #290): it matches within the scheme's.
    { name: "Residual · bins", rule: { wasteFractionIds: [residual?.id], containerTypeIds: [bin240?.id], vehicleTypeId: null, planningAreaId: null }, vehicleId: fleet.vehicle.id, driverId: fleet.driver.id },
  ])
})

test("a rule no container the API holds matches blocks at step 3, as in fixture mode (#207)", async ({ api, page }) => {
  const fleet = await fleetOfItsOwn(api)
  await openSchemes(page)
  // No seeded container serves Organic inside Indre By.
  await toGroups(page, uniqueName("E2E No match"), "Organic")
  await addGroup(page, fleet)
  await expect(groupContainers(page, "Residual · bins")).toHaveText(/^0Organic/)
  await expect(wizard(page).getByText(NO_MATCH)).toBeVisible()
  await nextButton(page).click()
  const blocked = page.getByRole("dialog", { name: "1 issue blocks route generation" })
  await expect(blocked).toContainText(NO_MATCH)
  await page.keyboard.press("Escape")
  await expect(blocked).toBeHidden()
  await expect(stepHeading(page)).toHaveText("Who collects what on which service days?")
})

test("Generate on the scheme's page asks the API for a run, and the page watches it until the worker has finished it", async ({ api, page }) => {
  const name = uniqueName("E2E Generate")
  const scheme = await schemeThroughApi(api, name)
  await openSchemes(page)
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(name)
  await page.getByRole("button", { name: `Open ${name}` }).click()
  await page.getByRole("tab", { name: "Routes" }).click()
  const runs = page.getByRole("region", { name: "Generation runs" })
  await expect(runs).toContainText("No generation run yet")

  await page.getByRole("button", { name: "Generate routes" }).click()
  const dialog = page.getByRole("dialog", { name: "Generate routes" })
  // The window is counted on the project's clock (`defaultGenerationWindow`), not the runner's: the two are a day apart for the hour before UTC's midnight.
  const projectToday = dayInTimezone(new Date(), "Europe/Copenhagen")
  const window = { from: addDays(projectToday, 1), to: addDays(projectToday, 7) }
  await expect(dialog.getByLabel("From")).toHaveValue(window.from)
  await expect(dialog.getByLabel("To")).toHaveValue(window.to)
  const [started] = await Promise.all([answerOf(page, "POST", `/route-schemes/${scheme.id}/generate`), dialog.getByRole("button", { name: "Generate", exact: true }).click()])
  expect(started.status()).toBe(202)
  expect(started.request().postDataJSON()).toEqual(window)
  const run = (await started.json()) as GenerationRun
  await expect(dialog).toBeHidden()

  // The page reads the run again while it is open, and the scheme once it has finished.
  const reread = page.waitForResponse((response) => new URL(response.url()).pathname === `/waste-api/route-schemes/${scheme.id}` && response.request().method() === "GET", { timeout: 90_000 })
  const row = runs.locator(`tr[data-run-status]`).first()
  await expect(row).toContainText("Generate routes")
  await expect(row).toHaveAttribute("data-run-status", "succeeded", { timeout: 90_000 })
  await expect(row).toContainText("Succeeded")
  expect((await reread).status()).toBe(200)
  await expect(toasts(page)).toContainText(`Routes generated — ${name}`)

  const finished = (await (await api.get(`/generation-runs/${run.id}`)).json()) as GenerationRun
  expect({ status: finished.status, trigger: finished.trigger, routeSchemeId: finished.routeSchemeId }).toEqual({ status: "succeeded", trigger: "on-demand", routeSchemeId: scheme.id })

  // Asked on the project's clock, Copenhagen's, whatever the browser's (#255).
  const createdAt = new Date(finished.createdAt)
  const asked = `${formatDayMonth(dayInTimezone(createdAt, "Europe/Copenhagen"))}, ${timeInTimezone(createdAt, "Europe/Copenhagen")}`
  await expect(row.getByRole("cell").first()).toHaveText(asked)

  // What the run made is on the page once it has finished, with no reload (#247): the tabs count it, the table lists it,
  // each row its own stops (#252). Mondays and Thursdays over the next seven days: two routes.
  const routes = await listAll<Route>(api, "/routes", { routeSchemeId: scheme.id })
  expect(routes).toHaveLength(finished.routesCreated)
  expect(routes.length).toBeGreaterThan(0)
  await expect(page.getByRole("tab", { name: new RegExp(`^Routes\\s*${routes.length}$`) })).toBeVisible()
  await expect(page.getByRole("tab", { name: new RegExp(`^Stops\\s*${finished.pickupsWritten}$`) })).toBeVisible()
  const table = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Route ID" }) })
  for (const route of routes) {
    const routeRow = table.getByRole("button", { name: `Open ${route.label}` })
    await expect(routeRow.getByRole("cell").nth(3)).toHaveText(String(route.progress.total))
  }
})

// Step 4's browser pair (#173, from its pull request, for whichever of #173 and #178 merged second): the preview's road
// through the API over the fake provider, and the estimate the spent quota leaves with the routing banner.

/** Steps 1–3 with the seeded depot and station, a group of the run's own; resolves on step 4. The crew is made before the page loads, which reads the fleet once. */
async function toRouteMap(page: Page, api: APIRequestContext, name: string) {
  const fleet = await fleetOfItsOwn(api)
  await openSchemes(page)
  await startGuided(page)
  await fillScope(page, name)
  await pick(page, wizard(page), "Departure depot", "Nordhavn Depot")
  await pick(page, wizard(page), "Unloading station", "ARC Amager")
  await nextButton(page).click()
  await expect(stepHeading(page)).toHaveText("When does this scheme collect?")
  await wizard(page).getByLabel("Effective from").fill(dayFromToday(7))
  await wizard(page).getByRole("button", { name: "Monday", exact: true }).click()
  await nextButton(page).click()
  await addGroup(page, fleet)
  await nextButton(page).click()
  await expect(stepHeading(page)).toHaveText("How do the generated routes look?")
}

test("step 4 draws the drafted route along the preview's road over the fake and labels the numbers as the road's (#173)", async ({ api, page }) => {
  const preview = page.waitForResponse((response) => response.url().endsWith("/waste-api/routing/preview") && response.request().method() === "POST")
  await toRouteMap(page, api, uniqueName("Preview road"))
  expect((await preview).status()).toBe(200)
  const root = wizard(page)
  const line = root.locator("[data-wizard-route]").first()
  await expect(line).toHaveAttribute("data-route-geometry", "road")
  await expect(line.locator("[data-wizard-road]")).toHaveCount(1)
  const card = root.locator("[data-route-basis]").first()
  await expect(card).toHaveAttribute("data-route-basis", "road")
  await expect(card.getByTestId("route-basis")).toHaveText("Road")
  await expect(root.getByTestId("route-map-basis")).toContainText("Road · Stops in generation order, not optimised")
  // The fake's straight legs are nobody's data: no attribution is owed.
  await expect(root.getByTestId("routing-attribution")).toHaveCount(0)
  await root.getByRole("button", { name: "Regenerate" }).click()
  await expect(root.getByTestId("route-map-basis")).toHaveText(/^Road · Stops in generation order, not optimised · Regenerated \d{2}:\d{2}$/)
  // Verdict badges are information only — Next is never blocked by them.
  await expect(root.getByRole("button", { name: "Next", exact: true })).toBeEnabled()
})

test("step 4 with the directions quota spent draws the stops straight and dashed, says when the road resumes and shows the routing banner (#173)", async ({ api, page }) => {
  const resumesAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
  await page.route("**/waste-api/routing/preview", (route) => route.fulfill({ json: { basis: "estimate", provider: "openrouteservice", resumesAt, reason: "the routing provider's directions quota is spent" } }))
  await page.route("**/waste-api/routing/quota", (route) =>
    route.fulfill({ json: { provider: "openrouteservice", families: [{ family: "directions", remaining: 0, limit: 2000, resetAt: resumesAt, exhaustedAt: new Date().toISOString(), keyRefusedAt: null, updatedAt: new Date().toISOString() }] } }),
  )
  await toRouteMap(page, api, uniqueName("Preview estimate"))
  const root = wizard(page)
  const line = root.locator("[data-wizard-route]").first()
  await expect(line).toHaveAttribute("data-route-geometry", "straight")
  await expect(line.locator("polyline").first()).toHaveAttribute("stroke-dasharray", "6 6")
  await expect(line.locator("[data-wizard-road]")).toHaveCount(0)
  const card = root.locator("[data-route-basis]").first()
  await expect(card).toHaveAttribute("data-route-basis", "estimate")
  await expect(card.getByTestId("route-basis")).toHaveText(/^Estimate · resumes (at|tomorrow at) \d{2}:\d{2}$/)
  await expect(root.getByTestId("routing-quota-banner")).toHaveText(/^Waiting for routing quota: road measurements resume (at|tomorrow at) \d{2}:\d{2}$/)
})
