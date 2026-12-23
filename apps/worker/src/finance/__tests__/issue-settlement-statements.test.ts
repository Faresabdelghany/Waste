// A closed settlement's statement, issued (#291 C25, #386): the consumer of
// `settlement-closed` freezes the settlement as its statement once per close
// — numbered in the company's SB series, dated the close's day on the
// project's clock, the lines and the parties copied — answers a redelivery
// with the statement it wrote, issues nothing for a close undone before the
// job ran, and issues the next number for the next close.
import assert from "node:assert/strict"
import { randomInt } from "node:crypto"
import { after, before, describe, test } from "node:test"

import type { SettlementDetail } from "@waste/contracts/settlements"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { billableEvent, serviceArea, serviceAreaAssignment, serviceProviderPrice, settlement, settlementLine, settlementStatement } from "@waste/db/schema/finance"
import { serviceProvider } from "@waste/db/schema/organisation"
import { settlementDetailOf, settlementsFrom } from "@waste/db/shapes/settlements"
import { withCompany } from "@waste/db/tenant"
import { and, asc, eq } from "drizzle-orm"

import { issueStatementFor } from "../issue-settlement-statements"
import type { RelayedEvent } from "../../runtime/outbox"
import { databaseUnderTest, ownerUnderTest } from "../../__tests__/database"
import { dropFinanceTenant, seedFinanceTenant, testId, type FinanceTenant } from "../../__tests__/finance-tenant"
import { jobContext } from "../../__tests__/context"

const database = databaseUnderTest()
const owner = ownerUnderTest()

/** The first close: 2 October 2026, 11:00 in Copenhagen. */
const FIRST_CLOSE = new Date("2026-10-02T09:00:00.000Z")
/** 22:30 UTC on the 5th is 00:30 on the 6th in Copenhagen: the statement is dated on the project's clock. */
const SECOND_CLOSE = new Date("2026-10-05T22:30:00.000Z")

describe("finance.issue-settlement-statements against Postgres (#291 C25)", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let admin: Database
  let tenant: FinanceTenant
  const lines: string[] = []
  const context = () => jobContext({ api: pool, worker: pool, now: () => SECOND_CLOSE, log: (message) => void lines.push(message), send: async () => null })
  const ids = { provider: testId(), area: testId(), assignment: testId(), price: testId(), event: testId(), settlement: testId() }

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    admin = createDb(owner.url, { max: 1 })
    tenant = await seedFinanceTenant(pool)
    const { companyId } = tenant
    const projectId = tenant.projects.copenhagen.id
    // NordRen's award over the September period, its fee 40.00 kr a pickup, one manual event of two pickups settled at 80.00 kr, and the settlement closed over it.
    await withCompany(pool.db, companyId, async (tx: Tx) => {
      await tx.insert(serviceProvider).values({ id: ids.provider, companyId, legalName: "NordRen ApS", registrationNumber: String(randomInt(10_000_000, 100_000_000)), country: "DK", contactName: "Lars Nord", contactEmail: "lars@nordren.example" })
      await tx.insert(serviceArea).values({ id: ids.area, companyId, projectId, code: "CA-Ø-2", name: "Østerbro 2", boundaryText: "Østerbro north of Jagtvej", validFrom: "2026-01-01" })
      await tx.insert(serviceAreaAssignment).values({ id: ids.assignment, companyId, projectId, serviceAreaId: ids.area, serviceProviderId: ids.provider, validFrom: "2026-07-01" })
      await tx.insert(serviceProviderPrice).values({ id: ids.price, companyId, projectId, serviceAreaAssignmentId: ids.assignment, productId: tenant.products.residual.id, bidMinor: 4000, unitPriceMinor: 4000, currency: "DKK", validFrom: "2026-07-01" })
      await tx.insert(billableEvent).values({
        id: ids.event,
        companyId,
        projectId,
        kind: "manual",
        serviceDate: "2026-09-14",
        agreementId: tenant.agreements.housing.id,
        subscriptionId: null,
        productId: tenant.products.residual.id,
        quantity: 2,
        unitPriceMinor: 12_000,
        netMinor: 24_000,
        vatPercent: 25,
        vatMinor: 6000,
        currency: "DKK",
        priceListRowId: tenant.priceList.rows.residual.id,
        blockReason: null,
        sourceEventId: null,
        createdBy: tenant.users.olivia.id,
        note: "Two extra collections",
      })
      await tx.insert(settlement).values({ id: ids.settlement, companyId, projectId, serviceAreaAssignmentId: ids.assignment, validFrom: "2026-09-01", validTo: "2026-10-01", status: "closed", currency: "DKK", calculatedAt: FIRST_CLOSE, closedAt: FIRST_CLOSE, closedBy: tenant.users.olivia.id, lineCount: 1, netMinor: 8000 })
      await tx.insert(settlementLine).values({ id: testId(), companyId, projectId, settlementId: ids.settlement, billableEventId: ids.event, serviceProviderPriceId: ids.price, quantity: 2, unitPriceMinor: 4000, netMinor: 8000 })
    })
  })
  after(async () => {
    await dropFinanceTenant(pool, admin, tenant.companyId)
    await pool.close()
    await admin.close()
  })

  /** The settlement as `POST /settlements/:id/close` answers it, and the event the relay hands the queue. */
  const closedEvent = async (): Promise<RelayedEvent<"settlement-closed">> => {
    const payload: SettlementDetail = await withCompany(pool.db, tenant.companyId, async (tx) => {
      const [row] = await settlementsFrom(tx).where(and(eq(settlement.companyId, tenant.companyId), eq(settlement.id, ids.settlement)))
      if (row === undefined) throw new Error("the settlement is gone")
      return await settlementDetailOf(tx, tenant.companyId, row)
    })
    const at = payload.closedAt ?? "2026-10-02T09:00:00.000Z"
    return { id: testId(), kind: "settlement-closed", aggregateKind: "settlement", aggregateId: ids.settlement, projectId: tenant.projects.copenhagen.id, occurredAt: at, payload, publishedAt: at, createdAt: at, updatedAt: at, companyId: tenant.companyId } as RelayedEvent<"settlement-closed">
  }

  const statements = () =>
    withCompany(pool.db, tenant.companyId, (tx) => tx.select().from(settlementStatement).where(eq(settlementStatement.settlementId, ids.settlement)).orderBy(asc(settlementStatement.number)))

  const setClosed = (fields: Partial<typeof settlement.$inferInsert>) =>
    withCompany(pool.db, tenant.companyId, (tx) => tx.update(settlement).set(fields).where(and(eq(settlement.companyId, tenant.companyId), eq(settlement.id, ids.settlement))))

  test("a close issues the statement once: SB-1, dated the close's day, the lines and the parties frozen; a redelivery answers it again", async () => {
    const event = await closedEvent()
    const first = await issueStatementFor(event, context())
    assert.equal(first.did, "issued")
    assert.equal(first.number, 1)
    const again = await issueStatementFor(event, context())
    assert.deepEqual(again, { ...first, did: "replayed" }, "a redelivery finds the event's statement and writes nothing")

    const [statement, ...rest] = await statements()
    assert.equal(rest.length, 0)
    assert.ok(statement !== undefined)
    assert.equal(statement.id, first.statementId)
    assert.equal(statement.sourceEventId, event.id)
    assert.equal(statement.issuedOn, "2026-10-02")
    assert.deepEqual([statement.periodFrom, statement.periodTo], ["2026-09-01", "2026-09-30"], "the period's last day, not the first day out")
    assert.deepEqual([statement.currency, statement.lineCount, statement.netMinor, statement.closedBy], ["DKK", 1, 8000, tenant.users.olivia.id])
    assert.deepEqual(statement.lines, [{ billableEventId: ids.event, description: "Restaffald 240 L", serviceDate: "2026-09-14", quantity: 2, unitPriceMinor: 4000, netMinor: 8000, reversal: false, weightKg: null }])
    assert.equal(statement.parties.provider.legalName, "NordRen ApS")
    assert.equal(statement.parties.provider.country, "DK")
    assert.match(statement.parties.company.legalName, /^Worker Test .+ A\/S$/)
    assert.deepEqual(statement.parties.serviceArea, { code: "CA-Ø-2", name: "Østerbro 2" })
    assert.ok(lines.some((line) => line.includes(`settlement-closed ${event.id} → issued (SB-1)`)))
  })

  test("a close undone before the job ran issues nothing; the next close's event issues SB-2, dated on the project's clock", async () => {
    const stale = await closedEvent()
    await setClosed({ status: "open", calculatedAt: null, closedAt: null, closedBy: null })
    const undone = await issueStatementFor(stale, context())
    assert.deepEqual([undone.did, undone.statementId, undone.number], ["superseded", null, null])

    await setClosed({ status: "closed", calculatedAt: SECOND_CLOSE, closedAt: SECOND_CLOSE, closedBy: tenant.users.olivia.id })
    const late = await issueStatementFor(stale, context())
    assert.equal(late.did, "superseded", "an event names its own close: the settlement closed again later is the next event's")

    const next = await issueStatementFor(await closedEvent(), context())
    assert.equal(next.did, "issued")
    assert.equal(next.number, 2)
    const all = await statements()
    assert.deepEqual(
      all.map((row) => [row.number, row.issuedOn]),
      [
        [1, "2026-10-02"],
        [2, "2026-10-06"],
      ],
    )
  })
})
