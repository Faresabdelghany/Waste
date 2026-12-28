// `0132_site_visits_removed` through the migrator: each case copies a database
// migrated to the file before it, writes the rows it needs in SQL over the
// columns the tables had then (never through today's schema, which no longer
// has them), and migrates through it. The guard refuses a `visit` event that is
// invoiced history — named by an invoice line, or undone by a reversal — and a
// product sold per visit that something outside the feature still names, and
// the refused migration changes nothing; with only the feature's own rows
// present it drops the six tables and deletes what other tables held of the
// feature, leaves every other row as it was, and a second run applies nothing.
import assert from "node:assert/strict"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"

import { migrate } from "drizzle-orm/postgres-js/migrator"

import { createDb, type Database } from "../client"
import { MIGRATIONS_SCHEMA, MIGRATIONS_TABLE } from "../journal-check"
import { MIGRATION_SEARCH_PATH, MIGRATIONS_FOLDER, migrateDatabase } from "../migrate"
import { databaseUnderTest, freshDatabase, type FreshDatabase } from "./database"
import { migrateThrough } from "./migrate-through"

const database = databaseUnderTest()

const REMOVAL = "0132_site_visits_removed"
const SIX = ["access_credential", "site_visit", "site_visit_fraction", "visit_rule", "visit_rule_step", "visit_rule_free_fraction"]
const OLD_DESCRIPTION = "Recycling-centre check-in and the visit ledger"

const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] }
const removalWhen = journal.entries.find((entry) => entry.tag === REMOVAL)?.when

/** A fixed id of this file's. */
const idOf = (serial: number): string => `019b3c00-0000-7000-8000-${serial.toString(16).padStart(12, "0")}`
const ids = {
  company: idOf(1),
  project: idOf(2),
  customer: idOf(3),
  property: idOf(4),
  agreement: idOf(5),
  fraction: idOf(6),
  site: idOf(7),
  visitProduct: idOf(8),
  otherProduct: idOf(9),
  priceList: idOf(10),
  visitRow: idOf(11),
  otherRow: idOf(12),
  attendant: idOf(13),
  custom: idOf(14),
  credential: idOf(15),
  rule: idOf(16),
  visit: idOf(17),
  visitEvent: idOf(18),
  subscription: idOf(19),
  otherEvent: idOf(20),
  otherGrant: idOf(21),
  billingRun: idOf(22),
  invoice: idOf(23),
  reversal: idOf(24),
  visitSubscription: idOf(25),
}

/** The world every case starts from: a company and its project, a household's agreement, a recycling centre, two products with their prices, the Site attendant and a custom role with their grants, and a subscription's charge that has nothing to do with the feature. */
async function seedWorld(owner: Database): Promise<void> {
  const { sql } = owner
  await sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status) values (${ids.company}, ${ids.company}, 'Company v', 'Company v A/S', '44444444', 'DK', 'active')`
  await sql`insert into wms.project (id, company_id, name, kind, language, currency, timezone, status) values (${ids.project}, ${ids.company}, 'Project v', 'Municipality', 'da', 'DKK', 'Europe/Copenhagen', 'active')`
  await sql`insert into wms.customer (id, company_id, kind, name, status) values (${ids.customer}, ${ids.company}, 'person', 'Ida Visitor', 'active')`
  await sql`insert into wms.property (id, company_id, project_id, name, address, kind, status) values (${ids.property}, ${ids.company}, ${ids.project}, 'Parkvej 18', 'Parkvej 18, 2100 København Ø', 'residential', 'active')`
  await sql`insert into wms.agreement (id, company_id, project_id, valid_from, number, customer_id, payer_customer_id, status, billing_cadence, currency)
    values (${ids.agreement}, ${ids.company}, ${ids.project}, '2026-01-01', 'AGR-V1', ${ids.customer}, ${ids.customer}, 'active', 'monthly', 'DKK')`
  await sql`insert into wms.waste_fraction (id, company_id, key, name) values (${ids.fraction}, ${ids.company}, 'garden', 'Garden waste')`
  await sql`insert into wms.drop_off_point (id, company_id, project_id, code, name, kind, address, location, status)
    values (${ids.site}, ${ids.company}, ${ids.project}, 'RC1', 'Recycling centre North', 'recycling-centre', 'Nordvej 1', extensions.ST_SetSRID(extensions.ST_MakePoint(12.55, 55.71), 4326), 'active')`
  await sql`insert into wms.product (id, company_id, project_id, name, kind, status, unit) values
    (${ids.visitProduct}, ${ids.company}, ${ids.project}, 'Visit', 'additional-service', 'active', 'visit'),
    (${ids.otherProduct}, ${ids.company}, ${ids.project}, 'Bin rental', 'recurring-service', 'active', 'month')`
  await sql`insert into wms.price_list (id, company_id, project_id, valid_from, code, name, currency) values (${ids.priceList}, ${ids.company}, ${ids.project}, '2026-01-01', 'STD', 'Standard', 'DKK')`
  await sql`insert into wms.price_list_row (id, company_id, project_id, valid_from, price_list_id, product_id, unit_price_minor) values
    (${ids.visitRow}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.priceList}, ${ids.visitProduct}, 7000),
    (${ids.otherRow}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.priceList}, ${ids.otherProduct}, 31000)`
  await sql`insert into wms.role (id, company_id, key, name, scope, description, system) values
    (${ids.attendant}, ${ids.company}, 'site-attendant', 'Site attendant', 'Assigned projects', ${OLD_DESCRIPTION}, true),
    (${ids.custom}, ${ids.company}, null, 'Gate reader', 'Company', 'Reads the gate', false)`
  await sql`insert into wms.role_grant (id, company_id, role_id, module_key, action) values
    (${idOf(30)}, ${ids.company}, ${ids.attendant}, 'operate.site-visits', 'view'),
    (${idOf(31)}, ${ids.company}, ${ids.attendant}, 'operate.scale-house', 'view'),
    (${idOf(32)}, ${ids.company}, ${ids.custom}, 'customers.site-access', 'view'),
    (${ids.otherGrant}, ${ids.company}, ${ids.custom}, 'operate.tickets', 'view')`
  await sql`insert into wms.subscription (id, company_id, project_id, valid_from, agreement_id, product_id, property_id) values (${ids.subscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.agreement}, ${ids.otherProduct}, ${ids.property})`
  await sql`insert into wms.billable_event (id, company_id, project_id, kind, service_date, agreement_id, subscription_id, product_id, quantity, block_reason, charge_period_from, charge_period_to, charged_days, period_days)
    values (${ids.otherEvent}, ${ids.company}, ${ids.project}, 'subscription', '2026-11-01', ${ids.agreement}, ${ids.subscription}, ${ids.otherProduct}, 1, 'no-price-row', '2026-11-01', '2026-12-01', 30, 30)`
}

/** The feature's own rows: a credential, a rule with a step and a free fraction, an admitted visit with a fraction and its uninvoiced charge, an outbox row of each kind, and their pg-boss jobs and queues. */
async function seedFeature(owner: Database): Promise<void> {
  const { sql } = owner
  await sql`insert into wms.access_credential (id, company_id, project_id, valid_from, kind, value, customer_id, agreement_id) values (${ids.credential}, ${ids.company}, ${ids.project}, '2026-01-01', 'plate', 'AB12345', ${ids.customer}, ${ids.agreement})`
  await sql`insert into wms.visit_rule (id, company_id, project_id, valid_from, free_visits) values (${ids.rule}, ${ids.company}, ${ids.project}, '2026-01-01', 12)`
  await sql`insert into wms.visit_rule_step (company_id, project_id, rule_id, position, product_id) values (${ids.company}, ${ids.project}, ${ids.rule}, 1, ${ids.visitProduct})`
  await sql`insert into wms.visit_rule_free_fraction (company_id, project_id, rule_id, waste_fraction_id) values (${ids.company}, ${ids.project}, ${ids.rule}, ${ids.fraction})`
  await sql`insert into wms.site_visit (id, company_id, project_id, site_id, occurred_at, service_date, source, identification, identifier_value, credential_id, customer_id, agreement_id, outcome, charge_basis, charge_product_id)
    values (${ids.visit}, ${ids.company}, ${ids.project}, ${ids.site}, '2026-11-02T09:00:00Z', '2026-11-02', 'gate', 'plate', 'AB12345', ${ids.credential}, ${ids.customer}, ${ids.agreement}, 'admitted', 'per-visit', ${ids.visitProduct})`
  await sql`insert into wms.site_visit_fraction (company_id, project_id, visit_id, waste_fraction_id) values (${ids.company}, ${ids.project}, ${ids.visit}, ${ids.fraction})`
  await sql`insert into wms.billable_event (id, company_id, project_id, kind, service_date, agreement_id, product_id, quantity, block_reason, visit_id, source_event_id)
    values (${ids.visitEvent}, ${ids.company}, ${ids.project}, 'visit', '2026-11-02', ${ids.agreement}, ${ids.visitProduct}, 1, 'no-price-row', ${ids.visit}, ${idOf(40)})`
  await sql`insert into wms.outbox_event (id, company_id, project_id, kind, aggregate_kind, aggregate_id, occurred_at, payload) values
    (${idOf(40)}, ${ids.company}, ${ids.project}, 'site-visit-recorded', 'site-visit', ${ids.visit}, now(), '{}'),
    (${idOf(41)}, ${ids.company}, ${ids.project}, 'site-visit-voided', 'site-visit', ${ids.visit}, now(), '{}')`
  for (const queue of ["outbox.site-visit-recorded", "outbox.site-visit-recorded.finance", "outbox.site-visit-voided", "outbox.dead"]) await sql`select pgboss.create_queue(${queue}, '{"policy":"standard"}'::jsonb)`
  await sql`insert into pgboss.job (name, data) values
    ('outbox.site-visit-recorded.finance', '{"kind":"site-visit-recorded"}'),
    ('outbox.dead', '{"kind":"site-visit-voided"}'),
    ('outbox.dead', '{"kind":"route-dispatched"}')`
}

/** The messages of an error and of the error it wraps, as one string. */
const messagesOf = (error: unknown): string => {
  const parts: string[] = []
  for (let each: unknown = error; each instanceof Error; each = each.cause) parts.push(each.message)
  return parts.join(" | ")
}

describe(`${REMOVAL}, through the migrator`, { skip: database.skip }, () => {
  let base: FreshDatabase
  let folder: string

  before(async () => {
    assert.ok(removalWhen !== undefined, `${REMOVAL} is in the journal`)
    base = await freshDatabase(database.adminUrl, "waste_visits_removed_base")
    // The migrations folder as it stood before 0132: the same bytes, its journal cut short there.
    folder = mkdtempSync(path.join(tmpdir(), "waste-visits-removed-"))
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
  })
  after(async () => {
    await base?.drop()
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true })
  })

  /** A copy of the database before 0132, with `seed` written into it as the owner. */
  async function copyWith(seed: (owner: Database) => Promise<void>): Promise<FreshDatabase> {
    const fresh = await freshDatabase(database.adminUrl, "waste_visits_removed", { template: base.name })
    const owner = createDb(fresh.url, { max: 1 })
    try {
      await seed(owner)
    } finally {
      await owner.close()
    }
    return fresh
  }

  const recorded = async (owner: Database): Promise<number> => {
    const [row] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from ${owner.sql(MIGRATIONS_SCHEMA)}.${owner.sql(MIGRATIONS_TABLE)} where created_at = ${removalWhen as number}`
    return row?.rows ?? 0
  }

  /** Migrates to the head, which must refuse with `pattern`, and answers what the database holds afterwards. */
  async function refused(fresh: FreshDatabase, pattern: RegExp): Promise<{ tables: number; visitEvents: number; visitProducts: number; grants: number; recorded: number }> {
    await assert.rejects(migrateDatabase(fresh.url), (error) => {
      assert.match(messagesOf(error), pattern)
      return true
    })
    const owner = createDb(fresh.url, { max: 1 })
    try {
      const [held] = await owner.sql<{ tables: number; visitEvents: number; visitProducts: number; grants: number }[]>`select
        (select count(*)::int from pg_catalog.pg_tables where schemaname = 'wms' and tablename in ${owner.sql(SIX)}) as tables,
        (select count(*)::int from wms.billable_event where kind = 'visit') as "visitEvents",
        (select count(*)::int from wms.product where unit = 'visit') as "visitProducts",
        (select count(*)::int from wms.role_grant where module_key in ('operate.site-visits', 'customers.site-access')) as grants`
      assert.ok(held)
      return { ...held, recorded: await recorded(owner) }
    } finally {
      await owner.close()
    }
  }

  describe("refuses a visit event that is invoiced history, and changes nothing", () => {
    test("one an invoice line names", async () => {
      const fresh = await copyWith(async (owner) => {
        await seedWorld(owner)
        await seedFeature(owner)
        const { sql } = owner
        await sql`insert into wms.billing_run (id, company_id, project_id, period_from, period_to) values (${ids.billingRun}, ${ids.company}, ${ids.project}, '2026-11-01', '2026-11-30')`
        await sql`insert into wms.invoice (id, company_id, project_id, number, kind, customer_id, currency, issued_on, due_on, net_minor, vat_minor, gross_minor, parties, billing_run_id, period_from, period_to)
          values (${ids.invoice}, ${ids.company}, ${ids.project}, 1, 'invoice', ${ids.customer}, 'DKK', '2026-12-01', '2026-12-15', 0, 0, 0, '{"seller":{},"buyer":{}}', ${ids.billingRun}, '2026-11-01', '2026-11-30')`
        await sql`insert into wms.invoice_line (company_id, project_id, invoice_id, position, description, quantity, unit_price_minor, net_minor, vat_percent, vat_minor, billable_event_id)
          values (${ids.company}, ${ids.project}, ${ids.invoice}, 1, 'Visit · 2026-11-02', 1, 0, 0, 25, 0, ${ids.visitEvent})`
      })
      try {
        assert.deepEqual(await refused(fresh, /1 visit event\(s\) that an invoice line, a settlement line or a reversal names .*event 019b3c00-0000-7000-8000-000000000012\)/), { tables: 6, visitEvents: 1, visitProducts: 1, grants: 2, recorded: 0 })
      } finally {
        await fresh.drop()
      }
    })

    test("one a reversal undoes", async () => {
      const fresh = await copyWith(async (owner) => {
        await seedWorld(owner)
        await seedFeature(owner)
        await owner.sql`insert into wms.billable_event (id, company_id, project_id, kind, service_date, agreement_id, product_id, quantity, unit_price_minor, net_minor, vat_percent, vat_minor, currency, reverses_event_id, source_event_id)
          values (${ids.reversal}, ${ids.company}, ${ids.project}, 'reversal', '2026-11-02', ${ids.agreement}, ${ids.visitProduct}, 1, 7000, -7000, 25, -1750, 'DKK', ${ids.visitEvent}, ${idOf(41)})`
      })
      try {
        assert.deepEqual(await refused(fresh, /1 visit event\(s\) that an invoice line, a settlement line or a reversal names/), { tables: 6, visitEvents: 1, visitProducts: 1, grants: 2, recorded: 0 })
      } finally {
        await fresh.drop()
      }
    })
  })

  test("refuses a product sold per visit that a subscription still names, and changes nothing", async () => {
    const fresh = await copyWith(async (owner) => {
      await seedWorld(owner)
      await owner.sql`insert into wms.subscription (id, company_id, project_id, valid_from, agreement_id, product_id, property_id) values (${ids.visitSubscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.agreement}, ${ids.visitProduct}, ${ids.property})`
    })
    try {
      assert.deepEqual(await refused(fresh, /1 row\(s\) of subscription name a product sold per visit through product_id;/), { tables: 6, visitEvents: 0, visitProducts: 1, grants: 2, recorded: 0 })
    } finally {
      await fresh.drop()
    }
  })

  describe("with only the feature's own rows in the way", () => {
    let fresh: FreshDatabase
    let owner: Database
    let applied: string[]
    let again: string[]
    let auditBefore: number
    /** The rows that have nothing to do with the feature, as they stood before. */
    let untouchedBefore: readonly unknown[]

    const untouched = async (): Promise<readonly unknown[]> =>
      owner.sql`select
        (select (to_jsonb(e) - 'visit_id')::text from wms.billable_event e where e.id = ${ids.otherEvent}) as event,
        (select row_to_json(p)::text from wms.product p where p.id = ${ids.otherProduct}) as product,
        (select row_to_json(r)::text from wms.price_list_row r where r.id = ${ids.otherRow}) as price,
        (select row_to_json(g)::text from wms.role_grant g where g.id = ${ids.otherGrant}) as grant,
        (select row_to_json(g)::text from wms.role_grant g where g.id = ${idOf(31)}) as scale_house,
        (select json_agg(a order by a.id)::text from wms.audit_event a where a.table_name = 'product' and a.row_id = ${ids.otherProduct}) as audit,
        (select count(*)::int from pgboss.job where name = 'outbox.dead' and data->>'kind' = 'route-dispatched') as dead_job`

    before(async () => {
      fresh = await copyWith(async (seeding) => {
        await seedWorld(seeding)
        await seedFeature(seeding)
      })
      owner = createDb(fresh.url, { max: 1 })
      const [audited] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from wms.audit_event where table_name in ${owner.sql(SIX)} or parent_table in ${owner.sql(SIX)}`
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
    })

    test("the rows were there: the six tables' audit trail among them", () => {
      assert.ok(auditBefore >= 6, `the six tables wrote their audit rows (${auditBefore})`)
    })

    test("the migrator applies it first", () => {
      assert.equal(applied[0], REMOVAL)
    })

    test("the six tables are gone, and so is the billable event's visit column", async () => {
      const tables = await owner.sql`select tablename from pg_catalog.pg_tables where schemaname = 'wms' and tablename in ${owner.sql(SIX)}`
      assert.deepEqual([...tables], [])
      const columns = await owner.sql`select 1 from information_schema.columns where table_schema = 'wms' and table_name = 'billable_event' and column_name = 'visit_id'`
      assert.deepEqual([...columns], [])
    })

    test("nothing of the feature remains in the tables that stay", async () => {
      const [left] = await owner.sql<Record<string, number>[]>`select
        (select count(*)::int from wms.billable_event where kind = 'visit') as events,
        (select count(*)::int from wms.product where unit = 'visit') as products,
        (select count(*)::int from wms.price_list_row where id = ${ids.visitRow}) as prices,
        (select count(*)::int from wms.role_grant where module_key in ('operate.site-visits', 'customers.site-access')) as grants,
        (select count(*)::int from wms.outbox_event where kind like 'site-visit-%' or aggregate_kind = 'site-visit') as outbox,
        (select count(*)::int from wms.audit_event where table_name in ${owner.sql(SIX)} or parent_table in ${owner.sql(SIX)}) as audit,
        (select count(*)::int from pgboss.queue where name like 'outbox.site-visit-%') as queues,
        (select count(*)::int from pgboss.job where data->>'kind' like 'site-visit-%') as jobs`
      assert.deepEqual(left, { events: 0, products: 0, prices: 0, grants: 0, outbox: 0, audit: 0, queues: 0, jobs: 0 })
    })

    test("every row that has nothing to do with the feature is as it was, and the Site attendant's seeded description follows its charter", async () => {
      assert.deepEqual([...(await untouched())], [...untouchedBefore])
      const [attendant] = await owner.sql<{ description: string }[]>`select description from wms.role where id = ${ids.attendant}`
      assert.equal(attendant?.description, "The scale house's window at our own sites")
    })

    test("the checks refuse the removed values", async () => {
      const checkViolation = (constraint: string) => (error: unknown) => {
        assert.equal((error as { code?: string }).code, "23514")
        assert.equal((error as { constraint_name?: string }).constraint_name, constraint)
        return true
      }
      await assert.rejects(
        owner.sql`insert into wms.billable_event (company_id, project_id, kind, service_date, agreement_id, product_id, quantity, block_reason, source_event_id) values (${ids.company}, ${ids.project}, 'visit', '2026-11-03', ${ids.agreement}, ${ids.otherProduct}, 1, 'no-price-row', ${idOf(42)})`,
        checkViolation("billable_event_kind_one_of"),
      )
      await assert.rejects(owner.sql`update wms.billable_event set cancelled_at = now(), cancel_reason = 'visit-voided' where id = ${ids.otherEvent}`, checkViolation("billable_event_cancel_reason_one_of"))
      await assert.rejects(owner.sql`update wms.product set unit = 'visit' where id = ${ids.otherProduct}`, checkViolation("product_unit_one_of"))
      await assert.rejects(
        owner.sql`insert into wms.outbox_event (company_id, project_id, kind, aggregate_kind, aggregate_id, occurred_at, payload) values (${ids.company}, ${ids.project}, 'site-visit-recorded', 'route', ${ids.otherEvent}, now(), '{}')`,
        checkViolation("outbox_event_kind_one_of"),
      )
      await assert.rejects(
        owner.sql`insert into wms.outbox_event (company_id, project_id, kind, aggregate_kind, aggregate_id, occurred_at, payload) values (${ids.company}, ${ids.project}, 'route-dispatched', 'site-visit', ${ids.otherEvent}, now(), '{}')`,
        checkViolation("outbox_event_aggregate_kind_one_of"),
      )
    })

    test("a second run applies nothing: the journal holds 0132 once, by its `when`, and the migrator reports nothing pending", async () => {
      assert.deepEqual(again, [])
      assert.equal(await recorded(owner), 1)
    })
  })
})
