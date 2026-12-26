import type { APIRequestContext, Locator, Page } from "@playwright/test"

import { expect, test } from "./fixtures"
import { uniqueName } from "./env"
import { pick } from "./routes-support"
import { listAll, projectNamed, TESTER_PROJECT } from "./tester"

// Scenario 4, the switched Registry modules whose product surfaces write to
// the API — Service Providers, Contacts & Companies and, since slice 9a of
// #81 (Issue #183), Agreements and Subscriptions — through the generic
// workspace and its form dialog: the create is made in the browser and its
// `Location` read off the API's answer, the row is read back there under the
// browser's own token, it is changed, and a create the API refuses is shown
// to the person in the API's sentence (business-record-store.tsx,
// `TOASTS.refused`) and gone from the list.
//
// The refusal is a stale list's: the form checks a registration number
// against the rows the browser holds, so the duplicate it cannot see is one
// another person made after the page loaded — here, through the API, between
// the page's load and the form's submit. The API is the one that knows. The
// agreements' refusal is #79's gate: a picker hides no customer by status,
// and the API's 409 says why the inactive one cannot take a new agreement.
//
// Since slice 9b (Issue #184), Properties, Property Groups and Shared Points
// too, through their own forms (components/waste/commands/place-surfaces.tsx):
// each set — a property's parties, a group's or a point's members — is
// replaced whole by its one PUT, and #79's gates on a place are shown as they
// come: a subscription at an inactive property, a placement at a closed point.
type ServiceProvider = { id: string; legalName: string; registrationNumber: string; country: string; contactName: string; contactEmail: string }
type Customer = { id: string; kind: "person" | "organisation"; name: string; registrationNumber: string | null; email: string | null; status: string }
type Agreement = { id: string; projectId: string; number: string; customerId: string; payerCustomerId: string; status: string; billingCadence: string; currency: string; notes: string | null; priceListId: string | null; validFrom: string; validTo: string | null }
type PriceList = { id: string; name: string; currency: string }
type Subscription = { id: string; agreementId: string; productId: string; propertyId: string | null; sharedCollectionPointId: string | null; quantity: number; validFrom: string; validTo: string | null }
type Product = { id: string; name: string; status: string }
type Party = { customerId: string; role: string }
type Member = { propertyId: string; role: string }
type Property = { id: string; projectId: string; name: string; address: string; kind: string; status: string; location: { type: "Point"; coordinates: [number, number] } | null; parties: Party[] }
type PropertyGroup = { id: string; projectId: string; name: string; purpose: string; status: string; members: Member[] }
type SharedCollectionPoint = { id: string; projectId: string; name: string; kind: string; status: string; location: { type: "Point"; coordinates: [number, number] }; members: Member[] }
type Container = { id: string; label: string }

/**
 * Eight digits for a registration number, which is unique within the
 * company: four of the clock, which tells two calls in one run apart, and
 * four at random, so a number is not a function of the clock alone — the
 * clock modulo 1e8 hands out the same number to two calls a cycle apart.
 * A stack that outlives many runs still holds its rows, and a collision is
 * the API's 409 in the test's log, not a silent pass.
 */
const registrationNumber = () => `${Date.now() % 10_000}`.padStart(4, "0") + `${Math.floor(Math.random() * 10_000)}`.padStart(4, "0")

const answerOf = (page: Page, method: string, path: string) =>
  page.waitForResponse((response) => response.request().method() === method && new URL(response.url()).pathname.startsWith(`/waste-api${path}`))

/**
 * Opens a workspace page and waits for the switched module's rows to arrive
 * from the API: the record store loads the modules after the page renders
 * its fixtures, and a dialog opened before that lands is rebuilt under the
 * person's hands.
 */
async function openLoaded(page: Page, url: string, listPath: string) {
  const loaded = answerOf(page, "GET", listPath)
  await page.goto(url)
  expect((await loaded).status()).toBe(200)
}

/**
 * The row's opener, after narrowing the list to the name through the
 * module's own search: the lists page at twenty-five rows and a developer's
 * stack accumulates rows across runs, so a row's presence is asked of the
 * whole list and not of its first page.
 */
async function rowNamed(page: Page, name: string) {
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(name)
  return page.getByRole("button", { name: `Open ${name}` })
}

async function addServiceProvider(page: Page, values: { legalName: string; registrationNumber: string; contactName: string; contactEmail: string }) {
  await page.getByRole("button", { name: "Add service provider" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Add service provider" })).toBeVisible()
  await dialog.getByLabel("Legal company name").fill(values.legalName)
  await dialog.getByLabel("Registration number").fill(values.registrationNumber)
  await dialog.getByLabel("Primary contact").fill(values.contactName)
  await dialog.getByLabel("Contact email").fill(values.contactEmail)
  const [response] = await Promise.all([answerOf(page, "POST", "/service-providers"), dialog.getByRole("button", { name: "Add service provider" }).click()])
  return response
}

// #651: the write is optimistic, so the new row is in the module while its
// request is out. The form must not read it as a duplicate of itself.
test("Service Providers: while a new provider's request is out, the form says nothing of its name or number already existing", async ({ page }) => {
  const legalName = uniqueName("E2E Provider in flight")
  const registration = registrationNumber()
  await openLoaded(page, "/service-providers", "/service-providers")

  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let sent = () => {}
  const out = new Promise<void>((resolve) => {
    sent = resolve
  })
  await page.route("**/waste-api/service-providers", async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    sent()
    await held
    await route.fallback()
  })

  const created = addServiceProvider(page, { legalName, registrationNumber: registration, contactName: "E2E Contact", contactEmail: "provider@waste-e2e.example" })
  await out
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add service provider" }) })
  await expect(dialog.getByLabel("Legal company name")).toHaveValue(legalName)
  // Long enough for the store's optimistic row to have reached the form's check.
  await page.waitForTimeout(500)
  await expect(dialog.getByText("is already used in this")).toHaveCount(0)

  release()
  expect((await created).status()).toBe(201)
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(legalName)
  await page.unroute("**/waste-api/service-providers")
})

async function serviceProviderThroughApi(api: APIRequestContext, registration: string) {
  const response = await api.post("/service-providers", {
    data: { legalName: uniqueName("E2E Elsewhere Provider"), registrationNumber: registration, country: "DK", contactName: "Elsewhere", contactEmail: "elsewhere@waste-e2e.example" },
  })
  expect(response.status()).toBe(201)
  return (await response.json()) as ServiceProvider
}

test("Service Providers: created in the browser with Location, read back, changed, and a registration taken meanwhile refused by sentence", async ({ page, api }) => {
  const legalName = uniqueName("E2E Provider")
  const registration = registrationNumber()
  await openLoaded(page, "/service-providers", "/service-providers")

  const created = await addServiceProvider(page, { legalName, registrationNumber: registration, contactName: "E2E Contact", contactEmail: "provider@waste-e2e.example" })
  expect(created.status()).toBe(201)
  const body = (await created.json()) as ServiceProvider
  const location = created.headers()["location"]
  expect(location).toBe(`/service-providers/${body.id}`)
  expect(body).toMatchObject({ legalName, registrationNumber: registration, country: "DK", contactName: "E2E Contact", contactEmail: "provider@waste-e2e.example" })
  // The workspace opened the new provider's page.
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(legalName)
  await expect(page.getByRole("definition").filter({ hasText: registration })).toBeVisible()

  const read = await api.get(location)
  expect(read.status()).toBe(200)
  expect(await read.json()).toEqual(body)

  // The provider's page edits its company details (#726): the patch carries what moved, and a fresh read shows the server's row.
  await page.getByRole("button", { name: "Edit service provider" }).click()
  const editDialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit service provider" }) })
  await expect(editDialog.getByLabel("Primary contact")).toHaveValue("E2E Contact")
  await editDialog.getByLabel("Primary contact").fill("E2E Contact, renamed")
  const [edited] = await Promise.all([answerOf(page, "PATCH", `/service-providers/${body.id}`), editDialog.getByRole("button", { name: "Save service provider" }).click()])
  expect(edited.status()).toBe(200)
  expect(await edited.json()).toMatchObject({ id: body.id, contactName: "E2E Contact, renamed" })
  expect(edited.request().postDataJSON()).toEqual({ contactName: "E2E Contact, renamed" })
  await openLoaded(page, "/service-providers", "/service-providers")
  await (await rowNamed(page, legalName)).click()
  await expect(page.getByRole("definition").filter({ hasText: "E2E Contact, renamed" })).toBeVisible()

  // Deactivated and reactivated from its page (#739), each the API's command and each kept after a reload.
  const [deactivated] = await Promise.all([answerOf(page, "POST", `/service-providers/${body.id}/deactivate`), page.getByRole("button", { name: "Deactivate" }).click()])
  expect(deactivated.status()).toBe(200)
  expect(await deactivated.json()).toMatchObject({ id: body.id, status: "inactive" })
  await expect(page.getByRole("button", { name: "Reactivate" })).toBeVisible()
  await openLoaded(page, "/service-providers", "/service-providers")
  await (await rowNamed(page, legalName)).click()
  await expect(page.getByRole("button", { name: "Reactivate" })).toBeVisible()
  const [reactivated] = await Promise.all([answerOf(page, "POST", `/service-providers/${body.id}/reactivate`), page.getByRole("button", { name: "Reactivate" }).click()])
  expect(reactivated.status()).toBe(200)
  expect(await reactivated.json()).toMatchObject({ id: body.id, status: "active" })
  await openLoaded(page, "/service-providers", "/service-providers")
  await (await rowNamed(page, legalName)).click()
  await expect(page.getByRole("button", { name: "Deactivate" })).toBeVisible()

  // A registration number somebody else takes after this page loaded: the form cannot know, the API's 409 is told in its sentence, and the row is gone.
  await openLoaded(page, "/service-providers", "/service-providers")
  const taken = registrationNumber()
  const elsewhere = await serviceProviderThroughApi(api, taken)
  const otherName = uniqueName("E2E Duplicate")
  const refused = await addServiceProvider(page, { legalName: otherName, registrationNumber: taken, contactName: "Somebody", contactEmail: "somebody@waste-e2e.example" })
  expect(refused.status()).toBe(409)
  await expect(page.getByText(`${otherName} was not saved`)).toBeVisible()
  await expect(page.getByText(`This company already has a service provider with the registration number ${taken} in DK`).first()).toBeVisible()
  // The dialog waited for the answer and stays open with what was typed, its submit free again, to correct the number (#239).
  const kept = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add service provider" }) })
  await expect(kept.getByLabel("Legal company name")).toHaveValue(otherName)
  await expect(kept.getByLabel("Registration number")).toHaveValue(taken)
  await expect(kept.getByRole("button", { name: "Add service provider" })).toBeEnabled()
  await openLoaded(page, "/service-providers", "/service-providers")
  await expect(await rowNamed(page, legalName)).toBeVisible()
  await expect(await rowNamed(page, elsewhere.legalName)).toBeVisible()
  await expect(await rowNamed(page, otherName)).toHaveCount(0)
})

test("Service Providers: the dialog holds its submit while the create is out, and a late answer closes no dialog opened since (#239)", async ({ page }) => {
  await openLoaded(page, "/service-providers", "/service-providers")
  // The create is held at the network until the test lets it answer.
  let release = () => undefined as void
  const answerable = new Promise<void>((resolve) => (release = resolve))
  await page.route("**/waste-api/service-providers", async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    await answerable
    await route.continue()
  })
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add service provider" }) })
  const submit = dialog.getByRole("button", { name: "Add service provider" })
  await page.getByRole("button", { name: "Add service provider" }).click()
  await dialog.getByLabel("Legal company name").fill(uniqueName("E2E Held Provider"))
  await dialog.getByLabel("Registration number").fill(registrationNumber())
  await dialog.getByLabel("Primary contact").fill("Held")
  await dialog.getByLabel("Contact email").fill("held@waste-e2e.example")
  const answered = answerOf(page, "POST", "/service-providers")
  await submit.click()
  await expect(submit).toBeDisabled()

  // The person leaves while it is out and opens the form again: the new form is theirs, not held by the earlier write.
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole("button", { name: "Add service provider" }).click()
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("Legal company name").fill("Another provider, still typing")
  await expect(submit).toBeEnabled()

  release()
  expect((await answered).status()).toBe(201)
  await expect(page.getByRole("region", { name: "Notifications alt+T" })).toContainText("created")
  // The answer closed no dialog opened since, and took the person to no row.
  await expect(dialog.getByLabel("Legal company name")).toHaveValue("Another provider, still typing")
  await expect(page).not.toHaveURL(/record=/)
})

async function createOrganisation(page: Page, values: { name: string; registrationNumber: string; email: string }) {
  await page.getByRole("button", { name: "Create customer" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Create customer" })).toBeVisible()
  // A Customer belongs to the company, not to a project, and its form asks no project, role or relationship date (#705).
  await dialog.getByRole("combobox", { name: /^Party type/ }).click()
  await page.getByRole("option", { name: "Company or organization" }).click()
  await dialog.getByLabel("Display or legal name").fill(values.name)
  await dialog.getByLabel("Organization identifier").fill(values.registrationNumber)
  await dialog.getByLabel("Email", { exact: true }).fill(values.email)
  const [response] = await Promise.all([answerOf(page, "POST", "/customers"), dialog.getByRole("button", { name: "Create customer" }).click()])
  return response
}

async function organisationThroughApi(api: APIRequestContext, registration: string) {
  const response = await api.post("/customers", { data: { kind: "organisation", name: uniqueName("E2E Elsewhere Organisation"), registrationNumber: registration } })
  expect(response.status()).toBe(201)
  return (await response.json()) as Customer
}

test("Customers: created in the browser with Location, read back, moved to Inactive, and a registration taken meanwhile refused by sentence", async ({ page, api }) => {
  const name = uniqueName("E2E Organisation")
  const registration = registrationNumber()
  await openLoaded(page, "/customers?module=contacts", "/customers")

  const created = await createOrganisation(page, { name, registrationNumber: registration, email: "org@waste-e2e.example" })
  expect(created.status()).toBe(201)
  const body = (await created.json()) as Customer
  const location = created.headers()["location"]
  expect(location).toBe(`/customers/${body.id}`)
  expect(body).toMatchObject({ kind: "organisation", name, registrationNumber: registration, email: "org@waste-e2e.example", status: "active" })

  const read = await api.get(location)
  expect(read.status()).toBe(200)
  expect(await read.json()).toEqual(body)

  // The record's sheet opened on the new row; its lifecycle action is the
  // module's edit, a status patch, behind the status dialog, which on the
  // API asks nothing the wire does not take (#251).
  const sheet = page.getByRole("dialog")
  await expect(sheet.getByRole("heading", { name })).toBeVisible()
  await sheet.getByRole("button", { name: /^Deactivate / }).click()
  const governed = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Inactive" }) })
  const [patched] = await Promise.all([answerOf(page, "PATCH", location), governed.getByRole("button", { name: "Confirm inactive" }).click()])
  expect(patched.status()).toBe(200)
  expect(await patched.json()).toMatchObject({ id: body.id, status: "inactive" })
  expect((await (await api.get(location)).json()) as Customer).toMatchObject({ status: "inactive" })
  // Said once the API has taken it, and only then (#210).
  await expect(page.getByText("Inactive recorded")).toBeVisible()

  await openLoaded(page, "/customers?module=contacts", "/customers")
  const taken = registrationNumber()
  const elsewhere = await organisationThroughApi(api, taken)
  const otherName = uniqueName("E2E Duplicate organisation")
  const refused = await createOrganisation(page, { name: otherName, registrationNumber: taken, email: "other@waste-e2e.example" })
  expect(refused.status()).toBe(409)
  await expect(page.getByText(`${otherName} was not saved`)).toBeVisible()
  await expect(page.getByText(`This company already has a customer with registration number ${taken}`).first()).toBeVisible()
  await openLoaded(page, "/customers?module=contacts", "/customers")
  await expect(await rowNamed(page, name)).toBeVisible()
  await expect(await rowNamed(page, elsewhere.name)).toBeVisible()
  await expect(await rowNamed(page, otherName)).toHaveCount(0)
})

/** A customer the agreement form will offer: made before the page loads, so the switched contacts module lists it; `inactive` for the one #79 refuses. */
async function customerThroughApi(api: APIRequestContext, name: string, status: "active" | "inactive" = "active") {
  const response = await api.post("/customers", { data: { kind: "organisation", name, registrationNumber: registrationNumber(), status } })
  expect(response.status(), `POST /customers ${name}`).toBe(201)
  return (await response.json()) as Customer
}

/** A product of the project a subscription can name — active, or draft for the product the API refuses. */
async function productThroughApi(api: APIRequestContext, projectId: string, status: "active" | "draft") {
  const response = await api.post("/products", { data: { projectId, name: uniqueName(`E2E ${status} product`), kind: "container-collection", unit: "pickup", status } })
  expect(response.status(), "POST /products").toBe(201)
  return (await response.json()) as Product
}

/** A named price list of the project in its currency, made before the page loads so the switched price lists are the agreement form's picker (#291). */
async function priceListThroughApi(api: APIRequestContext, projectId: string) {
  const name = uniqueName("E2E tariff")
  const code = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  const response = await api.post("/price-lists", { data: { projectId, code, name, validFrom: "2026-01-01" } })
  expect(response.status(), "POST /price-lists").toBe(201)
  return (await response.json()) as PriceList
}

/** A property of the project, made before the page loads so the switched properties module lists it for the pickers. */
async function propertyThroughApi(api: APIRequestContext, projectId: string) {
  const response = await api.post("/properties", { data: { projectId, name: uniqueName("E2E Property"), address: "Parkvej 18, 2100 København Ø", kind: "residential" } })
  expect(response.status(), "POST /properties").toBe(201)
  return (await response.json()) as Property
}

/**
 * Opens the Agreements module and waits until the switched module is the
 * server's: a seeded agreement no fixture carries (AGR-2188 is the seed's
 * alone) is listed only once every agreement and its subscriptions are here,
 * and a write made before that would go to the browser's bucket instead of
 * the API.
 */
async function openAgreementsLoaded(page: Page) {
  await openLoaded(page, "/customers?module=agreements", "/agreements")
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill("AGR-2188")
  // The agreement's row and its subscription's are both named after the number; either says the module is here.
  await expect(page.getByRole("button", { name: /^Open AGR-2188 · / }).first()).toBeVisible({ timeout: 15_000 })
}

async function createAgreement(page: Page, values: { number: string; customer: string; payer: string }) {
  // The header's create button carries the form's submit label, as every module's does.
  await page.getByRole("main").getByRole("button", { name: "Create draft agreement" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Create agreement" })).toBeVisible()
  await pick(dialog, page, "Operating project", TESTER_PROJECT)
  // The form presumes no currency: the project picked brings its own, the tester's project pricing in DKK (#747).
  await expect(dialog.getByLabel(/^Currency/)).toHaveValue("DKK")
  await dialog.getByLabel("Agreement number").fill(values.number)
  await dialog.getByRole("combobox", { name: /^Customer/ }).click()
  await page.getByRole("option", { name: values.customer, exact: true }).click()
  await dialog.getByRole("combobox", { name: /^Payer/ }).click()
  await page.getByRole("option", { name: values.payer, exact: true }).click()
  await dialog.getByLabel("Effective from").fill("2026-10-01")
  await dialog.getByLabel("Effective to").fill("2026-12-31")
  await dialog.getByRole("combobox", { name: /^Billing cadence/ }).click()
  await page.getByRole("option", { name: "Monthly" }).click()
  const [response] = await Promise.all([answerOf(page, "POST", "/agreements"), dialog.getByRole("button", { name: "Create draft agreement" }).click()])
  return response
}

/** Add subscription from the open agreement's sheet: the product and the property picked by name from the agreement's project (#291), the period prefilled from the agreement's own. */
async function addSubscription(page: Page, agreementId: string, values: { product: string; property: string; quantity: string }, period = { validFrom: "2026-10-01", validTo: "2026-12-31" }) {
  await page.getByRole("dialog").getByRole("button", { name: "Add subscription" }).click()
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add subscription" }) })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("combobox", { name: /^Product/ }).click()
  await page.getByRole("option", { name: values.product, exact: true }).click()
  await dialog.getByRole("combobox", { name: /^Property/ }).click()
  await page.getByRole("option", { name: values.property, exact: true }).click()
  await dialog.getByLabel("Quantity").fill(values.quantity)
  await expect(dialog.getByLabel("Valid from")).toHaveValue(period.validFrom)
  await expect(dialog.getByLabel("Valid to")).toHaveValue(period.validTo)
  const [response] = await Promise.all([answerOf(page, "POST", `/agreements/${agreementId}/subscriptions`), dialog.getByRole("button", { name: "Add subscription" }).click()])
  return response
}

test("Agreements: created in the browser with Location, signed, its subscription added and changed, and the customer and the product the API refuses told in its sentence", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const customer = await customerThroughApi(api, uniqueName("E2E Housing"))
  const inactive = await customerThroughApi(api, uniqueName("E2E Former customer"), "inactive")
  const product = await productThroughApi(api, project.id, "active")
  const draftProduct = await productThroughApi(api, project.id, "draft")
  const property = await propertyThroughApi(api, project.id)
  const priceList = await priceListThroughApi(api, project.id)
  const number = uniqueName("E2E-AGR").replace(/\s+/g, "-").toUpperCase()
  await openAgreementsLoaded(page)

  // The agreement, a draft in the tester's project, its customer and payer picked by name from the switched contacts module, priced under the project's default list, which the form opens on (#291).
  const created = await createAgreement(page, { number, customer: customer.name, payer: customer.name })
  expect(created.status()).toBe(201)
  expect(created.request().postDataJSON()).not.toHaveProperty("priceListId")
  const agreement = (await created.json()) as Agreement
  const location = created.headers()["location"]
  expect(location).toBe(`/agreements/${agreement.id}`)
  expect(agreement).toMatchObject({ projectId: project.id, number, customerId: customer.id, payerCustomerId: customer.id, status: "draft", billingCadence: "monthly", currency: "DKK", priceListId: null, validFrom: "2026-10-01", validTo: "2027-01-01" })
  const read = await api.get(location)
  expect(read.status()).toBe(200)
  expect(await read.json()).toEqual(agreement)

  // Its sheet opened on the new row; Active is the lifecycle move the wire spells from a draft, behind the governed dialog.
  const sheet = page.getByRole("dialog")
  await expect(sheet.getByRole("heading", { name: new RegExp(`^${number}`) })).toBeVisible()
  await sheet.getByRole("button", { name: "Activate agreement" }).click()
  const governed = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Active" }) })
  // The status is all the body takes (#251), and no effective date is offered; a reason, not required, rides in the change-reason header for the API's audit log (#291), and the browser promises no audit row of its own.
  await expect(governed.getByLabel("Decision or action reason")).toHaveCount(0)
  await expect(governed.getByLabel("Effective date")).toHaveCount(0)
  await expect(governed).toContainText("The status changes now, and its history keeps who changed it and the reason given.")
  await expect(governed).not.toContainText("audit history")
  const reason = "E2E: signed by the board – Østerbro"
  await governed.getByLabel("Reason (optional)").fill(reason)
  const [signed] = await Promise.all([answerOf(page, "PATCH", location), governed.getByRole("button", { name: "Confirm active" }).click()])
  expect(signed.status()).toBe(200)
  expect(signed.request().postDataJSON()).toEqual({ status: "active" })
  expect(signed.request().headers()["waste-change-reason"]).toBe(encodeURIComponent(reason))
  expect(await signed.json()).toMatchObject({ id: agreement.id, status: "active" })
  await expect(page.getByRole("region", { name: /^Notifications/ }).getByText("Draft → Active", { exact: true })).toBeVisible()

  // The sheet's History reads the audit log once the move has landed (#291): the move by the tester, with the reason, above the agreement's create.
  const history = page.getByRole("dialog").getByRole("region", { name: "History" })
  // Closed until asked for, its summary telling how much there is.
  await history.getByText(/changes · latest /).click()
  const moved = history.getByRole("listitem").filter({ hasText: `Reason: ${reason}` })
  await expect(moved).toBeVisible()
  await expect(moved.getByRole("definition")).toHaveText(["Draft → Active"])
  await expect(history.getByRole("listitem").last()).toContainText("Created")
  const trail = await api.get("/audit-events", { params: { table: "agreement", rowId: agreement.id } })
  expect(trail.status()).toBe(200)
  expect(((await trail.json()) as { items: { action: string; reason: string | null; changed: Record<string, unknown> }[] }).items[0]).toMatchObject({ action: "update", reason, changed: { status: ["draft", "active"] } })

  // Its edit moves it onto a named list of the project in its currency, picked by name (#291), and the sheet names the list.
  await page.getByRole("dialog").getByRole("button", { name: "Edit agreement" }).click()
  const editing = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: /^Edit/ }) })
  await expect(editing.getByRole("combobox", { name: /^Price list/ })).toContainText("The project's default list")
  await editing.getByRole("combobox", { name: /^Price list/ }).click()
  await page.getByRole("option", { name: priceList.name, exact: true }).click()
  const [repriced] = await Promise.all([answerOf(page, "PATCH", location), editing.getByRole("button", { name: /^Save/ }).click()])
  expect(repriced.status()).toBe(200)
  expect(repriced.request().postDataJSON()).toEqual({ priceListId: priceList.id })
  expect(await repriced.json()).toMatchObject({ id: agreement.id, priceListId: priceList.id })
  await expect(page.getByRole("dialog").getByText(priceList.name, { exact: true })).toBeVisible()

  // A subscription under it: the product and the property picked by name (#184, #291); two of the product for the agreement's period.
  const subscribed = await addSubscription(page, agreement.id, { product: product.name, property: property.name, quantity: "2" })
  expect(subscribed.status()).toBe(201)
  const subscription = (await subscribed.json()) as Subscription
  expect(subscribed.headers()["location"]).toBe(`/subscriptions/${subscription.id}`)
  expect(subscription).toMatchObject({ agreementId: agreement.id, productId: product.id, propertyId: property.id, sharedCollectionPointId: null, quantity: 2, validFrom: "2026-10-01", validTo: "2027-01-01" })

  // The sheet moved to the subscription, named by its product; its edit changes the quantity alone, the product and the place held read-only and shown by name.
  await expect(page.getByRole("dialog").getByRole("heading", { name: `${number} · ${product.name}` })).toBeVisible()
  await page.getByRole("dialog").getByRole("button", { name: "Edit subscription" }).click()
  const edit = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit subscription" }) })
  await expect(edit.getByLabel("Product")).toHaveJSProperty("readOnly", true)
  await expect(edit.getByLabel("Product")).toHaveValue(product.name)
  await expect(edit.getByLabel("Property")).toHaveValue(property.name)
  await edit.getByLabel("Quantity").fill("3")
  const [changed] = await Promise.all([answerOf(page, "PATCH", `/subscriptions/${subscription.id}`), edit.getByRole("button", { name: "Save subscription" }).click()])
  expect(changed.status()).toBe(200)
  expect(await changed.json()).toMatchObject({ id: subscription.id, quantity: 3, productId: product.id })
  expect((await (await api.get(`/subscriptions/${subscription.id}`)).json()) as Subscription).toMatchObject({ quantity: 3 })

  // #79 on a subscription: the picker offers the draft product, its status beside its name, which cannot be subscribed to, and the API's sentence is shown.
  await openAgreementsLoaded(page)
  await (await rowNamed(page, `${number} · ${customer.name}`)).click()
  const refusedProduct = await addSubscription(page, agreement.id, { product: `${draftProduct.name} · Draft`, property: property.name, quantity: "1" })
  expect(refusedProduct.status()).toBe(409)
  await expect(page.getByText("The product is draft; only an active product can be subscribed to").first()).toBeVisible()

  // Cancelled is the wire's third status, offered from a running agreement and patched like the first move; the subscription under it stands (#79: a status gates a new reference, never an existing one).
  await openAgreementsLoaded(page)
  await (await rowNamed(page, `${number} · ${customer.name}`)).click()
  await page.getByRole("dialog").getByRole("button", { name: /^Cancel (agreement|subscription)$/ }).click()
  const cancelling = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Cancelled" }) })
  const [cancelled] = await Promise.all([answerOf(page, "PATCH", location), cancelling.getByRole("button", { name: "Confirm cancelled" }).click()])
  expect(cancelled.status()).toBe(200)
  expect(await cancelled.json()).toMatchObject({ id: agreement.id, status: "cancelled" })
  expect((await (await api.get(`/subscriptions/${subscription.id}`)).json()) as Subscription).toMatchObject({ id: subscription.id, quantity: 3 })

  // #79 on an agreement: the picker offers the inactive customer, its status beside its name, and the API refuses the new reference in its own sentence; the row is gone.
  await openAgreementsLoaded(page)
  const otherNumber = uniqueName("E2E-AGR").replace(/\s+/g, "-").toUpperCase()
  const refused = await createAgreement(page, { number: otherNumber, customer: `${inactive.name} · Inactive`, payer: customer.name })
  expect(refused.status()).toBe(409)
  await expect(page.getByText(`${otherNumber} was not saved`)).toBeVisible()
  await expect(page.getByText("The customer is inactive; an agreement needs an active customer").first()).toBeVisible()
  await openAgreementsLoaded(page)
  await expect(await rowNamed(page, `${number} · ${customer.name}`)).toBeVisible()
  await expect(await rowNamed(page, otherNumber)).toHaveCount(0)
})

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const byProperty = (a: Member, b: Member) => a.propertyId.localeCompare(b.propertyId)
const byParty = (a: Party, b: Party) => `${a.customerId} ${a.role}`.localeCompare(`${b.customerId} ${b.role}`)

async function pickOne(page: Page, dialog: Locator, field: string, option: RegExp) {
  await dialog.getByRole("combobox", { name: new RegExp(`^${field}`) }).click()
  await page.getByRole("option", { name: option }).first().click()
}

/** Ticks (or unticks) rows of a multiselect in `dialog`, each found through the picker's own search, then closes the picker. */
async function pickMany(page: Page, dialog: Locator, field: string, names: readonly string[]) {
  await dialog.getByRole("combobox", { name: new RegExp(`^${field}`) }).click()
  for (const name of names) {
    await page.getByPlaceholder(`Search ${field.toLowerCase()}`).fill(name)
    await page.getByRole("option", { name, exact: true }).click()
  }
  await page.keyboard.press("Escape")
}

const setReplaced = (page: Page, path: string) => page.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname === `/waste-api${path}`)

async function agreementThroughApi(api: APIRequestContext, projectId: string, customerId: string) {
  const number = uniqueName("E2E-AGR").replace(/\s+/g, "-").toUpperCase()
  const response = await api.post("/agreements", { data: { projectId, number, customerId, payerCustomerId: customerId, status: "active", billingCadence: "monthly", currency: "DKK", validFrom: "2026-10-01", validTo: "2027-01-01" } })
  expect(response.status(), "POST /agreements").toBe(201)
  return (await response.json()) as Agreement
}

/** A container of the project received into one of its warehouses: in stock, so the door into service is open to it. */
async function receivedContainerThroughApi(api: APIRequestContext, projectId: string) {
  const [types, warehouses] = await Promise.all([listAll<{ id: string }>(api, "/container-types"), listAll<{ id: string; projectId: string; status: string }>(api, "/warehouses")])
  const warehouse = warehouses.find((candidate) => candidate.projectId === projectId && candidate.status === "active")
  if (warehouse === undefined || types.length === 0) throw new Error("the seeded tenant has no container type or no active warehouse in the project")
  const created = await api.post("/containers", { data: { projectId, label: uniqueName("E2E-BIN").replace(/\s+/g, "-"), containerTypeId: types[0].id } })
  expect(created.status(), "POST /containers").toBe(201)
  const container = (await created.json()) as Container
  const received = await api.post(`/containers/${container.id}/receive`, { data: { warehouseId: warehouse.id } })
  expect(received.status(), "POST /containers/:id/receive").toBe(201)
  return container
}

test("a write to a row the containers read has them read again, once, after it; a row none of them reads, never (#232)", async ({ page, api }) => {
  // A container served at a property under a subscription of an agreement, all made for the run: its record reads the agreement's period.
  const project = await projectNamed(api, TESTER_PROJECT)
  const customer = await customerThroughApi(api, uniqueName("E2E Readings"))
  const [product, agreement] = await Promise.all([productThroughApi(api, project.id, "active"), agreementThroughApi(api, project.id, customer.id)])
  const placed = await api.post("/properties", { data: { projectId: project.id, name: uniqueName("E2E Read-through property"), address: "Parkvej 18, 2100 København Ø", kind: "residential" } })
  expect(placed.status(), "POST /properties").toBe(201)
  const property = (await placed.json()) as Property
  const subscribed = await api.post(`/agreements/${agreement.id}/subscriptions`, { data: { productId: product.id, propertyId: property.id, validFrom: "2026-10-01", validTo: "2027-01-01" } })
  expect(subscribed.status(), "POST /agreements/:id/subscriptions").toBe(201)
  const subscription = (await subscribed.json()) as Subscription
  const [container, fractions] = await Promise.all([receivedContainerThroughApi(api, project.id), listAll<{ id: string }>(api, "/waste-fractions")])
  const issued = await api.post(`/containers/${container.id}/placements`, { data: { subscriptionId: subscription.id, wasteFractionId: fractions[0].id, validFrom: "2026-10-01" } })
  expect(issued.status(), "POST /containers/:id/placements").toBe(201)

  const containersRead = (request: { method: () => string; url: () => string }) => {
    const url = new URL(request.url())
    return request.method() === "GET" && url.pathname === "/waste-api/containers" && !url.searchParams.has("cursor")
  }
  const reads: number[] = []
  page.on("request", (request) => {
    if (containersRead(request)) reads.push(Date.now())
  })
  // The store's own first read of them, and the load settled after it: only what follows a write is counted.
  const loaded = page.waitForResponse((response) => containersRead(response.request()), { timeout: 30_000 })
  await openAgreementsLoaded(page)
  await loaded
  await page.waitForTimeout(3_000)
  const first = reads.length

  // A new agreement no container is served under: no container read it, so none is read again.
  const unrelated = await createAgreement(page, { number: uniqueName("E2E-RDG").replace(/\s+/g, "-").toUpperCase(), customer: customer.name, payer: customer.name })
  expect(unrelated.status()).toBe(201)
  await page.waitForTimeout(3_000)
  expect(reads.length - first, "a row no container read").toBe(0)
  await page.keyboard.press("Escape")

  // The agreement the container is served under, its end moved: the containers read its period, so they are read again, once.
  await (await rowNamed(page, `${agreement.number} · ${customer.name}`)).click()
  await page.getByRole("dialog").getByRole("button", { name: "Edit agreement" }).click()
  const editing = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: /^Edit/ }) })
  await editing.getByLabel(/^Effective to/).fill("2027-12-31")
  const [moved] = await Promise.all([answerOf(page, "PATCH", `/agreements/${agreement.id}`), editing.getByRole("button", { name: /^Save/ }).click()])
  expect(moved.status()).toBe(200)
  await expect.poll(() => reads.length - first, { timeout: 15_000, message: "the containers are read again" }).toBe(1)
  // A burst collapses into one read: nothing more follows it.
  await page.waitForTimeout(3_000)
  expect(reads.length - first).toBe(1)
})

test("Properties: created in the browser with its owner and its point, read back, its parties replaced whole beside a rename, set Inactive, and a subscription there refused in #79's sentence", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const owner = await customerThroughApi(api, uniqueName("E2E Owner"))
  const tenant = await customerThroughApi(api, uniqueName("E2E Tenant"))
  const product = await productThroughApi(api, project.id, "active")
  const agreement = await agreementThroughApi(api, project.id, owner.id)
  const name = uniqueName("E2E Property")
  await openLoaded(page, "/customers?module=properties", "/properties")

  // The header's action is the module's own create form: the address, its point, and the owner picked from the switched customers.
  await page.getByRole("main").getByRole("button", { name: "New property" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Create property" })).toBeVisible()
  await pickOne(page, dialog, "Operating project", /^Copenhagen Central/)
  await dialog.getByLabel("Property name").fill(name)
  await dialog.getByLabel("Service address").fill("Blegdamsvej 40, 2100 København Ø")
  await pickOne(page, dialog, "Property type", /^Residential/)
  await dialog.getByLabel("Latitude").fill("55.6975")
  await dialog.getByLabel("Longitude").fill("12.5731")
  await pickMany(page, dialog, "Owners", [owner.name])
  const [created] = await Promise.all([answerOf(page, "POST", "/properties"), dialog.getByRole("button", { name: "Create property" }).click()])
  expect(created.status()).toBe(201)
  const property = (await created.json()) as Property
  expect(created.headers()["location"]).toBe(`/properties/${property.id}`)
  expect(property).toMatchObject({ projectId: project.id, name, address: "Blegdamsvej 40, 2100 København Ø", kind: "residential", status: "active", location: { type: "Point", coordinates: [12.5731, 55.6975] }, parties: [{ customerId: owner.id, role: "owner" }] })
  expect(await (await api.get(`/properties/${property.id}`)).json()).toEqual(property)

  // Its details opened on the new row; the edit renames it and replaces the parties whole, a tenant beside the owner: the patch, then the set's own PUT.
  const sheet = page.getByRole("dialog").filter({ has: page.getByTestId("place-commands") })
  await expect(sheet.getByRole("heading", { name })).toBeVisible()
  await sheet.getByRole("button", { name: "Edit property" }).click()
  const edit = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit property" }) })
  await expect(edit).toBeVisible()
  await edit.getByLabel("Property name").fill(`${name} B`)
  await pickMany(page, edit, "Tenants", [tenant.name])
  const renamed = answerOf(page, "PATCH", `/properties/${property.id}`)
  const replaced = setReplaced(page, `/properties/${property.id}/parties`)
  await edit.getByRole("button", { name: "Save property" }).click()
  expect((await renamed).status()).toBe(200)
  const put = await replaced
  expect(put.status()).toBe(200)
  expect(JSON.parse(put.request().postData() ?? "{}")).toEqual({ parties: [{ customerId: owner.id, role: "owner" }, { customerId: tenant.id, role: "tenant" }] })
  const read = (await (await api.get(`/properties/${property.id}`)).json()) as Property
  expect(read.name).toBe(`${name} B`)
  // Each party holds its role from a day (#374); who, and as what, is what the form wrote.
  expect(read.parties.map(({ customerId, role }) => ({ customerId, role })).sort(byParty)).toEqual([{ customerId: owner.id, role: "owner" }, { customerId: tenant.id, role: "tenant" }].sort(byParty))

  await sheet.getByRole("button", { name: "Deactivate property" }).click()
  const governed = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Inactive" }) })
  const [deactivated] = await Promise.all([answerOf(page, "PATCH", `/properties/${property.id}`), governed.getByRole("button", { name: "Confirm inactive" }).click()])
  expect(deactivated.status()).toBe(200)
  expect(await deactivated.json()).toMatchObject({ id: property.id, status: "inactive" })

  // #79 on a subscription: Add subscription's picker offers an active property alone (#748), and the API refuses the new reference in its own sentence.
  await openAgreementsLoaded(page)
  await (await rowNamed(page, `${agreement.number} · ${owner.name}`)).click()
  await page.getByRole("dialog").getByRole("button", { name: "Add subscription" }).click()
  const adding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add subscription" }) })
  await expect(adding).toBeVisible()
  await adding.getByRole("combobox", { name: /^Property/ }).click()
  // The project's seeded properties are offered, so the list is open before the inactive one is looked for.
  await expect(page.getByRole("option").first()).toBeVisible()
  await expect(page.getByRole("option", { name: new RegExp(`^${escapeRegExp(`${name} B`)}`) })).toHaveCount(0)
  await page.keyboard.press("Escape")
  const refused = await api.post(`/agreements/${agreement.id}/subscriptions`, { data: { productId: product.id, propertyId: property.id, validFrom: "2026-10-01", validTo: "2026-12-31" } })
  expect(refused.status()).toBe(409)
  expect(((await refused.json()) as { detail: string }).detail).toBe("The property is inactive; a subscription needs an active property")
})

test("Properties: found in the address register through the picker, geocoded as it is created, and typed over in the edit, which lets the register's address go (#291 C13)", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const name = uniqueName("E2E Found property")
  // The tenant persists across runs, and a BFE number is one property's: the office's own number is typed first, which a pick keeps.
  const registryId = uniqueName("E2E-BFE")
  await openLoaded(page, "/customers?module=properties", "/properties")

  await page.getByRole("main").getByRole("button", { name: "New property" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Create property" })).toBeVisible()
  await pickOne(page, dialog, "Operating project", /^Copenhagen Central/)
  await dialog.getByLabel("Property name").fill(name)
  await dialog.getByLabel("Property registry identifier").fill(registryId)
  await pickOne(page, dialog, "Property type", /^Residential/)

  // The fake register (ADDRESS_PROVIDER=fake) holds Strandvejen 100 in Hellerup, placed at its access point.
  await dialog.getByLabel("Find in the address register").fill("strandvejen 100")
  await dialog.getByRole("option", { name: "Strandvejen 100, 2900 Hellerup" }).click()
  await expect(dialog.getByText("Found in the address register")).toBeVisible()
  await expect(dialog.getByLabel("Service address")).toHaveValue("Strandvejen 100, 2900 Hellerup")
  await expect(dialog.getByLabel("Latitude")).toHaveValue("55.7316")
  await expect(dialog.getByLabel("Property registry identifier")).toHaveValue(registryId)
  await expect(dialog.getByText(/Klimadatastyrelsen/)).toBeVisible()

  const [created] = await Promise.all([answerOf(page, "POST", "/properties"), dialog.getByRole("button", { name: "Create property" }).click()])
  expect(created.status()).toBe(201)
  const sent = JSON.parse(created.request().postData() ?? "{}") as Record<string, unknown>
  expect(sent.address).toBeUndefined()
  const property = (await created.json()) as Property
  expect(property).toMatchObject({
    projectId: project.id,
    name,
    address: "Strandvejen 100, 2900 Hellerup",
    addressId: sent.addressId,
    addressParts: { streetName: "Strandvejen", houseNumber: "100", postcode: "2900", postTown: "Hellerup", municipalityCode: "0157" },
    registryId,
    location: { type: "Point", coordinates: [12.5781, 55.7316] },
  })

  // The edit types over the address: it is the office's own again, and the register's id goes as a null beside the text.
  const sheet = page.getByRole("dialog").filter({ has: page.getByTestId("place-commands") })
  await expect(sheet.getByRole("heading", { name })).toBeVisible()
  await sheet.getByRole("button", { name: "Edit property" }).click()
  const edit = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit property" }) })
  await expect(edit.getByText("Found in the address register")).toBeVisible()
  await edit.getByLabel("Service address").fill("Strandvejen 100 (gate in the back), 2900 Hellerup")
  await expect(edit.getByLabel("Find in the address register")).toBeVisible()
  const [patched] = await Promise.all([answerOf(page, "PATCH", `/properties/${property.id}`), edit.getByRole("button", { name: "Save property" }).click()])
  expect(patched.status()).toBe(200)
  expect(JSON.parse(patched.request().postData() ?? "{}")).toEqual({ address: "Strandvejen 100 (gate in the back), 2900 Hellerup", addressId: null })
  expect(await patched.json()).toMatchObject({ addressId: null, addressParts: null, location: property.location })
})

test("Property groups: gathered in the browser with a member, read back, and a member added in another role while the first keeps its own", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const first = await propertyThroughApi(api, project.id)
  const second = await propertyThroughApi(api, project.id)
  const name = uniqueName("E2E Group")
  await openLoaded(page, "/customers?module=groups", "/property-groups")

  await page.getByRole("main").getByRole("button", { name: "New group" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Create property group" })).toBeVisible()
  await pickOne(page, dialog, "Operating project", /^Copenhagen Central/)
  await dialog.getByLabel("Group name").fill(name)
  await pickOne(page, dialog, "Group purpose", /^Reporting only/)
  await pickMany(page, dialog, "Member properties", [first.name])
  const [created] = await Promise.all([answerOf(page, "POST", "/property-groups"), dialog.getByRole("button", { name: "Create property group" }).click()])
  expect(created.status()).toBe(201)
  const group = (await created.json()) as PropertyGroup
  expect(created.headers()["location"]).toBe(`/property-groups/${group.id}`)
  expect(group).toMatchObject({ projectId: project.id, name, purpose: "reporting", status: "draft", members: [{ propertyId: first.id, role: "member" }] })
  expect(await (await api.get(`/property-groups/${group.id}`)).json()).toEqual(group)

  // The edit adds a property in the role new members join as; the member already there keeps its own, and the set goes out whole.
  const sheet = page.getByRole("dialog").filter({ has: page.getByTestId("place-commands") })
  await expect(sheet.getByRole("heading", { name })).toBeVisible()
  await sheet.getByRole("button", { name: "Edit property group" }).click()
  const edit = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit property group" }) })
  await expect(edit).toBeVisible()
  await pickMany(page, edit, "Member properties", [second.name])
  await pickOne(page, edit, "Role for new members", /^Payer$/)
  const [replaced] = await Promise.all([setReplaced(page, `/property-groups/${group.id}/members`), edit.getByRole("button", { name: "Save property group" }).click()])
  expect(replaced.status()).toBe(200)
  expect(JSON.parse(replaced.request().postData() ?? "{}")).toEqual({ members: [{ propertyId: first.id, role: "member" }, { propertyId: second.id, role: "payer" }] })
  const read = (await (await api.get(`/property-groups/${group.id}`)).json()) as PropertyGroup
  expect([...read.members].sort(byProperty)).toEqual([{ propertyId: first.id, role: "member" }, { propertyId: second.id, role: "payer" }].sort(byProperty))
})

test("Shared points: planned in the browser open with its members, read back, its members replaced whole, closed, and a placement there refused in #79's sentence", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const first = await propertyThroughApi(api, project.id)
  const second = await propertyThroughApi(api, project.id)
  const customer = await customerThroughApi(api, uniqueName("E2E Point customer"))
  const product = await productThroughApi(api, project.id, "active")
  const agreement = await agreementThroughApi(api, project.id, customer.id)
  const container = await receivedContainerThroughApi(api, project.id)
  const name = uniqueName("E2E Point")
  await openLoaded(page, "/customers?module=shared", "/shared-collection-points")

  await page.getByRole("main").getByRole("button", { name: "New shared point" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Create shared collection point" })).toBeVisible()
  await pickOne(page, dialog, "Operating project", /^Copenhagen Central/)
  await dialog.getByLabel("Shared-point name").fill(name)
  await pickOne(page, dialog, "Collection-point type", /^Underground system/)
  await pickOne(page, dialog, "Initial state", /^Open$/)
  await dialog.getByLabel("Location address").fill("Kongens Nytorv, 1050 København K")
  await dialog.getByLabel("Latitude").fill("55.6806")
  await dialog.getByLabel("Longitude").fill("12.5857")
  await pickOne(page, dialog, "Operating model", /^Municipal shared service/)
  await pickOne(page, dialog, "Access mode", /^Open access/)
  await pickOne(page, dialog, "Billing responsibility", /^Project or municipality/)
  await pickMany(page, dialog, "Participating properties", [first.name, second.name])
  const [created] = await Promise.all([answerOf(page, "POST", "/shared-collection-points"), dialog.getByRole("button", { name: "Create shared point" }).click()])
  expect(created.status()).toBe(201)
  const point = (await created.json()) as SharedCollectionPoint
  expect(created.headers()["location"]).toBe(`/shared-collection-points/${point.id}`)
  expect(point).toMatchObject({ projectId: project.id, name, kind: "underground", status: "open", location: { type: "Point", coordinates: [12.5857, 55.6806] } })
  expect([...point.members].sort(byProperty)).toEqual([{ propertyId: first.id, role: "service-member" }, { propertyId: second.id, role: "service-member" }].sort(byProperty))
  expect(await (await api.get(`/shared-collection-points/${point.id}`)).json()).toEqual(point)

  // The edit replaces the members whole: the second property unticked, one member left.
  const sheet = page.getByRole("dialog").filter({ has: page.getByTestId("place-commands") })
  await expect(sheet.getByRole("heading", { name })).toBeVisible()
  await sheet.getByRole("button", { name: "Edit shared point" }).click()
  const edit = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit shared collection point" }) })
  await expect(edit).toBeVisible()
  await pickMany(page, edit, "Participating properties", [second.name])
  const [replaced] = await Promise.all([setReplaced(page, `/shared-collection-points/${point.id}/members`), edit.getByRole("button", { name: "Save shared collection point" }).click()])
  expect(replaced.status()).toBe(200)
  expect(JSON.parse(replaced.request().postData() ?? "{}")).toEqual({ members: [{ propertyId: first.id, role: "service-member" }] })

  // A subscription at the point, made through the API while it is open, which #79 lets it take; then Closed, the lifecycle's move.
  const subscribed = await api.post(`/agreements/${agreement.id}/subscriptions`, { data: { productId: product.id, sharedCollectionPointId: point.id, validFrom: "2026-10-01", validTo: "2027-01-01" } })
  expect(subscribed.status(), "POST /agreements/:id/subscriptions").toBe(201)
  await sheet.getByRole("button", { name: /^Close shared / }).click()
  const governed = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Closed" }) })
  const [closed] = await Promise.all([answerOf(page, "PATCH", `/shared-collection-points/${point.id}`), governed.getByRole("button", { name: "Confirm closed" }).click()])
  expect(closed.status()).toBe(200)
  expect(await closed.json()).toMatchObject({ id: point.id, status: "closed" })

  // #79 on a placement: the container is issued under the subscription, picked by the place it is delivered at, and the API refuses a placement at a closed point in its own sentence.
  await openLoaded(page, "/resources?module=containers", "/containers")
  await (await rowNamed(page, container.label)).click()
  await page.getByTestId("container-commands").getByRole("button", { name: "Issue into service", exact: true }).click()
  const issue = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Issue into service" }) })
  await expect(issue).toBeVisible()
  await pickOne(page, issue, "Waste fraction", /^Residual/)
  await pickOne(page, issue, "Subscription", new RegExp(escapeRegExp(name)))
  await issue.getByLabel("First day in service").fill("2026-10-01")
  const [refused] = await Promise.all([answerOf(page, "POST", `/containers/${container.id}/placements`), issue.getByRole("button", { name: "Issue into service", exact: true }).click()])
  expect(refused.status()).toBe(409)
  await expect(page.getByText(`${container.label} was not issued into service`)).toBeVisible()
  await expect(page.getByText("The subscription's shared collection point is closed; a placement needs an open or restricted point")).toBeVisible()
})

test("a litter bin issued publicly at one of the project's shared points (M12 of #293): no subscription named, read back in service at its point, its record naming the point", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const name = uniqueName("E2E Torvet")
  const madePoint = await api.post("/shared-collection-points", {
    data: { projectId: project.id, name, kind: "surface", address: "Torvet 1, 2100 København Ø", location: { type: "Point", coordinates: [12.5717, 55.7012] }, operatingModel: "municipal", accessMode: "open", billingMode: "municipal", status: "open" },
  })
  expect(madePoint.status(), "POST /shared-collection-points").toBe(201)
  const point = (await madePoint.json()) as SharedCollectionPoint
  const container = await receivedContainerThroughApi(api, project.id)

  await openLoaded(page, "/resources?module=containers", "/containers")
  await (await rowNamed(page, container.label)).click()
  await page.getByTestId("container-commands").getByRole("button", { name: "Issue into service", exact: true }).click()
  const issue = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Issue into service" }) })
  await expect(issue).toBeVisible()
  await pickOne(page, issue, "Serves", /^Publicly, at a shared point/)
  await expect(issue.getByRole("combobox", { name: /^Subscription/ })).toHaveCount(0)
  await pickOne(page, issue, "Shared point", new RegExp(escapeRegExp(name)))
  await pickOne(page, issue, "Waste fraction", /^Residual/)
  await issue.getByLabel("First day in service").fill("2026-10-01")
  const [issued] = await Promise.all([answerOf(page, "POST", `/containers/${container.id}/placements`), issue.getByRole("button", { name: "Issue into service", exact: true }).click()])
  expect(issued.status(), await issued.text()).toBe(201)
  expect(JSON.parse(issued.request().postData() ?? "{}")).toMatchObject({ sharedCollectionPointId: point.id, validFrom: "2026-10-01" })
  expect(JSON.parse(issued.request().postData() ?? "{}")).not.toHaveProperty("subscriptionId")
  expect(await issued.json()).toMatchObject({ containerId: container.id, subscriptionId: null, sharedCollectionPointId: point.id })

  const placements = await listAll<{ subscriptionId: string | null; sharedCollectionPointId: string | null }>(api, "/placements", { sharedCollectionPointId: point.id, validOn: "2026-10-05" })
  expect(placements).toEqual([expect.objectContaining({ subscriptionId: null, sharedCollectionPointId: point.id })])
  await expect(page.getByRole("dialog").getByText(name).first()).toBeVisible()
  await expect(page.getByRole("dialog").getByText("Public placement")).toBeVisible()
})
