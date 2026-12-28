// `0138_shared_collection_points_removed` through the migrator: a database
// migrated to the file before it is given, in SQL over the columns the tables
// had then (never through today's schema, which no longer has them), a company
// served at a property and at a shared point — a subscription at each, a bin
// under each and a public one at the point, a route with a stop at each and the
// Plan that orders them, a ticket at the point with its follow-up and one at
// the property booked into the point's stop, an application, a charge of each
// subscription, outbox events with their jobs, and a grant on the module — and
// migrated through it. What stood at the point is deleted with what hangs off
// it, the two tables and the columns are gone, every other row is as it was,
// and a second run applies nothing. A charge of the point's subscription that
// an invoice line names is invoiced history: the migration refuses and changes
// nothing.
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

const REMOVAL = "0138_shared_collection_points_removed"
const TABLES = ["shared_collection_point", "shared_collection_point_member"]
const MODULE = "customers.shared"
const QUEUE = "outbox.pickup-skipped.finance"

const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] }
const removalWhen = journal.entries.find((entry) => entry.tag === REMOVAL)?.when

/** A fixed id of this file's. */
const idOf = (serial: number): string => `019b3f10-0000-7000-8000-${serial.toString(16).padStart(12, "0")}`
const ids = {
  company: idOf(1),
  project: idOf(2),
  customer: idOf(3),
  property: idOf(4),
  agreement: idOf(5),
  product: idOf(6),
  fraction: idOf(7),
  containerType: idOf(8),
  warehouse: idOf(9),
  role: idOf(10),
  user: idOf(11),
  ticketType: idOf(12),
  point: idOf(20),
  keptSubscription: idOf(30),
  pointSubscription: idOf(31),
  keptBin: idOf(40),
  subscribedBin: idOf(41),
  publicBin: idOf(42),
  keptPlacement: idOf(50),
  subscribedPlacement: idOf(51),
  publicPlacement: idOf(52),
  receipt: idOf(60),
  issue: idOf(61),
  route: idOf(70),
  plan: idOf(71),
  keptStop: idOf(80),
  pointStop: idOf(81),
  pointTicket: idOf(90),
  followUp: idOf(91),
  keptTicket: idOf(92),
  application: idOf(100),
  keptCharge: idOf(110),
  pointCharge: idOf(111),
  keptEvent: idOf(120),
  pointEvent: idOf(121),
  otherGrant: idOf(130),
  billingRun: idOf(140),
  invoice: idOf(141),
}

/** Everything the feature does not own: a company with a property served under an agreement, its catalogue, a warehouse, an account, and a role with a grant elsewhere. */
async function seedWorld(owner: Database): Promise<void> {
  const { sql } = owner
  await sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status) values (${ids.company}, ${ids.company}, 'Company p', 'Company p A/S', '88888888', 'DK', 'active')`
  await sql`insert into wms.project (id, company_id, name, kind, language, currency, timezone, status) values (${ids.project}, ${ids.company}, 'Project p', 'Municipality', 'da', 'DKK', 'Europe/Copenhagen', 'active')`
  await sql`insert into wms.customer (id, company_id, kind, name, status) values (${ids.customer}, ${ids.company}, 'person', 'Ida Household', 'active')`
  await sql`insert into wms.property (id, company_id, project_id, name, address, kind, status) values (${ids.property}, ${ids.company}, ${ids.project}, 'Parkvej 18', 'Parkvej 18, 2100 København Ø', 'residential', 'active')`
  await sql`insert into wms.agreement (id, company_id, project_id, valid_from, number, customer_id, payer_customer_id, status, billing_cadence, currency)
    values (${ids.agreement}, ${ids.company}, ${ids.project}, '2026-01-01', 'AGR-P1', ${ids.customer}, ${ids.customer}, 'active', 'monthly', 'DKK')`
  await sql`insert into wms.product (id, company_id, project_id, name, kind, status, unit) values (${ids.product}, ${ids.company}, ${ids.project}, 'Residual 240 L', 'recurring-service', 'active', 'month')`
  await sql`insert into wms.waste_fraction (id, company_id, key, name) values (${ids.fraction}, ${ids.company}, 'residual', 'Residual waste')`
  await sql`insert into wms.container_type (id, company_id, name) values (${ids.containerType}, ${ids.company}, '240 L bin')`
  await sql`insert into wms.warehouse (id, company_id, project_id, code, name, address, status) values (${ids.warehouse}, ${ids.company}, ${ids.project}, 'WH-1', 'Yard', 'Yardvej 1, 2100 København Ø', 'active')`
  await sql`insert into wms.role (id, company_id, key, name, scope, description, system) values (${ids.role}, ${ids.company}, null, 'Point reader', 'Company', 'Reads the points', false)`
  await sql`insert into wms.user_account (id, company_id, email, full_name, role_id) values (${ids.user}, ${ids.company}, 'office@company-p.example', 'Office Clerk', ${ids.role})`
  await sql`insert into wms.role_grant (id, company_id, role_id, module_key, action) values (${ids.otherGrant}, ${ids.company}, ${ids.role}, 'operate.tickets', 'view')`
  await sql`insert into wms.ticket_type (id, company_id, name, kind) values (${ids.ticketType}, ${ids.company}, 'Missed collection', 'missed-collection')`
  await sql`insert into wms.container (id, company_id, project_id, label, container_type_id, ownership) values
    (${ids.keptBin}, ${ids.company}, ${ids.project}, 'BIN-1', ${ids.containerType}, 'company'),
    (${ids.subscribedBin}, ${ids.company}, ${ids.project}, 'BIN-2', ${ids.containerType}, 'company'),
    (${ids.publicBin}, ${ids.company}, ${ids.project}, 'BIN-3', ${ids.containerType}, 'company')`
  await sql`insert into wms.subscription (id, company_id, project_id, valid_from, agreement_id, product_id, property_id) values (${ids.keptSubscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.agreement}, ${ids.product}, ${ids.property})`
  await sql`insert into wms.container_service_placement (id, company_id, project_id, valid_from, container_id, subscription_id, waste_fraction_id) values (${ids.keptPlacement}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.keptBin}, ${ids.keptSubscription}, ${ids.fraction})`
  await sql`insert into wms.stock_movement (id, company_id, project_id, container_id, kind, from_kind, to_kind, to_warehouse_id, occurred_at, recorded_by)
    values (${ids.receipt}, ${ids.company}, ${ids.project}, ${ids.publicBin}, 'receipt', 'supplier', 'warehouse', ${ids.warehouse}, '2026-01-01T07:00:00Z', ${ids.user})`
  await sql`insert into wms.route (id, company_id, project_id, service_date, operating_date, number) values (${ids.route}, ${ids.company}, ${ids.project}, '2026-11-03', '2026-11-03', 1)`
  await sql`insert into wms.pickup (id, company_id, project_id, route_id, position, waste_fraction_id, container_id, property_id) values (${ids.keptStop}, ${ids.company}, ${ids.project}, ${ids.route}, 1, ${ids.fraction}, ${ids.keptBin}, ${ids.property})`
  await sql`insert into wms.billable_event (id, company_id, project_id, kind, service_date, agreement_id, subscription_id, product_id, quantity, block_reason, charge_period_from, charge_period_to, charged_days, period_days)
    values (${ids.keptCharge}, ${ids.company}, ${ids.project}, 'subscription', '2026-11-01', ${ids.agreement}, ${ids.keptSubscription}, ${ids.product}, 1, 'no-price-row', '2026-11-01', '2026-12-01', 30, 30)`
  await sql`insert into wms.outbox_event (id, company_id, project_id, kind, aggregate_kind, aggregate_id, occurred_at, payload) values (${ids.keptEvent}, ${ids.company}, ${ids.project}, 'pickup-skipped', 'pickup', ${ids.keptStop}, now(), '{}')`
  await sql`select pgboss.create_queue(${QUEUE}, '{"policy":"standard"}'::jsonb)`
  await sql`insert into pgboss.job (name, data) values (${QUEUE}, ${JSON.stringify({ id: ids.keptEvent, kind: "pickup-skipped" })}::jsonb)`
}

/** The feature's own rows: the point with a member, a subscription there with its bin and a public bin issued to the point, a stop at the point in the route's Plan, a ticket about it with a follow-up, a ticket at the property booked into that stop, an application, a charge, an outbox event with its job, and a grant on the module. */
async function seedFeature(owner: Database): Promise<void> {
  const { sql } = owner
  await sql`insert into wms.shared_collection_point (id, company_id, project_id, name, kind, address, location, operating_model, access_mode, billing_mode, status)
    values (${ids.point}, ${ids.company}, ${ids.project}, 'Parkvej underground point', 'underground', 'Parkvej 20, 2100 København Ø', extensions.st_setsrid(extensions.st_makepoint(12.5683, 55.6761), 4326), 'municipal', 'open', 'municipal', 'open')`
  await sql`insert into wms.shared_collection_point_member (company_id, project_id, shared_collection_point_id, property_id, role) values (${ids.company}, ${ids.project}, ${ids.point}, ${ids.property}, 'service-member')`
  await sql`insert into wms.role_grant (company_id, role_id, module_key, action) values (${ids.company}, ${ids.role}, ${MODULE}, 'view')`
  await sql`insert into wms.subscription (id, company_id, project_id, valid_from, agreement_id, product_id, shared_collection_point_id) values (${ids.pointSubscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.agreement}, ${ids.product}, ${ids.point})`
  await sql`insert into wms.container_service_placement (id, company_id, project_id, valid_from, container_id, subscription_id, shared_collection_point_id, waste_fraction_id) values
    (${ids.subscribedPlacement}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.subscribedBin}, ${ids.pointSubscription}, null, ${ids.fraction}),
    (${ids.publicPlacement}, ${ids.company}, ${ids.project}, '2026-01-02', ${ids.publicBin}, null, ${ids.point}, ${ids.fraction})`
  await sql`insert into wms.stock_movement (id, company_id, project_id, container_id, kind, from_kind, from_warehouse_id, to_kind, placement_id, occurred_at, recorded_by)
    values (${ids.issue}, ${ids.company}, ${ids.project}, ${ids.publicBin}, 'issue', 'warehouse', ${ids.warehouse}, 'service', ${ids.publicPlacement}, '2026-01-02T07:00:00Z', ${ids.user})`
  await sql`insert into wms.pickup (id, company_id, project_id, route_id, position, waste_fraction_id, container_id, shared_collection_point_id) values (${ids.pointStop}, ${ids.company}, ${ids.project}, ${ids.route}, 2, ${ids.fraction}, ${ids.subscribedBin}, ${ids.point})`
  await sql`insert into wms.plan (id, company_id, project_id, route_id, solver, fingerprint, trip, provider) values (${ids.plan}, ${ids.company}, ${ids.project}, ${ids.route}, 'baseline', 'fp', 'stops-only', 'fake')`
  await sql`insert into wms.plan_stop (company_id, project_id, route_id, plan_id, pickup_id, position) values
    (${ids.company}, ${ids.project}, ${ids.route}, ${ids.plan}, ${ids.keptStop}, 1),
    (${ids.company}, ${ids.project}, ${ids.route}, ${ids.plan}, ${ids.pointStop}, 2)`
  await sql`update wms.route set active_plan_id = ${ids.plan} where id = ${ids.route}`
  await sql`insert into wms.ticket (id, company_id, project_id, number, kind, source, subject, description, occurred_at, ticket_type_id, created_by, route_id, pickup_id, shared_collection_point_id, property_id, parent_ticket_id, booked_route_id, booked_pickup_id) values
    (${ids.pointTicket}, ${ids.company}, ${ids.project}, 1, 'missed-collection', 'office', 'Missed at the point', 'The point was not emptied', '2026-11-03T08:00:00Z', ${ids.ticketType}, ${ids.user}, ${ids.route}, ${ids.pointStop}, ${ids.point}, null, null, null, null),
    (${ids.followUp}, ${ids.company}, ${ids.project}, 2, 'missed-collection', 'office', 'Follow-up', 'Called the caretaker', '2026-11-03T09:00:00Z', ${ids.ticketType}, ${ids.user}, null, null, null, ${ids.property}, ${ids.pointTicket}, null, null),
    (${ids.keptTicket}, ${ids.company}, ${ids.project}, 3, 'missed-collection', 'office', 'Missed at the property', 'Booked into the next stop', '2026-11-03T10:00:00Z', ${ids.ticketType}, ${ids.user}, null, null, null, ${ids.property}, null, ${ids.route}, ${ids.pointStop})`
  await sql`insert into wms.ticket_event (company_id, project_id, ticket_id, kind, status) values
    (${ids.company}, ${ids.project}, ${ids.pointTicket}, 'created', 'open'),
    (${ids.company}, ${ids.project}, ${ids.keptTicket}, 'created', 'open')`
  await sql`insert into wms.application (id, company_id, project_id, number, kind, channel, received_on, customer_id, shared_collection_point_id, statement) values (${ids.application}, ${ids.company}, ${ids.project}, 1, 'shared-bin', 'phone', '2026-11-01', ${ids.customer}, ${ids.point}, 'We would like to use the point')`
  await sql`insert into wms.billable_event (id, company_id, project_id, kind, service_date, agreement_id, subscription_id, product_id, quantity, block_reason, charge_period_from, charge_period_to, charged_days, period_days)
    values (${ids.pointCharge}, ${ids.company}, ${ids.project}, 'subscription', '2026-11-01', ${ids.agreement}, ${ids.pointSubscription}, ${ids.product}, 1, 'no-price-row', '2026-11-01', '2026-12-01', 30, 30)`
  await sql`insert into wms.outbox_event (id, company_id, project_id, kind, aggregate_kind, aggregate_id, occurred_at, payload) values (${ids.pointEvent}, ${ids.company}, ${ids.project}, 'pickup-skipped', 'pickup', ${ids.pointStop}, now(), '{}')`
  await sql`insert into pgboss.job (name, data) values (${QUEUE}, ${JSON.stringify({ id: ids.pointEvent, kind: "pickup-skipped" })}::jsonb)`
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
    base = await freshDatabase(database.adminUrl, "waste_points_removed_base")
    // The migrations folder as it stood before 0138: the same bytes, its journal cut short there.
    folder = mkdtempSync(path.join(tmpdir(), "waste-points-removed-"))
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

  /** A copy of the database before 0138, with `seed` written into it as the owner. */
  async function copyWith(name: string, seed: (owner: Database) => Promise<void>): Promise<FreshDatabase> {
    const fresh = await freshDatabase(database.adminUrl, name, { template: base.name })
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

  describe("a database with a shared point in use", () => {
    let fresh: FreshDatabase
    let owner: Database
    let applied: string[]
    let again: string[]
    let auditBefore: number
    /** The rows that have nothing to do with the feature, as they stood before, over the columns that stay. */
    let untouchedBefore: readonly unknown[]

    const untouched = async (): Promise<readonly unknown[]> =>
      owner.sql`select
        (select row_to_json(g)::text from wms.role_grant g where g.id = ${ids.otherGrant}) as grant,
        (select row_to_json(s)::text from (select id, valid_from, valid_to, agreement_id, product_id, property_id, quantity, updated_at from wms.subscription where id = ${ids.keptSubscription}) s) as subscription,
        (select row_to_json(p)::text from (select id, valid_from, valid_to, container_id, subscription_id, waste_fraction_id, updated_at from wms.container_service_placement where id = ${ids.keptPlacement}) p) as placement,
        (select row_to_json(p)::text from (select id, route_id, position, container_id, property_id, status, updated_at from wms.pickup where id = ${ids.keptStop}) p) as stop,
        (select row_to_json(m)::text from wms.stock_movement m where m.id = ${ids.receipt}) as receipt,
        (select row_to_json(e)::text from wms.billable_event e where e.id = ${ids.keptCharge}) as charge,
        (select row_to_json(o)::text from wms.outbox_event o where o.id = ${ids.keptEvent}) as event,
        (select count(*)::int from pgboss.job where name = ${QUEUE} and data->>'id' = ${ids.keptEvent}) as job,
        (select json_agg(a order by a.id)::text from wms.audit_event a where a.table_name = 'subscription' and a.row_id = ${ids.keptSubscription}) as audit`

    before(async () => {
      fresh = await copyWith("waste_points_removed", async (seeding) => {
        await seedWorld(seeding)
        await seedFeature(seeding)
      })
      owner = createDb(fresh.url, { max: 1 })
      const [audited] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from wms.audit_event where table_name in ${owner.sql(TABLES)} or row_id = ${ids.pointSubscription}`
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

    test("the rows were there: the point's, its member's and its subscription's audit trail among them", () => {
      assert.ok(auditBefore >= 3, `the point, its member and its subscription each wrote an audit row (${auditBefore})`)
    })

    test("the migrator applies it first", () => {
      assert.equal(applied[0], REMOVAL)
    })

    test("the two tables are gone, and no table names a shared point or the subscription's generated place", async () => {
      const tables = await owner.sql`select tablename from pg_catalog.pg_tables where schemaname = 'wms' and tablename in ${owner.sql(TABLES)}`
      assert.deepEqual([...tables], [])
      const columns = await owner.sql`select table_name, column_name from information_schema.columns where table_schema = 'wms' and column_name in ('shared_collection_point_id', 'location_id')`
      assert.deepEqual([...columns], [])
    })

    test("what stood at the point is deleted with what hangs off it", async () => {
      const [left] = await owner.sql<Record<string, number>[]>`select
        (select count(*)::int from wms.role_grant where module_key = ${MODULE}) as grants,
        (select count(*)::int from wms.subscription where id = ${ids.pointSubscription}) as subscriptions,
        (select count(*)::int from wms.container_service_placement where id in (${ids.subscribedPlacement}, ${ids.publicPlacement})) as placements,
        (select count(*)::int from wms.stock_movement where id = ${ids.issue}) as movements,
        (select count(*)::int from wms.pickup where id = ${ids.pointStop}) as stops,
        (select count(*)::int from wms.plan where route_id = ${ids.route}) as plans,
        (select count(*)::int from wms.plan_stop where route_id = ${ids.route}) as "planStops",
        (select count(*)::int from wms.ticket where id in (${ids.pointTicket}, ${ids.followUp})) as tickets,
        (select count(*)::int from wms.ticket_event where ticket_id = ${ids.pointTicket}) as "ticketEvents",
        (select count(*)::int from wms.application where id = ${ids.application}) as applications,
        (select count(*)::int from wms.billable_event where id = ${ids.pointCharge}) as charges,
        (select count(*)::int from wms.outbox_event where id = ${ids.pointEvent}) as events,
        (select count(*)::int from pgboss.job where name = ${QUEUE} and data->>'id' = ${ids.pointEvent}) as jobs,
        (select count(*)::int from wms.audit_event where table_name in ${owner.sql(TABLES)} or parent_table in ${owner.sql(TABLES)} or row_id in (${ids.pointSubscription}, ${ids.subscribedPlacement}, ${ids.publicPlacement}, ${ids.application})) as audit`
      assert.deepEqual(left, { grants: 0, subscriptions: 0, placements: 0, movements: 0, stops: 0, plans: 0, planStops: 0, tickets: 0, ticketEvents: 0, applications: 0, charges: 0, events: 0, jobs: 0, audit: 0 })
    })

    test("the route keeps its other stop and is asked for its Plan again; the ticket booked into the point's stop stays, its booking gone", async () => {
      const [route] = await owner.sql<{ plan: string | null; stops: number }[]>`select r.active_plan_id as plan, (select count(*)::int from wms.pickup p where p.route_id = r.id) as stops from wms.route r where r.id = ${ids.route}`
      assert.deepEqual(route, { plan: null, stops: 1 })
      const [kept] = await owner.sql<{ route: string | null; pickup: string | null; property: string; events: number }[]>`select t.booked_route_id as route, t.booked_pickup_id as pickup, t.property_id as property, (select count(*)::int from wms.ticket_event e where e.ticket_id = t.id) as events from wms.ticket t where t.id = ${ids.keptTicket}`
      assert.deepEqual(kept, { route: null, pickup: null, property: ids.property, events: 1 })
    })

    test("the bin issued to the point reads where it stood before the issue: its receipt is its latest movement", async () => {
      const movements = await owner.sql<{ id: string }[]>`select id from wms.stock_movement where container_id = ${ids.publicBin} order by occurred_at`
      assert.deepEqual([...movements].map((row) => row.id), [ids.receipt])
    })

    test("every row that has nothing to do with the feature is as it was", async () => {
      assert.deepEqual([...(await untouched())], [...untouchedBefore])
    })

    test("a subscription, a placement and a bulky booking are at a property from here on, and one product at one property under one agreement still holds once at a time", async () => {
      const nullable = await owner.sql<{ table: string; column: string }[]>`select table_name as table, column_name as column from information_schema.columns
        where table_schema = 'wms' and is_nullable = 'YES' and (table_name, column_name) in (('subscription', 'property_id'), ('container_service_placement', 'subscription_id'), ('bulky_booking', 'property_id'))`
      assert.deepEqual([...nullable], [])
      await assert.rejects(
        owner.sql`insert into wms.subscription (company_id, project_id, valid_from, agreement_id, product_id, property_id) values (${ids.company}, ${ids.project}, '2026-06-01', ${ids.agreement}, ${ids.product}, ${ids.property})`,
        (error: { code?: string; constraint_name?: string }) => error.code === "23P01" && error.constraint_name === "subscription_no_overlap",
      )
    })

    test("a second run applies nothing: the journal holds 0138 once, by its `when`, and the migrator reports nothing pending", async () => {
      assert.deepEqual(again, [])
      assert.equal(await recorded(owner), 1)
    })
  })

  test("refuses a charge at the point that an invoice line names, and changes nothing", async () => {
    const fresh = await copyWith("waste_points_removed_billed", async (owner) => {
      await seedWorld(owner)
      await seedFeature(owner)
      const { sql } = owner
      await sql`insert into wms.billing_run (id, company_id, project_id, period_from, period_to) values (${ids.billingRun}, ${ids.company}, ${ids.project}, '2026-11-01', '2026-11-30')`
      await sql`insert into wms.invoice (id, company_id, project_id, number, kind, customer_id, currency, issued_on, due_on, net_minor, vat_minor, gross_minor, parties, billing_run_id, period_from, period_to)
        values (${ids.invoice}, ${ids.company}, ${ids.project}, 1, 'invoice', ${ids.customer}, 'DKK', '2026-12-01', '2026-12-15', 0, 0, 0, '{"seller":{},"buyer":{}}', ${ids.billingRun}, '2026-11-01', '2026-11-30')`
      await sql`insert into wms.invoice_line (company_id, project_id, invoice_id, position, description, quantity, unit_price_minor, net_minor, vat_percent, vat_minor, billable_event_id)
        values (${ids.company}, ${ids.project}, ${ids.invoice}, 1, 'Residual 240 L · November', 1, 0, 0, 25, 0, ${ids.pointCharge})`
    })
    try {
      await assert.rejects(migrateDatabase(fresh.url), (error) => {
        assert.match(messagesOf(error), /1 event\(s\) of a subscription, a placement, a stop or a ticket at a shared collection point that an invoice line or a settlement line names .*event 019b3f10-0000-7000-8000-00000000006f\)/)
        return true
      })
      const owner = createDb(fresh.url, { max: 1 })
      try {
        const [held] = await owner.sql<Record<string, number>[]>`select
          (select count(*)::int from pg_catalog.pg_tables where schemaname = 'wms' and tablename in ${owner.sql(TABLES)}) as tables,
          (select count(*)::int from wms.subscription where shared_collection_point_id is not null) as subscriptions,
          (select count(*)::int from wms.pickup where shared_collection_point_id is not null) as stops,
          (select count(*)::int from wms.billable_event where id = ${ids.pointCharge}) as charges,
          (select count(*)::int from wms.role_grant where module_key = ${MODULE}) as grants`
        assert.deepEqual({ ...held, recorded: await recorded(owner) }, { tables: 2, subscriptions: 1, stops: 1, charges: 1, grants: 1, recorded: 0 })
      } finally {
        await owner.close()
      }
    } finally {
      await fresh.drop()
    }
  })
})
