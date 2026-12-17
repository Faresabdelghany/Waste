// A closed settlement's statements (#291 C25, #386): closed through the
// routes, issued by the statement the worker's consumer of `settlement-closed`
// runs (`issueSettlementStatement`, @waste/db/commands/settlement-statements),
// then read as the office and as the provider. NordRen's manager reads
// NordRen's statements and their PDFs and never CityHaul's; a statement is
// frozen at its close, so a provider renamed since changes nothing of it; a
// reopening supersedes it and the next close issues the next number.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { Page } from "@waste/contracts/pagination"
import { SettlementDetail, SettlementStatement } from "@waste/contracts/settlements"
import { createDb, type Database, type Tx } from "@waste/db/client"
import { issueSettlementStatement } from "@waste/db/commands/settlement-statements"
import { outboxEvent } from "@waste/db/schema/execution"
import { serviceProvider } from "@waste/db/schema/organisation"
import { withCompany } from "@waste/db/tenant"
import { and, desc, eq } from "drizzle-orm"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { seedExecution } from "./execution-fixtures"
import { readProblem } from "./read-problem"
import { seedFleet, seedPlanning } from "./scheme-fixtures"
import { priceTheUnpricedProduct, seedSettlementFixtures, type SettlementFixtures } from "./settlement-fixtures"
import { dropTenant, grantRole, seedTenant, type Tenant } from "./tenant"
import { signingKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the statements and the settlement events, ledgers `wms_api` may not delete. */
const owner = ownerUnderTest()
const StatementPage = Page(SettlementStatement)

const MODULE = "commercial.settlements"
/** 3 November 2026, 10:00 in Copenhagen: after the period, so it closes, and the statement's day. */
const MORNING = new Date("2026-11-03T09:00:00Z")

describe("a closed settlement's statements (#291 C25)", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let a: Tenant
  let b: Tenant
  let fx: SettlementFixtures
  let olivia: Call
  let viewer: Call
  let lars: Call
  let other: Call
  let ungranted: Call
  /** NordRen's settlement over June to October, and CityHaul's over January, which has no events. */
  let ours: SettlementDetail
  let theirs: SettlementDetail

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    const keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    const planning = await seedPlanning(pool, a)
    const fleet = await seedFleet(pool, a, planning)
    const ex = await seedExecution(pool, a, fleet)
    fx = await seedSettlementFixtures(pool, a, planning, fleet, ex)
    await priceTheUnpricedProduct(pool, a, fx)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: MODULE, actions: ["view"] }])
    const app = createApp({ probe: pool, pool, verifier: keys.verifier, now: () => MORNING })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    lars = callingAs(app, keys, a.users.lars, a.companyId)
    other = callingAs(app, keys, b.users.olivia, b.companyId)
    ungranted = callingAs(app, keys, b.users.viewer, b.companyId)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    if (b) await dropTenant(pool, b.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  const post = (path: string, body: unknown = {}) => olivia(path, { method: "POST", body })
  const ok = async (response: Response): Promise<SettlementDetail> => {
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return SettlementDetail.parse(await response.json())
  }
  /** Opens, calculates and closes a settlement through the routes. */
  const settle = async (body: { serviceAreaAssignmentId: string; validFrom: string; validTo: string }): Promise<SettlementDetail> => {
    const opened = await created(olivia, "/settlements", await post("/settlements", body), SettlementDetail)
    await ok(await post(`/settlements/${opened.id}/calculate`))
    return await ok(await post(`/settlements/${opened.id}/close`))
  }
  /** What the worker's consumer does with the settlement's latest `settlement-closed`: the statement, issued under its event. */
  const issue = async (settlementId: string) => {
    const [event] = await withCompany(pool.db, a.companyId, (tx: Tx) =>
      tx
        .select({ id: outboxEvent.id, payload: outboxEvent.payload })
        .from(outboxEvent)
        .where(and(eq(outboxEvent.companyId, a.companyId), eq(outboxEvent.aggregateId, settlementId), eq(outboxEvent.kind, "settlement-closed")))
        .orderBy(desc(outboxEvent.id))
        .limit(1),
    )
    assert.ok(event !== undefined, "the close wrote settlement-closed")
    const closedAt = SettlementDetail.parse(event.payload).closedAt
    assert.ok(closedAt !== null)
    return await withCompany(pool.db, a.companyId, (tx: Tx) => issueSettlementStatement(tx, { companyId: a.companyId, settlementId, sourceEventId: event.id, closedAt }))
  }
  const statements = async (settlementId: string, call: Call = olivia) => {
    const response = await call(`/settlements/${settlementId}/statements?limit=50`)
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return StatementPage.parse(await response.json()).items
  }
  const documentOf = (statementId: string, call: Call = olivia, headers?: Record<string, string>) => call(`/settlement-statements/${statementId}/document`, headers === undefined ? undefined : { headers })

  test("a close's statement freezes the settlement as the self-billing document: SB-1, NordRen the seller, the lines by event, a reversal marked, the total", async () => {
    ours = await settle({ serviceAreaAssignmentId: fx.assignments.nordren.id, validFrom: "2026-06-01", validTo: "2026-11-01" })
    assert.deepEqual([ours.status, ours.lineCount, ours.netMinor], ["closed", 4, 7500])
    const issued = await issue(ours.id)
    assert.deepEqual([issued.did, issued.number], ["issued", 1])
    assert.equal((await issue(ours.id)).did, "replayed", "the same event issues nothing more")

    const [statement, ...rest] = await statements(ours.id)
    assert.equal(rest.length, 0)
    assert.ok(statement !== undefined)
    assert.deepEqual(
      [statement.id, statement.settlementId, statement.label, statement.issuedOn, statement.periodFrom, statement.periodTo, statement.currency, statement.lineCount, statement.netMinor, statement.closedBy, statement.superseded],
      [issued.statementId, ours.id, "SB-1", "2026-11-03", "2026-06-01", "2026-10-31", "DKK", 4, 7500, a.users.olivia.id, false],
    )
    assert.equal(statement.parties.provider.legalName, "NordRen ApS")
    assert.deepEqual(statement.parties.serviceArea, { code: "CA-Ø-2", name: "Østerbro 2" })
    assert.deepEqual(
      statement.lines.map((line) => [line.billableEventId, line.serviceDate, line.quantity, line.unitPriceMinor, line.netMinor, line.reversal]),
      [
        [fx.events.early.id, "2026-09-07", 1, 5000, 5000, false],
        [fx.events.late.id, "2026-10-05", 1, 5500, 5500, false],
        [fx.events.unpriced.id, "2026-09-14", 1, 2000, 2000, false],
        [fx.events.reversal.id, "2026-09-07", 1, 5000, -5000, true],
      ].sort(([left], [right]) => String(left).localeCompare(String(right))),
    )
    assert.ok(statement.lines.every((line) => line.description.length > 0))
  })

  test("its PDF: inline as SB-1.pdf, its sha256 the ETag and 304 on it, and the same bytes after the provider is renamed, since it is frozen", async () => {
    const [statement] = await statements(ours.id)
    assert.ok(statement !== undefined)
    const response = await documentOf(statement.id)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("content-type"), "application/pdf")
    assert.equal(response.headers.get("content-disposition"), 'inline; filename="SB-1.pdf"')
    assert.equal(response.headers.get("cache-control"), "private, no-cache")
    const etag = response.headers.get("etag")
    assert.match(etag ?? "", /^"[0-9a-f]{64}"$/)
    const bytes = new Uint8Array(await response.arrayBuffer())
    assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-")

    const unchanged = await documentOf(statement.id, olivia, { "If-None-Match": etag as string })
    assert.equal(unchanged.status, 304)

    await withCompany(pool.db, a.companyId, (tx: Tx) => tx.update(serviceProvider).set({ legalName: "NordRen Holding ApS" }).where(and(eq(serviceProvider.companyId, a.companyId), eq(serviceProvider.id, a.serviceProviders.nordren.id))))
    try {
      const renamed = await documentOf(statement.id)
      assert.equal(renamed.headers.get("etag"), etag, "the statement says what it said when it was issued")
      await renamed.arrayBuffer()
      assert.equal((await statements(ours.id))[0]?.parties.provider.legalName, "NordRen ApS")
    } finally {
      await withCompany(pool.db, a.companyId, (tx: Tx) => tx.update(serviceProvider).set({ legalName: "NordRen ApS" }).where(and(eq(serviceProvider.companyId, a.companyId), eq(serviceProvider.id, a.serviceProviders.nordren.id))))
    }
  })

  test("NordRen's manager reads NordRen's statements and their PDFs, and CityHaul's are a 404; another company's account finds none, and an account without the grant is refused", async () => {
    theirs = await settle({ serviceAreaAssignmentId: fx.assignments.cityhaul.id, validFrom: "2026-01-01", validTo: "2026-02-01" })
    const issued = await issue(theirs.id)
    assert.deepEqual([issued.did, issued.number], ["issued", 2], "one series for the company, whichever provider")
    const [cityhaul] = await statements(theirs.id)
    assert.deepEqual([cityhaul?.label, cityhaul?.lineCount, cityhaul?.netMinor, cityhaul?.lines], ["SB-2", 0, 0, []])
    assert.ok(cityhaul !== undefined)

    const [mine] = await statements(ours.id, lars)
    assert.equal(mine?.label, "SB-1")
    assert.equal((await documentOf(mine.id, lars)).status, 200)
    assert.deepEqual(await statements(ours.id, viewer), await statements(ours.id), "an office account of the project reads the same page")

    const notHis = await lars(`/settlements/${theirs.id}/statements`)
    assert.equal(notHis.status, 404)
    assert.equal((await readProblem(notHis)).detail, `No settlement ${theirs.id} this account reaches`)
    const notHisDocument = await documentOf(cityhaul.id, lars)
    assert.equal(notHisDocument.status, 404)
    assert.equal((await readProblem(notHisDocument)).detail, `No settlement statement ${cityhaul.id} this account reaches`)

    assert.equal((await other(`/settlements/${ours.id}/statements`)).status, 404)
    assert.equal((await documentOf(mine.id, other)).status, 404)
    assert.equal((await ungranted(`/settlements/${ours.id}/statements`)).status, 403)
    assert.equal((await documentOf(mine.id, ungranted)).status, 403)
  })

  test("a reopening supersedes the statement and the next close issues the next number; the earlier stays readable", async () => {
    await ok(await post(`/settlements/${ours.id}/reopen`, { reason: "The provider disputes the September reversal" }))
    const reopened = await statements(ours.id)
    assert.deepEqual(
      reopened.map((statement) => [statement.label, statement.superseded]),
      [["SB-1", true]],
    )

    await ok(await post(`/settlements/${ours.id}/calculate`))
    await ok(await post(`/settlements/${ours.id}/close`))
    assert.deepEqual([(await issue(ours.id)).number], [3])
    const after = await statements(ours.id)
    assert.deepEqual(
      after.map((statement) => [statement.label, statement.superseded]),
      [
        ["SB-1", true],
        ["SB-3", false],
      ],
    )
    assert.equal((await documentOf(after[0]?.id as string)).status, 200, "a superseded statement is still the document the provider was sent")
  })
})
