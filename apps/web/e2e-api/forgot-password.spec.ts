// A forgotten password (ADR-0018), through the stack's real Auth: /login
// offers the way, /forgot-password asks Auth for the link and says the same
// whoever the address is, and /reset-password sets the new password by the
// link's one-time token and signs the person in. The stack runs no mail
// server, so the mail to a real Login is the one that does not go, which the
// page says; the link Auth would have mailed is made through its admin API
// (local-stack.ts). The Login is a new Company's administrator's, made for
// this run, so no other spec's password is touched; a Company cannot be
// deleted, so each run leaves its `E2E company …`.
import { uniqueName } from "./env"
import { expect, freshContext, test } from "./fixtures"
import { makeLogin, markOperator, recoveryTokenFor } from "./local-stack"

test.beforeAll(() => void markOperator())
test.afterAll(() => void markOperator("--withdraw"))

// Nobody is signed in on these pages: the setup project's session must not be here.
const signedOut = { storageState: { cookies: [], origins: [] } }

test.describe("without a session", () => {
  test.use(signedOut)

  test("the sign-in page leads to the request, which says the same for an address nobody has; a link that opens nothing is said plainly", async ({ page }) => {
    await page.goto("/login")
    await page.getByRole("link", { name: "Forgot password?" }).click()
    await expect(page).toHaveURL(/\/forgot-password$/)
    const nobody = `nobody.${Date.now()}@waste-e2e.example`
    await page.getByLabel("E-mail").fill(nobody)
    await page.getByRole("button", { name: "E-mail me a link" }).click()
    await expect(page.getByRole("status")).toContainText(`If ${nobody} has an account, a link to choose a new password is on its way`)
    await page.getByRole("link", { name: "Back to sign in" }).click()
    await expect(page).toHaveURL(/\/login$/)

    // A link with no token, and one Auth does not take: neither offers a form to no purpose, and the next link is one press away.
    await page.goto("/reset-password")
    await expect(page.getByRole("main").getByRole("alert")).toContainText("This link is not complete")
    await page.goto("/reset-password#token_hash=not-a-token")
    await page.getByLabel("New password", { exact: true }).fill("a-password-of-my-own")
    await page.getByLabel("Confirm new password").fill("a-password-of-my-own")
    await page.getByRole("button", { name: "Set password and sign in" }).click()
    await expect(page.getByRole("main").getByRole("alert")).toContainText("This link has expired or was already used")
    await page.getByRole("link", { name: "Ask for a new one" }).click()
    await expect(page).toHaveURL(/\/forgot-password$/)
  })
})

test("a person who forgot their password chooses a new one by the link, is signed in, and the old one no longer signs in", async ({ api, browser }) => {
  test.setTimeout(120_000)
  const name = uniqueName("E2E company")
  const email = `forgetful.${Date.now()}@waste-e2e.example`
  const forgotten = "the-one-i-forgot"
  const chosen = "a-new-one-of-my-own"
  // A Login with a password, then the Company whose administrator it is: the invitation leaves a Login that has a password alone.
  await makeLogin(email, forgotten)
  const added = await api.post("/platform/companies", {
    data: { name, legalName: `${name} A/S`, registrationNumber: `E2E${Date.now()}`, country: "DK", language: "da", administrator: { fullName: "Ida Holm", email } },
  })
  expect(added.status(), await added.text()).toBe(201)

  const theirs = await freshContext(browser)
  const visitor = await theirs.newPage()
  // Asking meets the stack's missing mail server, and the page says the mail did not go rather than have the person wait on it.
  await visitor.goto("/forgot-password")
  await visitor.getByLabel("E-mail").fill(email)
  await visitor.getByRole("button", { name: "E-mail me a link" }).click()
  await expect(visitor.locator("form").getByRole("alert")).toContainText("The e-mail could not be sent")

  // The link, as the mail would carry it. Opening it spends nothing: the page asks Auth only on the button.
  const link = `/reset-password#token_hash=${encodeURIComponent(await recoveryTokenFor(email))}`
  await visitor.goto(link)
  await visitor.reload()
  await expect(visitor.getByRole("heading", { name: "Choose a new password" })).toBeVisible()
  await visitor.getByLabel("New password", { exact: true }).fill("short")
  await visitor.getByLabel("Confirm new password").fill("short")
  await visitor.getByRole("button", { name: "Set password and sign in" }).click()
  await expect(visitor.locator("form").getByRole("alert")).toContainText("at least 8 characters")
  await visitor.getByLabel("New password", { exact: true }).fill(chosen)
  await visitor.getByLabel("Confirm new password").fill(chosen)
  await visitor.getByRole("button", { name: "Set password and sign in" }).click()
  // Signed in by the link's session, and bound to their account as on any first token: they land in their company.
  await visitor.waitForURL((url) => url.pathname === "/operate")
  await visitor.getByRole("button", { name: /Ida Holm/ }).first().waitFor()
  await theirs.close()

  // The link works once, the forgotten password signs nobody in, and the chosen one does.
  const later = await freshContext(browser)
  const again = await later.newPage()
  await again.goto(link)
  await again.getByLabel("New password", { exact: true }).fill(chosen)
  await again.getByLabel("Confirm new password").fill(chosen)
  await again.getByRole("button", { name: "Set password and sign in" }).click()
  await expect(again.getByRole("main").getByRole("alert")).toContainText("This link has expired or was already used")
  await again.goto("/login")
  await again.getByLabel("E-mail").fill(email)
  await again.getByLabel("Password").fill(forgotten)
  await again.getByRole("button", { name: "Sign in" }).click()
  await expect(again.locator("form").getByRole("alert")).toHaveText("Invalid login credentials")
  await again.getByLabel("Password").fill(chosen)
  await again.getByRole("button", { name: "Sign in" }).click()
  await again.waitForURL((url) => url.pathname === "/operate")
  await later.close()
})
