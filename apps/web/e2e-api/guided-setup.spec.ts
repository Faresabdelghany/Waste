import type { APIRequestContext, Page } from "@playwright/test"
import { dayInTimezone } from "@waste/domain/clock"
import { addDays } from "@waste/domain/days"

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
// 2026-09-05); step 4 creates the scheme in one POST. The last is the
// generation scenario as far as the run: Generate on the scheme's page asks
// the API for a run, and the page watches it until the worker has finished
// it — the routes it wrote are read with slice 6 (#179).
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
  // CI's flake of a test since retired (run 40058616985): the proxy answered the page's service-frequencies read 500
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
  await expect(root.getByTestId("project-calendar")).toHaveAccessibleName(/^Uses Danish public holidays, with Sat–Sun as the weekend/)
  await expect(root).toContainText("Choose the service days to see the collection dates")
  await root.getByLabel("Effective from").fill("2026-12-21")
  await root.getByLabel("Effective to (optional)").fill("2026-12-31")
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await root.getByRole("button", { name: day, exact: true }).click()
  await pick(page, root, "On a public holiday", "Shift to the next working day")
  await expect(root.getByRole("heading", { name: /collections until/ })).toHaveText(/^\d+ collections until Thu 31 Dec 2026$/)
  await root.getByRole("button", { name: "Show all dates" }).click()
  const rows = root.getByRole("row").filter({ has: page.locator("td") })
  // Fri 25 Dec, the seeded holiday list's Christmas Day: Sat 26 is a holiday and a weekend, Sun 27 a weekend — Mon 28 Dec.
  const shifted = rows.filter({ hasText: "Moved from Fri 25 Dec, Christmas Day" })
  await expect(shifted).toHaveCount(1)
  await expect(shifted).toContainText("Mon 28 Dec 2026")
  await pick(page, root, "On a public holiday", "Skip the collection")
  await expect(rows.filter({ hasText: "Christmas Day, skipped" })).toContainText("Fri 25 Dec 2026")
})

test("step 2 opened again on its answers marks the dates a change adds and removes, and Undo puts the answers back", async ({ page }) => {
  await openSchemes(page)
  await toGroups(page, uniqueName("E2E Changed dates"))
  await wizard(page).getByRole("button", { name: "Back", exact: true }).click()
  await expect(stepHeading(page)).toHaveText("When does this scheme collect?")
  const root = wizard(page)
  const day = (name: string) => root.getByRole("button", { name, exact: true })
  const headline = root.getByRole("heading", { name: /in 12 months$/ })
  const before = await headline.innerText()
  await expect(root.getByRole("button", { name: "Undo" })).toHaveCount(0)

  await day("Thursday").click()
  await day("Monday").click()
  await expect(root).toContainText(/\d+ added, \d+ removed/)
  const rows = root.getByRole("row").filter({ has: page.locator("td") })
  await expect(rows.filter({ hasText: /^Mon / }).first()).toContainText("Removed")
  await expect(rows.filter({ hasText: /^Thu / }).first()).toContainText("New")

  await root.getByRole("button", { name: "Undo" }).click()
  await expect(headline).toHaveText(before)
  await expect(day("Monday")).toHaveAttribute("aria-pressed", "true")
  await expect(day("Thursday")).toHaveAttribute("aria-pressed", "false")
  await expect(root.getByRole("button", { name: "Undo" })).toHaveCount(0)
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

test("the scheme is created at step 4 in one POST the API takes, a validated scheme of the API's rows", async ({ api, page }) => {
  const name = uniqueName("E2E Guided")
  const fleet = await fleetOfItsOwn(api)
  await openSchemes(page)
  await toGroups(page, name)
  await addGroup(page, fleet)
  // The preview's matcher places the API's containers (#207): the seed's Residual two-wheel bins served today inside Indre By are the group's stops.
  await expect(groupContainers(page, "Residual · bins")).toHaveText(/^[1-9]\d*Residual/)
  await expect(wizard(page).getByText(NO_MATCH)).toHaveCount(0)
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
  // Every date the scheme plans stands in the Routes tab's one table before it has a route.
  await page.getByRole("tab", { name: "Routes" }).click()
  const table = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Route ID" }) })
  await expect(table.getByRole("row").filter({ hasText: "Not generated" }).first()).toBeVisible()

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
  await expect(toasts(page)).toContainText(new RegExp(`Routes generated( with warnings)? — ${name}`), { timeout: 90_000 })
  expect((await reread).status()).toBe(200)

  const finished = (await (await api.get(`/generation-runs/${run.id}`)).json()) as GenerationRun
  expect({ status: finished.status, trigger: finished.trigger, routeSchemeId: finished.routeSchemeId }).toEqual({ status: "succeeded", trigger: "on-demand", routeSchemeId: scheme.id })

  // What the run made is on the page once it has finished, with no reload (#247): the tabs count it, the table lists it,
  // each row its own stops (#252). Mondays and Thursdays over the next seven days: two routes.
  const routes = await listAll<Route>(api, "/routes", { routeSchemeId: scheme.id })
  expect(routes).toHaveLength(finished.routesCreated)
  expect(routes.length).toBeGreaterThan(0)
  await expect(page.getByRole("tab", { name: new RegExp(`^Routes\\s*${routes.length}$`) })).toBeVisible()
  await expect(page.getByRole("tab", { name: new RegExp(`^Stops\\s*${finished.pickupsWritten}$`) })).toBeVisible()
  for (const route of routes) {
    const routeRow = table.getByRole("button", { name: `Open ${route.label}` })
    await expect(routeRow.getByRole("cell").nth(4)).toHaveText(String(route.progress.total))
  }
})
