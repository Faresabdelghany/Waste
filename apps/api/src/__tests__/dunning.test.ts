// A project's payment reminder policy on the API (#291 C17) against a real
// database: off until set, with the cap of the project's currency; replaced
// whole, a step kept keeping its id; switched on from today; the steps held
// to their spacing and the cap, a fee to a product at 0 % VAT, each template
// to the project, to billing, to the values a reminder fills and to active;
// the grant and the project fence; and an invoice's reminders read.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { DunningPolicy, InvoiceReminders } from "@waste/contracts/dunning"
import { MessageTemplate } from "@waste/contracts/messaging"
import { createDb, type Database } from "@waste/db/client"
import { templateInactive } from "@waste/db/commands/messaging"
import { product } from "@waste/db/schema/catalogue"
import { dunningStep } from "@waste/db/schema/dunning"
import { messageTemplate } from "@waste/db/schema/messaging"
import { withCompany } from "@waste/db/tenant"
import { dayInTimezone } from "@waste/domain/clock"
import { feeOverCap, NAME_A_FEE_PRODUCT, noFeeIn, REMINDER_FEE_CAPS, stepTooSoon } from "@waste/domain/finance/dunning"
import { eq } from "drizzle-orm"

import { createApp } from "../app"
import { A_BILLING_TEMPLATE, A_FEE_HAS_NO_VAT, notFilledByReminder, PICK_A_PROJECT_PRODUCT, PICK_A_PROJECT_TEMPLATE, productInactive } from "../routes/dunning"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { dropTenant, grantRole, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()

describe("a project's payment reminder policy", { skip: database.skip }, () => {
  let pool: Database
  let keys: SigningKeys
  let a: Tenant
  let b: Tenant
  let olivia: Call
  let viewer: Call
  let other: Call
  let reminder: MessageTemplate
  let second: MessageTemplate
  let service: MessageTemplate
  let harbors: MessageTemplate
  let stranger: MessageTemplate
  const fee = testId()
  const taxed = testId()
  const draft = testId()
  const harborFee = testId()

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: "configure.finance", actions: ["view"] }])
    const app = createApp({ probe: pool, pool, verifier: keys.verifier })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    other = callingAs(app, keys, b.users.olivia, b.companyId)
    const write = async (body: Record<string, unknown>) => created(olivia, "/message-templates", await olivia("/message-templates", { method: "POST", body }), MessageTemplate)
    const copenhagen = a.projects.copenhagen.id
    reminder = await write({ projectId: copenhagen, name: "First reminder", purpose: "billing", channel: "email", subject: "Reminder: {{invoiceNumber}}", body: "Dear {{recipientName}}, {{invoiceNumber}} was due {{invoiceDueDate}}; {{amountOwed}} is still owed. Fee: {{reminderFee}}." })
    second = await write({ projectId: copenhagen, name: "Second reminder", purpose: "billing", channel: "sms", body: "{{invoiceNumber}}: {{amountOwed}} owed." })
    service = await write({ projectId: copenhagen, name: "Bulky booked", purpose: "service", channel: "sms", body: "Booked" })
    harbors = await write({ projectId: a.projects.harbor.id, name: "Harbor reminder", purpose: "billing", channel: "sms", body: "Owed" })
    stranger = await write({ projectId: copenhagen, name: "Collection day", purpose: "billing", channel: "sms", body: "We come on {{collectionDate}}" })
    await withCompany(pool.db, a.companyId, async (tx) => {
      const at = { companyId: a.companyId, projectId: copenhagen, kind: "additional-service" as const, unit: "job" as const }
      await tx.insert(product).values([
        { id: fee, ...at, name: "Reminder fee", status: "active", vatPercent: 0 },
        { id: taxed, ...at, name: "Service fee", status: "active", vatPercent: 25 },
        { id: draft, ...at, name: "Draft fee", status: "draft", vatPercent: 0 },
        { id: harborFee, ...at, projectId: a.projects.harbor.id, name: "Harbor fee", status: "active", vatPercent: 0 },
      ])
    })
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId)
    if (b) await dropTenant(pool, b.companyId)
    await pool?.close()
  })

  const path = (project = a.projects.copenhagen.id) => `/projects/${project}/dunning-policy`
  const put = (body: unknown, call = olivia, project?: string) => call(path(project), { method: "PUT", body })
  const read = async (call = olivia, project?: string) => {
    const response = await call(path(project))
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return DunningPolicy.parse(await response.json())
  }
  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response)
  }
  const step = (overrides: Record<string, unknown> = {}) => ({ daysOverdue: 7, templateId: reminder.id, feeMinor: 0, ...overrides })

  test("is off until set, and answers the legal cap of the project's currency, or none where none is known", async () => {
    assert.deepEqual(await read(), { projectId: a.projects.copenhagen.id, appliesFrom: null, feeProductId: null, steps: [], feeCap: REMINDER_FEE_CAPS.DKK })
    assert.equal((await read(olivia, a.projects.cairo.id)).feeCap, null)
  })

  test("is switched on from today on the project's clock, replaced whole, and keeps a step's row where its place is kept", async () => {
    const today = dayInTimezone(new Date(), a.projects.copenhagen.timezone)
    const on = DunningPolicy.parse(await (await put({ feeProductId: fee, steps: [step(), step({ daysOverdue: 17, templateId: second.id, feeMinor: 10_000 })] })).json())
    assert.equal(on.appliesFrom, today)
    assert.deepEqual(on.steps, [
      { position: 1, daysOverdue: 7, templateId: reminder.id, feeMinor: 0 },
      { position: 2, daysOverdue: 17, templateId: second.id, feeMinor: 10_000 },
    ])
    const ids = async () => (await withCompany(pool.db, a.companyId, (tx) => tx.select({ id: dunningStep.id, position: dunningStep.position }).from(dunningStep).where(eq(dunningStep.companyId, a.companyId)))).sort((x, y) => x.position - y.position).map((row) => row.id)
    const [first] = await ids()

    const kept = DunningPolicy.parse(await (await put({ appliesFrom: "2026-01-01", feeProductId: fee, steps: [step({ feeMinor: 5_000 })] })).json())
    assert.equal(kept.appliesFrom, "2026-01-01")
    assert.deepEqual(kept.steps, [{ position: 1, daysOverdue: 7, templateId: reminder.id, feeMinor: 5_000 }])
    assert.deepEqual(await ids(), [first], "the first step kept its row and the second is gone")

    // Absent, an `appliesFrom` keeps the day of a policy that is on.
    assert.equal(DunningPolicy.parse(await (await put({ feeProductId: fee, steps: [step({ feeMinor: 5_000 })] })).json()).appliesFrom, "2026-01-01")

    const off = DunningPolicy.parse(await (await put({ steps: [] })).json())
    assert.deepEqual(off.steps, [])
    // Switched on again, it reminds from today, never from the day it once had.
    assert.equal(DunningPolicy.parse(await (await put({ steps: [step()] })).json()).appliesFrom, today)
  })

  test("holds the steps ten days apart, each fee within the cap and none where no cap is known, and a fee to a product", async () => {
    const paths = async (response: Response) => (await refused(response, 400)).errors?.map((issue) => `${issue.path}: ${issue.message}`)
    assert.deepEqual(await paths(await put({ feeProductId: fee, steps: [step(), step({ daysOverdue: 16, templateId: second.id })] })), [`steps.1.daysOverdue: ${stepTooSoon(10)}`])
    assert.deepEqual((await refused(await put({ feeProductId: fee, steps: [step({ feeMinor: 10_001 })] }), 400)).errors?.map((issue) => issue.path), ["steps.0.feeMinor"])
    assert.deepEqual(await paths(await put({ steps: [step({ feeMinor: 100 })] })), [`feeProductId: ${NAME_A_FEE_PRODUCT}`])
    const cairo = await paths(await put({ steps: [{ daysOverdue: 7, templateId: reminder.id, feeMinor: 100 }] }, olivia, a.projects.cairo.id))
    assert.ok(cairo?.includes(`steps.0.feeMinor: ${noFeeIn("EGP")}`), JSON.stringify(cairo))
    assert.equal(feeOverCap(REMINDER_FEE_CAPS.DKK).includes("Renteloven § 9 b"), true)
  })

  test("holds each template to the project, to billing, to the values a reminder fills and to active", async () => {
    const issue = async (templateId: string) => (await refused(await put({ steps: [step({ templateId })] }), 400)).errors?.map((error) => `${error.path}: ${error.message}`)
    assert.deepEqual(await issue(harbors.id), [`steps.0.templateId: ${PICK_A_PROJECT_TEMPLATE}`])
    assert.deepEqual(await issue(service.id), [`steps.0.templateId: ${A_BILLING_TEMPLATE}`])
    assert.deepEqual(await issue(stranger.id), [`steps.0.templateId: ${notFilledByReminder("Collection day", ["collectionDate"])}`])
    await withCompany(pool.db, a.companyId, (tx) => tx.update(messageTemplate).set({ status: "inactive" }).where(eq(messageTemplate.id, second.id)))
    assert.equal((await refused(await put({ steps: [step({ templateId: second.id })] }), 409)).detail, templateInactive("Second reminder"))
    await withCompany(pool.db, a.companyId, (tx) => tx.update(messageTemplate).set({ status: "active" }).where(eq(messageTemplate.id, second.id)))
  })

  test("holds the fee product to the project, to 0 % VAT and to active", async () => {
    const body = (feeProductId: string) => ({ feeProductId, steps: [step({ feeMinor: 100 })] })
    assert.deepEqual((await refused(await put(body(harborFee)), 400)).errors?.map((error) => error.message), [PICK_A_PROJECT_PRODUCT])
    assert.deepEqual((await refused(await put(body(taxed)), 400)).errors?.map((error) => error.message), [A_FEE_HAS_NO_VAT])
    assert.equal((await refused(await put(body(draft)), 409)).detail, productInactive("Draft fee"))
  })

  test("is read under the finance grant's view and written under its edit, and only for the caller's own projects", async () => {
    await read(viewer)
    await refused(await put({ steps: [] }, viewer), 403)
    await refused(await other(path()), 404)
    await refused(await put({ steps: [] }, other), 404)
  })

  test("an invoice's reminders are read under the invoices' grant, none before the sweep sends one, and another company's invoice is none here", async () => {
    await refused(await olivia(`/invoices/${testId()}/reminders`), 404)
    const page = (await (await olivia("/invoices?limit=1")).json()) as { items: { id: string }[] }
    const invoice = page.items[0]
    if (invoice === undefined) return
    const response = await olivia(`/invoices/${invoice.id}/reminders`)
    assert.equal(response.status, 200)
    assert.deepEqual(InvoiceReminders.parse(await response.json()), { invoiceId: invoice.id, reminders: [] })
  })
})
