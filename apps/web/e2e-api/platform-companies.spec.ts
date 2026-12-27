// Settings › Company & projects for a Platform Operator (ADR-0015): the
// companies list, "Add company" with its administrator, which opens on no
// project, and its projects added inside it. The mark is the owner's to give, so the
// spec gives it with the owner's script and takes it away after, leaving the
// administrator the other specs sign in as. A Company cannot be deleted, so
// each run leaves its `E2E company …`.
import { execFileSync } from "node:child_process"
import path from "node:path"

import { E2E, uniqueName } from "./env"
import { expect, test } from "./fixtures"
import { answerOf, pick, toasts } from "./routes-support"

const markOperator = (...withdraw: string[]) =>
  execFileSync("node", ["--env-file-if-exists=../../.env", "--import", "tsx", "scripts/grant-operator.ts", "--email", E2E.loginEmail, ...withdraw], {
    cwd: path.resolve(__dirname, "../../../packages/db"),
    stdio: "pipe",
  })

test.beforeAll(() => void markOperator())
test.afterAll(() => void markOperator("--withdraw"))

test("an operator adds a company, a project inside it, and changes both", async ({ api, page }) => {
  test.setTimeout(120_000)
  const name = uniqueName("E2E company")
  const registration = `E2E${Date.now()}`
  const email = `admin.${Date.now()}@waste-e2e.example`

  await page.goto("/settings?pane=company")
  await expect(page.getByRole("row").filter({ hasText: "Kystbyen Renovation" })).toBeVisible()
  await page.getByRole("button", { name: "Add company" }).click()
  const dialog = page.getByRole("dialog", { name: "Add company" })
  await dialog.getByRole("button", { name: "Add company" }).click()
  await expect(dialog.getByText("A company needs a legal name")).toBeVisible()
  for (const [label, value] of [
    ["Company name", name],
    ["Legal name", `${name} A/S`],
    ["Registration number", registration],
    ["Full name", "Ida Holm"],
    ["E-mail", email],
  ]) {
    await dialog.getByLabel(label, { exact: true }).fill(value)
  }
  await dialog.getByRole("combobox", { name: "Country" }).click()
  await page.getByRole("option", { name: "Denmark", exact: true }).click()
  await pick(dialog, page, "Language", "Danish")
  const [created] = await Promise.all([answerOf(page, "POST", "/platform/companies"), dialog.getByRole("button", { name: "Add company" }).click()])
  expect(created.status(), await created.text()).toBe(201)
  const company = (await created.json()) as { id: string }
  await expect(toasts(page)).toContainText(`${name} added`)

  // The new company opens on its projects, none yet; the first is added here.
  await expect(page.getByText("No projects yet.")).toBeVisible()
  await page.getByRole("button", { name: "New project" }).click()
  const form = page.getByRole("dialog", { name: "New project" })
  await form.getByLabel("Name", { exact: true }).fill("Bymidten")
  await pick(form, page, "Kind", "Contract")
  await pick(form, page, "Timezone", "Europe/Copenhagen")
  await pick(form, page, "Currency", "DKK · Danish Krone")
  await pick(form, page, "Language", "Danish")
  const projects = `/platform/companies/${company.id}/projects`
  const [added] = await Promise.all([answerOf(page, "POST", projects), form.getByRole("button", { name: "Add project" }).click()])
  expect(added.status(), await added.text()).toBe(201)
  await expect(form).toBeHidden()
  await page.getByRole("button", { name: "Edit Bymidten" }).click()
  const edit = page.getByRole("dialog", { name: "Edit Bymidten" })
  await pick(edit, page, "Kind", "Region")
  await edit.getByRole("button", { name: "Save project" }).click()
  await expect(edit).toBeHidden()
  await expect(page.getByRole("row").filter({ hasText: "Bymidten" })).toContainText("Region")

  await page.getByRole("tab", { name: "Company information" }).click()
  await expect(page.getByRole("region", { name: "Company information" })).toContainText(email)
  await expect(page.getByRole("region", { name: "Company information" })).toContainText("Danish")
  await page.getByRole("button", { name: "Edit company" }).click()
  const identity = page.getByRole("dialog", { name: `Edit ${name}` })
  await identity.getByLabel("Company name", { exact: true }).fill(`${name} Nord`)
  await pick(identity, page, "Language", "English")
  await identity.getByRole("button", { name: "Save company" }).click()
  await expect(identity).toBeHidden()
  await expect(page.getByRole("region", { name: "Company information" })).toContainText("English")

  // After a reload it is the API's, and the operator's own company holds none of it.
  await page.reload()
  await page.getByLabel("Search companies").fill(registration)
  const row = page.getByRole("row").filter({ hasText: `${name} Nord` })
  await expect(row).toContainText("Onboarding")
  await expect(row.getByRole("cell").nth(4)).toHaveText("1")
  const own = (await (await api.get("/projects?limit=200")).json()) as { items: { name: string }[] }
  expect(own.items.map((project) => project.name)).not.toContain("Bymidten")
})
