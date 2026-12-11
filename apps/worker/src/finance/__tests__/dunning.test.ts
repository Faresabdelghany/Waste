// The dunning sweep against Postgres (#291 C17), on a database of this
// file's own, since the sweep crosses every company (database.ts): September
// billed on the first of October, due on the 31st, then a policy of two
// steps — seven days past due without a fee, seventeen days past with the
// cap's fee. Before eight on the project's clock nothing is sent; on the
// seventh of November Anna's invoice is reminded once, however often the
// sweep runs, and the housing association's, with no address, is refused,
// logged and left to the next run; on the seventeenth the second reminder
// charges its fee as a `reminder-fee` Billable Event at no VAT on Anna's
// agreement, ready for the next run; after the last step nothing more. A
// project with no policy is never read. Skipped with the reason when the
// database URLs are unset, failed under `REQUIRE_DATABASE`.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { createDb, type Database, type Tx } from "@waste/db/client"
import { recordBillableEvent } from "@waste/db/commands/billable-writes"
import { newId } from "@waste/db/ids"
import { migrateDatabase } from "@waste/db/migrate"
import { product } from "@waste/db/schema/catalogue"
import { customer } from "@waste/db/schema/customers"
import { dunningPolicy, dunningStep } from "@waste/db/schema/dunning"
import { billableEvent, invoice, invoiceReminder } from "@waste/db/schema/finance"
import { message, messageTemplate } from "@waste/db/schema/messaging"
import { eventOf, eventsFrom } from "@waste/db/shapes/billable-events"
import { withCompany } from "@waste/db/tenant"
import { REMINDER_FEE_CAPS } from "@waste/domain/finance/dunning"
import type { BillableEventDraft } from "@waste/domain/finance/from-event"
import { and, asc, eq } from "drizzle-orm"
import type { Job } from "pg-boss"

import { jobContext } from "../../__tests__/context"
import { createTestDatabase, rolesUnderTest, testDatabaseName, withDatabaseName } from "../../__tests__/database"
import { seedFinanceTenant, testId, type FinanceTenant } from "../../__tests__/finance-tenant"
import { dunningJob, runDunning } from "../dunning"
import { runScheduledBilling, type RunBillingData } from "../run-billing"

const roles = rolesUnderTest()

const FIRST_OF_OCTOBER = new Date("2026-10-01T12:00:00Z")
/** 07:00 on Copenhagen's clock (CET): before the sweep's hour. */
const SEVENTH_EARLY = new Date("2026-11-07T06:23:00Z")
/** 09:23 on Copenhagen's clock. */
const SEVENTH = new Date("2026-11-07T08:23:00Z")
const SEVENTEENTH = new Date("2026-11-17T08:23:00Z")
const LATER = new Date("2026-12-20T08:23:00Z")

describe("finance.dunning against Postgres", { skip: roles.skip }, () => {
  const name = testDatabaseName("dunning")
  let api: Database
  let worker: Database
  let admin: Database
  let tenant: FinanceTenant
  const lines: string[] = []
  const fee = testId()
  const firstTemplate = testId()
  const secondTemplate = testId()

  const context = (now: Date) => jobContext({ api, worker, now: () => now, log: (line) => void lines.push(line), send: async () => null })
  const sweep = async (now: Date) => (await runDunning(context(now))).filter((outcome) => outcome.companyId === tenant.companyId)
  const inCompany = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => withCompany(api.db, tenant.companyId, work)

  before(async () => {
    admin = createDb(roles.adminUrl, { max: 1 })
    await createTestDatabase(admin, name)
    await migrateDatabase(withDatabaseName(roles.adminUrl, name))
    api = createDb(withDatabaseName(roles.apiUrl, name), { max: 4 })
    worker = createDb(withDatabaseName(roles.workerUrl, name), { max: 2 })
    tenant = await seedFinanceTenant(api)
    const scope = { companyId: tenant.companyId, projectId: tenant.projects.copenhagen.id }
    const charge = async (agreementId: string, unitPriceMinor: number) => {
      const draft: BillableEventDraft = {
        kind: "manual",
        serviceDate: "2026-09-14",
        agreementId,
        subscriptionId: null,
        productId: tenant.products.residual.id,
        quantity: 1,
        price: { priceListRowId: null, unitPriceMinor, netMinor: unitPriceMinor, vatPercent: 25, vatMinor: unitPriceMinor / 4, currency: "DKK" },
        blockReason: null,
        links: { routeId: null, pickupId: null, ticketId: null, reversesEventId: null, proofId: null, visitId: null, unloadId: null, scaleTicketLineId: null, reminderId: null },
      }
      await inCompany((tx) => recordBillableEvent(tx, { ...scope, draft, overrideReason: "Agreed by phone", note: null, createdBy: tenant.users.olivia.id, sourceEventId: null, newId }))
    }
    await charge(tenant.agreements.anna.id, 8_000)
    await charge(tenant.agreements.housing.id, 40_000)
    const job: Job<RunBillingData> = { id: testId(), name: runScheduledBilling.queue, data: { projectId: null, on: null }, expireInSeconds: 900, heartbeatSeconds: null, signal: new AbortController().signal }
    await runScheduledBilling.handler([job], context(FIRST_OF_OCTOBER))
    await inCompany(async (tx) => {
      await tx.update(customer).set({ email: "anna@anna.example" }).where(eq(customer.id, tenant.customers.anna.id))
      await tx.update(customer).set({ email: null, phone: null }).where(eq(customer.id, tenant.customers.housing.id))
      await tx.insert(product).values({ id: fee, ...scope, name: "Reminder fee", kind: "additional-service", status: "active", unit: "job", vatPercent: 0 })
      await tx.insert(messageTemplate).values([
        { id: firstTemplate, ...scope, name: "First reminder", purpose: "billing", channel: "email", subject: "Reminder: {{invoiceNumber}}", body: "{{invoiceNumber}} was due {{invoiceDueDate}}; {{amountOwed}} is owed.", status: "active" },
        { id: secondTemplate, ...scope, name: "Second reminder", purpose: "billing", channel: "email", subject: "Second reminder: {{invoiceNumber}}", body: "{{amountOwed}} is owed, and a fee of {{reminderFee}}.", status: "active" },
      ])
      const policyId = testId()
      await tx.insert(dunningPolicy).values({ id: policyId, ...scope, appliesFrom: "2026-10-01", feeProductId: fee })
      await tx.insert(dunningStep).values([
        { ...scope, policyId, position: 1, daysOverdue: 7, templateId: firstTemplate, feeMinor: 0 },
        { ...scope, policyId, position: 2, daysOverdue: 17, templateId: secondTemplate, feeMinor: REMINDER_FEE_CAPS.DKK.feeMaxMinor },
      ])
    })
  })
  after(async () => {
    await api?.close()
    await worker?.close()
    try {
      await admin.sql.unsafe(`drop database if exists "${name}" with (force)`)
    } finally {
      await admin.close()
    }
  })

  const invoiceOf = async (customerId: string) => (await inCompany((tx) => tx.select({ id: invoice.id, dueOn: invoice.dueOn, number: invoice.number }).from(invoice).where(and(eq(invoice.companyId, tenant.companyId), eq(invoice.customerId, customerId)))))[0]
  const remindersOf = (invoiceId: string) => inCompany((tx) => tx.select().from(invoiceReminder).where(and(eq(invoiceReminder.companyId, tenant.companyId), eq(invoiceReminder.invoiceId, invoiceId))).orderBy(asc(invoiceReminder.position)))
  const messageOf = async (id: string) => (await inCompany((tx) => tx.select({ subject: message.subject, body: message.body, purpose: message.purpose, sourceEventId: message.sourceEventId }).from(message).where(eq(message.id, id))))[0]

  test("is scheduled hourly off the hour, retried by the next hour", () => {
    assert.equal(dunningJob.queue, "finance.dunning")
    assert.equal(dunningJob.schedule, "23 * * * *")
    assert.deepEqual(dunningJob.queueOptions, { retryLimit: 0, deleteAfterSeconds: 86_400 })
  })

  test("sends nothing before eight on the project's clock, nor before an invoice's first step is due", async () => {
    assert.deepEqual(await sweep(SEVENTH_EARLY), [])
    const [early] = await sweep(new Date("2026-11-06T08:23:00Z"))
    assert.equal(early.reminded, 0)
    assert.equal((await remindersOf((await invoiceOf(tenant.customers.anna.id)).id)).length, 0)
  })

  test("reminds an overdue invoice of its first step once however often it runs, and leaves one it cannot reach to the next run", async () => {
    const anna = await invoiceOf(tenant.customers.anna.id)
    assert.equal(anna.dueOn, "2026-10-31")
    const [first] = await sweep(SEVENTH)
    assert.deepEqual([first.reminded, first.fees, first.refused], [1, 0, 1])
    const housing = await invoiceOf(tenant.customers.housing.id)
    assert.ok(lines.some((line) => line.includes(`invoice ${housing.id} not reminded on 2026-11-07`)), lines.join("\n"))
    const [again] = await sweep(SEVENTH)
    assert.deepEqual([again.reminded, again.refused], [0, 1], "Anna's is not reminded twice; the housing association's is tried again")

    const [reminder] = await remindersOf(anna.id)
    assert.deepEqual([reminder.position, reminder.remindedOn, reminder.outstandingMinor, reminder.currency, reminder.feeMinor], [1, "2026-11-07", 10_000, "DKK", 0])
    const sent = await messageOf(reminder.messageId)
    assert.deepEqual([sent.purpose, sent.sourceEventId], ["billing", reminder.id])
    assert.match(sent.body, /was due 2026-10-31; 100\.00 DKK is owed\./)
    assert.equal((await remindersOf((await invoiceOf(tenant.customers.housing.id)).id)).length, 0, "a refused message writes nothing")
  })

  test("the next step waits its days, then charges its fee within the cap as a reminder fee at no VAT on the invoice's agreement", async () => {
    const anna = await invoiceOf(tenant.customers.anna.id)
    assert.equal((await sweep(new Date("2026-11-16T08:23:00Z")))[0].reminded, 0)
    const [second] = await sweep(SEVENTEENTH)
    assert.deepEqual([second.reminded, second.fees], [1, 1])
    const [, reminder] = await remindersOf(anna.id)
    assert.deepEqual([reminder.position, reminder.remindedOn, reminder.feeMinor], [2, "2026-11-17", 10_000])
    assert.match((await messageOf(reminder.messageId)).body, /a fee of 100\.00 DKK/)

    const [row] = await inCompany((tx) => eventsFrom(tx, tenant.companyId).query.where(and(eq(billableEvent.companyId, tenant.companyId), eq(billableEvent.reminderId, reminder.id))))
    const event = eventOf(row)
    assert.deepEqual(
      [event.kind, event.status, event.agreementId, event.productId, event.serviceDate, event.netMinor, event.vatPercent, event.vatMinor, event.links.reminderId, event.createdBy, event.sourceEventId],
      ["reminder-fee", "ready", tenant.agreements.anna.id, fee, "2026-11-17", 10_000, 0, 0, reminder.id, null, null],
    )
  })

  test("after the last step nothing more is sent", async () => {
    const [late] = await sweep(LATER)
    assert.equal(late.reminded, 0)
    assert.equal((await remindersOf((await invoiceOf(tenant.customers.anna.id)).id)).length, 2)
  })
})
