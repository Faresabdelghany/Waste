// The Registry tables against Postgres (Issue #78, slice 1), on a fresh
// database of this file's own so that "migration 0004 applies to a clean
// database" is proved and nothing depends on what the shared local database
// holds: the composite keys refuse another tenant's and another project's
// record, the generated location column and the checks hold, the exclusion
// constraint refuses two placements of one container at a time and accepts the
// second once the first has ended, and the fence shows the API role exactly
// its company's rows in each of the six. Every test runs as the owner in a
// transaction that is rolled back, so nothing needs cleaning up.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import type { Point } from "@waste/contracts/geojson"
import { eq, getTableName, sql } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"

import { createDb, type Database, type Tx } from "../client"
import { migrateDatabase } from "../migrate"
import { API_ROLE } from "../roles"
import { containerType, serviceFrequency, wasteFraction } from "../schema/catalogue"
import { container, containerServicePlacement } from "../schema/containers"
import { company, project } from "../schema/organisation"
import { property } from "../schema/properties"
import { triggersOf } from "../sql/audit-trail"
import { withCompany } from "../tenant"
import { databaseUnderTest, freshDatabase, type FreshDatabase } from "./database"
import { refusedWith, rolledBack, rolledBackIn } from "./specimen"

const database = databaseUnderTest()

/** One company's fixture ids, a nibble telling the companies apart. */
const ids = (n: "a" | "b") => ({
  company: `018f7c2e-${n}000-7000-8000-000000000001`,
  project: `018f7c2e-${n}000-7000-8000-000000000002`,
  wasteFraction: `018f7c2e-${n}000-7000-8000-000000000003`,
  containerType: `018f7c2e-${n}000-7000-8000-000000000004`,
  serviceFrequency: `018f7c2e-${n}000-7000-8000-000000000005`,
  property: `018f7c2e-${n}000-7000-8000-000000000008`,
  container: `018f7c2e-${n}000-7000-8000-000000000010`,
  placement: `018f7c2e-${n}000-7000-8000-000000000011`,
  /** Free for a test's own rows. */
  spare: `018f7c2e-${n}000-7000-8000-0000000000e1`,
  other: `018f7c2e-${n}000-7000-8000-0000000000e2`,
  third: `018f7c2e-${n}000-7000-8000-0000000000e3`,
  /** A second project of the same company, and the rows of its own that a record of the first may not name: every one of those keys carries `project_id`. */
  harbor: `018f7c2e-${n}000-7000-8000-0000000000f1`,
  harborProperty: `018f7c2e-${n}000-7000-8000-0000000000f3`,
  harborContainer: `018f7c2e-${n}000-7000-8000-0000000000f6`,
  harborFrequency: `018f7c2e-${n}000-7000-8000-0000000000f7`,
})
const a = ids("a")
const b = ids("b")

/** Copenhagen town hall, a point every geometry write here uses. */
const TOWN_HALL: Point = { type: "Point", coordinates: [12.5683, 55.6761] }
/** The first day of the seeded periods; every date in this file is a `YYYY-MM-DD` string, as the validity columns read. */
const OPENED = "2026-01-01"

const tables: Record<string, PgTable> = {
  wasteFraction,
  containerType,
  serviceFrequency,
  property,
  container,
  containerServicePlacement,
}

/** A company with its project and one row in each of the thirteen Registry tables, inserted as the owner in dependency order. */
async function seed(tx: Tx, n: "a" | "b"): Promise<void> {
  const own = ids(n)
  await tx.insert(company).values({ id: own.company, companyId: own.company, name: `Company ${n}`, legalName: `Company ${n} A/S`, registrationNumber: `1000000${n}`, country: "DK", status: "active" })
  await tx.insert(project).values({ id: own.project, companyId: own.company, name: "Copenhagen Central", kind: "Municipality", language: "da", timezone: "Europe/Copenhagen", status: "active" })
  await tx.insert(wasteFraction).values({ id: own.wasteFraction, companyId: own.company, key: "residual", name: "Residual waste" })
  await tx.insert(containerType).values({ id: own.containerType, companyId: own.company, name: "240 L bin", volumeLitres: 240 })
  await tx.insert(serviceFrequency).values({ id: own.serviceFrequency, companyId: own.company, projectId: own.project, name: "Weekly", collectionsPerWeek: 1, weeksBetween: 1 })
  await tx.insert(property).values({
    id: own.property,
    companyId: own.company,
    projectId: own.project,
    name: "Parkvej 18",
    address: "Parkvej 18, 8000 Aarhus C",
    registryId: `4000000${n}`,
    kind: "residential",
    location: TOWN_HALL,
    status: "active",
  })
  await tx.insert(container).values({ id: own.container, companyId: own.company, projectId: own.project, label: "BIN-82014", containerTypeId: own.containerType, ownership: "company" })
  await tx.insert(containerServicePlacement).values({
    id: own.placement,
    companyId: own.company,
    projectId: own.project,
    validFrom: OPENED,
    containerId: own.container,
    propertyId: own.property,
    wasteFractionId: own.wasteFraction,
    serviceFrequencyId: own.serviceFrequency,
  })
}

describe("the Registry tables against a fresh database", { skip: database.skip }, () => {
  let fresh: FreshDatabase
  let owner: Database

  before(async () => {
    fresh = await freshDatabase(database.adminUrl, "waste_registry")
    await migrateDatabase(fresh.url)
    owner = createDb(fresh.url, { max: 2 })
  })
  after(async () => {
    await owner?.close()
    await fresh?.drop()
  })

  /** The two companies seeded as the owner in a transaction that is rolled back. */
  const seeded = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
    rolledBack(owner.db, async (tx) => {
      await seed(tx, "a")
      await seed(tx, "b")
      return fn(tx)
    })

  test("the six tables are in wms, each fenced (row-level security enabled and forced, one policy for the API role) and with its updated_at trigger", async () => {
    const names = Object.values(tables).map(getTableName).sort()
    const rows = await owner.sql<{ table: string; enabled: boolean; forced: boolean; policies: string[]; triggers: string[] }[]>`
      select c.relname as table, c.relrowsecurity as enabled, c.relforcerowsecurity as forced,
        (select array_agg(p.policyname order by p.policyname) from pg_policies p where p.schemaname = 'wms' and p.tablename = c.relname and 'wms_api' = any (p.roles)) as policies,
        (select array_agg(t.tgname order by t.tgname) from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal) as triggers
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'wms' and c.relkind = 'r' and c.relname = any (${names}::text[])
      order by c.relname`
    assert.deepEqual(
      rows.map(({ table, enabled, forced, policies, triggers }) => ({ table, enabled, forced, policies, triggers })),
      names.map((table) => ({ table, enabled: true, forced: true, policies: [`${table}_tenant_fence`], triggers: triggersOf(table) })),
    )
  })

  /** Row counts per table as the transaction currently sees them. */
  const counts = async (tx: Tx): Promise<Record<string, number>> => {
    const seen: Record<string, number> = {}
    for (const [name, table] of Object.entries(tables)) {
      const [{ count }] = await tx.execute<{ count: number }>(sql`select count(*)::int as count from ${table}`)
      seen[name] = count
    }
    return seen
  }
  const one = Object.fromEntries(Object.keys(tables).map((name) => [name, 1]))

  /** Both companies seeded as the owner inside `withCompany`, then the transaction becomes the API role. */
  const asCompany = <T>(companyId: string, fn: (tx: Tx) => Promise<T>): Promise<T> =>
    rolledBackIn(
      (body) => withCompany(owner.db, companyId, body),
      async (tx) => {
        await seed(tx, "a")
        await seed(tx, "b")
        // Role settings apply at login, not at SET ROLE: the API role's search path is set by hand.
        await tx.execute(sql`set local role ${sql.raw(API_ROLE)}`)
        await tx.execute(sql`set local search_path = wms, extensions`)
        return fn(tx)
      },
    )

  test("under withCompany as the API role, each of the six tables shows the company's rows and nothing of another company's", async () => {
    const seenByA = await asCompany(a.company, async (tx) => ({
      counts: await counts(tx),
      properties: (await tx.select({ id: property.id }).from(property)).map((row) => row.id),
    }))
    assert.deepEqual(seenByA, { counts: one, properties: [a.property] })
    const seenByB = await asCompany(b.company, async (tx) => ({
      counts: await counts(tx),
      properties: (await tx.select({ id: property.id }).from(property)).map((row) => row.id),
    }))
    assert.deepEqual(seenByB, { counts: one, properties: [b.property] })
  })

  /** A placement of company a's container over a period before the seeded one's, so the exclusion constraint has nothing to say and a key is what refuses. */
  const placed = (borrowed: Partial<typeof containerServicePlacement.$inferInsert>): typeof containerServicePlacement.$inferInsert => ({
    id: a.spare,
    companyId: a.company,
    projectId: a.project,
    validFrom: "2025-01-01",
    validTo: OPENED,
    containerId: a.container,
    propertyId: a.property,
    wasteFractionId: a.wasteFraction,
    ...borrowed,
  })

  test("a placement that names another company's waste fraction is refused by the composite key (23503)", () =>
    seeded(async (tx) => {
      await assert.rejects(
        tx.transaction((savepoint) => savepoint.insert(containerServicePlacement).values(placed({ wasteFractionId: b.wasteFraction }))),
        refusedWith("23503", /container_service_placement_waste_fraction_id_fk/),
      )
      // The same row within the tenant lands, with no service frequency: one emptied on request.
      await tx.insert(containerServicePlacement).values(placed({}))
    }))

  test("a placement cannot name the container, the property or the service frequency of another project of its own company (23503)", () =>
    seeded(async (tx) => {
      // A second project of company a, holding one of each thing a placement
      // of the first project reaches for. The tenant is the same, so only the
      // project_id in the key stands between them.
      await tx.insert(project).values({ id: a.harbor, companyId: a.company, name: "Harbor", kind: "Contract", language: "da", timezone: "Europe/Copenhagen", status: "active" })
      await tx.insert(property).values({ id: a.harborProperty, companyId: a.company, projectId: a.harbor, name: "Havnegade 2", address: "Havnegade 2", kind: "commercial", status: "active" })
      await tx.insert(serviceFrequency).values({ id: a.harborFrequency, companyId: a.company, projectId: a.harbor, name: "Weekly", collectionsPerWeek: 1, weeksBetween: 1 })
      await tx.insert(container).values({ id: a.harborContainer, companyId: a.company, projectId: a.harbor, label: "BIN-82015", containerTypeId: a.containerType, ownership: "company" })
      for (const [borrowed, constraint] of [
        [{ containerId: a.harborContainer }, /container_service_placement_container_id_fk/],
        [{ propertyId: a.harborProperty }, /container_service_placement_property_id_fk/],
        [{ serviceFrequencyId: a.harborFrequency }, /container_service_placement_service_frequency_id_fk/],
      ] as const) {
        await assert.rejects(tx.transaction((savepoint) => savepoint.insert(containerServicePlacement).values(placed(borrowed))), refusedWith("23503", constraint))
      }
      // It lands when every id it names is its own project's.
      await tx.insert(containerServicePlacement).values(placed({ serviceFrequencyId: a.serviceFrequency }))
    }))

  test("a placement names its property: one without is refused (23502 property_id)", () =>
    seeded(async (tx) => {
      const { propertyId: _, ...nowhere } = placed({})
      await assert.rejects(
        tx.transaction((savepoint) => savepoint.insert(containerServicePlacement).values(nowhere as typeof containerServicePlacement.$inferInsert)),
        refusedWith("23502", /property_id/),
      )
    }))

  test("one placement per container at a time (23P01), and the next may start on the day the last ends", () =>
    seeded(async (tx) => {
      const next = placed({ validFrom: "2026-09-01", validTo: null })
      await assert.rejects(tx.transaction((savepoint) => savepoint.insert(containerServicePlacement).values(next)), refusedWith("23P01", /container_service_placement_no_overlap/))
      await tx.update(containerServicePlacement).set({ validTo: "2026-09-01" }).where(eq(containerServicePlacement.id, a.placement))
      await tx.insert(containerServicePlacement).values(next)
    }))

  test("a property may have no location, and a point outside WGS 84 is refused (23514 property_location_valid)", () =>
    seeded(async (tx) => {
      await tx.insert(property).values({ id: a.spare, companyId: a.company, projectId: a.project, name: "Not yet geocoded", address: "Ukendt vej 1", kind: "other", status: "active" })
      await assert.rejects(
        tx.transaction((savepoint) =>
          savepoint.insert(property).values({
            id: a.other,
            companyId: a.company,
            projectId: a.project,
            name: "Off the map",
            address: "Nowhere",
            kind: "other",
            location: { type: "Point", coordinates: [200, 55.6761] },
            status: "active",
          }),
        ),
        refusedWith("23514", /property_location_valid/),
      )
    }))

  test("the service frequency shape: an interval needs a rate to belong to, and the two intervals are never both given (23514 service_frequency_shape)", () =>
    seeded(async (tx) => {
      const frequency = (name: string, values: { collectionsPerWeek?: number; weeksBetween?: number; daysBetween?: number }) => ({
        id: a.spare,
        companyId: a.company,
        projectId: a.project,
        name,
        ...values,
      })
      await assert.rejects(
        tx.transaction((savepoint) => savepoint.insert(serviceFrequency).values(frequency("Both intervals", { collectionsPerWeek: 2, weeksBetween: 1, daysBetween: 3 }))),
        refusedWith("23514", /service_frequency_shape/),
      )
      await assert.rejects(
        tx.transaction((savepoint) => savepoint.insert(serviceFrequency).values(frequency("On demand, every three days", { daysBetween: 3 }))),
        refusedWith("23514", /service_frequency_shape/),
      )
      await assert.rejects(
        tx.transaction((savepoint) => savepoint.insert(serviceFrequency).values(frequency("On demand, fortnightly", { weeksBetween: 2 }))),
        refusedWith("23514", /service_frequency_shape/),
      )
      // On demand is no rate and no interval; monthly is one a week with neither.
      await tx.insert(serviceFrequency).values(frequency("On demand", {}))
      await tx.insert(serviceFrequency).values({ ...frequency("Monthly", { collectionsPerWeek: 1 }), id: a.other })
    }))
})
