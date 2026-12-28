import { expect, test } from "@playwright/test"

// The sidebar collapses to its icons: each names its area on hover and on keyboard focus, and the choice outlives the page.
test("the sidebar collapses to named icons and stays collapsed", async ({ page }) => {
  await page.goto("/fleet")
  const sidebar = page.locator('[data-slot="sidebar-container"]:visible')
  const properties = page.getByRole("link", { name: "Properties", exact: true })
  await expect(properties).toHaveText("Properties")

  // The toggle answers once the page is hydrated.
  await expect(async () => {
    await page.getByRole("button", { name: "Toggle Sidebar" }).click()
    await expect(sidebar).toHaveCSS("width", "48px", { timeout: 1_000 })
  }).toPass()
  await expect(properties.getByText("Properties")).toBeHidden()

  await properties.hover()
  await expect(page.getByRole("tooltip", { name: "Properties" })).toBeAttached()
  await page.mouse.move(600, 400)
  await page.getByRole("button", { name: "Search", exact: true }).focus()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("tooltip", { name: "Dashboard" })).toBeAttached()

  await properties.click()
  await expect(page).toHaveURL(/\/customers/)
  await expect(sidebar).toHaveCSS("width", "48px")
  await page.reload()
  await expect(sidebar).toHaveCSS("width", "48px")
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible()
})
