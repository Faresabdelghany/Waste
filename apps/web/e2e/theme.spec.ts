import { expect, test } from "@playwright/test"

// Settings › Account & appearance: the theme is picked from a list, and the
// person's own starts from the one in use, applies as it is written and is
// kept beside the presets.
test("a theme is picked from the list, and a custom theme starts from it and is kept", async ({ page }) => {
  await page.goto("/settings?pane=account")
  const app = page.locator("html")
  const theme = page.getByRole("combobox", { name: "Theme", exact: true })
  const own = page.getByRole("button", { name: "Custom theme" })
  const colours = page.getByRole("group", { name: "Custom colors" })
  const pick = async (name: string) => {
    await theme.click()
    await page.getByRole("option", { name, exact: true }).click()
  }

  await expect(theme).toHaveText("Ash")
  await expect(colours).toHaveCount(0)
  await theme.click()
  await expect(page.getByRole("option")).toHaveText(["Ash", "Midnight", "Dawn", "Pale"])
  await page.getByRole("option", { name: "Dawn", exact: true }).click()
  await expect(theme).toHaveText("Dawn")
  await expect(app).toHaveAttribute("data-app-theme", "dawn")

  await own.click()
  await expect(own).toHaveAttribute("aria-pressed", "true")
  await expect(theme).toHaveText("Custom")
  await expect(app).toHaveAttribute("data-app-theme", "custom")
  const accent = colours.getByRole("textbox", { name: "Accent", exact: true })
  await expect(accent).toHaveValue("#A84376")

  // A colour half written stays in its field with why, and what applied before it still does.
  await accent.fill("#1b7f")
  await expect(colours.getByText("Write a color as # and six characters, like #475BA1")).toBeVisible()
  await expect(app).toHaveCSS("--custom-accent", "#A84376")
  await accent.fill("#1b7f4f")
  await expect(app).toHaveCSS("--custom-accent", "#1B7F4F")
  await expect(accent).toHaveAttribute("aria-invalid", "false")

  // The code says all six, and one written whole applies all six.
  const code = colours.getByRole("textbox", { name: "Theme code" })
  await expect(code).toHaveValue("#2A222E,#EEEFF1,#382A3C,#EEEFF1,#1B7F4F,#FFFFFF")
  await code.fill("#FFFFFF,#1F2A24")
  await colours.getByRole("button", { name: "Apply code" }).click()
  await expect(page.getByText("Not a theme code")).toBeVisible()
  await expect(app).toHaveCSS("--custom-background", "#2A222E")
  await code.fill("#FFFFFF,#1F2A24,#EAF3EE,#1F2A24,#1B7F4F,#FFFFFF")
  await colours.getByRole("button", { name: "Apply code" }).click()
  await expect(app).toHaveCSS("--custom-background", "#FFFFFF")

  // Another theme and back, and a reload: the person's own is still theirs.
  await pick("Midnight")
  await expect(app).toHaveAttribute("data-app-theme", "midnight")
  await expect(colours).toHaveCount(0)
  await own.click()
  await expect(accent).toHaveValue("#1B7F4F")
  await page.reload()
  await expect(theme).toHaveText("Custom")
  await expect(colours.getByRole("textbox", { name: "Sidebar", exact: true })).toHaveValue("#EAF3EE")
})
