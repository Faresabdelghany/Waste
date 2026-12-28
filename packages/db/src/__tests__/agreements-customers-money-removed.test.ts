// The five files that removed agreements, customers and money
// (`0139_money_removed` to `0143_removal_follow_ups`) through the migrator: a
// database migrated to the file before the first is given, in SQL over the
// columns the tables had then (never through today's schema, which no longer
// has them), a company that used every feature — charged and invoiced
// stops, a Bulky Booking on a route, an application, a property group,
// containers placed under subscriptions of three kinds, a delivery, an
// account's scale ticket, a customer's portal ticket and messages, a
// published project — and migrated to the head. What the features held is
// deleted, invoiced history included; what the kept rows said through them is
// on the rows; every other row is as it was; and a second run applies nothing.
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

const database = databaseUnderTest()

const REMOVALS = ["0139_money_removed", "0140_customer_facing_extras_removed", "0141_agreements_removed", "0142_customers_removed", "0143_removal_follow_ups"]
/** Every table the five drop. */
const TABLES = [
  ...["billable_event", "billing_run", "billing_run_exclusion", "dunning_policy", "dunning_step", "invoice", "invoice_delivery", "invoice_line", "invoice_reminder", "payment", "payment_allocation"],
  ...["pickup_exception_rule", "pickup_exception_rule_step", "price_list", "price_list_row", "refund", "refund_bank_line", "service_provider_price", "settlement", "settlement_event", "settlement_line", "settlement_statement", "ticket_kind_product"],
  ...["application", "application_decision", "bulky_booking", "bulky_booking_item", "bulky_schedule", "property_group", "property_group_member"],
  ...["agreement", "product", "subscription", "subscription_pause"],
  ...["customer", "customer_contact", "property_party", "portal_account", "message_template", "notification_rule", "notification_rule_area"],
]
/** A module of each removal; a custom role holds them all beside one that stays. */
const MODULES = ["commercial.invoices", "configure.finance", "operate.bulky-bookings", "customers.groups", "customers.applications", "configure.portals", "customers.agreements", "customers.contacts", "customers.citizen-portal"]
/** A queue of each kind that goes, and one that stays. */
const QUEUES = ["finance.run-billing", "outbox.pickup-completed.finance", "outbox.invoice-issued.invoice-delivery", "outbox.bulky-booking-booked.customer-notices", "outbox.application-decided.registry", "messaging.collection-reminders"]
const KEPT_QUEUE = "outbox.pickup-completed.resolution"
const SEND_QUEUE = "messaging.send"

const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] }

/** A fixed id of this file's. */
const idOf = (serial: number): string => `019b3f20-0000-7000-8000-${serial.toString(16).padStart(12, "0")}`
const NAMES = [
  ...["company", "project", "role", "customRole", "user", "otherGrant", "ticketType", "fraction", "containerType", "property", "customer", "station"],
  ...["weekly", "monthly", "monthlyProduct", "bareProduct", "agreement", "endedAgreement", "subscription", "bareSubscription", "endedSubscription", "pause"],
  ...["inheritingBin", "ownBin", "endedBin", "newBin", "inheriting", "own", "ended"],
  ...["route", "plan", "keptPlanRoute", "keptPlan", "keptPlanStop", "keptStop", "deliveryStop", "bulkyStop", "booking", "unwarnedStop"],
  ...["bulkyTicket", "followUp", "bookedTicket", "portalTicket", "reply", "note"],
  ...["billingRun", "invoice", "charge", "group", "application", "accountTicket", "cashTicket", "dropOffPoint", "silentPoint"],
  ...["customerMessage", "staffMessage", "template", "sendAction", "priorityAction", "portalAccount", "customersImport", "agreementsImport", "propertiesImport"],
  ...["keptEvent", "invoiceEvent", "bulkyEvent", "repliedEvent"],
] as const
const ids = Object.fromEntries(NAMES.map((name, index) => [name, idOf(index + 1)])) as Record<(typeof NAMES)[number], string>

/** A company with its catalogue, accounts and a property: what every feature hangs off. */
async function seedWorld({ sql }: Database): Promise<void> {
  await sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status, vat_number) values (${ids.company}, ${ids.company}, 'Company m', 'Company m A/S', '66666666', 'DK', 'active', 'DK66666666')`
  await sql`insert into wms.project (id, company_id, name, kind, language, currency, timezone, status, public_slug) values (${ids.project}, ${ids.company}, 'Project m', 'Municipality', 'da', 'DKK', 'Europe/Copenhagen', 'active', 'project-m')`
  await sql`insert into wms.role (id, company_id, key, name, scope, description, system) values
    (${ids.role}, ${ids.company}, 'customer-service', 'Customer Service', 'Project', 'Customers, properties, tickets, and communication', true),
    (${ids.customRole}, ${ids.company}, 'finance-specialist', 'Finance', 'Project', 'Our own words', true)`
  await sql`insert into wms.user_account (id, company_id, email, full_name, role_id) values (${ids.user}, ${ids.company}, 'office@company-m.example', 'Office Clerk', ${ids.role})`
  await sql`insert into wms.role_grant ${sql(MODULES.map((module) => ({ company_id: ids.company, role_id: ids.role, module_key: module, action: "view" })))}`
  await sql`insert into wms.role_grant (id, company_id, role_id, module_key, action) values (${ids.otherGrant}, ${ids.company}, ${ids.role}, 'operate.tickets', 'view')`
  await sql`insert into wms.ticket_type (id, company_id, name, kind) values (${ids.ticketType}, ${ids.company}, 'Missed collection', 'missed-collection')`
  await sql`insert into wms.waste_fraction (id, company_id, key, name) values (${ids.fraction}, ${ids.company}, 'residual', 'Residual waste')`
  await sql`insert into wms.container_type (id, company_id, name) values (${ids.containerType}, ${ids.company}, '240 L bin')`
  await sql`insert into wms.property (id, company_id, project_id, name, address, kind, status) values (${ids.property}, ${ids.company}, ${ids.project}, 'Parkvej 18', 'Parkvej 18, 2100 København Ø', 'residential', 'active')`
  await sql`insert into wms.service_frequency (id, company_id, project_id, name, collections_per_week) values (${ids.weekly}, ${ids.company}, ${ids.project}, 'Weekly', 1), (${ids.monthly}, ${ids.company}, ${ids.project}, 'Monthly', 1)`
  await sql`insert into wms.unloading_station (id, company_id, code, name, address, location, ownership, status) values (${ids.station}, ${ids.company}, 'ST-1', 'Station', 'Havnevej 1', extensions.st_setsrid(extensions.st_makepoint(12.6, 55.7), 4326), 'company', 'active')`
}

/** The customer with its agreements, products and subscriptions, and the containers placed under them. */
async function seedAgreements({ sql }: Database): Promise<void> {
  const scope = { company_id: ids.company, project_id: ids.project }
  await sql`insert into wms.customer (id, company_id, kind, name, status) values (${ids.customer}, ${ids.company}, 'organisation', 'Parkvej Boligforening', 'active')`
  await sql`insert into wms.property_party (company_id, project_id, valid_from, property_id, customer_id, role) values (${ids.company}, ${ids.project}, '2026-01-01', ${ids.property}, ${ids.customer}, 'payer')`
  await sql`insert into wms.agreement (id, company_id, project_id, valid_from, valid_to, number, customer_id, payer_customer_id, status, billing_cadence, currency) values
    (${ids.agreement}, ${ids.company}, ${ids.project}, '2026-01-01', null, 'AGR-M1', ${ids.customer}, ${ids.customer}, 'active', 'monthly', 'DKK'),
    (${ids.endedAgreement}, ${ids.company}, ${ids.project}, '2026-01-01', '2027-02-01', 'AGR-M2', ${ids.customer}, ${ids.customer}, 'active', 'monthly', 'DKK')`
  await sql`insert into wms.product (id, company_id, project_id, name, kind, status, unit, service_frequency_id) values
    (${ids.monthlyProduct}, ${ids.company}, ${ids.project}, 'Residual, monthly', 'recurring-service', 'active', 'month', ${ids.monthly}),
    (${ids.bareProduct}, ${ids.company}, ${ids.project}, 'Residual', 'recurring-service', 'active', 'month', null)`
  await sql`insert into wms.subscription (id, company_id, project_id, valid_from, agreement_id, product_id, property_id) values
    (${ids.subscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.agreement}, ${ids.monthlyProduct}, ${ids.property}),
    (${ids.bareSubscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.agreement}, ${ids.bareProduct}, ${ids.property}),
    (${ids.endedSubscription}, ${ids.company}, ${ids.project}, '2026-01-01', ${ids.endedAgreement}, ${ids.bareProduct}, ${ids.property})`
  await sql`insert into wms.subscription_pause (id, company_id, project_id, valid_from, valid_to, subscription_id) values (${ids.pause}, ${ids.company}, ${ids.project}, '2026-07-01', '2026-08-01', ${ids.subscription})`
  await sql`insert into wms.container ${sql([ids.inheritingBin, ids.ownBin, ids.endedBin, ids.newBin].map((id, index) => ({ ...scope, id, label: `BIN-${index + 1}`, container_type_id: ids.containerType, ownership: "company" })))}`
  await sql`insert into wms.container_service_placement ${sql(
    [
      { id: ids.inheriting, container_id: ids.inheritingBin, subscription_id: ids.subscription, service_frequency_id: null },
      { id: ids.own, container_id: ids.ownBin, subscription_id: ids.subscription, service_frequency_id: ids.weekly },
      { id: ids.ended, container_id: ids.endedBin, subscription_id: ids.endedSubscription, service_frequency_id: null },
    ].map((row) => ({ ...scope, ...row, valid_from: "2026-01-01", waste_fraction_id: ids.fraction })),
  )}`
}

/** A route with a collection, a delivery and a Bulky Booking in one Plan, and one whose Plan warned of two windows; tickets about the bulky stop, booked into it, and from the portal. */
async function seedOperations({ sql }: Database): Promise<void> {
  const scope = { company_id: ids.company, project_id: ids.project }
  await sql`insert into wms.bulky_booking (id, company_id, project_id, customer_id, agreement_id, property_id, waste_fraction_id, day) values (${ids.booking}, ${ids.company}, ${ids.project}, ${ids.customer}, ${ids.agreement}, ${ids.property}, ${ids.fraction}, '2026-11-03')`
  await sql`insert into wms.route (id, company_id, project_id, service_date, operating_date, number) values (${ids.route}, ${ids.company}, ${ids.project}, '2026-11-03', '2026-11-03', 1), (${ids.keptPlanRoute}, ${ids.company}, ${ids.project}, '2026-11-04', '2026-11-04', 2)`
  await sql`insert into wms.pickup ${sql(
    [
      { id: ids.keptStop, route_id: ids.route, position: 1, container_id: ids.inheritingBin, service: "empty", origin: "generation", subscription_id: null, bulky_booking_id: null },
      { id: ids.deliveryStop, route_id: ids.route, position: 2, container_id: ids.newBin, service: "deliver", origin: "office", subscription_id: ids.subscription, bulky_booking_id: null },
      { id: ids.bulkyStop, route_id: ids.route, position: 3, container_id: null, service: "bulky", origin: "office", subscription_id: null, bulky_booking_id: ids.booking },
      { id: ids.unwarnedStop, route_id: ids.keptPlanRoute, position: 1, container_id: ids.ownBin, service: "empty", origin: "generation", subscription_id: null, bulky_booking_id: null },
    ].map((row) => ({ ...scope, ...row, property_id: ids.property, waste_fraction_id: ids.fraction })),
  )}`
  await sql`insert into wms.plan (id, company_id, project_id, route_id, solver, fingerprint, trip, provider) values
    (${ids.plan}, ${ids.company}, ${ids.project}, ${ids.route}, 'baseline', 'fp-1', 'stops-only', 'fake'),
    (${ids.keptPlan}, ${ids.company}, ${ids.project}, ${ids.keptPlanRoute}, 'baseline', 'fp-2', 'stops-only', 'fake')`
  await sql`insert into wms.plan_stop (company_id, project_id, route_id, plan_id, pickup_id, position) values (${ids.company}, ${ids.project}, ${ids.route}, ${ids.plan}, ${ids.keptStop}, 1), (${ids.company}, ${ids.project}, ${ids.route}, ${ids.plan}, ${ids.bulkyStop}, 2)`
  await sql`insert into wms.plan_stop (id, company_id, project_id, route_id, plan_id, pickup_id, position, window_warning) values (${ids.keptPlanStop}, ${ids.company}, ${ids.project}, ${ids.keptPlanRoute}, ${ids.keptPlan}, ${ids.unwarnedStop}, 1, 'windows-disjoint')`
  await sql`update wms.route set active_plan_id = ${ids.plan} where id = ${ids.route}`
  await sql`update wms.route set active_plan_id = ${ids.keptPlan} where id = ${ids.keptPlanRoute}`
  const ticket = { ...scope, kind: "missed-collection", description: "Said so", occurred_at: "2026-11-03T08:00:00Z", ticket_type_id: ids.ticketType, property_id: ids.property }
  await sql`insert into wms.ticket ${sql(
    [
      { id: ids.bulkyTicket, number: 1, source: "office", subject: "Sofa left behind", route_id: ids.route, pickup_id: ids.bulkyStop, parent_ticket_id: null, booked_route_id: null, booked_pickup_id: null, customer_id: null, agreement_id: null },
      { id: ids.followUp, number: 2, source: "office", subject: "Follow-up", route_id: null, pickup_id: null, parent_ticket_id: ids.bulkyTicket, booked_route_id: null, booked_pickup_id: null, customer_id: null, agreement_id: null },
      { id: ids.bookedTicket, number: 3, source: "office", subject: "Booked into the stop", route_id: null, pickup_id: null, parent_ticket_id: null, booked_route_id: ids.route, booked_pickup_id: ids.bulkyStop, customer_id: null, agreement_id: null },
      { id: ids.portalTicket, number: 4, source: "portal", subject: "Not emptied", route_id: null, pickup_id: null, parent_ticket_id: null, booked_route_id: null, booked_pickup_id: null, customer_id: ids.customer, agreement_id: ids.agreement },
    ].map((row) => ({ ...ticket, ...row, created_by: ids.user })),
  )}`
  await sql`insert into wms.ticket_event (id, company_id, project_id, ticket_id, kind, status, body, visibility, recorded_by) values
    (${ids.reply}, ${ids.company}, ${ids.project}, ${ids.portalTicket}, 'comment', 'open', 'We will be there on Friday', 'customer', ${ids.user}),
    (${ids.note}, ${ids.company}, ${ids.project}, ${ids.portalTicket}, 'comment', 'open', 'For the provider', 'service-provider', ${ids.user})`
  const weighed = { ...scope, unloading_station_id: ids.station, vehicle_plate: "AB12345", gross_kg: 900, weighed_in_at: "2026-11-03T09:00:00Z", status: "open", recorded_by: ids.user }
  await sql`insert into wms.scale_ticket ${sql([
    { ...weighed, id: ids.accountTicket, number: 1, party: "account", customer_id: ids.customer, agreement_id: ids.agreement, visitor_name: null },
    { ...weighed, id: ids.cashTicket, number: 2, party: "cash", customer_id: null, agreement_id: null, visitor_name: "Jens Holm" },
  ])}`
}

/** Money, the customer's own records, messages, imports, drop-off points, and the news and queues of every consumer that goes. */
async function seedRecords({ sql }: Database): Promise<void> {
  await sql`insert into wms.billing_run (id, company_id, project_id, period_from, period_to) values (${ids.billingRun}, ${ids.company}, ${ids.project}, '2026-11-01', '2026-11-30')`
  await sql`insert into wms.billable_event (id, company_id, project_id, kind, service_date, agreement_id, subscription_id, product_id, quantity, block_reason, charge_period_from, charge_period_to, charged_days, period_days)
    values (${ids.charge}, ${ids.company}, ${ids.project}, 'subscription', '2026-11-01', ${ids.agreement}, ${ids.subscription}, ${ids.monthlyProduct}, 1, 'no-price-row', '2026-11-01', '2026-12-01', 30, 30)`
  await sql`insert into wms.invoice (id, company_id, project_id, number, kind, customer_id, currency, issued_on, due_on, net_minor, vat_minor, gross_minor, parties, billing_run_id, period_from, period_to)
    values (${ids.invoice}, ${ids.company}, ${ids.project}, 1, 'invoice', ${ids.customer}, 'DKK', '2026-12-01', '2026-12-15', 0, 0, 0, '{"seller":{},"buyer":{}}', ${ids.billingRun}, '2026-11-01', '2026-11-30')`
  await sql`insert into wms.invoice_line (company_id, project_id, invoice_id, position, description, quantity, unit_price_minor, net_minor, vat_percent, vat_minor, billable_event_id) values (${ids.company}, ${ids.project}, ${ids.invoice}, 1, 'November', 1, 0, 0, 25, 0, ${ids.charge})`
  await sql`insert into wms.property_group (id, company_id, project_id, name, purpose, status) values (${ids.group}, ${ids.company}, ${ids.project}, 'Østerbro East', 'administration', 'active')`
  await sql`insert into wms.application (id, company_id, project_id, number, kind, channel, received_on, customer_id, statement) values (${ids.application}, ${ids.company}, ${ids.project}, 1, 'pause', 'phone', '2026-06-01', ${ids.customer}, 'Away in July')`
  await sql`insert into wms.portal_account (id, company_id, customer_id, email) values (${ids.portalAccount}, ${ids.company}, ${ids.customer}, 'resident@company-m.example')`
  await sql`insert into wms.message_template (id, company_id, project_id, name, purpose, channel, subject, body, status) values (${ids.template}, ${ids.company}, ${ids.project}, 'Reminder', 'service', 'email', 'Tomorrow', 'We collect tomorrow', 'active')`
  await sql`insert into wms.message (id, company_id, project_id, template_id, customer_id, user_account_id, channel, purpose, recipient, subject, body, status) values
    (${ids.customerMessage}, ${ids.company}, ${ids.project}, ${ids.template}, ${ids.customer}, null, 'email', 'service', 'resident@company-m.example', 'Tomorrow', 'We collect tomorrow', 'withheld'),
    (${ids.staffMessage}, ${ids.company}, ${ids.project}, null, null, ${ids.user}, 'email', 'staff', 'office@company-m.example', 'A ticket is yours', 'T-4', 'queued')`
  await sql`insert into wms.ticket_type_action (id, company_id, ticket_type_id, trigger, position, kind, message_template_name, recipient, priority) values
    (${ids.sendAction}, ${ids.company}, ${ids.ticketType}, 'opened', 1, 'send-message', 'Reminder', 'ticket-customer', null),
    (${ids.priorityAction}, ${ids.company}, ${ids.ticketType}, 'opened', 2, 'set-priority', null, null, 'high')`
  await sql`insert into wms.import_run (id, company_id, project_id, kind, file_name, row_count, requested_by) values
    (${ids.customersImport}, ${ids.company}, null, 'customers', 'customers.csv', 1, ${ids.user}),
    (${ids.agreementsImport}, ${ids.company}, ${ids.project}, 'agreements', 'agreements.csv', 1, ${ids.user}),
    (${ids.propertiesImport}, ${ids.company}, ${ids.project}, 'properties', 'properties.csv', 1, ${ids.user})`
  await sql`insert into wms.import_run_row (company_id, import_run_id, row_number, outcome, detail) values (${ids.company}, ${ids.customersImport}, 2, 'refused', 'x'), (${ids.company}, ${ids.agreementsImport}, 2, 'refused', 'x'), (${ids.company}, ${ids.propertiesImport}, 2, 'refused', 'x')`
  const point = (id: string, code: string, note: string | null, notes: string | null) =>
    sql`insert into wms.drop_off_point (id, company_id, project_id, code, name, kind, address, location, status, public_note, notes) values (${id}, ${ids.company}, ${ids.project}, ${code}, ${code}, 'bring-bank', 'Jagtvej 1', extensions.st_setsrid(extensions.st_makepoint(12.55, 55.69), 4326), 'active', ${note}, ${notes})`
  await point(ids.dropOffPoint, "BB-1", "Bring ID.", "Key at the kiosk")
  await point(ids.silentPoint, "BB-2", null, "Swept on Mondays")
  await sql`insert into wms.outbox_event ${sql(
    [
      { id: ids.keptEvent, kind: "pickup-completed", aggregate_kind: "pickup", aggregate_id: ids.keptStop },
      { id: ids.invoiceEvent, kind: "invoice-issued", aggregate_kind: "invoice", aggregate_id: ids.invoice },
      { id: ids.bulkyEvent, kind: "bulky-booking-booked", aggregate_kind: "bulky-booking", aggregate_id: ids.booking },
      { id: ids.repliedEvent, kind: "ticket-replied", aggregate_kind: "ticket", aggregate_id: ids.portalTicket },
    ].map((row) => ({ ...row, company_id: ids.company, project_id: ids.project, occurred_at: "2026-11-03T10:00:00Z", payload: "{}" })),
  )}`
  for (const queue of [...QUEUES, KEPT_QUEUE, SEND_QUEUE]) await sql`select pgboss.create_queue(${queue}, '{"policy":"standard"}'::jsonb)`
  for (const queue of [...QUEUES, KEPT_QUEUE]) await sql`insert into pgboss.job (name, data) values (${queue}, ${JSON.stringify({ id: ids.keptEvent })}::jsonb)`
  for (const messageId of [ids.customerMessage, ids.staffMessage]) await sql`insert into pgboss.job (name, data) values (${SEND_QUEUE}, ${JSON.stringify({ messageId })}::jsonb)`
}

describe(`${REMOVALS[0]} to ${REMOVALS[4]}, through the migrator`, { skip: database.skip }, () => {
  let fresh: FreshDatabase
  let folder: string
  let owner: Database
  let applied: string[]
  let again: string[]
  let auditBefore: number
  /** The rows that have nothing to do with the features, as they stood before, over the columns that stay. */
  let untouchedBefore: readonly unknown[]

  const untouched = async (): Promise<readonly unknown[]> =>
    owner.sql`select
      (select row_to_json(g)::text from wms.role_grant g where g.id = ${ids.otherGrant}) as grant,
      (select row_to_json(p)::text from wms.property p where p.id = ${ids.property}) as property,
      (select json_agg(f order by f.id)::text from wms.service_frequency f) as frequencies,
      (select row_to_json(p)::text from (select id, route_id, position, container_id, property_id, service, status, updated_at from wms.pickup where id = ${ids.keptStop}) p) as stop,
      (select row_to_json(e)::text from wms.ticket_event e where e.id = ${ids.note}) as note,
      (select row_to_json(o)::text from wms.outbox_event o where o.id = ${ids.keptEvent}) as event,
      (select row_to_json(i)::text from wms.import_run i where i.id = ${ids.propertiesImport}) as import,
      (select row_to_json(d)::text from (select id, notes, updated_at from wms.drop_off_point where id = ${ids.silentPoint}) d) as point,
      (select count(*)::int from pgboss.job where name = ${KEPT_QUEUE}) as job`

  before(async () => {
    fresh = await freshDatabase(database.adminUrl, "waste_agreements_removed")
    // The migrations folder as it stood before 0139: the same bytes, its journal cut short there.
    folder = mkdtempSync(path.join(tmpdir(), "waste-agreements-removed-"))
    const cut = journal.entries.findIndex((entry) => entry.tag === REMOVALS[0])
    assert.ok(cut > 0, `${REMOVALS[0]} is in the journal`)
    const earlier = journal.entries.slice(0, cut)
    mkdirSync(path.join(folder, "meta"))
    writeFileSync(path.join(folder, "meta", "_journal.json"), JSON.stringify({ ...journal, entries: earlier }))
    for (const entry of earlier) copyFileSync(path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`), path.join(folder, `${entry.tag}.sql`))
    const migrator = createDb(fresh.url, { max: 1, searchPath: MIGRATION_SEARCH_PATH })
    try {
      await migrate(migrator.db, { migrationsFolder: folder, migrationsSchema: MIGRATIONS_SCHEMA, migrationsTable: MIGRATIONS_TABLE })
    } finally {
      await migrator.close()
    }
    owner = createDb(fresh.url, { max: 1 })
    for (const seed of [seedWorld, seedAgreements, seedOperations, seedRecords]) await seed(owner)
    const [audited] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from wms.audit_event where table_name in ${owner.sql(TABLES)}`
    auditBefore = audited.rows
    untouchedBefore = await untouched()
    await owner.close()
    ;({ applied } = await migrateDatabase(fresh.url))
    ;({ applied: again } = await migrateDatabase(fresh.url))
    owner = createDb(fresh.url, { max: 1 })
  })
  after(async () => {
    await owner?.close()
    await fresh?.drop()
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true })
  })

  test("the migrator applies the five in order, ahead of any later migration, over rows with an audit trail", () => {
    assert.deepEqual(applied.slice(0, REMOVALS.length), REMOVALS)
    assert.ok(auditBefore >= 10, `the features' rows wrote their audit trail (${auditBefore})`)
  })

  test("the tables are gone, no column names what they held, and the public door left no policy and no privilege", async () => {
    const tables = await owner.sql`select tablename from pg_catalog.pg_tables where schemaname = 'wms' and tablename in ${owner.sql(TABLES)}`
    assert.deepEqual([...tables], [])
    const columns = await owner.sql`select table_name, column_name from information_schema.columns
      where table_schema = 'wms' and column_name ~ '(customer|agreement|subscription|product|invoice|currency|_minor$|bulky|public_|template|vat_|bank_)'`
    assert.deepEqual([...columns], [])
    const [door] = await owner.sql<Record<string, number>[]>`select
      (select count(*)::int from pg_policies where schemaname = 'wms' and policyname like '%public_door') as policies,
      (select count(*)::int from information_schema.role_table_grants where table_schema = 'wms' and grantee = 'wms_public') as grants`
    assert.deepEqual(door, { policies: 0, grants: 0 })
  })

  test("what the features held is deleted with them: grants, news, queues with their jobs, imports, messages and the audit trail", async () => {
    const [left] = await owner.sql<Record<string, number>[]>`select
      (select count(*)::int from wms.role_grant where module_key in ${owner.sql(MODULES)}) as grants,
      (select count(*)::int from wms.outbox_event where id <> ${ids.keptEvent}) as events,
      (select count(*)::int from pgboss.queue where name in ${owner.sql(QUEUES)}) as queues,
      (select count(*)::int from pgboss.job where name in ${owner.sql(QUEUES)}) as jobs,
      (select count(*)::int from wms.import_run where id <> ${ids.propertiesImport}) as imports,
      (select count(*)::int from wms.import_run_row where import_run_id <> ${ids.propertiesImport}) as "importRows",
      (select count(*)::int from wms.audit_event where table_name in ${owner.sql(TABLES)} or parent_table in ${owner.sql(TABLES)}) as audit`
    assert.deepEqual(left, { grants: 0, events: 0, queues: 0, jobs: 0, imports: 0, importRows: 0, audit: 0 })
    const messages = await owner.sql<{ id: string }[]>`select id from wms.message`
    assert.deepEqual(messages.map((row) => row.id), [ids.staffMessage], "a staff notice stays, a customer's message goes")
    const sends = await owner.sql<{ message: string }[]>`select data->>'messageId' as message from pgboss.job where name = ${SEND_QUEUE}`
    assert.deepEqual(sends.map((row) => row.message), [ids.staffMessage])
    const actions = await owner.sql<{ id: string }[]>`select id from wms.ticket_type_action`
    assert.deepEqual(actions.map((row) => row.id), [ids.priorityAction])
  })

  test("a placement keeps its property on itself, its own frequency or its product's, and ends with the agreement that ended it", async () => {
    const placements = await owner.sql<Record<string, string | null>[]>`select id, property_id, service_frequency_id, valid_from::text, valid_to::text from wms.container_service_placement order by id`
    assert.deepEqual([...placements], [
      { id: ids.inheriting, property_id: ids.property, service_frequency_id: ids.monthly, valid_from: "2026-01-01", valid_to: null },
      { id: ids.own, property_id: ids.property, service_frequency_id: ids.weekly, valid_from: "2026-01-01", valid_to: null },
      { id: ids.ended, property_id: ids.property, service_frequency_id: null, valid_from: "2026-01-01", valid_to: "2027-02-01" },
    ])
  })

  test("a delivery carries the frequency its subscription's product named; the bulky stop is gone, and its route is asked for its Plan again", async () => {
    const stops = await owner.sql<Record<string, string | null>[]>`select id, service, service_frequency_id from wms.pickup where route_id = ${ids.route} order by position`
    assert.deepEqual([...stops], [
      { id: ids.keptStop, service: "empty", service_frequency_id: null },
      { id: ids.deliveryStop, service: "deliver", service_frequency_id: ids.monthly },
    ])
    const routes = await owner.sql<{ id: string; plan: string | null }[]>`select id, active_plan_id as plan from wms.route order by number`
    assert.deepEqual([...routes], [{ id: ids.route, plan: null }, { id: ids.keptPlanRoute, plan: ids.keptPlan }])
    const [warned] = await owner.sql<{ warning: string | null }[]>`select window_warning as warning from wms.plan_stop where id = ${ids.keptPlanStop}`
    assert.equal(warned.warning, null, "a warning about an agreement's window is cleared")
  })

  test("the tickets about the bulky stop go with their follow-ups; one booked into it loses the booking; the portal's is the office's, its reply internal", async () => {
    const tickets = await owner.sql<Record<string, string | null>[]>`select id, source, booked_route_id, booked_pickup_id from wms.ticket order by number`
    assert.deepEqual([...tickets], [
      { id: ids.bookedTicket, source: "office", booked_route_id: null, booked_pickup_id: null },
      { id: ids.portalTicket, source: "office", booked_route_id: null, booked_pickup_id: null },
    ])
    const [reply] = await owner.sql<{ body: string; visibility: string }[]>`select body, visibility from wms.ticket_event where id = ${ids.reply}`
    assert.deepEqual(reply, { body: "We will be there on Friday", visibility: "internal" })
  })

  test("an account's scale ticket names its customer as the visitor; a public note is kept in the point's notes", async () => {
    const visitors = await owner.sql<{ visitor: string }[]>`select visitor_name as visitor from wms.scale_ticket order by number`
    assert.deepEqual(visitors.map((row) => row.visitor), ["Parkvej Boligforening", "Jens Holm"])
    const [point] = await owner.sql<{ notes: string }[]>`select notes from wms.drop_off_point where id = ${ids.dropOffPoint}`
    assert.equal(point.notes, "Key at the kiosk\nBring ID.")
  })

  test("a system role is described by its charter, unless the company wrote the description itself", async () => {
    const roles = await owner.sql<{ id: string; description: string }[]>`select id, description from wms.role order by id`
    assert.deepEqual([...roles], [{ id: ids.role, description: "Properties and tickets" }, { id: ids.customRole, description: "Our own words" }])
  })

  test("every row that has nothing to do with the features is as it was", async () => {
    assert.deepEqual([...(await untouched())], [...untouchedBefore])
  })

  test("a second run applies nothing: the journal holds each of the five once, by its `when`", async () => {
    assert.deepEqual(again, [])
    const whens = journal.entries.filter((entry) => REMOVALS.includes(entry.tag)).map((entry) => entry.when)
    const [row] = await owner.sql<{ rows: number }[]>`select count(*)::int as rows from ${owner.sql(MIGRATIONS_SCHEMA)}.${owner.sql(MIGRATIONS_TABLE)} where created_at in ${owner.sql(whens)}`
    assert.equal(row.rows, REMOVALS.length)
  })
})
