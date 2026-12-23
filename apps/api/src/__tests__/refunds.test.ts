// Refunds of a payer's credit on the wire (#429): a refund draws on one
// payment's remainder or on what a credit note leaves owing once its invoice
// is paid, never more than that source holds — two refunds racing for one
// credit included — and a match it paid back out of is not reversed under it.
// It is undone by its reversal, once, until a bank statement's outgoing line
// naming it pays it out; it raises its payer's statement toward zero on a line
// of its own.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { BillingRunDetail } from "@waste/contracts/billing"
import { Invoice, InvoiceDetail } from "@waste/contracts/invoices"
import { BankLinesResult, CustomerStatement, PaymentDetail } from "@waste/contracts/payments"
import { CustomerRefundable, ONE_SOURCE, Refund } from "@waste/contracts/refunds"
import { createDb, type Database } from "@waste/db/client"
import { bankFileOf } from "@waste/domain/finance/payments"

import { createApp } from "../app"
import { refundedFromMatch, remainsOnly } from "../routes/payments"
import { AN_INVOICE_IS_NOT_REFUNDED, creditNoteHoldsOnly, NOT_A_PAYMENT, notAfter, notBefore, PAID_OUT_IS_NOT_REVERSED, paymentHoldsOnly, REFUND_ALREADY_REVERSED } from "../routes/refunds"
import { seedBilling, type BillingFixtures } from "./billing-fixtures"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { seedExecution } from "./execution-fixtures"
import { readProblem } from "./read-problem"
import { seedFleet, seedPlanning } from "./scheme-fixtures"
import { dropTenant, seedTenant, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the refunds, payments and invoices, which `wms_api` may not delete. */
const owner = ownerUnderTest()

/** Noon on the fixtures' Monday: "today" on Copenhagen's clock is 2026-10-05. */
const NOON = new Date("2026-10-05T12:00:00Z")
const TODAY = "2026-10-05"

describe("refunds of a payer's credit (#429)", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  let fx: BillingFixtures
  let olivia: Call
  let viewer: Call
  let copenhagen: string
  let harbor: string

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    copenhagen = a.projects.copenhagen.id
    harbor = a.projects.harbor.id
    const ex = await seedExecution(pool, a, await seedFleet(pool, a, await seedPlanning(pool, a)))
    fx = await seedBilling(pool, a, ex)
    olivia = callingAs(createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON }), keys, a.users.olivia, a.companyId)
    viewer = callingAs(createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON }), keys, a.users.viewer, a.companyId)
  })

  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  async function ok(response: Response, status = 200): Promise<Response> {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return response
  }
  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response)
  }
  const paymentRead = async (id: string) => PaymentDetail.parse(await (await ok(await olivia(`/payments/${id}`))).json())
  const refundRead = async (id: string) => Refund.parse(await (await ok(await olivia(`/refunds/${id}`))).json())
  const refundable = async (customerId: string) => CustomerRefundable.parse(await (await ok(await olivia(`/customers/${customerId}/refundable`))).json())
  const refund = async (body: Record<string, unknown>) => await created(olivia, "/refunds", await olivia("/refunds", { method: "POST", body: { refundedOn: TODAY, reason: "overpaid", ...body } }), Refund)
  const reverse = (id: string) => olivia(`/refunds/${id}/reverse`, { method: "POST" })

  /** A payment of Anna's, unmatched: all of it her credit. */
  const credit = async (amountMinor: number) =>
    await created(olivia, "/payments", await olivia("/payments", { method: "POST", body: { projectId: copenhagen, customerId: fx.customers.anna.id, amountMinor, currency: "DKK", paidOn: TODAY } }), PaymentDetail)

  async function invoiced(unitPriceMinor = 40_000): Promise<Invoice> {
    await ok(await olivia("/billable-events", { method: "POST", body: { projectId: copenhagen, agreementId: fx.agreements.anna.id, productId: fx.products.residual.id, quantity: 1, serviceDate: TODAY, unitPriceMinor, overrideReason: "Agreed by phone" } }), 201)
    const run = await created(olivia, "/billing-runs", await olivia("/billing-runs", { method: "POST", body: { projectId: copenhagen, periodFrom: TODAY, periodTo: TODAY } }), BillingRunDetail)
    assert.equal(run.invoiceIds.length, 1, "one payer, one document")
    return InvoiceDetail.parse(await (await ok(await olivia(`/invoices/${run.invoiceIds[0]}`))).json())
  }

  test("a refund draws on a payment's remainder, at most what it holds, and the payment reads what was refunded; an allocation is held to what is left", async () => {
    const payment = await credit(50_000)
    assert.ok((await refundable(fx.customers.anna.id)).sources.some((source) => source.source === "payment" && source.id === payment.id && source.refundableMinor === 50_000))

    const paidBack = await refund({ paymentId: payment.id, amountMinor: 20_000, payeeName: "Anna Jensen", payeeAccount: "5470-0001234567", note: "Paid twice in September" })
    assert.match(paidBack.label, /^RF-\d+$/)
    assert.deepEqual(
      [paidBack.source, paidBack.paymentId, paidBack.creditNoteId, paidBack.customerId, paidBack.projectId, paidBack.currency, paidBack.status, paidBack.paidOutOn, paidBack.reversal],
      ["payment", payment.id, null, fx.customers.anna.id, copenhagen, "DKK", "recorded", null, null],
      "the refund takes its payer, project and currency from its source",
    )
    const after = await paymentRead(payment.id)
    assert.deepEqual([after.amountMinor, after.allocatedMinor, after.refundedMinor, after.unallocatedMinor], [50_000, 0, 20_000, 30_000], "the payment is never edited; what it has left is")

    assert.equal((await refused(await olivia("/refunds", { method: "POST", body: { paymentId: payment.id, amountMinor: 30_001, refundedOn: TODAY, reason: "overpaid" } }), 409)).detail, paymentHoldsOnly(30_000, "DKK"))
    const invoice = await invoiced(50_000)
    assert.equal((await refused(await olivia(`/payments/${payment.id}/allocations`, { method: "POST", body: { invoiceId: invoice.id, amountMinor: 30_001 } }), 409)).detail, remainsOnly(30_000, "DKK"))

    const listed = (await (await ok(await olivia(`/refunds?paymentId=${payment.id}`))).json()) as { items: unknown[] }
    assert.deepEqual(listed.items.map((item) => Refund.parse(item).id), [paidBack.id])
  })

  test("a refund names one source of the caller's projects, an invoice is refused as a credit note, and it is paid out between its source's day and the project's today", async () => {
    const payment = await credit(10_000)
    const invoice = await invoiced()
    const body = { amountMinor: 1_000, refundedOn: TODAY, reason: "overpaid" }
    const errors = async (extra: Record<string, unknown>) => (await refused(await olivia("/refunds", { method: "POST", body: { ...body, ...extra } }), 400)).errors
    assert.deepEqual(await errors({}), [{ path: "paymentId", message: ONE_SOURCE }])
    assert.deepEqual(await errors({ paymentId: payment.id, creditNoteId: invoice.id }), [{ path: "creditNoteId", message: ONE_SOURCE }])
    assert.deepEqual(await errors({ creditNoteId: invoice.id }), [{ path: "creditNoteId", message: AN_INVOICE_IS_NOT_REFUNDED }])
    assert.deepEqual(await errors({ paymentId: invoice.id }), [{ path: "paymentId", message: NOT_A_PAYMENT }])
    assert.deepEqual(await errors({ paymentId: payment.id, refundedOn: "2026-10-04" }), [{ path: "refundedOn", message: notBefore(TODAY) }])
    assert.deepEqual(await errors({ paymentId: payment.id, refundedOn: "2026-10-06" }), [{ path: "refundedOn", message: notAfter(TODAY) }])
    assert.equal((await errors({ paymentId: payment.id, payeeAccount: "not an account" }))?.[0]?.path, "payeeAccount")
    assert.equal((await errors({ paymentId: payment.id, status: "paid-out" }))?.[0]?.path, "status", "the server owns the status")
  })

  test("two refunds racing for one credit: one is recorded, the other is told what is left", async () => {
    const payment = await credit(10_000)
    const body = { paymentId: payment.id, amountMinor: 7_000, refundedOn: TODAY, reason: "paid-twice" }
    const answers = await Promise.all([olivia("/refunds", { method: "POST", body }), olivia("/refunds", { method: "POST", body })])
    assert.deepEqual(answers.map((response) => response.status).sort(), [201, 409])
    const loser = answers.find((response) => response.status === 409)
    assert.equal((await readProblem(loser as Response)).detail, paymentHoldsOnly(3_000, "DKK"))
    assert.equal((await paymentRead(payment.id)).refundedMinor, 7_000)
  })

  test("a credit note leaves what its paid invoice was overpaid to refund, a match a refund paid back out of is not reversed under it, and a reversal gives the credit back, once", async () => {
    const invoice = await invoiced()
    const paid = await created(
      olivia,
      "/payments",
      await olivia("/payments", { method: "POST", body: { projectId: copenhagen, amountMinor: invoice.grossMinor, currency: "DKK", paidOn: TODAY, invoiceId: invoice.id } }),
      PaymentDetail,
    )
    assert.equal(paid.unallocatedMinor, 0, "all of it pays the invoice")
    const creditNote = InvoiceDetail.parse(await (await ok(await olivia(`/invoices/${invoice.id}/credit-notes`, { method: "POST", body: { reason: "duplicate", lines: "all" } }), 201)).json())
    const held = (await refundable(fx.customers.anna.id)).sources.find((source) => source.id === creditNote.id)
    assert.deepEqual([held?.source, held?.label, held?.refundableMinor], ["credit-note", creditNote.label, invoice.grossMinor], "credited in full once paid: all of it is the payer's")

    const paidBack = await refund({ creditNoteId: creditNote.id, amountMinor: invoice.grossMinor - 1_000, reason: "credited" })
    assert.deepEqual([paidBack.source, paidBack.creditNoteId, paidBack.customerId], ["credit-note", creditNote.id, fx.customers.anna.id])
    assert.equal((await refused(await olivia("/refunds", { method: "POST", body: { creditNoteId: creditNote.id, amountMinor: 1_001, refundedOn: TODAY, reason: "credited" } }), 409)).detail, creditNoteHoldsOnly(creditNote.label, 1_000, "DKK"))

    const [allocation] = paid.allocations
    assert.equal((await refused(await olivia(`/payment-allocations/${allocation.id}/reverse`, { method: "POST" }), 409)).detail, refundedFromMatch(invoice.label))

    const reversed = Refund.parse(await (await ok(await reverse(paidBack.id), 201)).json())
    assert.deepEqual([reversed.status, reversed.reversal?.refundedOn], ["reversed", TODAY])
    assert.equal((await refused(await reverse(paidBack.id), 409)).detail, REFUND_ALREADY_REVERSED)
    assert.equal((await refundable(fx.customers.anna.id)).sources.find((source) => source.id === creditNote.id)?.refundableMinor, invoice.grossMinor, "the reversal gives the credit back")
    await ok(await olivia(`/payment-allocations/${allocation.id}/reverse`, { method: "POST" }), 201)
    assert.equal((await refundable(fx.customers.anna.id)).sources.find((source) => source.id === creditNote.id), undefined, "unpaid, the invoice leaves nothing to refund")
  })

  test("a refund raises its payer's statement toward zero on a line of its own, and its reversal lowers it again", async () => {
    const payment = await credit(12_000)
    const paidBack = await refund({ paymentId: payment.id, amountMinor: 5_000 })
    await ok(await reverse(paidBack.id), 201)
    const statement = CustomerStatement.parse(await (await ok(await olivia(`/customers/${fx.customers.anna.id}/statement?currency=DKK&from=${TODAY}&to=${TODAY}`))).json())
    const lines = statement.lines.filter((line) => line.kind === "refund" && line.label === paidBack.label)
    assert.deepEqual(
      lines.map((line) => line.amountMinor),
      [5_000, -5_000],
      "the refund raises the balance, its reversal lowers it",
    )
    assert.ok(lines.some((line) => line.documentId === paidBack.id))
    let balance = statement.openingBalanceMinor
    for (const line of statement.lines) {
      balance += line.amountMinor
      assert.equal(line.balanceMinor, balance)
    }
    assert.equal(balance, statement.closingBalanceMinor)
    assert.ok(statement.lines.findIndex((line) => line.kind === "refund") > statement.lines.findLastIndex((line) => line.kind === "payment"), "on one day, refunds come after payments")
  })

  test("a bank statement's outgoing line pays out the refund its label names, for exactly its amount; a line imported twice is a duplicate, any other outgoing line is skipped, and a refund paid out is not reversed", async () => {
    const payment = await credit(9_000)
    const paidBack = await refund({ paymentId: payment.id, amountMinor: 5_000 })
    const file = bankFileOf(
      [
        "booked_on;amount;currency;reference;text",
        `2026-10-06;-50,00;DKK;${paidBack.label};Refund to Anna`,
        "2026-10-06;-12,00;DKK;;Bank fee",
        `2026-10-06;-49,00;DKK;${paidBack.label};Wrong amount`,
      ].join("\n"),
    )
    assert.deepEqual(file.refusals, [])
    const send = async (dryRun: boolean) => BankLinesResult.parse(await (await ok(await olivia("/payments/bank-lines", { method: "POST", body: { projectId: harbor, dryRun, lines: file.lines.map(({ key: _key, ...line }) => line) } }), dryRun ? 200 : 201)).json())

    const dry = await send(true)
    assert.deepEqual(dry.lines.map((line) => [line.outcome, line.refundId, line.paymentId]), [
      ["matched", paidBack.id, null],
      ["skipped", null, null],
      ["skipped", null, null],
    ])
    assert.equal((await refundRead(paidBack.id)).status, "recorded", "a dry run writes nothing")

    const run = await send(false)
    assert.deepEqual(run.counts, { matched: 1, unmatched: 0, duplicate: 0, skipped: 2 })
    const paidOut = await refundRead(paidBack.id)
    assert.deepEqual([paidOut.status, paidOut.paidOutOn], ["paid-out", "2026-10-06"])

    const again = await send(false)
    assert.deepEqual(again.counts, { matched: 0, unmatched: 0, duplicate: 1, skipped: 2 })
    assert.equal(again.lines[0].refundId, paidBack.id, "the duplicate names the refund it paid out")

    assert.equal((await refused(await reverse(paidBack.id), 409)).detail, PAID_OUT_IS_NOT_REVERSED)
    const outstanding = (await (await ok(await olivia(`/refunds?outstanding=true&customerId=${fx.customers.anna.id}`))).json()) as { items: unknown[] }
    assert.ok(!outstanding.items.some((item) => Refund.parse(item).id === paidBack.id), "paid out, it is no longer outstanding")
  })

  test("refunds are the payments module's: a role that does not read them is refused", async () => {
    assert.equal((await viewer("/refunds")).status, 403)
    assert.equal((await viewer(`/customers/${fx.customers.anna.id}/refundable`)).status, 403)
  })
})
