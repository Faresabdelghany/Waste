import { expect, test } from "@playwright/test"

// The sidebar collapses to its icons: each names its area on hover and on keyboard focus, and the choice outlives the page.
test("the sidebar collapses to named icons and stays collapsed", async ({ page }) => {
  await page.goto("/fleet")
  const sidebar = page.locator('[data-slot="sidebar-container"]:visible')
  const customers = page.getByRole("link", { name: "Customers", exact: true })
  await expect(customers).toHaveText("Customers")

  // The toggle answers once the page is hydrated.
  await expect(async () => {
    await page.getByRole("button", { name: "Toggle Sidebar" }).click()
    await expect(sidebar).toHaveCSS("width", "68px", { timeout: 1_000 })
  }).toPass()
  await expect(customers.getByText("Customers")).toBeHidden()

  await customers.hover()
  await expect(page.getByRole("tooltip", { name: "Customers" })).toBeAttached()
  await page.mouse.move(600, 400)
  await page.getByRole("button", { name: "Search", exact: true }).focus()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("tooltip", { name: "Dashboard" })).toBeAttached()

  await customers.click()
  await expect(page).toHaveURL(/\/customers/)
  await expect(sidebar).toHaveCSS("width", "68px")
  await page.reload()
  await expect(sidebar).toHaveCSS("width", "68px")
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible()
})
