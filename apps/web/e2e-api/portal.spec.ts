// The citizen portal end to end (#383, ADR-0013, ADR-0016). A customer the
// office gives a Portal Account signs in and reads what is theirs: a property
// they are a party to, with the days its containers are collected and the
// containers there, a ticket with what the office wrote to them and none of
// what it wrote to itself, and an invoice they save as its PDF. The property
// is a seeded one, for its containers and its scheme; its parties are put back
// afterwards. The days and the file are held to the API's own answers.
import { readFile } from "node:fs/promises"

import type { APIRequestContext } from "@playwright/test"

import { E2E, uniqueName } from "./env"
import { accessTokenOf, apiAs, expect, freshContext, signIn, test } from "./fixtures"
import { listAll, projectNamed, TESTER_PROJECT } from "./tester"

type Party = { customerId: string; role: string }
type Property = { id: string; name: string; address: string; parties: Party[] }
type Customer = { id: string; name: string }

const CUSTOMER = "E2E Portal Customer"
const PROPERTY_ADDRESS = "Strandboulevarden 52, 2100 København Ø"

async function posted<T>(api: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await api.post(path, { data })
  expect(response.status(), `POST ${path}: ${await response.text()}`).toBe(201)
  return (await response.json()) as T
}

/** The suite's portal customer, active and with a billing address, its Portal Account invited; found again on a stack that has run the suite before, since the Login stays bound to it. */
async function portalCustomer(api: APIRequestContext): Promise<Customer> {
  const customer = (await listAll<Customer>(api, "/customers")).find((candidate) => candidate.name === CUSTOMER) ?? (await posted<Customer>(api, "/customers", { kind: "person", name: CUSTOMER, billingAddress: "Strandboulevarden 52\n2100 København Ø", status: "active" }))
  const accounts = ((await (await api.get(`/customers/${customer.id}/portal-accounts`)).json()) as { items: { email: string }[] }).items
  if (!accounts.some((account) => account.email === E2E.portalEmail)) await posted(api, `/customers/${customer.id}/portal-accounts`, { email: E2E.portalEmail })
  return customer
}

async function setParties(api: APIRequestContext, propertyId: string, parties: readonly Party[]): Promise<void> {
  const response = await api.put(`/properties/${propertyId}/parties`, { data: { parties: parties.map(({ customerId, role }) => ({ customerId, role })) } })
  expect(response.status(), await response.text()).toBe(200)
}

/** One invoice to the customer, for a job on a day of this run's own. */
async function invoiced(api: APIRequestContext, projectId: string, customerId: string): Promise<{ id: string; label: string }> {
  const name = uniqueName("E2E portal job")
  const number = uniqueName("E2E-PORTAL").replace(/\s+/g, "-").toUpperCase()
  const day = new Date(Date.UTC(2026, 2, 1) + (Math.floor(Date.now() / 1000) % 30) * 86_400_000).toISOString().slice(0, 10)
  const [agreement, product] = await Promise.all([
    posted<{ id: string }>(api, "/agreements", { projectId, number, customerId, payerCustomerId: customerId, status: "active", billingCadence: "monthly", currency: "DKK", validFrom: "2026-01-01" }),
    posted<{ id: string }>(api, "/products", { projectId, name, kind: "additional-service", status: "active", unit: "job", invoiceName: name, invoiceCode: `E2E-${Date.now().toString(36)}`.toUpperCase(), vatPercent: 25 }),
  ])
  await posted(api, "/billable-events", { projectId, agreementId: agreement.id, productId: product.id, quantity: 1, serviceDate: day, unitPriceMinor: 40_000, overrideReason: "Agreed by phone" })
  const run = await posted<{ invoiceIds: string[] }>(api, "/billing-runs", { projectId, periodFrom: day, periodTo: day })
  for (const id of run.invoiceIds) {
    const invoice = (await (await api.get(`/invoices/${id}`)).json()) as { id: string; label: string; customerId: string }
    if (invoice.customerId === customerId) return invoice
  }
  throw new Error("the run invoiced the portal's customer")
}

test("a customer signs in to the portal and reads their property, their ticket and their invoice, and nothing of the office's", async ({ api, browser }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const customer = await portalCustomer(api)
  const property = (await listAll<Property>(api, "/properties", { projectId: project.id })).find((candidate) => candidate.address === PROPERTY_ADDRESS)
  if (property === undefined) throw new Error(`the seed has no property at ${PROPERTY_ADDRESS}`)
  const others = property.parties.filter((party) => party.customerId !== customer.id)

  const subject = uniqueName("E2E bin lid is broken")
  const ticket = await posted<{ id: string; label: string }>(api, "/tickets", { projectId: project.id, subject, description: "Office only: called twice.", kind: "container-defect", links: { customerId: customer.id, propertyId: property.id } })
  await posted(api, `/tickets/${ticket.id}/comments`, { body: "Office only: order a lid.", visibility: "internal" })
  await posted(api, `/tickets/${ticket.id}/comments`, { body: "We bring a new lid on Thursday.", visibility: "customer" })
  const invoice = await invoiced(api, project.id, customer.id)

  await setParties(api, property.id, [...others, { customerId: customer.id, role: "tenant" }])
  const context = await freshContext(browser, { acceptDownloads: true })
  try {
    const page = await context.newPage()
    await signIn(page, E2E.portalEmail, E2E.loginPassword)
    await expect(page).toHaveURL(/\/portal$/)
    await expect(page.getByText(CUSTOMER)).toBeVisible()
    const token = await accessTokenOf(context)
    const portal = await apiAs(token ?? "")

    // The property: its days, date for date as the API plans them, and what stands there.
    const main = page.getByRole("main")
    await main.getByRole("link", { name: new RegExp(property.address) }).click()
    await expect(main.getByRole("heading", { level: 1, name: property.name })).toBeVisible()
    const { days } = (await (await portal.get(`/portal/properties/${property.id}/collection-days`)).json()) as { days: { date: string }[] }
    const { items: containers } = (await (await portal.get(`/portal/properties/${property.id}/containers`)).json()) as { items: { label: string }[] }
    expect(days.length).toBeGreaterThan(0)
    expect(containers.length).toBeGreaterThan(0)
    const dates = main.locator("li time")
    await expect(dates.first()).toBeVisible()
    expect(await dates.evaluateAll((elements) => elements.map((element) => element.getAttribute("datetime")))).toEqual([...new Set(days.map((day) => day.date))])
    for (const container of containers) await expect(main.getByText(container.label)).toBeVisible()

    // The ticket: the office's words to the customer, and none of its own.
    await page.getByRole("navigation", { name: "Portal" }).getByRole("link", { name: "Tickets" }).click()
    await main.getByRole("link", { name: new RegExp(subject) }).click()
    await expect(main.getByText("We bring a new lid on Thursday.")).toBeVisible()
    // The list left behind stays in the document, hidden.
    await expect(main.getByText("Received", { exact: true }).filter({ visible: true })).toBeVisible()
    await expect(main.getByText(/Office only/)).toHaveCount(0)

    // The invoice, saved as the office's own file.
    await page.getByRole("navigation", { name: "Portal" }).getByRole("link", { name: "Invoices" }).click()
    const row = main.getByRole("listitem").filter({ hasText: invoice.label })
    await expect(row).toContainText("500.00")
    const [download] = await Promise.all([page.waitForEvent("download"), row.getByRole("button", { name: `Download ${invoice.label}` }).click()])
    expect(download.suggestedFilename()).toBe(`${invoice.label}.pdf`)
    const file = await (await api.get(`/invoices/${invoice.id}/document`)).body()
    expect(new Uint8Array(await readFile(await download.path())), "the office's own file").toEqual(new Uint8Array(file))

    // The office's pages and routes stay closed to the portal's session.
    expect((await portal.get("/tickets")).status()).toBe(403)
    await page.goto("/operate")
    await expect(page).toHaveURL(/\/portal$/)
    await portal.dispose()
  } finally {
    await context.close()
    await setParties(api, property.id, others)
  }
})
