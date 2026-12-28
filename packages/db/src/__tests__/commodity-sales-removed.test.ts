// `0136_commodity_sales_removed` through the migrator: a database migrated to
// the file before it is given a grade and a sales contract with its price in
// SQL over the columns the tables had then (never through today's schema, which
// no longer has them) and migrated through it. It drops the three tables and
// deletes the grants on the module and the tables' audit trail, leaves every
// other row as it was, and a second run applies nothing.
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

const REMOVAL = "0136_commodity_sales_removed"
const THREE = ["commodity_grade", "sales_contract", "sales_contract_price"]

const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] }
const removalWhen = journal.entries.find((entry) => entry.tag === REMOVAL)?.when

/** A fixed id of this file's. */
const idOf = (serial: number): string => `019b3e00-0000-7000-8000-${serial.toString(16).padStart(12, "0")}`
const ids = {
  company: idOf(1),
  project: idOf(2),
  customer: idOf(3),
  fraction: idOf(4),
  role: idOf(5),
  otherGrant: idOf(6),
  grade: idOf(7),
  contract: idOf(8),
}

/** A company with a buyer, a fraction and a role, and the feature's own rows: a grade, a contract with its first price, and a grant on the module. */
async function seed(owner: Database): Promise<void> {
  const { sql } = owner
  await sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status) values (${ids.company}, ${ids.company}, 'Company c', 'Company c A/S', '66666666', 'DK', 'active')`
  await sql`insert into wms.project (id, company_id, name, kind, language, currency, timezone, status) values (${ids.project}, ${ids.company}, 'Project c', 'Municipality', 'da', 'DKK', 'Europe/Copenhagen', 'active')`
  await sql`insert into wms.customer (id, company_id, kind, name, status) values (${ids.customer}, ${ids.company}, 'organisation', 'Harbour Recycling ApS', 'active')`
  await sql`insert into wms.waste_fraction (id, company_id, key, name) values (${ids.fraction}, ${ids.company}, 'plastic', 'Plastic')`
  await sql`insert into wms.role (id, company_id, key, name, scope, description, system) values (${ids.role}, ${ids.company}, null, 'Seller', 'Company', 'Sells sorted material', false)`
  await sql`insert into wms.role_grant (id, company_id, role_id, module_key, action) values
    (${idOf(20)}, ${ids.company}, ${ids.role}, 'commercial.sales-contracts', 'view'),
    (${ids.otherGrant}, ${ids.company}, ${ids.role}, 'operate.tickets', 'view')`
  await sql`insert into wms.commodity_grade (id, company_id, code, name, waste_fraction_id) values (${ids.grade}, ${ids.company}, 'hdpe-natural', 'HDPE natural', ${ids.fraction})`
  await sql`insert into wms.sales_contract (id, company_id, project_id, valid_from, number, customer_id, grade_id, quantity_kg, status) values (${ids.contract}, ${ids.company}, ${ids.project}, '2026-11-01', 1, ${ids.customer}, ${ids.grade}, 25000, 'open')`
  await sql`insert into wms.sales_contract_price (company_id, project_id, valid_from, sales_contract_id, price_per_tonne_minor) values (${ids.company}, ${ids.project}, '2026-11-01', ${ids.contract}, 85000)`
}

describe(`${REMOVAL}, through the migrator`, { skip: database.skip }, () => {
  let base: FreshDatabase
  let folder: string
  let fresh: FreshDatabase
  let owner: Database
  let applied: string[]
  let again: string[]
  let auditBefore: number
  /** The rows that have nothing to do with the feature, as they stood before. */
  let untouchedBefore: readonly unknown[]

  const untouched = async (): Promise<readonly unknown[]> =>
    owner.sql`select
      (select row_to_json(g)::text from wms.role_grant g where g.id = ${ids.otherGrant}) as grant,
      (select row_to_json(c)::text from wms.customer c where c.id = ${ids.customer}) as customer,
      (select row_to_json(f)::text from wms.waste_fraction f where f.id = ${ids.fraction}) as fraction,
      (select json_agg(a order by a.id)::text from wms.audit_event a where a.table_name = 'customer' and a.row_id = ${ids.customer}) as audit`

  before(async () => {
    assert.ok(removalWhen !== undefined, `${REMOVAL} is in the journal`)
    base = await freshDatabase(database.adminUrl, "waste_commodity_removed_base")
    // The migrations folder as it stood before 0136: the same bytes, its journal cut short there.
    folder = mkdtempSync(path.join(tmpdir(), "waste-commodity-removed-"))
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
    fresh = await freshDatabase(database.adminUrl, "waste_commodity_removed", { template: base.name })
    owner = createDb(fresh.url, { max: 1 })
    await seed(owner)
    const [audited] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from wms.audit_event where table_name in ${owner.sql(THREE)} or parent_table in ${owner.sql(THREE)}`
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

  test("the rows were there: the three tables' audit trail among them", () => {
    assert.ok(auditBefore >= 3, `the grade, the contract and its price wrote their audit rows (${auditBefore})`)
  })

  test("the migrator applies it first", () => {
    assert.equal(applied[0], REMOVAL)
  })

  test("the three tables are gone", async () => {
    const tables = await owner.sql`select tablename from pg_catalog.pg_tables where schemaname = 'wms' and tablename in ${owner.sql(THREE)}`
    assert.deepEqual([...tables], [])
  })

  test("nothing of the feature remains in the tables that stay", async () => {
    const [left] = await owner.sql<Record<string, number>[]>`select
      (select count(*)::int from wms.role_grant where module_key = 'commercial.sales-contracts') as grants,
      (select count(*)::int from wms.audit_event where table_name in ${owner.sql(THREE)} or parent_table in ${owner.sql(THREE)}) as audit`
    assert.deepEqual(left, { grants: 0, audit: 0 })
  })

  test("every row that has nothing to do with the feature is as it was: the buyer stays a customer", async () => {
    assert.deepEqual([...(await untouched())], [...untouchedBefore])
  })

  test("a second run applies nothing: the journal holds 0136 once, by its `when`, and the migrator reports nothing pending", async () => {
    assert.deepEqual(again, [])
    const [row] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from ${owner.sql(MIGRATIONS_SCHEMA)}.${owner.sql(MIGRATIONS_TABLE)} where created_at = ${removalWhen as number}`
    assert.equal(row?.rows, 1)
  })
})
