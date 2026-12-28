// `0135_sensors_bales_sales_removed` through the migrator: a database migrated
// to the file before it is given rows in SQL over the columns the tables had
// then (never through today's schema, which no longer has them) and migrated
// through it. It drops the eight tables and deletes what other tables held of
// the features — the grants on the three modules, the alerts the
// `fill-threshold` rule raised with their outbox rows and jobs, the eight
// tables' audit trail — leaves every other row as it was, and a second run
// applies nothing.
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

const REMOVAL = "0135_sensors_bales_sales_removed"
const EIGHT = ["sensor", "sensor_pairing", "fill_reading", "bale", "lead", "lead_activity", "quotation", "quotation_line"]
const MODULES = ["resources.sensors", "resources.bales", "customers.sales"]

const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] }
const removalWhen = journal.entries.find((entry) => entry.tag === REMOVAL)?.when

/** A fixed id of this file's. */
const idOf = (serial: number): string => `019b3d00-0000-7000-8000-${serial.toString(16).padStart(12, "0")}`
const ids = {
  company: idOf(1),
  project: idOf(2),
  property: idOf(3),
  product: idOf(4),
  driver: idOf(5),
  role: idOf(6),
  otherGrant: idOf(7),
  sensor: idOf(8),
  lead: idOf(9),
  quotation: idOf(10),
  fillAlert: idOf(11),
  otherAlert: idOf(12),
  fillEvent: idOf(13),
  otherEvent: idOf(14),
}

/** A company with a role, a driver two alerts are about, and the features' own rows: a sensor with a reading, a lead with a quotation and its line, grants on the three modules, and a `fill-threshold` alert with its outbox row and job beside another rule's. */
async function seed(owner: Database): Promise<void> {
  const { sql } = owner
  await sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status) values (${ids.company}, ${ids.company}, 'Company s', 'Company s A/S', '55555555', 'DK', 'active')`
  await sql`insert into wms.project (id, company_id, name, kind, language, currency, timezone, status) values (${ids.project}, ${ids.company}, 'Project s', 'Municipality', 'da', 'DKK', 'Europe/Copenhagen', 'active')`
  await sql`insert into wms.property (id, company_id, project_id, name, address, kind, status) values (${ids.property}, ${ids.company}, ${ids.project}, 'Parkvej 18', 'Parkvej 18, 2100 København Ø', 'residential', 'active')`
  await sql`insert into wms.product (id, company_id, project_id, name, kind, status, unit) values (${ids.product}, ${ids.company}, ${ids.project}, 'Bin rental', 'recurring-service', 'active', 'month')`
  await sql`insert into wms.driver (id, company_id, project_id, name, employment, status) values (${ids.driver}, ${ids.company}, ${ids.project}, 'Dan Driver', 'employee', 'active')`
  await sql`insert into wms.role (id, company_id, key, name, scope, description, system) values (${ids.role}, ${ids.company}, null, 'Yard reader', 'Company', 'Reads the yard', false)`
  await sql`insert into wms.role_grant (id, company_id, role_id, module_key, action) values
    (${idOf(20)}, ${ids.company}, ${ids.role}, 'resources.sensors', 'view'),
    (${idOf(21)}, ${ids.company}, ${ids.role}, 'resources.bales', 'view'),
    (${idOf(22)}, ${ids.company}, ${ids.role}, 'customers.sales', 'view'),
    (${ids.otherGrant}, ${ids.company}, ${ids.role}, 'operate.tickets', 'view')`
  await sql`insert into wms.sensor (id, company_id, project_id, identifier, network, status) values (${ids.sensor}, ${ids.company}, ${ids.project}, 'A81758FFFE0412AB', 'lorawan', 'active')`
  await sql`insert into wms.fill_reading (company_id, project_id, sensor_id, measured_at, fill_percent) values (${ids.company}, ${ids.project}, ${ids.sensor}, '2026-12-01T06:00:00Z', 91)`
  await sql`insert into wms.lead (id, company_id, project_id, number, kind, name, source) values (${ids.lead}, ${ids.company}, ${ids.project}, 1, 'organisation', 'Harbour Offices ApS', 'phone')`
  await sql`insert into wms.quotation (id, company_id, project_id, number, lead_id, currency, billing_cadence) values (${ids.quotation}, ${ids.company}, ${ids.project}, 1, ${ids.lead}, 'DKK', 'monthly')`
  await sql`insert into wms.quotation_line (company_id, project_id, quotation_id, position, product_id, quantity, property_id, block_reason, priced_on) values (${ids.company}, ${ids.project}, ${ids.quotation}, 1, ${ids.product}, 1, ${ids.property}, 'no-price-list', '2026-12-01')`
  await sql`insert into wms.alert (id, company_id, project_id, kind, severity, source, title, details, detected_at, driver_id, rule, rule_key) values
    (${ids.fillAlert}, ${ids.company}, ${ids.project}, 'asset', 'medium', 'rule', 'Container is full', 'Read at 91%', now(), ${ids.driver}, 'fill-threshold', 'fill-threshold:one'),
    (${ids.otherAlert}, ${ids.company}, ${ids.project}, 'resource', 'medium', 'rule', 'Licence expires', 'In 14 days', now(), ${ids.driver}, 'licence-expiring', 'licence-expiring:one')`
  await sql`insert into wms.outbox_event (id, company_id, project_id, kind, aggregate_kind, aggregate_id, occurred_at, payload) values
    (${ids.fillEvent}, ${ids.company}, ${ids.project}, 'alert-raised', 'alert', ${ids.fillAlert}, now(), '{"rule":"fill-threshold"}'),
    (${ids.otherEvent}, ${ids.company}, ${ids.project}, 'alert-raised', 'alert', ${ids.otherAlert}, now(), '{"rule":"licence-expiring"}')`
  for (const queue of ["outbox.alert-raised.notifications", "outbox.dead"]) await sql`select pgboss.create_queue(${queue}, '{"policy":"standard"}'::jsonb)`
  await sql`insert into pgboss.job (name, data) values
    ('outbox.alert-raised.notifications', '{"kind":"alert-raised","payload":{"rule":"fill-threshold"}}'),
    ('outbox.alert-raised.notifications', '{"kind":"alert-raised","payload":{"rule":"licence-expiring"}}'),
    ('outbox.dead', '{"kind":"route-dispatched","payload":{}}')`
}

describe(`${REMOVAL}, through the migrator`, { skip: database.skip }, () => {
  let base: FreshDatabase
  let folder: string
  let fresh: FreshDatabase
  let owner: Database
  let applied: string[]
  let again: string[]
  let auditBefore: number
  /** The rows that have nothing to do with the features, as they stood before. */
  let untouchedBefore: readonly unknown[]

  const untouched = async (): Promise<readonly unknown[]> =>
    owner.sql`select
      (select row_to_json(g)::text from wms.role_grant g where g.id = ${ids.otherGrant}) as grant,
      (select row_to_json(a)::text from wms.alert a where a.id = ${ids.otherAlert}) as alert,
      (select row_to_json(e)::text from wms.outbox_event e where e.id = ${ids.otherEvent}) as event,
      (select row_to_json(p)::text from wms.product p where p.id = ${ids.product}) as product,
      (select json_agg(a order by a.id)::text from wms.audit_event a where a.table_name = 'product' and a.row_id = ${ids.product}) as audit,
      (select count(*)::int from pgboss.job where data->'payload'->>'rule' = 'licence-expiring') as other_job,
      (select count(*)::int from pgboss.job where name = 'outbox.dead') as dead_job`

  before(async () => {
    assert.ok(removalWhen !== undefined, `${REMOVAL} is in the journal`)
    base = await freshDatabase(database.adminUrl, "waste_sensors_removed_base")
    // The migrations folder as it stood before 0135: the same bytes, its journal cut short there.
    folder = mkdtempSync(path.join(tmpdir(), "waste-sensors-removed-"))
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
    fresh = await freshDatabase(database.adminUrl, "waste_sensors_removed", { template: base.name })
    owner = createDb(fresh.url, { max: 1 })
    await seed(owner)
    const [audited] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from wms.audit_event where table_name in ${owner.sql(EIGHT)} or parent_table in ${owner.sql(EIGHT)}`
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

  test("the rows were there: the audited tables' trail among them", () => {
    assert.ok(auditBefore >= 4, `the sensor, the lead, the quotation and its line wrote their audit rows (${auditBefore})`)
  })

  test("the migrator applies it first", () => {
    assert.equal(applied[0], REMOVAL)
  })

  test("the eight tables are gone", async () => {
    const tables = await owner.sql`select tablename from pg_catalog.pg_tables where schemaname = 'wms' and tablename in ${owner.sql(EIGHT)}`
    assert.deepEqual([...tables], [])
  })

  test("nothing of the features remains in the tables that stay", async () => {
    const [left] = await owner.sql<Record<string, number>[]>`select
      (select count(*)::int from wms.role_grant where module_key in ${owner.sql(MODULES)}) as grants,
      (select count(*)::int from wms.alert where rule = 'fill-threshold') as alerts,
      (select count(*)::int from wms.outbox_event where payload->>'rule' = 'fill-threshold') as outbox,
      (select count(*)::int from pgboss.job where data->'payload'->>'rule' = 'fill-threshold') as jobs,
      (select count(*)::int from wms.audit_event where table_name in ${owner.sql(EIGHT)} or parent_table in ${owner.sql(EIGHT)}) as audit`
    assert.deepEqual(left, { grants: 0, alerts: 0, outbox: 0, jobs: 0, audit: 0 })
  })

  test("every row that has nothing to do with the features is as it was", async () => {
    assert.deepEqual([...(await untouched())], [...untouchedBefore])
  })

  test("the check refuses the removed rule", async () => {
    await assert.rejects(
      owner.sql`insert into wms.alert (company_id, project_id, kind, severity, source, title, details, detected_at, driver_id, rule, rule_key) values (${ids.company}, ${ids.project}, 'asset', 'medium', 'rule', 'Container is full', 'Read at 91%', now(), ${ids.driver}, 'fill-threshold', 'fill-threshold:two')`,
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, "23514")
        assert.equal((error as { constraint_name?: string }).constraint_name, "alert_rule_one_of")
        return true
      },
    )
  })

  test("a second run applies nothing: the journal holds 0135 once, by its `when`, and the migrator reports nothing pending", async () => {
    assert.deepEqual(again, [])
    const [row] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from ${owner.sql(MIGRATIONS_SCHEMA)}.${owner.sql(MIGRATIONS_TABLE)} where created_at = ${removalWhen as number}`
    assert.equal(row?.rows, 1)
  })
})
