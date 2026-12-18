import { uniqueName } from "./env"
import { expect, test } from "./fixtures"
import { answerOf, openRoute, routeRead, schemeWithRoutes, stopRows, type ApiRoute } from "./routes-support"

// A route's own page over its stops: the Filters menu narrows them by status
// (lib/data/stop-filter.ts) beside the search, and ticked stops are moved,
// split off or removed together from the selection bar
// (lib/data/stop-selection.ts) on a route that has not started; one that has
// ended offers no checkboxes. The routes are a scheme's made for the run.

async function removeStop(api: Parameters<typeof routeRead>[0], pickupId: string) {
  const removed = await api.post(`/pickups/${pickupId}/remove`, { data: { reason: uniqueName("E2E taken off") } })
  expect(removed.status(), await removed.text()).toBe(200)
}

test("the stops' Filters menu narrows them by status, keeps open while several are ticked, joins the search, and Clear filters shows every stop again", async ({ api, page }) => {
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Stop filters"), 7)
  const route = routes.find((candidate) => candidate.progress.total >= 3)
  if (route === undefined) throw new Error("the run's scheme generated no route of three stops")
  const before = await routeRead(api, route.id)
  const total = before.pickups.length
  await removeStop(api, before.pickups[0].id)

  const details = await openRoute(page, route)
  const filters = details.getByRole("button", { name: /^Filters/ })
  await filters.click()
  const menu = page.getByTestId("route-stop-filters")
  await expect(menu.getByRole("menuitemcheckbox", { name: /^Skipped/ })).toContainText("1")
  await menu.getByRole("menuitemcheckbox", { name: /^Skipped/ }).click()
  // Ticking keeps the menu open, so a second status is ticked in the same visit.
  await expect(menu).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(stopRows(details)).toHaveCount(1)
  await expect(stopRows(details).first()).toContainText("Skipped")
  await expect(details.getByText(`1 of ${total} stops`)).toBeVisible()
  await expect(details.getByRole("button", { name: "Filters, 1 on" })).toBeVisible()

  await filters.click()
  await menu.getByRole("menuitemcheckbox", { name: /^Planned/ }).click()
  await page.keyboard.press("Escape")
  await expect(stopRows(details)).toHaveCount(total)
  await details.getByRole("textbox", { name: "Search route stops" }).fill("removed by dispatcher")
  await expect(stopRows(details)).toHaveCount(1)
  await details.getByRole("textbox", { name: "Search route stops" }).fill("no stop is called this")
  await expect(stopRows(details).first()).toContainText("No matching stops")

  await details.getByRole("button", { name: "Reset" }).click()
  await expect(details.getByText(`${total} stops · ${total - 1} open`)).toBeVisible()
  await expect(details.getByRole("button", { name: "Filters", exact: true })).toBeVisible()
})

test("ticked stops: select all ticks the stops shown, two ticked stops move together to another route of the day, and a cancelled route offers no checkboxes", async ({ api, page }) => {
  const { scheme, routes } = await schemeWithRoutes(api, uniqueName("E2E Stop selection"), 7)
  const [route, other] = routes.filter((candidate) => candidate.progress.total >= 3)
  if (route === undefined || other === undefined) throw new Error("the run's scheme generated no two routes of three stops")
  const before = await routeRead(api, route.id)
  const total = before.pickups.length
  await removeStop(api, before.pickups[0].id)
  // The office's own route of the same day, with no stop yet: where the ticked stops go.
  const made = await api.post("/routes", { data: { projectId: scheme.projectId, operatingDate: route.operatingDate, note: uniqueName("E2E selection target") } })
  expect(made.status(), await made.text()).toBe(201)
  const target = (await made.json()) as ApiRoute

  const details = await openRoute(page, route)
  const selection = details.getByTestId("route-stop-selection")
  const selectAll = details.getByRole("checkbox", { name: "Select all stops" })
  // Select all ticks the stops shown: the Filters narrowed them to the skipped one.
  await details.getByRole("button", { name: /^Filters/ }).click()
  await page.getByTestId("route-stop-filters").getByRole("menuitemcheckbox", { name: /^Skipped/ }).click()
  await page.keyboard.press("Escape")
  await selectAll.click()
  await expect(selection).toContainText("1 stop selected")
  await details.getByRole("button", { name: "Reset" }).click()
  await expect(selectAll).toHaveAttribute("data-state", "indeterminate")
  await selection.getByRole("button", { name: "Clear", exact: true }).click()
  await expect(selection).toHaveCount(0)

  const [, second, third] = before.pickups
  await details.getByRole("checkbox", { name: /^Select stop 2 · / }).click()
  await details.getByRole("checkbox", { name: /^Select stop 3 · / }).click()
  await expect(selection).toContainText("2 stops selected")
  await selection.getByRole("button", { name: "Move", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Move stops" })
  // The ticked stops come ticked: nothing is picked again.
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(2)
  await dialog.getByRole("combobox", { name: "Route to move the stops to" }).click()
  await page.getByRole("option", { name: new RegExp(`^${target.label} · `) }).click()
  const [moved] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/move-stops`), dialog.getByRole("button", { name: "Move stops" }).click()])
  expect(moved.status(), await moved.text()).toBe(200)
  expect(moved.request().postDataJSON()).toEqual({ pickupIds: [second.id, third.id], toRouteId: target.id })
  await expect(dialog).toBeHidden()
  // The page reads the route again, and the selection is gone with the command.
  await expect(details.getByText(`${total} stops · ${total - 3} open`)).toBeVisible()
  await expect(selection).toHaveCount(0)
  await expect(details.getByRole("checkbox", { checked: true })).toHaveCount(0)

  const onTarget = await openRoute(page, target)
  await expect(stopRows(onTarget)).toHaveCount(2)
  await expect(onTarget.getByText("2 stops · 2 open")).toBeVisible()

  const cancelled = await api.post(`/routes/${other.id}/cancel`, { data: { reasonCode: "other", reason: uniqueName("E2E not run") } })
  expect(cancelled.status(), await cancelled.text()).toBe(200)
  const ended = await openRoute(page, other)
  await expect(stopRows(ended)).toHaveCount(other.progress.total)
  await expect(ended.getByRole("checkbox")).toHaveCount(0)
})
