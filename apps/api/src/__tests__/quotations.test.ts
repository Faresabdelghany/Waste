// The sales pipeline (M9 of #293, #397): a Lead recorded, numbered by the
// company, corrected, moved by its three commands and its activities
// appended; a Quotation drafted for it, its lines priced by the Price Engine
// on the day service would start and priced again when that day moves, sent
// with its validity, and accepted — the acceptance converting it, in one
// transaction, into a Customer, an Agreement and its Subscriptions through the
// registry's own writes, or refused outside the offer's validity, for a price
// that moved, or for a caller who may not make the customer.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { Lead, LeadActivity, LeadActivityHistory, Quotation, QuotationAccepted } from "@waste/contracts/sales"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { product } from "@waste/db/schema/catalogue"
import { customer, property } from "@waste/db/schema/customers"
import { priceList, priceListRow } from "@waste/db/schema/finance"
import { withCompany } from "@waste/db/tenant"
import { ACCEPTED_BEFORE_SENT, NO_LINES, VALIDITY_NEEDED } from "@waste/domain/sales/quotations"

import { createApp } from "../app"
import { OCCURRED_AHEAD } from "../routes/leads"
import { ACCEPTED_AHEAD, NOT_A_LEAD } from "../routes/quotations"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { TOWN_HALL } from "./execution-fixtures"
import { readProblem } from "./read-problem"
import { dropTenant, grantRole, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the activities, a ledger `wms_api` may not delete. */
const owner = ownerUnderTest()

const NOW = new Date("2026-12-11T10:00:00Z")
const TODAY = "2026-12-11"
const STARTS = "2027-01-01"

describe("Leads, their activities and their quotations", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let a: Tenant
  let b: Tenant
  let olivia: Call
  /** May sell and write agreements, but not make a customer. */
  let seller: Call
  const ids = { list: testId(), eurList: testId(), row: testId(), nextRow: testId(), bins: testId(), skip: testId(), skipRow: testId(), harborProduct: testId(), rosenvej: testId(), elmevej: testId(), existing: testId(), theirs: testId() }

  const refused = async (response: Response, status: number) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response)
  }
  const ok = async <T>(response: Response, schema: { parse: (value: unknown) => T }): Promise<T> => {
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return schema.parse(await response.json())
  }
  const post = (call: Call, path: string, body?: unknown) => call(path, { method: "POST", ...(body === undefined ? {} : { body }) })
  const makeLead = async (values: Record<string, unknown> = {}) =>
    created(olivia, "/leads", await post(olivia, "/leads", { projectId: a.projects.copenhagen.id, kind: "organisation", name: "Havnens Bageri ApS", email: "Bager@Havnen.example", registrationNumber: `CVR-${testId().slice(-8)}`, source: "phone", ...values }), Lead)
  const makeQuotation = async (leadId: string, values: Record<string, unknown> = {}) => created(olivia, "/quotations", await post(olivia, "/quotations", { leadId, ...values }), Quotation)
  const putLines = (id: string, lines: unknown[]) => olivia(`/quotations/${id}/lines`, { method: "PUT", body: { lines } })
  /** A quotation drafted, lined, given its validity and start day, and sent. */
  const sentQuotation = async (leadId: string, lines: unknown[] = [{ productId: ids.bins, quantity: 2, propertyId: ids.rosenvej }]) => {
    const draft = await makeQuotation(leadId, { serviceStartsOn: STARTS, validTo: "2027-01-15" })
    await ok(await putLines(draft.id, lines), Quotation)
    return await ok(await post(olivia, `/quotations/${draft.id}/send`, {}), Quotation)
  }
  const acceptance = (values: Record<string, unknown> = {}) => ({ acceptedOn: TODAY, acceptedBy: "Mette Holm", channel: "signed-copy", agreementNumber: `AGR-Q${testId().slice(-6)}`, ...values })

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    const keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [
      { moduleKey: "customers.sales", actions: ["view", "create", "edit"] },
      { moduleKey: "customers.agreements", actions: ["view", "create"] },
    ])
    const app = createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOW })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    seller = callingAs(app, keys, a.users.viewer, a.companyId)
    const copenhagen = { companyId: a.companyId, projectId: a.projects.copenhagen.id }
    await withCompany(pool.db, a.companyId, async (tx: Tx) => {
      await tx.insert(product).values([
        { id: ids.bins, ...copenhagen, name: "Two-wheeled bin, 240 L", kind: "container-collection", status: "active", unit: "pickup", vatPercent: 25 },
        { id: ids.skip, ...copenhagen, name: "Skip hire", kind: "additional-service", status: "active", unit: "job", vatPercent: 25 },
        { id: ids.harborProduct, companyId: a.companyId, projectId: a.projects.harbor.id, name: "Harbor bin", kind: "container-collection", status: "active", unit: "pickup", vatPercent: 25 },
      ])
      await tx.insert(property).values([
        { id: ids.rosenvej, ...copenhagen, name: "Rosenvej 4", address: "Rosenvej 4, 2100 København Ø", kind: "commercial", location: TOWN_HALL, status: "active" },
        { id: ids.elmevej, ...copenhagen, name: "Elmevej 9", address: "Elmevej 9, 2100 København Ø", kind: "commercial", location: TOWN_HALL, status: "active" },
      ])
      await tx.insert(priceList).values([
        { id: ids.list, ...copenhagen, code: "PL-CPH-Q", name: "Copenhagen tariff", currency: "DKK", isDefault: true, validFrom: "2026-01-01" },
        { id: ids.eurList, ...copenhagen, code: "PL-CPH-EUR", name: "Copenhagen in euros", currency: "EUR", isDefault: false, validFrom: "2026-01-01" },
      ])
      // The bin costs 150.00 to the end of the year and 160.00 from the first of January.
      await tx.insert(priceListRow).values([
        { id: ids.row, ...copenhagen, priceListId: ids.list, productId: ids.bins, unitPriceMinor: 15_000, validFrom: "2026-01-01", validTo: STARTS },
        { id: ids.nextRow, ...copenhagen, priceListId: ids.list, productId: ids.bins, unitPriceMinor: 16_000, validFrom: STARTS },
        { id: ids.skipRow, ...copenhagen, priceListId: ids.list, productId: ids.skip, unitPriceMinor: 90_000, validFrom: "2026-01-01" },
      ])
      await tx.insert(customer).values({ id: ids.existing, companyId: a.companyId, kind: "organisation", name: "Østerbro Boligforening", status: "active" })
    })
    await withCompany(pool.db, b.companyId, async (tx: Tx) => {
      await tx.insert(customer).values({ id: ids.theirs, companyId: b.companyId, kind: "person", name: "Not ours", status: "active" })
    })
  })

  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    if (b) await dropTenant(pool, b.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  describe("a lead", () => {
    test("is recorded open, numbered by the company, its e-mail lowercase; a customer of another company is refused", async () => {
      const first = await makeLead()
      const second = await makeLead({ name: "Kaffebaren" })
      assert.equal(first.status, "open")
      assert.equal(first.email, "bager@havnen.example")
      assert.equal(second.number, first.number + 1)
      const problem = await refused(await post(olivia, "/leads", { projectId: a.projects.copenhagen.id, kind: "person", name: "X", source: "web-form", customerId: ids.theirs }), 400)
      assert.deepEqual(problem.errors?.map((error) => error.path), ["customerId"])
    })

    test("moves through qualify, lose with its reason, and reopen; a move from the wrong status is refused in the domain's sentence", async () => {
      const prospect = await makeLead()
      assert.equal((await ok(await post(olivia, `/leads/${prospect.id}/qualify`), Lead)).status, "qualified")
      assert.match((await refused(await post(olivia, `/leads/${prospect.id}/qualify`), 409)).detail ?? "", /is qualified; qualify takes one open/)
      await refused(await post(olivia, `/leads/${prospect.id}/lose`, {}), 400)
      const lost = await ok(await post(olivia, `/leads/${prospect.id}/lose`, { reason: "Chose another hauler" }), Lead)
      assert.deepEqual([lost.status, lost.lostReason], ["lost", "Chose another hauler"])
      const reopened = await ok(await post(olivia, `/leads/${prospect.id}/reopen`), Lead)
      assert.deepEqual([reopened.status, reopened.lostReason], ["open", null])
    })

    test("appends activities oldest first, by the caller, never ahead of now", async () => {
      const prospect = await makeLead()
      const call = await post(olivia, `/leads/${prospect.id}/activities`, { kind: "call", summary: "Asked for a price on two bins", occurredAt: "2026-12-10T14:00:00.000Z" })
      assert.equal(call.status, 201)
      assert.equal(call.headers.get("location"), null, "an append names no row to read")
      const recorded = LeadActivity.parse(await call.json())
      assert.equal(recorded.recordedBy, a.users.olivia.id)
      await post(olivia, `/leads/${prospect.id}/activities`, { kind: "note", summary: "Wants service from January" })
      const ahead = await refused(await post(olivia, `/leads/${prospect.id}/activities`, { kind: "meeting", summary: "x", occurredAt: "2026-12-12T10:00:00.000Z" }), 400)
      assert.equal(ahead.errors?.[0]?.message, OCCURRED_AHEAD)
      const history = await ok(await olivia(`/leads/${prospect.id}/activities`), LeadActivityHistory)
      assert.deepEqual(history.items.map((activity) => activity.kind), ["call", "note"])
    })
  })

  describe("a quotation's draft", () => {
    test("is made for an open or qualified lead of a project the caller reaches, in its currency, under a list in that currency", async () => {
      const prospect = await makeLead()
      const draft = await makeQuotation(prospect.id)
      assert.deepEqual([draft.status, draft.currency, draft.billingCadence, draft.lines, draft.validFrom], ["draft", "DKK", "monthly", [], null])
      assert.equal((await refused(await post(olivia, "/quotations", { leadId: testId() }), 400)).errors?.[0]?.message, NOT_A_LEAD)
      const euros = await refused(await post(olivia, "/quotations", { leadId: prospect.id, priceListId: ids.eurList }), 400)
      assert.deepEqual(euros.errors?.map((error) => error.path), ["priceListId"])
      await post(olivia, `/leads/${prospect.id}/lose`, { reason: "Gone quiet" })
      assert.match((await refused(await post(olivia, "/quotations", { leadId: prospect.id }), 409)).detail ?? "", /is lost/)
    })

    test("has its lines priced by the engine and priced again when the start day moves, with the row that won and the totals", async () => {
      const draft = await makeQuotation((await makeLead()).id)
      const lined = await ok(await putLines(draft.id, [{ productId: ids.bins, quantity: 2, propertyId: ids.rosenvej }, { productId: ids.skip, propertyId: ids.elmevej, note: "Once, at the start" }]), Quotation)
      const [bins, skip] = lined.lines
      assert.deepEqual([bins.position, bins.unitPriceMinor, bins.netMinor, bins.vatMinor, bins.vatPercent, bins.priceListRowId, bins.pricedOn, bins.priceListId], [1, 15_000, 30_000, 7_500, 25, ids.row, TODAY, ids.list])
      assert.deepEqual([skip.position, skip.quantity, skip.netMinor, skip.note], [2, 1, 90_000, "Once, at the start"])
      assert.deepEqual(lined.totals, { netMinor: 120_000, vatMinor: 30_000, grossMinor: 150_000 })
      const moved = await ok(await olivia(`/quotations/${draft.id}`, { method: "PATCH", body: { serviceStartsOn: STARTS } }), Quotation)
      assert.deepEqual([moved.lines[0].unitPriceMinor, moved.lines[0].priceListRowId, moved.lines[0].pricedOn], [16_000, ids.nextRow, STARTS])
    })

    test("refuses a line without its place, or a product or place not the project's, at the line's field", async () => {
      const draft = await makeQuotation((await makeLead()).id)
      await refused(await putLines(draft.id, [{ productId: ids.bins }]), 400)
      const harbor = await refused(await putLines(draft.id, [{ productId: ids.harborProduct, propertyId: ids.rosenvej }]), 400)
      assert.deepEqual(harbor.errors?.map((error) => error.path), ["lines.0.productId"])
    })
  })

  describe("a send", () => {
    test("is refused without a line or a validity, then freezes the offer from today; a sent quotation is not changed", async () => {
      const draft = await makeQuotation((await makeLead()).id, { serviceStartsOn: STARTS })
      assert.equal((await refused(await post(olivia, `/quotations/${draft.id}/send`, {}), 409)).detail, NO_LINES)
      await ok(await putLines(draft.id, [{ productId: ids.bins, propertyId: ids.rosenvej }]), Quotation)
      assert.equal((await refused(await post(olivia, `/quotations/${draft.id}/send`, {}), 409)).detail, VALIDITY_NEEDED)
      await ok(await olivia(`/quotations/${draft.id}`, { method: "PATCH", body: { validTo: "2027-01-15" } }), Quotation)
      const sent = await ok(await post(olivia, `/quotations/${draft.id}/send`, {}), Quotation)
      assert.deepEqual([sent.status, sent.validFrom, sent.validTo, sent.sentBy, sent.sentTo, sent.messageId], ["sent", TODAY, "2027-01-15", a.users.olivia.id, "bager@havnen.example", null])
      assert.match((await refused(await olivia(`/quotations/${draft.id}`, { method: "PATCH", body: { notes: "x" } }), 409)).detail ?? "", /is sent; only a draft is changed/)
      assert.match((await refused(await putLines(draft.id, []), 409)).detail ?? "", /is sent/)
    })

    test("is declined with a reason, or withdrawn; neither moves again", async () => {
      const prospect = await makeLead()
      const declined = await ok(await post(olivia, `/quotations/${(await sentQuotation(prospect.id)).id}/decline`, { reason: "Too dear" }), Quotation)
      assert.deepEqual([declined.status, declined.closedReason], ["declined", "Too dear"])
      const withdrawn = await ok(await post(olivia, `/quotations/${(await makeQuotation(prospect.id)).id}/withdraw`, {}), Quotation)
      assert.equal(withdrawn.status, "withdrawn")
      await refused(await post(olivia, `/quotations/${withdrawn.id}/withdraw`, {}), 409)
    })
  })

  describe("an acceptance", () => {
    test("converts the quotation into a customer from the lead, an active agreement from the start day and a subscription per line, and wins the lead", async () => {
      const prospect = await makeLead({ phone: "+45 33 12 34 56", billingAddress: "Havnegade 1, 1058 København K" })
      const sent = await sentQuotation(prospect.id, [
        { productId: ids.bins, quantity: 2, propertyId: ids.rosenvej },
        { productId: ids.skip, propertyId: ids.elmevej },
      ])
      const body = acceptance()
      const made = await ok(await post(olivia, `/quotations/${sent.id}/accept`, body), QuotationAccepted)
      assert.equal(made.customerCreated, true)
      assert.deepEqual([made.customer.kind, made.customer.name, made.customer.email, made.customer.phone, made.customer.registrationNumber], ["organisation", prospect.name, "bager@havnen.example", "+45 33 12 34 56", prospect.registrationNumber])
      assert.deepEqual([made.agreement.number, made.agreement.status, made.agreement.validFrom, made.agreement.customerId, made.agreement.payerCustomerId, made.agreement.currency], [body.agreementNumber, "active", STARTS, made.customer.id, made.customer.id, "DKK"])
      assert.deepEqual(made.subscriptions.map((subscription) => [subscription.productId, subscription.quantity, subscription.propertyId, subscription.validFrom]), [
        [ids.bins, 2, ids.rosenvej, STARTS],
        [ids.skip, 1, ids.elmevej, STARTS],
      ])
      assert.deepEqual([made.lead.status, made.lead.customerId], ["won", made.customer.id])
      assert.deepEqual([made.quotation.status, made.quotation.acceptedBy, made.quotation.acceptanceChannel, made.quotation.agreementId, made.quotation.acceptanceRecordedBy], ["accepted", "Mette Holm", "signed-copy", made.agreement.id, a.users.olivia.id])
      assert.match((await refused(await post(olivia, `/quotations/${sent.id}/accept`, acceptance()), 409)).detail ?? "", /is accepted/)
      assert.match((await refused(await olivia(`/leads/${prospect.id}`, { method: "PATCH", body: { notes: "x" } }), 409)).detail ?? "", /is won/)
    })

    test("of a lead naming a customer writes the agreement to that customer and makes none", async () => {
      const prospect = await makeLead({ customerId: ids.existing })
      const made = await ok(await post(olivia, `/quotations/${(await sentQuotation(prospect.id)).id}/accept`, acceptance()), QuotationAccepted)
      assert.deepEqual([made.customerCreated, made.customer.id, made.agreement.customerId], [false, ids.existing, ids.existing])
    })

    test("is refused on a day ahead of today or before the offer was sent, and for a caller who may not make the customer", async () => {
      const sent = await sentQuotation((await makeLead()).id)
      assert.equal((await refused(await post(olivia, `/quotations/${sent.id}/accept`, acceptance({ acceptedOn: "2026-12-12" })), 400)).errors?.[0]?.message, ACCEPTED_AHEAD)
      assert.equal((await refused(await post(olivia, `/quotations/${sent.id}/accept`, acceptance({ acceptedOn: "2026-12-10" })), 409)).detail, ACCEPTED_BEFORE_SENT)
      await refused(await post(seller, `/quotations/${sent.id}/accept`, acceptance()), 403)
      assert.equal((await ok(await olivia(`/quotations/${sent.id}`), Quotation)).status, "sent", "nothing was written")
    })

    test("is refused when the engine now prices a line otherwise than it was sent at", async () => {
      const sent = await sentQuotation((await makeLead()).id, [{ productId: ids.skip, propertyId: ids.rosenvej }])
      // A row for organisations, which wins over the plain one from the day service starts.
      await withCompany(pool.db, a.companyId, async (tx: Tx) => {
        await tx.insert(priceListRow).values({ id: testId(), companyId: a.companyId, projectId: a.projects.copenhagen.id, priceListId: ids.list, productId: ids.skip, unitPriceMinor: 95_000, customerKind: "organisation", validFrom: STARTS })
      })
      const drift = await refused(await post(olivia, `/quotations/${sent.id}/accept`, acceptance()), 409)
      assert.equal(drift.detail, `Line 1 was quoted at 900.00 DKK (25 % VAT) and is priced at 950.00 DKK (25 % VAT) on ${STARTS}; withdraw this quotation and quote again`)
    })
  })
})
