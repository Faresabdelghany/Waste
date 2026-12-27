import { expect, test } from "./fixtures"

// Slice 1 of #81 (Issue #175): the planning configuration read from the API.
// The setup project's administrator session is the browser's, and the areas
// and holiday lists are the seeded tenant's (#143): what the fixture suite's
// tests of the same surfaces cannot say —
// a status read off the API's versions, a row the fixtures do not have, an
// id the server minted — is said here.

test("the Layers control draws a seeded planning area's outline from the API's boundary, and cannot switch on an area without one", async ({ page }) => {
  await page.route("**/tiles.openfreemap.org/**", (route) => route.abort())
  await page.route("**/server.arcgisonline.com/**", (route) => route.abort())
  await page.goto("/plan")
  await expect(page.getByTestId("map-planning")).toBeVisible()
  await page.getByRole("button", { name: /^Layers/ }).click()
  const layers = page.getByRole("dialog", { name: "Layers" })
  await expect(layers).toContainText("Planning areas")
  await expect(page.locator("[data-area-outline]")).toHaveCount(0)
  await layers.getByRole("checkbox", { name: /Indre By Operations/ }).click()
  await expect(page.locator("[data-area-outline]")).toHaveCount(1)
  await expect(page.locator("[data-area-outline]")).toBeVisible()
  await expect(page.getByTestId("layers-count")).toHaveText(/^1\/\d+$/)
  // Cairo's area is seeded without a boundary and places no container: nothing to draw.
  await expect(layers.getByRole("checkbox", { name: /Nasr City Operations/ })).toBeDisabled()
})

test("Settings › Areas & Zones lists the API's areas under the status their versions give them", async ({ page }) => {
  await page.goto("/settings?pane=areas")
  await expect(page.getByRole("heading", { name: "Areas & Zones" }).first()).toBeVisible()
  const indreby = page.getByRole("row", { name: /Indre By Operations/ })
  await expect(indreby).toContainText("OP-CEN-01")
  await expect(indreby).toContainText("Route planning")
  await expect(indreby).toContainText("Copenhagen Central")
  await expect(indreby).toContainText("Active")
  // Registered without a boundary: a draft, with no effective date to show.
  await expect(page.getByRole("row", { name: /Nasr City Operations/ })).toContainText("Draft")
})

test("a legacy Plan calendars link, and the retired Collection calendars pane's, land on Settings › Holiday lists", async ({ page }) => {
  await page.goto("/plan?module=calendars")
  await expect(page).toHaveURL(/\/settings\?pane=holiday-lists/)
  await expect(page.getByRole("heading", { name: "Holiday lists" }).first()).toBeVisible()
  await page.goto("/settings?pane=collection-calendars")
  await expect(page.getByRole("heading", { name: "Holiday lists" }).first()).toBeVisible()
  await expect(page.getByRole("cell", { name: "Danish public holidays" }).first()).toBeVisible()
  await expect(page.getByText("Collection calendars")).toHaveCount(0)
})
