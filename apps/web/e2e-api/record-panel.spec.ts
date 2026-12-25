import { type Locator } from "@playwright/test"

import { expect, test } from "./fixtures"

// A record's panel holds one thing at a time: what is opened from it takes its
// place, on the area it stood on, with nothing more of the page dimmed, and
// closing it gives the panel back (components/ui/panel-dock.ts). Nothing is
// written here.

const CLEAR = "rgba(0, 0, 0, 0)"

const boxOf = async (surface: Locator) => {
  const box = await surface.boundingBox()
  return box === null ? "not on the screen" : [box.x, box.y, box.width, box.height].map(Math.round).join()
}

test("an edit opened from a record's panel stands on the panel's own area, and closing it leaves the panel open", async ({ page }) => {
  await page.goto("/customers?module=contacts")
  await page.getByRole("button", { name: /^Open Østerbro Housing/ }).click()
  const panel = page.locator('[data-slot="sheet-content"]')
  await panel.getByRole("button", { name: /^Edit / }).click()

  const form = page.locator('[data-slot="dialog-content"]')
  await expect(form).toBeVisible()
  // Asked until it holds: the form grows into its place as it opens.
  await expect(async () => expect(await boxOf(form)).toBe(await boxOf(panel))).toPass({ timeout: 10_000 })
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCSS("background-color", CLEAR)

  await form.getByRole("button", { name: "Cancel" }).click()
  await expect(form).toHaveCount(0)
  await expect(panel).toBeVisible()
})

test("a dialog opened from the page, and the search opened over a panel, stand in the middle and dim what is behind", async ({ page }) => {
  await page.goto("/customers?module=contacts")
  await page.getByRole("button", { name: /^Open Østerbro Housing/ }).click()
  await expect(page.locator('[data-slot="sheet-content"]')).toBeVisible()
  await page.keyboard.press("ControlOrMeta+k")
  const search = page.getByRole("dialog", { name: "Search" })
  await expect(search).toBeVisible()
  await expect(search).not.toHaveAttribute("data-docked")
  await expect(page.locator('[data-slot="dialog-overlay"]')).not.toHaveCSS("background-color", CLEAR)
})

test("a Settings row opens what its pencil opens, wherever it is clicked", async ({ page }) => {
  await page.goto("/settings?pane=commercial-products")
  const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Edit / }) }).first()
  await expect(row.getByRole("button", { name: /^Edit / })).toBeEnabled()
  await row.getByRole("cell").nth(1).click()
  await expect(page.getByRole("dialog").getByRole("heading", { name: /^Edit product/ })).toBeVisible()
})
