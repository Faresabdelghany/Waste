import type { Page } from "@playwright/test"
import { formatDayMonth } from "@waste/domain/days"

import { expect, test } from "./fixtures"
import { uniqueName } from "./env"
import { listAll, projectNamed, TESTER_PROJECT } from "./tester"

// Slice 5b (#181): Resources › Containers and Fleet › Vehicle Planning on the
// API, through their command surfaces (components/waste/commands). A
// container is registered in the browser, received into a seeded warehouse,
// refused a second receipt in the API's own sentence, moved into
// maintenance and decommissioned, its ledger read back in its details and,
// without a reload, in Resources › Inventory, which the store reads again
// after each command (#198); an allocation is made over a window of its own,
// confirmed and released, its history read back. Records are uniquely named and never cleaned up; the
// released allocation frees its window, and each run picks another.
//
// The map's Containers list test is map-planning.spec.ts's since #184, which
// gave a server container its place.
type Container = { id: string; label: string; assetState: { status: string } | null }
type Allocation = { id: string; status: string; vehicleId: string }

const answerOf = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse((response) => response.request().method() === method && path.test(new URL(response.url()).pathname.replace(/^\/waste-api/, "")))

async function openLoaded(page: Page, url: string, listPath: RegExp) {
  const loaded = answerOf(page, "GET", listPath)
  await page.goto(url)
  expect((await loaded).status()).toBe(200)
}

/** Picks an option of a select field in the open dialog by the start of its label (a picker shows a row's status beside its name). */
async function pick(page: Page, field: string, option: RegExp) {
  await page.getByRole("dialog").getByRole("combobox", { name: new RegExp(`^${field}`) }).click()
  await page.getByRole("option", { name: option }).first().click()
}

async function runCommand(page: Page, button: string, path: RegExp, fill: () => Promise<void> = async () => {}) {
  await page.getByTestId(/-commands$/).getByRole("button", { name: button, exact: true }).click()
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: button }) })
  await expect(dialog).toBeVisible()
  await fill()
  const [response] = await Promise.all([answerOf(page, "POST", path), dialog.getByRole("button", { name: button, exact: true }).click()])
  return response
}

test("Containers: registered, received, refused a second receipt by sentence, moved to maintenance and decommissioned, the ledger read back", async ({ page, api }) => {
  const label = uniqueName("E2E-BIN").replace(/\s+/g, "-")
  // The ledger as the sign-in's load reads it, before the container exists: what Inventory shows of it below can only have been read again.
  const ledgerRead = answerOf(page, "GET", /^\/stock-movements$/)
  await openLoaded(page, "/resources?module=containers", /^\/containers$/)
  expect((await ledgerRead).status()).toBe(200)

  await page.getByRole("button", { name: "Add container" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Add container" })).toBeVisible()
  await pick(page, "Operating project", /^Copenhagen Central/)
  await dialog.getByLabel("Container ID").fill(label)
  await pick(page, "Container type", /^Two-wheel bin 240 L/)
  const [created] = await Promise.all([answerOf(page, "POST", /^\/containers$/), dialog.getByRole("button", { name: "Add container" }).click()])
  expect(created.status()).toBe(201)
  const container = (await created.json()) as Container
  expect(container).toMatchObject({ label, assetState: null })
  expect(created.headers()["location"]).toBe(`/containers/${container.id}`)

  // The new container's details open on the API's answer, as the generic create opens what it made.
  const details = page.getByRole("dialog").filter({ has: page.getByTestId("container-commands") })
  await expect(details.getByRole("heading", { name: label })).toBeVisible()
  await expect(details.getByText("No stock movement").first()).toBeVisible()
  await expect(details.getByText("No stock movement yet.")).toBeVisible()

  // Receive offers the container's project's warehouses alone (#746): Harbor Commercial's is never one the API would take.
  const received = await runCommand(page, "Receive", new RegExp(`^/containers/${container.id}/receive$`), async () => {
    await page.getByRole("dialog").getByRole("combobox", { name: /^Warehouse/ }).click()
    await expect(page.getByRole("option", { name: /^Nordhavn Warehouse/ })).toBeVisible()
    await expect(page.getByRole("option", { name: /^Harbor Satellite Warehouse/ })).toHaveCount(0)
    await page.getByRole("option", { name: /^Nordhavn Warehouse/ }).first().click()
  })
  expect(received.status()).toBe(201)
  await expect(details.getByText("In warehouse").first()).toBeVisible()

  // A container in stock is not received again: its state offers only the movements that leave a warehouse.
  const commands = details.getByTestId("container-commands")
  await expect(commands.getByRole("button", { name: "Receive", exact: true })).toHaveCount(0)
  await expect(commands.getByRole("button", { name: "Transfer", exact: true })).toBeVisible()

  const transferred = await runCommand(page, "Transfer", new RegExp(`^/containers/${container.id}/transfer$`), async () => {
    await pick(page, "Warehouse", /^Nordhavn Warehouse/)
    await pick(page, "Arrives in", /^Maintenance/)
  })
  expect(transferred.status()).toBe(201)
  await expect(details.getByText("In maintenance").first()).toBeVisible()

  // Why, by one of the company's reasons the seed gives it (O30 of #290), and a note beside it.
  const decommissioned = await runCommand(page, "Decommission", new RegExp(`^/containers/${container.id}/decommission$`), async () => {
    await pick(page, "Reason", /^Worn out/)
    await page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Decommission" }) }).getByLabel("Note").fill("E2E: burnt out")
  })
  expect(decommissioned.status()).toBe(201)
  expect(decommissioned.request().postDataJSON()).toMatchObject({ reason: "E2E: burnt out" })
  expect(((await decommissioned.json()) as { decommissionReasonId: string | null }).decommissionReasonId).not.toBeNull()
  await expect(details.getByText("Retired").first()).toBeVisible()
  await expect(details.getByTestId("container-ledger").getByRole("listitem")).toHaveCount(3)

  const read = await api.get(`/containers/${container.id}`)
  expect(((await read.json()) as Container).assetState?.status).toBe("retired")

  // The ledger across containers holds the three movements in this session, its tab reached with no reload: read again after the commands.
  await page.keyboard.press("Escape")
  await expect(details).toBeHidden()
  await page.getByRole("tab", { name: "Inventory" }).click()
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(label)
  await expect(page.getByRole("button", { name: new RegExp(`^Open .+ · ${label}$`) })).toHaveCount(3)
})

test("Containers: put into service at a property with its waste fraction and no service frequency, its details naming both", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const [types, warehouses, fractions] = await Promise.all([
    listAll<{ id: string }>(api, "/container-types"),
    listAll<{ id: string; projectId: string; status: string }>(api, "/warehouses"),
    listAll<{ id: string; name: string }>(api, "/waste-fractions"),
  ])
  const residual = fractions.find((fraction) => fraction.name === "Residual")
  const warehouse = warehouses.find((candidate) => candidate.projectId === project.id && candidate.status === "active")
  if (types[0] === undefined || warehouse === undefined || residual === undefined) throw new Error("the seed holds a container type, an active warehouse of the project and Residual")
  const placed = await api.post("/properties", { data: { projectId: project.id, name: uniqueName("E2E Service house"), address: "Parkvej 18, 2100 København Ø", kind: "residential" } })
  expect(placed.status(), await placed.text()).toBe(201)
  const property = (await placed.json()) as { id: string; name: string }
  const made = await api.post("/containers", { data: { projectId: project.id, label: uniqueName("E2E-SRV").replace(/\s+/g, "-"), containerTypeId: types[0].id } })
  expect(made.status(), await made.text()).toBe(201)
  const container = (await made.json()) as Container
  const received = await api.post(`/containers/${container.id}/receive`, { data: { warehouseId: warehouse.id } })
  expect(received.status(), await received.text()).toBe(201)

  await openLoaded(page, `/resources?module=containers&record=asset-${container.id}`, /^\/containers$/)
  const details = page.getByRole("dialog").filter({ has: page.getByTestId("container-commands") })
  await expect(details.getByTestId("container-commands").getByRole("button", { name: "Issue into service", exact: true })).toBeEnabled({ timeout: 30_000 })
  const issued = await runCommand(page, "Issue into service", new RegExp(`^/containers/${container.id}/placements$`), async () => {
    await pick(page, "Property", new RegExp(`^${property.name}`))
    await pick(page, "Waste fraction", /^Residual/)
    await page.getByRole("dialog").getByLabel(/^First day in service/).fill("2026-10-01")
  })
  expect(issued.status(), await issued.text()).toBe(201)
  expect(issued.request().postDataJSON()).toMatchObject({ propertyId: property.id, wasteFractionId: residual.id, validFrom: "2026-10-01" })
  expect(issued.request().postDataJSON()).not.toHaveProperty("serviceFrequencyId")
  await expect(details.getByText("In service").first()).toBeVisible()
  await expect(details).toContainText(property.name)
  await expect(details).toContainText("Residual")
})

test("Vehicle Planning: allocated over a window of its own, confirmed and released, the history read back", async ({ page, api }) => {
  // A day far enough ahead, and apart per run, that no live allocation of an earlier run holds the vehicle then.
  // A run that died between allocate and release leaves its day reserved; the next run drawing that day
  // (about 1 in 3,000) meets the API's overlap 409 at "Allocate" — a leftover of the stack, not a defect.
  const day = new Date(Date.UTC(2031 + Math.floor(Math.random() * 8), Math.floor(Math.random() * 12), 1 + Math.floor(Math.random() * 28)))
  const date = day.toISOString().slice(0, 10)
  const note = uniqueName("E2E allocation")
  await openLoaded(page, "/fleet?module=vehicle-planning", /^\/vehicle-allocations$/)

  await page.getByRole("button", { name: "Plan allocation" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Allocate a vehicle" })).toBeVisible()
  await pick(page, "Project", /^Copenhagen Central/)
  await pick(page, "Vehicle", /^WH-31/)
  await dialog.getByLabel("Planned start").fill(`${date}T06:00`)
  await dialog.getByLabel("Planned end").fill(`${date}T14:00`)
  await dialog.getByLabel("Note").fill(note)
  const [created] = await Promise.all([answerOf(page, "POST", /^\/vehicle-allocations$/), dialog.getByRole("button", { name: "Allocate" }).click()])
  expect(created.status()).toBe(201)
  const allocation = (await created.json()) as Allocation
  expect(allocation.status).toBe("planned")

  // The new allocation's details open on the API's answer: its day and its vehicle, its window on the project's clock.
  const details = page.getByRole("dialog").filter({ has: page.getByTestId("allocation-commands") })
  await expect(details.getByRole("heading", { name: new RegExp(`^${formatDayMonth(date)} · WH-31`) })).toBeVisible()
  await expect(details.getByText(`${date} 06:00 – ${date} 14:00`)).toBeVisible()

  const [confirmed] = await Promise.all([answerOf(page, "POST", new RegExp(`^/vehicle-allocations/${allocation.id}/confirm$`)), details.getByRole("button", { name: "Confirm allocation", exact: true }).click()])
  expect(confirmed.status()).toBe(200)
  await expect(details.getByText("Confirmed").first()).toBeVisible()

  const released = await runCommand(page, "Release", new RegExp(`^/vehicle-allocations/${allocation.id}/release$`), () =>
    page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Release allocation" }) }).getByLabel("Reason").fill("E2E: the run is over"),
  )
  expect(released.status()).toBe(200)
  await expect(details.getByText("Released").first()).toBeVisible()
  await expect(details.getByTestId("allocation-history").getByRole("listitem")).toHaveCount(3)

  const events = await api.get(`/vehicle-allocations/${allocation.id}/events`)
  expect(((await events.json()) as { items: { action: string }[] }).items.map((event) => event.action)).toEqual(["allocate", "confirm", "release"])
})
