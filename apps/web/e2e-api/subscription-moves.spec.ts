import type { APIRequestContext, Page } from "@playwright/test"

import { expect, test } from "./fixtures"
import { uniqueName } from "./env"
import { listAll, projectNamed, TESTER_PROJECT } from "./tester"

// A container moved to another subscription where it stands (#771): an
// agreement replaced by another for the same customer and property, its bins
// going on under the new agreement's subscription with nothing moved. One
// container is moved from its details, the dialog offering only the
// subscription at its place; then the rest are moved in bulk from the old
// agreement. Each request is the one the API takes, and the placements and
// the ledger are read back: the old placement ends the day before, the new
// one begins on the day, and no stock movement is written.
type Named = { id: string; name: string }
type Agreement = { id: string; number: string }
type Subscription = { id: string; agreementId: string }
type Container = { id: string; label: string }
type Placement = { id: string; containerId: string; subscriptionId: string | null; validFrom: string; validTo: string | null }

/** A day `offset` days from today, `YYYY-MM-DD` on the UTC calendar. */
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

const answerOf = (page: Page, method: string, path: string) =>
  page.waitForResponse((response) => response.request().method() === method && new URL(response.url()).pathname === `/waste-api${path}`)

async function made<T>(api: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await api.post(path, { data })
  expect(response.status(), `POST ${path}: ${await response.text()}`).toBe(201)
  return (await response.json()) as T
}

async function replacedThroughApi(api: APIRequestContext) {
  const project = await projectNamed(api, TESTER_PROJECT)
  const customer = await made<Named>(api, "/customers", { kind: "organisation", name: uniqueName("E2E Move") })
  const product = await made<Named>(api, "/products", { projectId: project.id, name: uniqueName("E2E Move product"), kind: "container-collection", unit: "pickup", status: "active" })
  const property = await made<Named>(api, "/properties", { projectId: project.id, name: uniqueName("E2E Move property"), address: "Parkvej 18, 2100 København Ø", kind: "residential" })
  const agreementOf = (prefix: string, validFrom: string) =>
    made<Agreement>(api, "/agreements", { projectId: project.id, number: uniqueName(prefix).replace(/\s+/g, "-").toUpperCase(), customerId: customer.id, payerCustomerId: customer.id, status: "active", billingCadence: "monthly", currency: "DKK", validFrom })
  const old = await agreementOf("E2E-OLD", day(-30))
  const renewed = await agreementOf("E2E-NEW", day(7))
  const oldSubscription = await made<Subscription>(api, `/agreements/${old.id}/subscriptions`, { productId: product.id, propertyId: property.id, validFrom: day(-30), quantity: 3 })
  const newSubscription = await made<Subscription>(api, `/agreements/${renewed.id}/subscriptions`, { productId: product.id, propertyId: property.id, validFrom: day(7), quantity: 3 })
  const warehouse = (await listAll<Named>(api, "/warehouses")).find((row) => row.name === "Nordhavn Warehouse")
  const type = (await listAll<Named>(api, "/container-types")).find((row) => row.name === "Two-wheel bin · 240 L")
  const fraction = (await listAll<Named>(api, "/waste-fractions")).find((row) => row.name === "Residual")
  expect(warehouse && type && fraction, "the seed holds Nordhavn Warehouse, the 240 L bin and Residual").toBeTruthy()
  const placed = async () => {
    const container = await made<Container>(api, "/containers", { projectId: project.id, label: uniqueName("E2E-MOVE").replace(/\s+/g, "-"), containerTypeId: type?.id })
    await made(api, `/containers/${container.id}/receive`, { warehouseId: warehouse?.id })
    await made(api, `/containers/${container.id}/placements`, { subscriptionId: oldSubscription.id, wasteFractionId: fraction?.id, validFrom: day(-30) })
    return container
  }
  return { old, renewed, oldSubscription, newSubscription, product, containers: [await placed(), await placed(), await placed()] }
}

async function openRow(page: Page, name: string) {
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(name)
  await page.getByRole("button", { name: `Open ${name}` }).click()
  await expect(page.getByRole("dialog").getByRole("heading", { name })).toBeVisible()
}

const placementsOf = (api: APIRequestContext, container: Container) => listAll<Placement>(api, "/placements", { containerId: container.id })
const movementsOf = async (api: APIRequestContext, container: Container) => (await listAll<{ id: string }>(api, `/containers/${container.id}/movements`)).length

test("a container moved to the renewed agreement's subscription where it stands, then the rest in bulk from the old agreement, with no warehouse movement", async ({ page, api }) => {
  const { old, renewed, oldSubscription, newSubscription, product, containers } = await replacedThroughApi(api)
  const [first, ...rest] = containers
  const movementsBefore = await movementsOf(api, first)

  const loaded = answerOf(page, "GET", "/containers")
  await page.goto("/resources?module=containers")
  expect((await loaded).status()).toBe(200)
  await openRow(page, first.label)
  const details = page.getByRole("dialog").filter({ has: page.getByTestId("container-commands") })
  await details.getByTestId("container-commands").getByRole("button", { name: "Move to another subscription" }).click()
  const moving = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Move to another subscription" }) })
  await moving.getByLabel("Under the new subscription from").fill(day(7))
  await moving.getByRole("combobox", { name: /^New subscription/ }).click()
  const newName = `${renewed.number} · ${product.name}`
  // Only the renewed agreement's subscription at the same place: never the one it serves.
  await expect(page.getByRole("option")).toHaveCount(1)
  await page.getByRole("option", { name: new RegExp(`^${newName}`) }).click()
  const [moved] = await Promise.all([answerOf(page, "POST", `/containers/${first.id}/subscription-move`), moving.getByRole("button", { name: "Move to another subscription" }).click()])
  expect(moved.status()).toBe(201)
  expect(moved.request().postDataJSON()).toEqual({ subscriptionId: newSubscription.id, on: day(7) })
  expect((await placementsOf(api, first)).map((row) => [row.subscriptionId, row.validFrom, row.validTo])).toEqual([
    [oldSubscription.id, day(-30), day(7)],
    [newSubscription.id, day(7), null],
  ])
  expect(await movementsOf(api, first), "no warehouse movement").toBe(movementsBefore)

  // The rest in bulk from the old agreement, all at once.
  await page.keyboard.press("Escape")
  const agreementsLoaded = answerOf(page, "GET", "/subscriptions")
  await page.goto("/customers?module=agreements")
  expect((await agreementsLoaded).status()).toBe(200)
  const customerName = (await (await api.get(`/agreements/${old.id}`)).json()) as { customerId: string }
  const customer = (await (await api.get(`/customers/${customerName.customerId}`)).json()) as Named
  await openRow(page, `${old.number} · ${customer.name}`)
  await page.getByTestId("agreement-lifecycle").getByRole("button", { name: "Move containers" }).click()
  const bulk = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Move containers" }) })
  await bulk.getByLabel("Under the new subscription from").fill(day(7))
  await bulk.getByRole("combobox", { name: /^New subscription/ }).click()
  await page.getByRole("option", { name: new RegExp(`^${newName}`) }).click()
  const [bulkMoved] = await Promise.all([answerOf(page, "POST", `/agreements/${old.id}/move-containers`), bulk.getByRole("button", { name: "Move containers" }).click()])
  expect(bulkMoved.status()).toBe(200)
  expect(bulkMoved.request().postDataJSON()).toEqual({ subscriptionId: newSubscription.id, on: day(7) })
  const { placements } = (await bulkMoved.json()) as { placements: Placement[] }
  expect(placements.map((row) => row.containerId).sort()).toEqual(rest.map((container) => container.id).sort())
  await expect(page.getByRole("region", { name: /^Notifications/ }).getByText("Containers moved", { exact: true })).toBeVisible()
  for (const container of rest) expect((await placementsOf(api, container)).map((row) => row.validTo)).toEqual([day(7), null])
})
