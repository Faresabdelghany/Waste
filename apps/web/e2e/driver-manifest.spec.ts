import { expect, test } from "@playwright/test"

// The Driver App installable (#145): /driver links its web manifest, the
// server answers it with the icons it lists, and an office page links none.
// lib/driver/__tests__/web-manifest.test.ts holds the manifest's fields; this
// holds what a running server sends.

test("/driver links its manifest, which the server answers with every icon it lists", async ({ page, request }) => {
  await page.goto("/driver")
  const link = page.locator('link[rel="manifest"]')
  await expect(link).toHaveCount(1)
  await expect(link).toHaveAttribute("href", "/driver/manifest.webmanifest")
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute("content", "yes")
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/)
  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href")

  const response = await request.get("/driver/manifest.webmanifest")
  expect(response.status()).toBe(200)
  expect(response.headers()["content-type"]).toContain("application/manifest+json")
  const manifest = (await response.json()) as { start_url: string; scope: string; display: string; icons: { src: string }[] }
  expect(manifest).toMatchObject({ start_url: "/driver", scope: "/driver", display: "standalone" })

  for (const src of [...manifest.icons.map((icon) => icon.src), appleIcon ?? "no apple-touch-icon"]) {
    const icon = await request.get(src)
    expect(icon.status(), src).toBe(200)
    expect(icon.headers()["content-type"], src).toBe("image/png")
  }
})

test("an office page links no manifest", async ({ page }) => {
  await page.goto("/operate")
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0)
})
