// Settings › Company & projects for a Platform Operator (ADR-0015): the
// companies list, "Add company" with its administrator, which opens on no
// project, and its projects added inside it; and the administrator's
// invitation (ADR-0017), from its link to their first sign-in, through the
// stack's real Auth and the access token hook. The stack runs no mail server,
// so the invitation e-mail is the one that does not go: the company is kept,
// the screen says so, and the link is the way in. The mark is the owner's to give, so the
// spec gives it with the owner's script and takes it away after, leaving the
// administrator the other specs sign in as. A Company cannot be deleted, so
// each run leaves its `E2E company …`.
import { execFileSync } from "node:child_process"
import path from "node:path"

import { E2E, uniqueName } from "./env"
import { expect, freshContext, test } from "./fixtures"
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
  // The stack has no mail server: the company stands, the screen says the invitation did not go, and its information opens with the link.
  expect((await created.json()) as { invitation: unknown }).toMatchObject({ invitation: { sent: false } })
  await expect(toasts(page)).toContainText(`${name} added, and no invitation was e-mailed`)
  await expect(page.getByRole("group", { name: "Administrator's invitation" })).toContainText("Ida Holm has not signed in yet")

  // Its projects, none yet; the first is added here.
  await page.getByRole("tab", { name: "Projects" }).click()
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

test("an invited administrator opens their link, chooses a password and lands in their new company", async ({ api, browser, page }) => {
  test.setTimeout(120_000)
  const name = uniqueName("E2E company")
  const email = `admin.${Date.now()}@waste-e2e.example`
  const password = "a-password-of-my-own"
  const added = await api.post("/platform/companies", {
    data: { name, legalName: `${name} A/S`, registrationNumber: `E2E${Date.now()}`, country: "DK", language: "da", administrator: { fullName: "Ida Holm", email } },
  })
  expect(added.status(), await added.text()).toBe(201)
  const company = (await added.json()) as { id: string; primaryAdministrator: { status: string } }
  expect(company.primaryAdministrator.status).toBe("invited")

  // The operator makes the link on the company's page; it is shown as well as copied.
  await page.goto("/settings?pane=company")
  await page.getByLabel("Search companies").fill(name)
  await page.getByRole("button", { name, exact: true }).click()
  await page.getByRole("tab", { name: "Company information" }).click()
  const invitation = page.getByRole("group", { name: "Administrator's invitation" })
  // Sending again meets the stack's missing mail server, and says what the identity provider answered rather than that the server is away.
  await invitation.getByRole("button", { name: "Send invitation again" }).click()
  await expect(toasts(page)).toContainText("while sending the invitation")
  const [made] = await Promise.all([answerOf(page, "POST", `/platform/companies/${company.id}/invitation-link`), invitation.getByRole("button", { name: "Copy invitation link" }).click()])
  expect(made.status(), await made.text()).toBe(200)
  const link = await invitation.getByLabel("Invitation link").inputValue()
  expect(new URL(link).pathname).toBe("/invitation")

  // The invited person, in a browser nobody is signed in on. Opening the link spends nothing: the page asks Auth only on the button.
  const theirs = await freshContext(browser)
  const visitor = await theirs.newPage()
  await visitor.goto(link)
  await visitor.reload()
  await visitor.goto(link)
  await visitor.getByLabel("Password", { exact: true }).fill("short")
  await visitor.getByLabel("Confirm password").fill("short")
  await visitor.getByRole("button", { name: "Set password and sign in" }).click()
  await expect(visitor.locator("form").getByRole("alert")).toContainText("at least 8 characters")
  await visitor.getByLabel("Password", { exact: true }).fill(password)
  await visitor.getByLabel("Confirm password").fill(password)
  await visitor.getByRole("button", { name: "Set password and sign in" }).click()
  // The hook bound the Login to the invited account as the link was verified: `/me` answers the new company, and they land in it.
  await visitor.waitForURL((url) => url.pathname === "/operate")
  await visitor.getByRole("button", { name: /Ida Holm/ }).first().waitFor()

  // The link works once: a second visitor is told so plainly, and the password chosen signs in at /login.
  const later = await freshContext(browser)
  const again = await later.newPage()
  await again.goto(link)
  await again.getByLabel("Password", { exact: true }).fill(password)
  await again.getByLabel("Confirm password").fill(password)
  await again.getByRole("button", { name: "Set password and sign in" }).click()
  await expect(again.getByRole("main").getByRole("alert")).toContainText("This invitation link has expired or was already used")
  await again.goto("/login")
  await again.getByLabel("E-mail").fill(email)
  await again.getByLabel("Password").fill(password)
  await again.getByRole("button", { name: "Sign in" }).click()
  await again.waitForURL((url) => url.pathname === "/operate")
  await theirs.close()
  await later.close()

  // To the operator the administrator is active now, with no invitation left to send, and the API refuses one.
  await page.reload()
  await page.getByLabel("Search companies").fill(name)
  await page.getByRole("button", { name, exact: true }).click()
  await page.getByRole("tab", { name: "Company information" }).click()
  await expect(page.getByRole("region", { name: "Company information" })).toContainText("Active")
  await expect(page.getByRole("group", { name: "Administrator's invitation" })).toHaveCount(0)
  expect((await api.post(`/platform/companies/${company.id}/invitation-link`)).status()).toBe(409)
})
