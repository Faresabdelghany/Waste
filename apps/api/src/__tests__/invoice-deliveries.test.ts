// A document's deliveries on the wire (C16 of #291, #378): `GET
// /invoices/:id/deliveries` lists a document's e-mails to its payer, oldest
// first, and `POST` sends it again — refused where the project maps no
// billing template to its notice, while the latest delivery is still being
// sent, and where the payer has no address, each a refusal that writes
// nothing — to the payer's billing contact or the contact person named. The
// document carries `delivery`, its latest delivery's status, on the list and
// the read. The grant is the invoices': `view` to read, `create` to send.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { BillingRunDetail } from "@waste/contracts/billing"
import { Customer, CustomerContact } from "@waste/contracts/customers"
import { Invoice, InvoiceDelivery, InvoiceDeliveryHistory, InvoiceDetail } from "@waste/contracts/invoices"
import { MessageTemplate } from "@waste/contracts/messaging"
import { Page } from "@waste/contracts/pagination"
import { SEND_MESSAGE_QUEUE } from "@waste/db/commands/messaging"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { product } from "@waste/db/schema/catalogue"
import { customer } from "@waste/db/schema/customers"
import { message } from "@waste/db/schema/messaging"
import { withCompany } from "@waste/db/tenant"
import { and, eq } from "drizzle-orm"

import { createApp } from "../app"
import { seedBilling, type BillingFixtures } from "./billing-fixtures"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { seedExecution } from "./execution-fixtures"
import { seedFleet, seedPlanning } from "./scheme-fixtures"
import { dropTenant, seedTenant, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the invoices and their deliveries, ledgers `wms_api` may not delete. */
const owner = ownerUnderTest()

const NOON = new Date("2026-10-05T12:00:00Z")
const TODAY = "2026-10-05"

describe("a document's deliveries (C16 of #291)", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  let fx: BillingFixtures
  let olivia: Call
  let viewer: Call
  let copenhagen: string
  let template: MessageTemplate
  const sent: Array<{ name: string; data: unknown }> = []

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    copenhagen = a.projects.copenhagen.id
    const ex = await seedExecution(pool, a, await seedFleet(pool, a, await seedPlanning(pool, a)))
    fx = await seedBilling(pool, a, ex)
    await withCompany(pool.db, a.companyId, async (tx: Tx) => {
      await tx.update(product).set({ vatPercent: 25 }).where(and(eq(product.companyId, a.companyId), eq(product.id, fx.products.residual.id)))
      await tx.update(customer).set({ email: "kontor@housing.example" }).where(and(eq(customer.companyId, a.companyId), eq(customer.id, fx.customers.housing.id)))
    })
    // The sender stands in for pg-boss: the job is the worker's, and this suite reads what was sent.
    const app = createApp({
      probe: pool,
      pool,
      verifier: keys.verifier,
      now: () => NOON,
      jobs: {
        send: async (name, data) => {
          sent.push({ name, data })
          return "job"
        },
      },
    })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    template = await created(
      olivia,
      "/message-templates",
      await olivia("/message-templates", { method: "POST", body: { projectId: copenhagen, name: "Faktura", purpose: "billing", channel: "email", subject: "Faktura {{invoiceNumber}}", body: "{{invoiceNumber}}: {{invoiceAmount}}, forfalder {{dueDate}}." } }),
      MessageTemplate,
    )
  })

  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  const ok = async (response: Response, status = 200) => {
    assert.equal(response.status, status, response.headers.get("content-type")?.includes("json") ? JSON.stringify(await response.clone().json()) : String(response.status))
    return response
  }

  const issued = async (): Promise<InvoiceDetail> => {
    await ok(await olivia("/billable-events", { method: "POST", body: { projectId: copenhagen, agreementId: fx.agreements.housingDkk.id, productId: fx.products.residual.id, quantity: 1, serviceDate: TODAY, unitPriceMinor: 40_000, overrideReason: "Agreed by phone" } }), 201)
    const run = await created(olivia, "/billing-runs", await olivia("/billing-runs", { method: "POST", body: { projectId: copenhagen, periodFrom: TODAY, periodTo: TODAY } }), BillingRunDetail)
    assert.equal(run.invoiceIds.length, 1)
    return InvoiceDetail.parse(await (await ok(await olivia(`/invoices/${run.invoiceIds[0]}`))).json())
  }

  const resend = (id: string, body: object = {}) => olivia(`/invoices/${id}/deliveries`, { method: "POST", body })
  const history = async (id: string) => InvoiceDeliveryHistory.parse(await (await ok(await olivia(`/invoices/${id}/deliveries`))).json()).items
  const detailOf = async (id: string) => InvoiceDetail.parse(await (await ok(await olivia(`/invoices/${id}`))).json())
  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return (await response.json()) as { detail: string; errors?: Array<{ path: string; message: string }> }
  }

  test("a project that maps no billing template e-mails nothing: the resend is a 409 that writes nothing, and the document was never delivered", async () => {
    const invoice = await issued()
    assert.equal(invoice.delivery, null)
    assert.equal((await refused(await resend(invoice.id), 409)).detail, "This project e-mails no invoices: map Invoice issued to a billing template in Settings › Message templates first")
    assert.deepEqual(await history(invoice.id), [])
  })

  test("with the rule, the office sends a document to the payer's address, answered sending; the list and the read carry it; a second send waits until the first has gone", async () => {
    await ok(await olivia(`/projects/${copenhagen}/notification-rules`, { method: "PUT", body: { rules: [{ event: "invoice-issued", templateId: template.id }] } }))
    const invoice = await issued()
    const before = sent.length
    const delivery = InvoiceDelivery.parse(await (await ok(await resend(invoice.id), 201)).json())
    assert.equal((await resend(invoice.id).then((response) => response.headers.get("location"))) ?? null, null, "an append names no Location")
    assert.deepEqual([delivery.trigger, delivery.status, delivery.recipient, delivery.requestedBy, delivery.contactId, delivery.reason], ["resend", "sending", "kontor@housing.example", a.users.olivia.id, null, null])
    assert.deepEqual(sent.slice(before, before + 1), [{ name: SEND_MESSAGE_QUEUE, data: { companyId: a.companyId, messageId: delivery.messageId } }])

    assert.equal((await detailOf(invoice.id)).delivery, "sending")
    const listed = Page(Invoice).parse(await (await ok(await olivia(`/invoices?customerId=${fx.customers.housing.id}`))).json())
    assert.equal(listed.items.find((item) => item.id === invoice.id)?.delivery, "sending")

    const again = await refused(await resend(invoice.id), 409)
    assert.equal(again.detail, `${invoice.label} is being sent; send it again once that delivery has been sent or has failed`)
    assert.equal((await history(invoice.id)).length, 1, "the refusal wrote nothing")

    // The worker sends it; then a contact person named takes the next one.
    await withCompany(pool.db, a.companyId, (tx) => tx.update(message).set({ status: "sent", sentAt: NOON, provider: "log", providerMessageId: "log-1" }).where(eq(message.id, delivery.messageId ?? "")))
    assert.equal((await detailOf(invoice.id)).delivery, "sent")
    const contact = await created(olivia, "/customer-contacts", await olivia(`/customers/${fx.customers.housing.id}/contacts`, { method: "POST", body: { name: "Bogholderi", role: "billing", email: "bogholderi@housing.example" } }), CustomerContact)
    const second = InvoiceDelivery.parse(await (await ok(await resend(invoice.id, { contactId: contact.id }), 201)).json())
    assert.deepEqual([second.recipient, second.contactId], ["bogholderi@housing.example", contact.id])
    const items = await history(invoice.id)
    assert.deepEqual(items.map((item) => [item.status, item.recipient, item.sentAt]), [
      ["sent", "kontor@housing.example", NOON.toISOString()],
      ["sending", "bogholderi@housing.example", null],
    ])
  })

  test("a payer with no address, or a contact person not the payer's, is refused and writes nothing; the viewer reads nothing and sends nothing", async () => {
    const invoice = await issued()
    const elsewhere = await created(olivia, "/customers", await olivia("/customers", { method: "POST", body: { kind: "organisation", name: "Nørrebro Erhverv" } }), Customer)
    const theirs = await created(olivia, "/customer-contacts", await olivia(`/customers/${elsewhere.id}/contacts`, { method: "POST", body: { name: "Bogholderi", role: "billing", email: "bogholderi@norrebro.example" } }), CustomerContact)
    const notTheirs = await refused(await resend(invoice.id, { contactId: theirs.id }), 400)
    assert.deepEqual(notTheirs.errors?.map((error) => error.path), ["contactId"])

    // The housing association's billing contact goes inactive and its own address goes: nowhere to send it.
    const contactsOf = await olivia(`/customers/${fx.customers.housing.id}/contacts`)
    for (const held of ((await contactsOf.json()) as { items: Array<{ id: string }> }).items) await ok(await olivia(`/customer-contacts/${held.id}`, { method: "PATCH", body: { status: "inactive" } }))
    await withCompany(pool.db, a.companyId, (tx) => tx.update(customer).set({ email: null }).where(eq(customer.id, fx.customers.housing.id)))
    try {
      const nowhere = await resend(invoice.id)
      assert.equal(nowhere.status, 409, JSON.stringify(await nowhere.clone().json()))
      assert.deepEqual(await history(invoice.id), [], "the refusal wrote nothing")
    } finally {
      await withCompany(pool.db, a.companyId, (tx) => tx.update(customer).set({ email: "kontor@housing.example" }).where(eq(customer.id, fx.customers.housing.id)))
    }

    assert.equal((await viewer(`/invoices/${invoice.id}/deliveries`)).status, 403)
    assert.equal((await viewer(`/invoices/${invoice.id}/deliveries`, { method: "POST", body: {} })).status, 403)
    assert.equal((await olivia("/invoices/01a0d3a5-e5e0-7000-8000-0000000000ff/deliveries")).status, 404)
    assert.equal((await resend(invoice.id, { status: "sent" })).status, 400, "a member the server owns")
  })
})
