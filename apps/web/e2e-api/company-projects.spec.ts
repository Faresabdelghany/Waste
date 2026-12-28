// Settings › Company & projects on the Pilot (#744): the Company read-only,
// and its Projects made through `POST /projects` and changed through
// `PATCH /projects/:id` as the wire spells them, a new one in the company's
// language, which the dialog does not ask. A new project is offered at
// once by the pickers that read the person's projects (`/me`, read again
// after the save) and by those that read the organisation's rows, and it is
// there after a reload, in a record form's project picker too. A name the
// company already holds is the API's refusal, the dialog kept open. A project
// cannot be deleted, so each run leaves its `E2E project …`, as the
// organisation round trips do.
import { uniqueName } from "./env"
import { chainLanded, expect, test } from "./fixtures"
import { answerOf, pick, toasts } from "./routes-support"

type ApiProject = { id: string; name: string; kind: string; timezone: string; currency: string; language: string; weekend: string[]; holidayList: string | null; status: string; paymentTermsDays: number; paymentReferenceScheme: string; weightTolerancePercent: number; holdForReview: boolean }

test("a project is made and changed in Settings › Company & projects, offered by the pickers at once and kept after a reload", async ({ api, page }) => {
  test.setTimeout(120_000)
  const name = uniqueName("E2E project")

  await page.goto("/settings?pane=company")
  await expect(page.getByRole("heading", { name: "Company & projects" }).first()).toBeVisible()
  const company = page.getByRole("region", { name: "Company", exact: true })
  await expect(company).toContainText("Kystbyen Renovation")
  await expect(page.getByRole("row").filter({ hasText: "Copenhagen Central" })).toBeVisible()

  await page.getByRole("button", { name: "New project" }).click()
  const dialog = page.getByRole("dialog", { name: "New project" })
  await dialog.getByLabel("Name", { exact: true }).fill(name)
  // A field with nothing picked is told before the API is asked.
  await dialog.getByRole("button", { name: "Add project" }).click()
  await expect(dialog.getByText("A project needs a currency")).toBeVisible()
  await pick(dialog, page, "Kind", "Contract")
  await pick(dialog, page, "Timezone", "Africa/Cairo")
  await pick(dialog, page, "Currency", "EGP · Egyptian Pound")
  // The dialog asks no language, and none of what Finance & invoicing sets.
  await expect(dialog.getByRole("combobox", { name: "Language" })).toHaveCount(0)
  await expect(dialog.getByText("Invoicing and weighing")).toHaveCount(0)
  await dialog.getByRole("checkbox", { name: "Sunday" }).uncheck()
  await dialog.getByRole("checkbox", { name: "Friday" }).check()
  const [created] = await Promise.all([answerOf(page, "POST", "/projects"), dialog.getByRole("button", { name: "Add project" }).click()])
  expect(created.status(), await created.text()).toBe(201)
  expect(created.request().postDataJSON()).toEqual({
    name,
    kind: "Contract",
    // The company's own.
    language: "da",
    currency: "EGP",
    timezone: "Africa/Cairo",
    weekend: ["friday", "saturday"],
    holidayList: null,
    status: "onboarding",
  })
  const project = (await created.json()) as ApiProject
  expect(project).toMatchObject({ language: "da", paymentTermsDays: 30, paymentReferenceScheme: "none", weightTolerancePercent: 5, holdForReview: false })
  await expect(toasts(page)).toContainText(`${name} added`)
  await expect(dialog).toBeHidden()
  const row = page.getByRole("row").filter({ hasText: name })
  await expect(row).toContainText("Africa/Cairo")
  await expect(row).toContainText("Fri–Sat")
  await expect(row).toContainText("Onboarding")

  // Without a reload: Finance & invoicing lists it from the organisation's rows, and Message templates' picker offers it from `/me`.
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Finance & invoicing" }).click()
  await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible()
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Message templates" }).click()
  await page.getByRole("combobox", { name: "Project", exact: true }).click()
  await expect(page.getByRole("option", { name, exact: true })).toBeVisible()
  await page.keyboard.press("Escape")

  // After a reload it is the API's: edited, and the patch is what moved.
  await page.goto("/settings?pane=company")
  await page.getByRole("button", { name: `Edit ${name}` }).click()
  const edit = page.getByRole("dialog", { name: `Edit ${name}` })
  await expect(edit.getByRole("combobox", { name: "Timezone" })).toContainText("Africa/Cairo")
  await pick(edit, page, "Timezone", "Europe/Copenhagen")
  await pick(edit, page, "Kind", "Region")
  await edit.getByRole("combobox", { name: "Holiday list" }).click()
  await page.getByRole("option", { name: "Danish public holidays" }).click()
  await edit.getByRole("combobox", { name: "Status" }).click()
  await page.getByRole("option", { name: "Active" }).click()
  const [patched] = await Promise.all([answerOf(page, "PATCH", `/projects/${project.id}`), edit.getByRole("button", { name: "Save project" }).click()])
  expect(patched.status(), await patched.text()).toBe(200)
  expect(patched.request().postDataJSON()).toEqual({ kind: "Region", timezone: "Europe/Copenhagen", status: "active", holidayList: "Danish public holidays" })
  await expect(toasts(page)).toContainText(`${name} saved`)
  expect((await (await api.get(`/projects/${project.id}`)).json()) as ApiProject).toMatchObject({ kind: "Region", timezone: "Europe/Copenhagen", status: "active", holidayList: "Danish public holidays" })

  await page.reload()
  const kept = page.getByRole("row").filter({ hasText: name })
  await expect(kept).toContainText("Europe/Copenhagen")
  await expect(kept).toContainText("Danish public holidays")
  await expect(kept).toContainText("Active")

  // A record form's project picker offers it.
  await page.goto("/route-studio?module=routes")
  await chainLanded(page)
  const newRoute = page.getByRole("button", { name: "New route" })
  await expect(newRoute).toBeEnabled({ timeout: 30_000 })
  await newRoute.click()
  const form = page.getByRole("dialog", { name: "New route" })
  await form.getByRole("combobox", { name: /^Project/ }).click()
  await expect(page.getByRole("option", { name, exact: true })).toBeVisible()
})

test("a project named as another of the company is the API's refusal, said over the dialog still open", async ({ page }) => {
  await page.goto("/settings?pane=company")
  await page.getByRole("button", { name: "New project" }).click()
  const dialog = page.getByRole("dialog", { name: "New project" })
  await dialog.getByLabel("Name", { exact: true }).fill("Copenhagen Central")
  await pick(dialog, page, "Kind", "Municipality")
  await pick(dialog, page, "Timezone", "Europe/Copenhagen")
  await pick(dialog, page, "Currency", "DKK · Danish Krone")
  const [refused] = await Promise.all([answerOf(page, "POST", "/projects"), dialog.getByRole("button", { name: "Add project" }).click()])
  expect(refused.status()).toBe(409)
  await expect(toasts(page)).toContainText('This company already has a project called "Copenhagen Central"')
  await expect(dialog).toBeVisible()
})

test("the company's own administrator changes its status in the Company section, and back", async ({ page }) => {
  await page.goto("/settings?pane=company")
  const company = page.getByRole("region", { name: "Company", exact: true })
  await expect(company).toContainText("Active")
  // Left active, as the seed made it and the other specs read it.
  for (const [label, status] of [
    ["Onboarding", "onboarding"],
    ["Active", "active"],
  ]) {
    await company.getByRole("button", { name: "Edit company" }).click()
    const dialog = page.getByRole("dialog", { name: "Edit Kystbyen Renovation" })
    await pick(dialog, page, "Status", label)
    const [patched] = await Promise.all([answerOf(page, "PATCH", "/company"), dialog.getByRole("button", { name: "Save company" }).click()])
    expect(patched.status(), await patched.text()).toBe(200)
    expect(patched.request().postDataJSON()).toEqual({ status })
    await expect(dialog).toBeHidden()
    await expect(company).toContainText(label)
  }
})
