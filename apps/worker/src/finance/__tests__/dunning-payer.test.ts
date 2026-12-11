// The legal cap across a payer's invoices (renteloven § 9 b, stk. 2, 2. and
// 3. pkt.; #291 C17), against Postgres on a database of this file's own.
// Anna owes three invoices issued by three runs, two due the same day, and
// the policy charges a fee on each of its three steps. Every letter goes —
// nine in all — but the fees stop at three in her one continuous period in
// arrears, never two within ten days of each other, whichever invoice they
// are on. Once she has paid everything and falls behind on a fourth invoice,
// a new period begins and its first reminder charges a fee again. Skipped
// with the reason when the database URLs are unset, failed under
// `REQUIRE_DATABASE`.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { createDb, type Database, type Tx } from "@waste/db/client"
import { recordBillableEvent } from "@waste/db/commands/billable-writes"
import { runBilling, type Transact } from "@waste/db/commands/billing-runs"
import { newId } from "@waste/db/ids"
import { migrateDatabase } from "@waste/db/migrate"
import { product } from "@waste/db/schema/catalogue"
import { customer } from "@waste/db/schema/customers"
import { dunningPolicy, dunningStep } from "@waste/db/schema/dunning"
import { invoice, invoiceReminder, payment, paymentAllocation } from "@waste/db/schema/finance"
import { messageTemplate } from "@waste/db/schema/messaging"
import { withCompany } from "@waste/db/tenant"
import { addDays } from "@waste/domain/days"
import type { BillableEventDraft } from "@waste/domain/finance/from-event"
import { and, asc, eq } from "drizzle-orm"

import { jobContext } from "../../__tests__/context"
import { createTestDatabase, rolesUnderTest, testDatabaseName, withDatabaseName } from "../../__tests__/database"
import { seedFinanceTenant, testId, type FinanceTenant } from "../../__tests__/finance-tenant"
import { runDunning } from "../dunning"

const roles = rolesUnderTest()

/** 09:23 on Copenhagen's clock, winter or summer: past the sweep's hour. */
const morningOf = (day: string) => new Date(`${day}T07:23:00Z`)

describe("finance.dunning's fees across a payer's invoices against Postgres", { skip: roles.skip }, () => {
  const name = testDatabaseName("dunning-payer")
  let api: Database
  let worker: Database
  let admin: Database
  let tenant: FinanceTenant
  const fee = testId()

  const context = (now: Date) => jobContext({ api, worker, now: () => now, log: () => undefined, send: async () => null })
  const inCompany = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => withCompany(api.db, tenant.companyId, work)
  const scope = () => ({ companyId: tenant.companyId, projectId: tenant.projects.copenhagen.id })

  const charge = async (serviceDate: string) => {
    const draft: BillableEventDraft = {
      kind: "manual",
      serviceDate,
      agreementId: tenant.agreements.anna.id,
      subscriptionId: null,
      productId: tenant.products.residual.id,
      quantity: 1,
      price: { priceListRowId: null, unitPriceMinor: 8_000, netMinor: 8_000, vatPercent: 25, vatMinor: 2_000, currency: "DKK" },
      blockReason: null,
      links: { routeId: null, pickupId: null, ticketId: null, reversesEventId: null, proofId: null, visitId: null, unloadId: null, scaleTicketLineId: null, reminderId: null },
    }
    await inCompany((tx) => recordBillableEvent(tx, { ...scope(), draft, overrideReason: "Agreed by phone", note: null, createdBy: tenant.users.olivia.id, sourceEventId: null, newId }))
  }
  const bill = async (periodFrom: string, periodTo: string, on: string) => {
    const transact: Transact = (work) => withCompany(api.db, tenant.companyId, work)
    await runBilling(transact, { ...scope(), periodFrom, periodTo, note: null, requestedBy: null, newId, now: () => new Date(`${on}T10:00:00Z`) })
  }
  const sweepDays = async (from: string, to: string) => {
    for (let day = from; day <= to; day = addDays(day, 1)) await runDunning(context(morningOf(day)))
  }
  const annasInvoices = () => inCompany((tx) => tx.select({ id: invoice.id, dueOn: invoice.dueOn, grossMinor: invoice.grossMinor }).from(invoice).where(and(eq(invoice.companyId, tenant.companyId), eq(invoice.customerId, tenant.customers.anna.id), eq(invoice.kind, "invoice"))).orderBy(asc(invoice.dueOn), asc(invoice.id)))
  const annasReminders = () =>
    inCompany((tx) =>
      tx
        .select({ invoiceId: invoiceReminder.invoiceId, position: invoiceReminder.position, remindedOn: invoiceReminder.remindedOn, feeMinor: invoiceReminder.feeMinor })
        .from(invoiceReminder)
        .innerJoin(invoice, and(eq(invoice.companyId, invoiceReminder.companyId), eq(invoice.id, invoiceReminder.invoiceId)))
        .where(and(eq(invoiceReminder.companyId, tenant.companyId), eq(invoice.customerId, tenant.customers.anna.id)))
        .orderBy(asc(invoiceReminder.remindedOn), asc(invoiceReminder.invoiceId)),
    )

  before(async () => {
    admin = createDb(roles.adminUrl, { max: 1 })
    await createTestDatabase(admin, name)
    await migrateDatabase(withDatabaseName(roles.adminUrl, name))
    api = createDb(withDatabaseName(roles.apiUrl, name), { max: 4 })
    worker = createDb(withDatabaseName(roles.workerUrl, name), { max: 2 })
    tenant = await seedFinanceTenant(api)
    // Three invoices of Anna's from three runs: two issued on 5 September (due 5 October), one on the 20th (due 20 October).
    await charge("2026-09-02")
    await charge("2026-09-04")
    await charge("2026-09-10")
    await bill("2026-09-01", "2026-09-03", "2026-09-05")
    await bill("2026-09-04", "2026-09-04", "2026-09-05")
    await bill("2026-09-05", "2026-09-15", "2026-09-20")
    const templateId = testId()
    await inCompany(async (tx) => {
      await tx.update(customer).set({ email: "anna@anna.example" }).where(eq(customer.id, tenant.customers.anna.id))
      await tx.insert(product).values({ id: fee, ...scope(), name: "Reminder fee", kind: "additional-service", status: "active", unit: "job", vatPercent: 0 })
      await tx.insert(messageTemplate).values({ id: templateId, ...scope(), name: "Reminder", purpose: "billing", channel: "email", subject: "Reminder: {{invoiceNumber}}", body: "{{amountOwed}} is owed; fee {{reminderFee}}.", status: "active" })
      const policyId = testId()
      await tx.insert(dunningPolicy).values({ id: policyId, ...scope(), appliesFrom: "2026-09-01", feeProductId: fee })
      await tx.insert(dunningStep).values([7, 17, 27].map((daysOverdue, index) => ({ ...scope(), policyId, position: index + 1, daysOverdue, templateId, feeMinor: 10_000 })))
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

  test("sends every letter of three invoices, but charges at most three fees in the period, ten days apart, whichever invoice they are on", async () => {
    const invoices = await annasInvoices()
    assert.deepEqual(invoices.map((row) => row.dueOn), ["2026-10-05", "2026-10-05", "2026-10-20"])
    await sweepDays("2026-10-06", "2026-11-30")
    const reminders = await annasReminders()
    assert.equal(reminders.length, 9, "three letters for each of three invoices")
    const charged = reminders.filter((reminder) => reminder.feeMinor > 0)
    assert.equal(charged.length, 3, JSON.stringify(reminders))
    for (const [index, reminder] of charged.entries()) {
      const before = charged[index - 1]
      if (before !== undefined) assert.ok(addDays(before.remindedOn, 10) <= reminder.remindedOn, `${before.remindedOn} then ${reminder.remindedOn}`)
    }
    // The two invoices due the same day are reminded the same day: one letter carries the fee, the other none.
    const firstDay = reminders.filter((reminder) => reminder.remindedOn === "2026-10-12")
    assert.equal(firstDay.length, 2)
    assert.deepEqual(firstDay.map((reminder) => reminder.feeMinor).sort((a, b) => a - b), [0, 10_000])
    assert.ok(charged.every((reminder) => reminder.remindedOn <= "2026-11-01"), "no fee after the third, on any invoice")
  })

  test("a payer who paid everything and then falls behind begins a new period, whose first reminder charges a fee", async () => {
    const owed = await annasInvoices()
    const paymentId = testId()
    await inCompany(async (tx) => {
      const amountMinor = owed.reduce((sum, row) => sum + row.grossMinor, 0)
      await tx.insert(payment).values({ id: paymentId, ...scope(), customerId: tenant.customers.anna.id, amountMinor, currency: "DKK", paidOn: "2026-12-05", source: "manual", recordedBy: tenant.users.olivia.id })
      await tx.insert(paymentAllocation).values(owed.map((row) => ({ ...scope(), paymentId, invoiceId: row.id, amountMinor: row.grossMinor, reversesAllocationId: null, recordedBy: tenant.users.olivia.id, recordedAt: new Date("2026-12-05T10:00:00Z") })))
    })
    // A fourth invoice, issued on 12 December and due 11 January.
    await charge("2026-12-10")
    await bill("2026-12-06", "2026-12-11", "2026-12-12")
    const fourth = (await annasInvoices()).find((row) => !owed.some((paid) => paid.id === row.id))
    assert.equal(fourth?.dueOn, "2027-01-11")
    await sweepDays("2027-01-12", "2027-01-20")
    const reminders = (await annasReminders()).filter((reminder) => reminder.invoiceId === fourth?.id)
    assert.deepEqual(
      reminders.map((reminder) => [reminder.position, reminder.remindedOn, reminder.feeMinor]),
      [[1, "2027-01-18", 10_000]],
    )
  })
})
