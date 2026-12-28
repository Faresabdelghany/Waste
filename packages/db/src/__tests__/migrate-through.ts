import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { migrate } from "drizzle-orm/postgres-js/migrator"

import { checkJournal, MIGRATIONS_SCHEMA, MIGRATIONS_TABLE, readAppliedMigrations, readMigrationFolder } from "../journal-check"
import { MIGRATIONS_FOLDER, withMigrationLock } from "../migrate"

/**
 * Applies every pending migration up to and including `tag`, and answers the
 * ones it applied: what a test of one file asks for, whose tables a later
 * file may change or drop.
 */
export async function migrateThrough(url: string, tag: string): Promise<{ applied: string[] }> {
  const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] }
  const last = journal.entries.findIndex((entry) => entry.tag === tag)
  if (last < 0) throw new Error(`${tag} is not in the journal`)
  const entries = journal.entries.slice(0, last + 1)
  // The migrations folder as it stood with `tag` its last file: the same bytes, its journal cut short there.
  const folder = mkdtempSync(path.join(tmpdir(), "waste-migrate-through-"))
  try {
    mkdirSync(path.join(folder, "meta"))
    writeFileSync(path.join(folder, "meta", "_journal.json"), JSON.stringify({ ...journal, entries }))
    for (const entry of entries) copyFileSync(path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`), path.join(folder, `${entry.tag}.sql`))
    return await withMigrationLock(url, {}, async ({ db, lock }) => {
      const { pending } = checkJournal(readMigrationFolder(folder), await readAppliedMigrations(lock))
      await migrate(db, { migrationsFolder: folder, migrationsSchema: MIGRATIONS_SCHEMA, migrationsTable: MIGRATIONS_TABLE })
      return { applied: pending }
    })
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
