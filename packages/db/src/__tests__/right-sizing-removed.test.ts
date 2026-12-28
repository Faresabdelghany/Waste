// `0137_right_sizing_removed` through the migrator: a database migrated to the
// file before it is given a subscription with a proposal in SQL over the
// columns the table had then (never through today's schema, which no longer has
// it), a grant on the module, and the nightly run's queue with its schedule and
// a job, and migrated through it. It drops the table and deletes the grants on
// the module, the queue with its schedule and jobs and the table's audit trail,
// leaves every other row as it was, and a second run applies nothing.
import assert from "node:assert/strict"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"

import { migrate } from "drizzle-orm/postgres-js/migrator"

import { createDb, type Database } from "../client"
import { MIGRATIONS_SCHEMA, MIGRATIONS_TABLE } from "../journal-check"
import { MIGRATION_SEARCH_PATH, MIGRATIONS_FOLDER } from "../migrate"
import { databaseUnderTest, freshDatabase, type FreshDatabase } from "./database"
import { migrateThrough } from "./migrate-through"

const database = databaseUnderTest()

const REMOVAL = "0137_right_sizing_removed"
const TABLE = "right_sizing_proposal"
const MODULE = "customers.right-sizing"
const QUEUE = "customers.propose-right-sizing"
/** A queue of another job's, scheduled like the run's was: it stays. */
const OTHER_QUEUE = "worker.heartbeat"

const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] }
const removalWhen = journal.entries.find((entry) => entry.tag === REMOVAL)?.when

/** A fixed id of this file's. */
const idOf = (serial: number): string => `019b3f00-0000-7000-8000-${serial.toString(16).padStart(12, "0")}`
const ids = {
  company: idOf(1),
  project: idOf(2),
  customer: idOf(3),
  property: idOf(4),
  agreement: idOf(5),
  product: idOf(6),
  subscription: idOf(7),
  role: idOf(8),
  otherGrant: idOf(9),
  proposal: idOf(10),
}

/** A company with a household's subscription and a role, and the feature's own rows: an open proposal for the subscription, a grant on the module, and the run's queue with its schedule and a job, beside another job's. */
async function seed(owner: Database): Promise<void> {
  const { sql } = owner
  await sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status) values (${ids.company}, ${ids.company}, 'Company r', 'Company r A/S', '77777777', 'DK', 'active')`
  await sql`insert into wms.project (id, company_id, name, kind, language, currency, timezone, status) values (${ids.project}, ${ids.company}, 'Project r', 'Municipality', 'da', 'DKK', 'Europe/Copenhagen', 'active')`
  await sql`insert into wms.customer (id, company_id, kind, name, status) values (${ids.customer}, ${ids.company}, 'person', 'Ida Household', 'active')`
  await sql`insert into wms.property (id, company_id, project_id, name, address, kind, status) values (${ids.property}, ${ids.company}, ${ids.project}, 'Parkvej 18', 'Parkvej 18, 2100 København Ø', 'residential', 'active')`
  await sql`insert into wms.agreement (id, company_id, project_id, valid_from, number, customer_id, payer_customer_id, status, billing_cadence, currency)
    values (${ids.agreement}, ${ids.company}, ${ids.project}, '2026-01-01', 'AGR-R1', ${ids.customer}, ${ids.customer}, 'active', 'monthly', 'DKK')`
  await sql`insert into wms.product (id, company_id, project_id, name, kind, status, unit) values (${ids.product}, ${ids.company}, ${ids.project}, 'Residual 240 L', 'recurring-service', 'active', 'month')`
  await sql`insert into wms.subscription (id, company_id, project_id, valid_from, agreement_id, product_id, property_id) values (${ids.subscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.agreement}, ${ids.product}, ${ids.property})`
  await sql`insert into wms.role (id, company_id, key, name, scope, description, system) values (${ids.role}, ${ids.company}, null, 'Proposal reader', 'Company', 'Reads the proposals', false)`
  await sql`insert into wms.role_grant (id, company_id, role_id, module_key, action) values
    (${idOf(20)}, ${ids.company}, ${ids.role}, ${MODULE}, 'view'),
    (${ids.otherGrant}, ${ids.company}, ${ids.role}, 'operate.tickets', 'view')`
  await sql`insert into wms.right_sizing_proposal (id, company_id, project_id, subscription_id, product_id, direction, evidence, evidence_through, subscription_updated_at)
    values (${ids.proposal}, ${ids.company}, ${ids.project}, ${ids.subscription}, ${ids.product}, 'less-frequent', '{quarter,half,quarter,empty}', '2026-12-01T06:00:00Z', '2026-11-01T06:00:00Z')`
  for (const queue of [QUEUE, OTHER_QUEUE]) await sql`select pgboss.create_queue(${queue}, '{"policy":"standard"}'::jsonb)`
  await sql`insert into pgboss.schedule (name, cron) values (${QUEUE}, '23 3 * * *'), (${OTHER_QUEUE}, '* * * * *')`
  await sql`insert into pgboss.job (name, data) values (${QUEUE}, '{"source":"schedule"}'), (${OTHER_QUEUE}, '{}')`
}

describe(`${REMOVAL}, through the migrator`, { skip: database.skip }, () => {
  let base: FreshDatabase
  let folder: string
  let fresh: FreshDatabase
  let owner: Database
  let applied: string[]
  let again: string[]
  let auditBefore: number
  /** The rows that have nothing to do with the feature, as they stood before; the subscription over the columns it still has at the head. */
  let untouchedBefore: readonly unknown[]

  const untouched = async (): Promise<readonly unknown[]> =>
    owner.sql`select
      (select row_to_json(g)::text from wms.role_grant g where g.id = ${ids.otherGrant}) as grant,
      (select row_to_json(s)::text from (select id, valid_from, valid_to, agreement_id, product_id, property_id, quantity, updated_at from wms.subscription where id = ${ids.subscription}) s) as subscription,
      (select row_to_json(p)::text from wms.product p where p.id = ${ids.product}) as product,
      (select json_agg(a order by a.id)::text from wms.audit_event a where a.table_name = 'subscription' and a.row_id = ${ids.subscription}) as audit,
      (select count(*)::int from pgboss.queue where name = ${OTHER_QUEUE}) as other_queue,
      (select count(*)::int from pgboss.schedule where name = ${OTHER_QUEUE}) as other_schedule,
      (select count(*)::int from pgboss.job where name = ${OTHER_QUEUE}) as other_job`

  before(async () => {
    assert.ok(removalWhen !== undefined, `${REMOVAL} is in the journal`)
    base = await freshDatabase(database.adminUrl, "waste_right_sizing_removed_base")
    // The migrations folder as it stood before 0137: the same bytes, its journal cut short there.
    folder = mkdtempSync(path.join(tmpdir(), "waste-right-sizing-removed-"))
    const cut = journal.entries.findIndex((entry) => entry.tag === REMOVAL)
    const earlier = journal.entries.slice(0, cut)
    mkdirSync(path.join(folder, "meta"))
    writeFileSync(path.join(folder, "meta", "_journal.json"), JSON.stringify({ ...journal, entries: earlier }))
    for (const entry of earlier) copyFileSync(path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`), path.join(folder, `${entry.tag}.sql`))
    const migrator = createDb(base.url, { max: 1, searchPath: MIGRATION_SEARCH_PATH })
    try {
      await migrate(migrator.db, { migrationsFolder: folder, migrationsSchema: MIGRATIONS_SCHEMA, migrationsTable: MIGRATIONS_TABLE })
    } finally {
      await migrator.close()
    }
    fresh = await freshDatabase(database.adminUrl, "waste_right_sizing_removed", { template: base.name })
    owner = createDb(fresh.url, { max: 1 })
    await seed(owner)
    const [audited] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from wms.audit_event where table_name = ${TABLE} or parent_table = ${TABLE}`
    auditBefore = audited?.rows ?? 0
    untouchedBefore = await untouched()
    await owner.close()
    ;({ applied } = await migrateThrough(fresh.url, REMOVAL))
    ;({ applied: again } = await migrateThrough(fresh.url, REMOVAL))
    owner = createDb(fresh.url, { max: 1 })
  })
  after(async () => {
    await owner?.close()
    await fresh?.drop()
    await base?.drop()
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true })
  })

  test("the rows were there: the proposal's audit trail among them", () => {
    assert.ok(auditBefore >= 1, `the proposal wrote its audit row (${auditBefore})`)
  })

  test("the migrator applies it first", () => {
    assert.equal(applied[0], REMOVAL)
  })

  test("the table is gone", async () => {
    const tables = await owner.sql`select tablename from pg_catalog.pg_tables where schemaname = 'wms' and tablename = ${TABLE}`
    assert.deepEqual([...tables], [])
  })

  test("nothing of the feature remains: its grants, its queue with the schedule and the jobs, its audit trail", async () => {
    const [left] = await owner.sql<Record<string, number>[]>`select
      (select count(*)::int from wms.role_grant where module_key = ${MODULE}) as grants,
      (select count(*)::int from pgboss.queue where name = ${QUEUE}) as queues,
      (select count(*)::int from pgboss.schedule where name = ${QUEUE}) as schedules,
      (select count(*)::int from pgboss.job where name = ${QUEUE}) as jobs,
      (select count(*)::int from wms.audit_event where table_name = ${TABLE} or parent_table = ${TABLE}) as audit`
    assert.deepEqual(left, { grants: 0, queues: 0, schedules: 0, jobs: 0, audit: 0 })
  })

  test("every row that has nothing to do with the feature is as it was: the subscription stays, and another job's queue keeps its schedule", async () => {
    assert.deepEqual([...(await untouched())], [...untouchedBefore])
  })

  test("a second run applies nothing: the journal holds 0137 once, by its `when`, and the migrator reports nothing pending", async () => {
    assert.deepEqual(again, [])
    const [row] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from ${owner.sql(MIGRATIONS_SCHEMA)}.${owner.sql(MIGRATIONS_TABLE)} where created_at = ${removalWhen as number}`
    assert.equal(row?.rows, 1)
  })
})
