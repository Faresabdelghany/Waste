import { expect, test } from "@playwright/test"

// The web's Driver App is gone (ADR-0014): the worker a phone still runs is
// replaced by one that drops its kept pages and removes itself.
test("a phone's old Driver App worker drops its kept pages and removes itself", async ({ page }) => {
  await page.goto("/login")
  await page.evaluate(async () => {
    await caches.open("waste-driver-shell-v1")
    await navigator.serviceWorker.register("/driver-sw.js", { scope: "/driver" })
  })
  await expect.poll(() => page.evaluate(async () => [(await caches.keys()).filter((key) => key.startsWith("waste-driver-shell-")).length, (await navigator.serviceWorker.getRegistrations()).length])).toEqual([0, 0])
})
