import type { APIRequestContext, Locator, Page } from "@playwright/test"

import { expect, test } from "./fixtures"
import { uniqueName } from "./env"
import { listAll, projectNamed, TESTER_PROJECT } from "./tester"

// Scenario 4, the switched Registry modules whose product surfaces write to
// the API — Service Providers and Properties — through the generic
// workspace and its form dialog: the create is made in the browser and its
// `Location` read off the API's answer, the row is read back there under the
// browser's own token, it is changed, and a create the API refuses is shown
// to the person in the API's sentence (business-record-store.tsx,
// `TOASTS.refused`) and gone from the list.
//
// The refusal is a stale list's: the form checks a registration number
// against the rows the browser holds, so the duplicate it cannot see is one
// another person made after the page loaded — here, through the API, between
// the page's load and the form's submit. The API is the one that knows.
//
// Properties have their own forms
// (components/waste/commands/place-surfaces.tsx), and #79's gate on a place
// is a container's: none is put into service at an inactive property.
type ServiceProvider = { id: string; legalName: string; registrationNumber: string; country: string; contactName: string; contactEmail: string }
type Property = { id: string; projectId: string; name: string; address: string; kind: string; status: string; location: { type: "Point"; coordinates: [number, number] } | null }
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

/** A property of the project, made before the page loads so the switched properties module lists it for the pickers. */
async function propertyThroughApi(api: APIRequestContext, projectId: string) {
  const response = await api.post("/properties", { data: { projectId, name: uniqueName("E2E Property"), address: "Parkvej 18, 2100 København Ø", kind: "residential" } })
  expect(response.status(), "POST /properties").toBe(201)
  return (await response.json()) as Property
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
async function pickOne(page: Page, dialog: Locator, field: string, option: RegExp) {
  await dialog.getByRole("combobox", { name: new RegExp(`^${field}`) }).click()
  await page.getByRole("option", { name: option }).first().click()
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

/** The Properties list, searched to the row, and the row's details opened. */
async function openProperty(page: Page, name: string) {
  await (await rowNamed(page, name)).click()
  const sheet = page.getByRole("dialog").filter({ has: page.getByTestId("place-commands") })
  await expect(sheet.getByRole("heading", { name })).toBeVisible()
  return sheet
}

/** Renames a property in its edit, opened from its details, and answers the patch. */
async function renameProperty(page: Page, sheet: Locator, property: Pick<Property, "id">, name: string) {
  await sheet.getByRole("button", { name: "Edit property" }).click()
  const edit = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit property" }) })
  await edit.getByLabel("Property name").fill(name)
  const [renamed] = await Promise.all([answerOf(page, "PATCH", `/properties/${property.id}`), edit.getByRole("button", { name: "Save property" }).click()])
  expect(renamed.status()).toBe(200)
  await expect(edit).toBeHidden()
}

test("a write to a row the containers read has them read again, once, after it; a row none of them reads, never (#232)", async ({ page, api }) => {
  // A container standing at a property, both made for the run: its record reads the property's name. The other property holds none.
  const project = await projectNamed(api, TESTER_PROJECT)
  const [property, empty] = [await propertyThroughApi(api, project.id), await propertyThroughApi(api, project.id)]
  const [container, fractions] = await Promise.all([receivedContainerThroughApi(api, project.id), listAll<{ id: string }>(api, "/waste-fractions")])
  const issued = await api.post(`/containers/${container.id}/placements`, { data: { propertyId: property.id, wasteFractionId: fractions[0].id, validFrom: "2026-10-01" } })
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
  await openLoaded(page, "/customers?module=properties", "/properties")
  await loaded
  await page.waitForTimeout(3_000)
  const first = reads.length

  // The property no container stands at: no container read it, so none is read again.
  const unread = await openProperty(page, empty.name)
  await renameProperty(page, unread, empty, `${empty.name} B`)
  await page.waitForTimeout(3_000)
  expect(reads.length - first, "a row no container read").toBe(0)
  await page.keyboard.press("Escape")
  await expect(unread).toBeHidden()

  // The property the container stands at, renamed: the containers read its name, so they are read again, once.
  await renameProperty(page, await openProperty(page, property.name), property, `${property.name} B`)
  await expect.poll(() => reads.length - first, { timeout: 15_000, message: "the containers are read again" }).toBe(1)
  // A burst collapses into one read: nothing more follows it.
  await page.waitForTimeout(3_000)
  expect(reads.length - first).toBe(1)
})

test("Properties: created in the browser with its point, read back, renamed and set Inactive, and a container's placement there refused in #79's sentence", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const name = uniqueName("E2E Property")
  await openLoaded(page, "/customers?module=properties", "/properties")

  // The header's action is the module's own create form: the address and its point.
  await page.getByRole("main").getByRole("button", { name: "New property" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Create property" })).toBeVisible()
  await pickOne(page, dialog, "Operating project", /^Copenhagen Central/)
  await dialog.getByLabel("Property name").fill(name)
  await dialog.getByLabel("Service address").fill("Blegdamsvej 40, 2100 København Ø")
  await pickOne(page, dialog, "Property type", /^Residential/)
  await dialog.getByLabel("Latitude").fill("55.6975")
  await dialog.getByLabel("Longitude").fill("12.5731")
  const [created] = await Promise.all([answerOf(page, "POST", "/properties"), dialog.getByRole("button", { name: "Create property" }).click()])
  expect(created.status()).toBe(201)
  const property = (await created.json()) as Property
  expect(created.headers()["location"]).toBe(`/properties/${property.id}`)
  expect(property).toMatchObject({ projectId: project.id, name, address: "Blegdamsvej 40, 2100 København Ø", kind: "residential", status: "active", location: { type: "Point", coordinates: [12.5731, 55.6975] } })
  expect(await (await api.get(`/properties/${property.id}`)).json()).toEqual(property)

  // Its details opened on the new row, and the edit renames it.
  const sheet = page.getByRole("dialog").filter({ has: page.getByTestId("place-commands") })
  await expect(sheet.getByRole("heading", { name })).toBeVisible()
  await renameProperty(page, sheet, property, `${name} B`)
  expect(((await (await api.get(`/properties/${property.id}`)).json()) as Property).name).toBe(`${name} B`)

  await sheet.getByRole("button", { name: "Deactivate property" }).click()
  const governed = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Inactive" }) })
  const [deactivated] = await Promise.all([answerOf(page, "PATCH", `/properties/${property.id}`), governed.getByRole("button", { name: "Confirm inactive" }).click()])
  expect(deactivated.status()).toBe(200)
  expect(await deactivated.json()).toMatchObject({ id: property.id, status: "inactive" })

  // #79 on a placement: Issue into service offers the project's active properties alone, and the API refuses the new reference in its own sentence.
  const container = await receivedContainerThroughApi(api, project.id)
  const [fraction] = await listAll<{ id: string }>(api, "/waste-fractions")
  await openLoaded(page, `/resources?module=containers&record=asset-${container.id}`, "/containers")
  const issue = page.getByTestId("container-commands").getByRole("button", { name: "Issue into service", exact: true })
  await expect(issue).toBeEnabled({ timeout: 30_000 })
  await issue.click()
  const issuing = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Issue into service" }) })
  await issuing.getByRole("combobox", { name: /^Property/ }).click()
  // The project's seeded properties are offered, so the list is open before the inactive one is looked for.
  await expect(page.getByRole("option").first()).toBeVisible()
  await expect(page.getByRole("option", { name: new RegExp(`^${escapeRegExp(`${name} B`)}`) })).toHaveCount(0)
  await page.keyboard.press("Escape")
  const refused = await api.post(`/containers/${container.id}/placements`, { data: { propertyId: property.id, wasteFractionId: fraction.id, validFrom: "2026-10-01" } })
  expect(refused.status()).toBe(409)
  expect(((await refused.json()) as { detail: string }).detail).toMatch(/^The property is inactive/)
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
