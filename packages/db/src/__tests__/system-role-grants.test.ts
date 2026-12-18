// A module added after a company was seeded reaches its system roles through
// a migration (src/sql/system-role-grants.ts): the statement's rows are the
// rows `systemGrantRows` writes for those modules, and
// `0126_system_role_grants_backfill` gives every company's system roles the
// eight modules added since the Pilot's tenant was seeded. The migration is
// proved through the migrator itself, on a fresh database of this file's
// own: migrated up to the file before it, given two companies seeded without
// the eight — one with a custom role, one whose system role already holds a
// row of them — and then migrated to the head.
import assert from "node:assert/strict"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"

import { ACTIONS, MODULE_KEYS, type ModuleKey } from "@waste/domain/access/modules"
import { SYSTEM_ROLE_KEYS, type SystemRoleKey } from "@waste/domain/access/system-roles"
import { migrate } from "drizzle-orm/postgres-js/migrator"

import { createDb, type Database } from "../client"
import { systemGrantRows, systemRoleRows } from "../commands/company-defaults"
import { MIGRATIONS_SCHEMA, MIGRATIONS_TABLE } from "../journal-check"
import { MIGRATION_SEARCH_PATH, MIGRATIONS_FOLDER, migrateDatabase } from "../migrate"
import { systemRoleGrantsOf } from "../sql/system-role-grants"
import { databaseUnderTest, freshDatabase, type FreshDatabase } from "./database"

const database = databaseUnderTest()

const BACKFILL = "0126_system_role_grants_backfill"

/** The modules added to the vocabulary after the Pilot's tenant was seeded, which 0126 grants. */
const BACKFILLED: readonly ModuleKey[] = [
  "operate.scale-house",
  "operate.inspections",
  "route-studio.weighbridge",
  "customers.right-sizing",
  "customers.sales",
  "resources.sensors",
  "resources.bales",
  "commercial.sales-contracts",
]

/** The foreman's read of its provider's Prices & settlements page, which 0131 grants to every company's foreman. */
const FOREMAN = "0131_foreman_reads_provider_money"
const FOREMAN_MODULES: readonly ModuleKey[] = ["commercial.service-provider-prices", "commercial.settlements"]

/** The statement's `VALUES` rows, read back off its text: role key, module, action. */
const valuesOf = (statement: string): string[][] => [...statement.matchAll(/^ {2}\('([^']+)', '([^']+)', '([^']+)'\),?$/gm)].map((match) => match.slice(1))

describe("systemRoleGrantsOf", () => {
  test("its rows are the rows systemGrantRows writes for the modules, in its order, the role named by its key", () => {
    const keys: readonly ModuleKey[] = ["customers.sales", "resources.bales"]
    const expected = systemGrantRows("", (key) => key)
      .filter((row) => (keys as readonly string[]).includes(row.moduleKey))
      .map((row) => [row.roleId, row.moduleKey, row.action])
    assert.ok(expected.length > 0)
    assert.deepEqual(valuesOf(systemRoleGrantsOf(keys)), expected)
  })

  test("joins each row to a company's system role of that key, never a custom role, and leaves a row the role holds", () => {
    const statement = systemRoleGrantsOf(["customers.sales"])
    assert.match(statement, /ON v\."role_key" = r\."key"\nWHERE r\."system"\n/)
    assert.match(statement, /ON CONFLICT \("company_id", "role_id", "module_key", "action"\) DO NOTHING;$/)
  })

  test("refuses a list no charter names, which would grant nothing", () => {
    assert.throws(() => systemRoleGrantsOf([]), /nothing to grant/)
    assert.throws(() => systemRoleGrantsOf(["commercial.settlements"], ["driver"]), /nothing to grant/)
  })

  test("narrowed to roles, grants those roles' rows on the modules and no other role's", () => {
    assert.deepEqual(valuesOf(systemRoleGrantsOf(FOREMAN_MODULES, ["service-provider-foreman"])), [
      ["service-provider-foreman", "commercial.service-provider-prices", "view"],
      ["service-provider-foreman", "commercial.settlements", "view"],
    ])
  })

  // A rendering test (migrations/README.md): it lives until 0131 merges, and
  // the pull request after that deletes it.
  test(`${FOREMAN} is systemRoleGrantsOf of the two modules for the foreman, verbatim`, () => {
    const file = readFileSync(path.join(MIGRATIONS_FOLDER, `${FOREMAN}.sql`), "utf8")
    assert.equal(file.replace(/^--.*\n/gm, ""), `${systemRoleGrantsOf(FOREMAN_MODULES, ["service-provider-foreman"])}\n`)
  })

  // A rendering test (migrations/README.md): it lives until 0126 merges, and
  // the pull request after that deletes it.
  test(`${BACKFILL} is systemRoleGrantsOf of the eight modules, verbatim`, () => {
    const file = readFileSync(path.join(MIGRATIONS_FOLDER, `${BACKFILL}.sql`), "utf8")
    const statements = file.replace(/^--.*\n/gm, "")
    assert.equal(statements, `${systemRoleGrantsOf(BACKFILLED)}\n`)
  })
})

/** A fixed id of this file's: a company's nibble and a serial. */
const idOf = (n: "a" | "b", serial: number): string => `019b2a6e-${n}000-7000-8000-${serial.toString(16).padStart(12, "0")}`
const companies = { a: idOf("a", 1), b: idOf("b", 1) }
const roleIdOf = (n: "a" | "b") => (key: SystemRoleKey): string => idOf(n, 0x100 + SYSTEM_ROLE_KEYS.indexOf(key))
const customRole = idOf("a", 0x200)

type GrantRow = { id: string; company_id: string; role_id: string; module_key: string; action: string }

describe(`${BACKFILL}, through the migrator`, { skip: database.skip }, () => {
  let fresh: FreshDatabase
  let owner: Database
  let folder: string
  /** Every grant row before the backfill ran. */
  let beforeRows: GrantRow[]
  /** What the head's migration applied. */
  let applied: string[]

  const grantRows = async (): Promise<GrantRow[]> =>
    owner.sql<GrantRow[]>`select id::text, company_id::text, role_id::text, module_key, action from wms.role_grant order by company_id, role_id, module_key, action`

  /** The rows a company's system roles hold by the charters: role id, module, action. */
  const charterOf = (n: "a" | "b"): string[] =>
    systemGrantRows(companies[n], roleIdOf(n))
      .map((row) => `${row.roleId} ${row.moduleKey} ${row.action}`)
      .sort()

  before(async () => {
    fresh = await freshDatabase(database.adminUrl, "waste_grants_backfill")
    // The migrations folder as it stood before the backfill: its journal cut
    // short at the file before it, the files themselves the same bytes, so
    // the journal check passes them as applied when the head migrates.
    folder = mkdtempSync(path.join(tmpdir(), "waste-grants-backfill-"))
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] }
    const cut = journal.entries.findIndex((entry) => entry.tag === BACKFILL)
    assert.ok(cut > 0, `${BACKFILL} is in the journal`)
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

    // Two companies seeded before the eight modules existed: their system
    // roles hold every grant of the charters but those. Spelled in SQL over
    // the columns the tables had then, not through today's schema.
    owner = createDb(fresh.url, { max: 1 })
    for (const [n, registration] of [["a", "11111111"], ["b", "22222222"]] as const) {
      const company = companies[n]
      await owner.sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status)
        values (${company}, ${company}, ${`Company ${n}`}, ${`Company ${n} A/S`}, ${registration}, 'DK', 'active')`
      const roles = systemRoleRows(company, roleIdOf(n)).map((row) => ({
        id: row.id,
        company_id: row.companyId,
        key: row.key,
        name: row.name,
        scope: row.scope,
        description: row.description,
        system: row.system,
      }))
      await owner.sql`insert into wms.role ${owner.sql(roles, "id", "company_id", "key", "name", "scope", "description", "system")}`
      const grants = systemGrantRows(company, roleIdOf(n))
        .filter((row) => !(BACKFILLED as readonly string[]).includes(row.moduleKey))
        .map((row) => ({ company_id: row.companyId, role_id: row.roleId, module_key: row.moduleKey, action: row.action }))
      await owner.sql`insert into wms.role_grant ${owner.sql(grants, "company_id", "role_id", "module_key", "action")}`
    }
    // Company a's own role, which reads Quotations and nothing more of them.
    await owner.sql`insert into wms.role (id, company_id, key, name, scope, description, system)
      values (${customRole}, ${companies.a}, null, 'Sales reader', 'Company', 'Reads the sales pipeline', false)`
    await owner.sql`insert into wms.role_grant (company_id, role_id, module_key, action)
      values (${companies.a}, ${customRole}, 'customers.sales', 'view'), (${companies.a}, ${customRole}, 'operate.tickets', 'view')`
    // Company b's Dispatcher already reads the scale house: its row is left as it is.
    await owner.sql`insert into wms.role_grant (company_id, role_id, module_key, action)
      values (${companies.b}, ${roleIdOf("b")("dispatcher")}, 'operate.scale-house', 'view')`

    beforeRows = await grantRows()
    await owner.close()
    ;({ applied } = await migrateDatabase(fresh.url))
    owner = createDb(fresh.url, { max: 1 })
  })
  after(async () => {
    await owner?.close()
    await fresh?.drop()
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true })
  })

  test("the head's migration applies the backfill", () => {
    assert.equal(applied[0], BACKFILL)
  })

  test("before it, the companies' system roles lacked the eight modules; after it, each holds exactly its charter", async () => {
    const held = (rows: GrantRow[], n: "a" | "b") =>
      rows
        .filter((row) => row.company_id === companies[n] && row.role_id !== customRole)
        .map((row) => `${row.role_id} ${row.module_key} ${row.action}`)
        .sort()
    assert.deepEqual(held(beforeRows, "a"), charterOf("a").filter((row) => !BACKFILLED.some((key) => row.includes(` ${key} `))), "a held its charter but the eight")
    const afterRows = await grantRows()
    assert.deepEqual(held(afterRows, "a"), charterOf("a"))
    assert.deepEqual(held(afterRows, "b"), charterOf("b"))
  })

  test("the Company Administrator holds every action on every module of the vocabulary", async () => {
    const rows = await owner.sql<{ module_key: string; action: string }[]>`
      select module_key, action from wms.role_grant where role_id = ${roleIdOf("a")("company-administrator")}`
    assert.deepEqual(rows.map((row) => `${row.module_key} ${row.action}`).sort(), MODULE_KEYS.flatMap((key) => ACTIONS.map((action) => `${key} ${action}`)).sort())
    const sales = await owner.sql<{ action: string }[]>`
      select action from wms.role_grant where role_id = ${roleIdOf("a")("company-administrator")} and module_key = 'customers.sales' order by action`
    assert.deepEqual(sales.map((row) => row.action), ["create", "delete", "edit", "view"])
  })

  test("a custom role is untouched, and a row a system role already held is the same row", async () => {
    const afterRows = await grantRows()
    const custom = (rows: GrantRow[]) => rows.filter((row) => row.role_id === customRole)
    assert.deepEqual(custom(afterRows), custom(beforeRows))
    assert.deepEqual(custom(afterRows).map((row) => `${row.module_key} ${row.action}`), ["customers.sales view", "operate.tickets view"])
    const heldBefore = beforeRows.filter((row) => row.company_id === companies.b && row.module_key === "operate.scale-house")
    assert.equal(heldBefore.length, 1)
    assert.ok(afterRows.some((row) => row.id === heldBefore[0]?.id && row.action === "view"))
    for (const row of beforeRows) assert.ok(afterRows.some((each) => each.id === row.id), "nothing removed")
  })

  test("run again, the statement writes nothing", async () => {
    const result = await owner.sql.unsafe(systemRoleGrantsOf(BACKFILLED))
    assert.equal(result.count, 0)
  })
})

describe(`${FOREMAN}, through the migrator`, { skip: database.skip }, () => {
  let fresh: FreshDatabase
  let owner: Database
  let folder: string
  let beforeRows: GrantRow[]
  let applied: string[]
  const company = idOf("a", 2)
  const roleOf = (key: SystemRoleKey): string => idOf("a", 0x300 + SYSTEM_ROLE_KEYS.indexOf(key))
  const custom = idOf("a", 0x400)
  const foremanRead = (row: { roleId: string; moduleKey: string }) => row.roleId === roleOf("service-provider-foreman") && (FOREMAN_MODULES as readonly string[]).includes(row.moduleKey)

  const grantRows = async (): Promise<GrantRow[]> =>
    owner.sql<GrantRow[]>`select id::text, company_id::text, role_id::text, module_key, action from wms.role_grant order by company_id, role_id, module_key, action`

  before(async () => {
    fresh = await freshDatabase(database.adminUrl, "waste_foreman_grants")
    // The migrations folder as it stood before 0131, the same bytes, its journal cut short there.
    folder = mkdtempSync(path.join(tmpdir(), "waste-foreman-grants-"))
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] }
    const cut = journal.entries.findIndex((entry) => entry.tag === FOREMAN)
    assert.ok(cut > 0, `${FOREMAN} is in the journal`)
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

    // A company seeded before the foreman's charter named the two modules, and a custom role that reads the settlements.
    owner = createDb(fresh.url, { max: 1 })
    await owner.sql`insert into wms.company (id, company_id, name, legal_name, registration_number, country, status)
      values (${company}, ${company}, 'Company c', 'Company c A/S', '33333333', 'DK', 'active')`
    const roles = systemRoleRows(company, roleOf).map((row) => ({ id: row.id, company_id: row.companyId, key: row.key, name: row.name, scope: row.scope, description: row.description, system: row.system }))
    await owner.sql`insert into wms.role ${owner.sql(roles, "id", "company_id", "key", "name", "scope", "description", "system")}`
    const grants = systemGrantRows(company, roleOf)
      .filter((row) => !foremanRead(row))
      .map((row) => ({ company_id: row.companyId, role_id: row.roleId, module_key: row.moduleKey, action: row.action }))
    await owner.sql`insert into wms.role_grant ${owner.sql(grants, "company_id", "role_id", "module_key", "action")}`
    await owner.sql`insert into wms.role (id, company_id, key, name, scope, description, system)
      values (${custom}, ${company}, null, 'Settlement reader', 'Company', 'Reads the settlements', false)`
    await owner.sql`insert into wms.role_grant (company_id, role_id, module_key, action) values (${company}, ${custom}, 'commercial.settlements', 'view')`
    beforeRows = await grantRows()
    await owner.close()
    ;({ applied } = await migrateDatabase(fresh.url))
    owner = createDb(fresh.url, { max: 1 })
  })
  after(async () => {
    await owner?.close()
    await fresh?.drop()
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true })
  })

  test("the head's migration applies it", () => {
    assert.equal(applied[0], FOREMAN)
  })

  test("gives the foreman view on the two modules and nothing else to anyone: every other row is the same row", async () => {
    const afterRows = await grantRows()
    const added = afterRows.filter((row) => !beforeRows.some((each) => each.id === row.id))
    assert.deepEqual(
      added.map((row) => `${row.role_id} ${row.module_key} ${row.action}`).sort(),
      [`${roleOf("service-provider-foreman")} commercial.service-provider-prices view`, `${roleOf("service-provider-foreman")} commercial.settlements view`],
    )
    for (const row of beforeRows) assert.ok(afterRows.some((each) => each.id === row.id), "nothing removed")
    const held = afterRows.filter((row) => row.role_id !== custom).map((row) => `${row.role_id} ${row.module_key} ${row.action}`).sort()
    assert.deepEqual(held, systemGrantRows(company, roleOf).map((row) => `${row.roleId} ${row.moduleKey} ${row.action}`).sort(), "each system role holds exactly its charter")
  })

  test("run again, the statement writes nothing", async () => {
    const result = await owner.sql.unsafe(systemRoleGrantsOf(FOREMAN_MODULES, ["service-provider-foreman"]))
    assert.equal(result.count, 0)
  })
})
