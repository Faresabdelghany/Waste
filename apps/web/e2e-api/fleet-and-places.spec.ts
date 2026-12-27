import type { Page } from "@playwright/test"

import { chainLanded, expect, test } from "./fixtures"
import { uniqueName } from "./env"
import { pick } from "./routes-support"
import { projectNamed, TESTER_PROJECT } from "./tester"

// Slice 5a of #81 (Issue #180): the fleet and the places read from and
// written to the API through the generic workspace. No fixture spec covers
// these panes, so what is said here is what a browser behaviour warrants: the
// seeded catalogue is the API's rows spelled as the fixtures spelled them,
// with Lars Møller's expired licence kept literal for the licence rule to
// judge; a warehouse is created in the browser with its `Location`, read
// back under the browser's own token, and a code taken meanwhile is refused
// in the API's sentence; an unloading station's accepted fractions are picked
// from the master module by id and land on the wire as the set.
type Warehouse = { id: string; projectId: string; code: string; name: string; address: string; depotId: string | null; status: string }
type UnloadingStation = { id: string; code: string; name: string; ownership: string; weighbridge: boolean; wasteFractionIds: string[]; projectIds: string[] }
type WasteFraction = { id: string; key: string; name: string }

const answerOf = (page: Page, method: string, path: string) =>
  page.waitForResponse((response) => response.request().method() === method && new URL(response.url()).pathname.startsWith(`/waste-api${path}`))

async function openLoaded(page: Page, url: string, listPath: string) {
  const loaded = answerOf(page, "GET", listPath)
  await page.goto(url)
  expect((await loaded).status()).toBe(200)
  await chainLanded(page)
}

async function rowNamed(page: Page, name: string) {
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(name)
  return page.getByRole("button", { name: `Open ${name}` })
}

/** A code no other run has used: the tenant is shared and nothing is cleaned up. */
const uniqueCode = (prefix: string) => `${prefix}-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase()}`

/** The facts a row draws in the columns after its name, in the table's order. */
async function rowSays(page: Page, name: string, facts: readonly string[]) {
  const cells = page.getByRole("button", { name: `Open ${name}` }).getByRole("cell")
  for (const [index, fact] of facts.entries()) await expect(cells.nth(index + 1)).toHaveText(fact)
}

test("Fleet: the seeded vehicles and drivers are the API's rows, spelled as the fixtures were, the expired licence kept literal", async ({ page }) => {
  await openLoaded(page, "/fleet?module=vehicles", "/vehicles")
  // The workspace's table rows are the row's opener, a button named after it.
  const wh24 = page.getByRole("button", { name: "Open WH-24 · CN 42 018" })
  await rowSays(page, "WH-24 · CN 42 018", ["Rear loader", "Nordhavn Depot"])
  await expect(wh24).toContainText("Residual Mixed")
  await expect(wh24).toContainText("HVO")
  await expect(page.getByRole("button", { name: "Open NR-08 · AB 51 912" })).toContainText("NordRen ApS")
  await rowSays(page, "WH-T12 · TR 12 012", ["Closed trailer", "Nordhavn Depot"])
  // The row's sheet is the wire's facts; the id is the server's from the start.
  await wh24.click()
  await expect(page).toHaveURL(/record=vehicle-[0-9a-f-]{36}/)
  const sheet = page.getByRole("dialog")
  await expect(sheet.getByText("Required licence class")).toBeVisible()
  await expect(sheet.getByText("Nordhavn Depot")).toBeVisible()
  await page.keyboard.press("Escape")

  await openLoaded(page, "/fleet?module=drivers", "/drivers")
  await (await rowNamed(page, "Lars Møller")).click()
  const lars = page.getByRole("dialog")
  await expect(lars.getByText("C Expired valid to 2026-09-05")).toBeVisible()
  await expect(lars.getByText("NordRen ApS").first()).toBeVisible()
  await page.keyboard.press("Escape")
  await (await rowNamed(page, "Jonas Lind")).click()
  await expect(page.getByRole("dialog").getByText("Not on record")).toBeVisible()
})

async function createWarehouse(page: Page, values: { name: string; code: string; address: string }) {
  // The toolbar's button carries the form's submit label, as the other workspaces' do.
  await page.getByRole("button", { name: "Create warehouse" }).click()
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Create warehouse" }) })
  await expect(dialog).toBeVisible()
  await pick(dialog, page, "Operating project", TESTER_PROJECT)
  await dialog.getByLabel("Warehouse name").fill(values.name)
  await dialog.getByLabel("Warehouse code").fill(values.code)
  await dialog.getByLabel("Address").fill(values.address)
  const [response] = await Promise.all([answerOf(page, "POST", "/warehouses"), dialog.getByRole("button", { name: "Create warehouse" }).click()])
  return response
}

// #650: a form opened before its module is read waits for it, its submit
// held with the reason, rather than refusing what was typed.
test("Drivers: a form opened before the drivers are read holds its submit, says why, and lets it go once they are", async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/waste-api/drivers?**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback()
    await held
    await route.fallback()
  })
  await page.route("**/waste-api/drivers", async (route) => {
    if (route.request().method() !== "GET") return route.fallback()
    await held
    await route.fallback()
  })
  await page.goto("/fleet?module=drivers")
  await page.getByRole("button", { name: "Create driver profile" }).click()
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Create driver profile" }) })
  await expect(dialog).toBeVisible()
  const submit = dialog.getByRole("button", { name: "Create driver profile" })
  await expect(submit).toBeDisabled()
  await expect(dialog.getByRole("status")).toHaveText("The Drivers list is being read from the API; the form can be saved once it is.")
  const name = dialog.getByLabel("Driver name")
  await name.fill("E2E typed while held")

  release()
  await page.unroute("**/waste-api/drivers?**")
  await page.unroute("**/waste-api/drivers")
  await expect(submit).toBeEnabled()
  await expect(dialog.getByRole("status")).toHaveCount(0)
  await expect(name).toHaveValue("E2E typed while held")
})

test("Warehouses: created in the browser with Location, read back, and a code taken meanwhile refused by sentence", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const name = uniqueName("E2E Warehouse")
  const code = uniqueCode("WH")
  await openLoaded(page, "/resources?module=warehouses", "/warehouses")

  const created = await createWarehouse(page, { name, code, address: "Logistikvej 12, Valby" })
  expect(created.status()).toBe(201)
  const body = (await created.json()) as Warehouse
  expect(created.headers()["location"]).toBe(`/warehouses/${body.id}`)
  expect(body).toMatchObject({ projectId: project.id, code, name, address: "Logistikvej 12, Valby", depotId: null, status: "draft" })
  const read = await api.get(`/warehouses/${body.id}`)
  expect(read.status()).toBe(200)
  expect(await read.json()).toEqual(body)

  // A code somebody else takes after this page loaded: the form cannot know, the API's 409 is told in its sentence, and the row is gone.
  await openLoaded(page, "/resources?module=warehouses", "/warehouses")
  const taken = uniqueCode("WH")
  const elsewhere = await api.post("/warehouses", { data: { projectId: project.id, code: taken, name: uniqueName("E2E Elsewhere Warehouse"), address: "Elsewhere 1" } })
  expect(elsewhere.status()).toBe(201)
  const otherName = uniqueName("E2E Duplicate Warehouse")
  const refused = await createWarehouse(page, { name: otherName, code: taken, address: "Elsewhere 2" })
  expect(refused.status()).toBe(409)
  await expect(page.getByText(`${otherName} was not saved`)).toBeVisible()
  // Told in the toast and in the dialog itself, which stays open on what was typed (#727).
  const kept = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Create warehouse" }) })
  await expect(kept.getByRole("alert")).toHaveText(`This project already has a warehouse coded "${taken}"`)
  await expect(kept.getByLabel("Warehouse name")).toHaveValue(otherName)
  await openLoaded(page, "/resources?module=warehouses", "/warehouses")
  await expect(await rowNamed(page, name)).toBeVisible()
  await expect(await rowNamed(page, otherName)).toHaveCount(0)
})

// #727: a save the server fails — a proxy's 503 in plain text, as the Pilot
// answered — is told in the dialog, which keeps what was typed for another try.
test("Warehouses: a save the server fails is told in the dialog, which keeps what was typed, and the next try lands", async ({ page }) => {
  const name = uniqueName("E2E Unreached Warehouse")
  const code = uniqueCode("WH")
  await openLoaded(page, "/resources?module=warehouses", "/warehouses")
  await page.route("**/waste-api/warehouses", async (route) => {
    if (route.request().method() !== "POST") return route.continue()
    await route.fulfill({ status: 503, contentType: "text/plain", body: "upstream connect error or disconnect/reset before headers. reset reason: connection termination" })
  })
  const failed = await createWarehouse(page, { name, code, address: "Logistikvej 14, Valby" })
  expect(failed.status()).toBe(503)
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Create warehouse" }) })
  await expect(dialog.getByRole("alert")).toHaveText("The server could not be reached; try again")
  await expect(page.getByText(`${name} was not saved`)).toBeVisible()
  await expect(page.getByText("upstream connect error", { exact: false })).toHaveCount(0)
  await expect(dialog.getByLabel("Warehouse name")).toHaveValue(name)
  await expect(dialog.getByLabel("Warehouse code")).toHaveValue(code)

  await page.unroute("**/waste-api/warehouses")
  const [landed] = await Promise.all([answerOf(page, "POST", "/warehouses"), dialog.getByRole("button", { name: "Create warehouse" }).click()])
  expect(landed.status()).toBe(201)
  await expect(dialog).toBeHidden()
})

test("Depots & Unloading: an unloading station's accepted fractions are picked from the master module and land on the wire as the set", async ({ page, api }) => {
  const fractions = await api.get("/waste-fractions?limit=200")
  expect(fractions.status()).toBe(200)
  const { items } = (await fractions.json()) as { items: WasteFraction[] }
  const byKey = (key: string) => items.find((fraction) => fraction.key === key)
  expect(byKey("glass")).toBeDefined()
  expect(byKey("paper")).toBeDefined()

  await openLoaded(page, "/resources?module=depots", "/unloading-stations")
  await rowSays(page, "ARC Amager", ["Unloading station", "Every project", "External"])
  await rowSays(page, "Nordhavn Depot", ["Depot", "Copenhagen Central", "Company"])

  const name = uniqueName("E2E Station")
  const code = uniqueCode("ST")
  await page.getByRole("button", { name: "Create draft location" }).click()
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Create depot or unloading station" }) })
  await expect(dialog).toBeVisible()
  // A station is the company's: on the API its form asks no project (#725).
  await dialog.getByRole("combobox", { name: /^Location type/ }).click()
  await page.getByRole("option", { name: "Unloading or disposal station" }).click()
  await dialog.getByLabel("Location name").fill(name)
  await dialog.getByLabel("Location code").fill(code)
  await dialog.getByLabel("Address").fill("Prøvestenen 4")
  await dialog.getByLabel("Latitude").fill("55.6801")
  await dialog.getByLabel("Longitude").fill("12.6302")
  await dialog.getByRole("combobox", { name: /^Ownership/ }).click()
  await page.getByRole("option", { name: "External facility" }).click()
  await dialog.getByLabel("Operating hours").fill("07:00–15:00")
  await dialog.getByRole("combobox", { name: /^Accepted waste fractions/ }).click()
  await page.getByRole("option", { name: "Glass" }).click()
  await page.getByRole("option", { name: "Paper" }).click()
  await page.keyboard.press("Escape")
  const [response] = await Promise.all([answerOf(page, "POST", "/unloading-stations"), dialog.getByRole("button", { name: "Create draft location" }).click()])
  expect(response.status()).toBe(201)
  const station = (await response.json()) as UnloadingStation
  expect(station).toMatchObject({ code, name, ownership: "external", weighbridge: false })
  expect([...station.wasteFractionIds].sort()).toEqual([byKey("glass")?.id, byKey("paper")?.id].sort())
  const read = await api.get(`/unloading-stations/${station.id}`)
  expect(read.status()).toBe(200)
  expect(((await read.json()) as UnloadingStation).wasteFractionIds.length).toBe(2)
})

// #784 (the form half of #759): an unloading station's form asks the projects
// it serves, empty being every one; what is picked is the create's
// `projectIds`, is kept across a reload, an edit replaces it whole through
// `PUT …/projects`, and New route of a project it does not serve leaves it out.
test("Depots & Unloading: a station's Serves projects is set on its form, kept after a reload, replaced from its edit, and another project's New route leaves the station out", async ({ page, api }) => {
  test.setTimeout(120_000)
  const [copenhagen, harbor] = await Promise.all([projectNamed(api, TESTER_PROJECT), projectNamed(api, "Harbor Commercial")])
  await openLoaded(page, "/resources?module=depots", "/unloading-stations")

  const name = uniqueName("E2E Served station")
  const code = uniqueCode("SV")
  await page.getByRole("button", { name: "Create draft location" }).click()
  const create = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Create depot or unloading station" }) })
  await create.getByRole("combobox", { name: /^Location type/ }).click()
  await page.getByRole("option", { name: "Unloading or disposal station" }).click()
  // A station asks no operating project, only the projects it serves, and never requires them.
  await expect(create.getByRole("heading", { name: "Project" })).toBeVisible()
  await expect(create.getByRole("combobox", { name: /^Operating project/ })).toHaveCount(0)
  const servesOnCreate = create.getByRole("combobox", { name: /^Serves projects/ })
  await expect(servesOnCreate).toBeVisible()
  await expect(servesOnCreate).not.toHaveAccessibleName(/\*/)
  await servesOnCreate.click()
  await page.getByRole("option", { name: harbor.name, exact: true }).click()
  await page.keyboard.press("Escape")
  await create.getByLabel("Location name").fill(name)
  await create.getByLabel("Location code").fill(code)
  await create.getByLabel("Address").fill("Kalkbrænderiløbskaj 6")
  await create.getByLabel("Latitude").fill("55.7102")
  await create.getByLabel("Longitude").fill("12.6011")
  await create.getByRole("combobox", { name: /^Ownership/ }).click()
  await page.getByRole("option", { name: "External facility" }).click()
  const [created] = await Promise.all([answerOf(page, "POST", "/unloading-stations"), create.getByRole("button", { name: "Create draft location" }).click()])
  expect(created.status(), await created.text()).toBe(201)
  expect(created.request().postDataJSON()).toMatchObject({ code, projectIds: [harbor.id] })
  const station = (await created.json()) as UnloadingStation
  expect(station.projectIds).toEqual([harbor.id])
  await expect(create).toBeHidden()
  // The form makes a draft, and a route is offered an active or seasonal station alone: the station is put into service, so the project is all that keeps it from a picker.
  const activated = await api.patch(`/unloading-stations/${station.id}`, { data: { status: "active" } })
  expect(activated.status(), await activated.text()).toBe(200)

  // Kept after a reload: the station's edit opens on the project it serves.
  await openLoaded(page, "/resources?module=depots", "/unloading-stations")
  await (await rowNamed(page, name)).click()
  const sheet = page.getByRole("dialog")
  await sheet.getByRole("button", { name: "Edit location" }).click()
  const edit = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Edit location" }) })
  const servesOnEdit = edit.getByRole("combobox", { name: /^Serves projects/ })
  await expect(servesOnEdit).toContainText(harbor.name)
  await expect(servesOnEdit).not.toContainText(copenhagen.name)
  await page.keyboard.press("Escape")
  await expect(edit).toBeHidden()

  // New route of a project the station does not serve leaves it out; of the one it serves, offers it.
  await openLoaded(page, "/route-studio?module=routes", "/routes")
  const newRoute = page.getByRole("button", { name: "New route" })
  await expect(newRoute).toBeEnabled({ timeout: 30_000 })
  await newRoute.click()
  const form = page.getByRole("dialog", { name: "New route" })
  await pick(form, page, "Project", copenhagen.name)
  await form.getByRole("combobox", { name: /^Unloading station/ }).click()
  await expect(page.getByRole("option", { name: /^ARC Amager/ })).toBeVisible()
  await expect(page.getByRole("option", { name: new RegExp(`^${name}`) })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await pick(form, page, "Project", harbor.name)
  await form.getByRole("combobox", { name: /^Unloading station/ }).click()
  await expect(page.getByRole("option", { name: new RegExp(`^${name}`) })).toBeVisible()
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await expect(form).toBeHidden()

  // Its edit replaces the set whole: Copenhagen Central added beside Harbor Commercial.
  await openLoaded(page, "/resources?module=depots", "/unloading-stations")
  await (await rowNamed(page, name)).click()
  await page.getByRole("dialog").getByRole("button", { name: "Edit location" }).click()
  await edit.getByRole("combobox", { name: /^Serves projects/ }).click()
  await page.getByRole("option", { name: copenhagen.name, exact: true }).click()
  await page.keyboard.press("Escape")
  const [replaced] = await Promise.all([answerOf(page, "PUT", `/unloading-stations/${station.id}/projects`), edit.getByRole("button", { name: "Save location" }).click()])
  expect(replaced.status(), await replaced.text()).toBe(200)
  expect([...(replaced.request().postDataJSON() as { projectIds: string[] }).projectIds].sort()).toEqual([copenhagen.id, harbor.id].sort())
  await expect(edit).toBeHidden()
  const read = await api.get(`/unloading-stations/${station.id}`)
  expect(read.status()).toBe(200)
  expect([...((await read.json()) as UnloadingStation).projectIds].sort()).toEqual([copenhagen.id, harbor.id].sort())
})
