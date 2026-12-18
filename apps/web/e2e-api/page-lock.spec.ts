import { expect, test } from "./fixtures"

// A modal layer locks the page under it through the body's `pointer-events`,
// and a dialog opened from a menu's item can leave that lock on with nothing
// open (components/platform/page-lock-guard.tsx). The guard gives the page
// back then, and never while a layer is open.
test("a page lock nothing holds is released, and a dialog's own lock is left alone", async ({ page }) => {
  await page.goto("/operate")
  await expect(page.getByRole("link", { name: "Tickets", exact: true }).first()).toBeVisible()
  const lock = () => page.evaluate(() => document.body.style.pointerEvents)

  // Left on with nothing open: released, and the page takes clicks again.
  await page.evaluate(() => {
    document.body.style.pointerEvents = "none"
  })
  await expect.poll(lock).toBe("")
  await page.getByRole("link", { name: "Fleet", exact: true }).first().click()
  await expect(page).toHaveURL(/\/fleet/)

  // Held by an open dialog: kept for as long as it is open, and Radix gives it back itself.
  await page.keyboard.press("ControlOrMeta+k")
  const search = page.getByRole("dialog")
  await expect(search).toBeVisible()
  expect(await lock()).toBe("none")
  await page.waitForTimeout(1_000)
  expect(await lock()).toBe("none")
  await page.keyboard.press("Escape")
  await expect(search).toHaveCount(0)
  await expect.poll(lock).toBe("")
})
