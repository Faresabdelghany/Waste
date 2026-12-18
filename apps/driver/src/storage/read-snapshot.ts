// The display cache on a phone (O25 of #290, ADR-0014): the door's last
// answers — the start screen and each of the day's routes — kept per login,
// so a driver with no signal can still read their stops. It answers the same
// `ReadSnapshotStore` the web's IndexedDB one does
// (@waste/driver-app/read-snapshot) and keeps by the same rule (`kept`): only
// what the server answered, each with the instant it answered, nothing older
// than the bound and no route the start screen kept beside it stopped naming.
//
// One SQLite database in the app's own files, one table, one row per login,
// so a phone handed to another driver shows them nothing of the last one's
// day. The Command Queue is apart (command-queue.ts).
import { EMPTY_SNAPSHOT, kept, type ReadSnapshot, type ReadSnapshotStore } from "@waste/driver-app/read-snapshot"

import type { Sql } from "./sql"

/** The database's file name in the app's own files. */
export const READ_SNAPSHOT_FILE = "waste-driver-read-snapshot.db"

// The shape's number is written with it: a later shape reads `PRAGMA user_version` before this runs and alters the tables from there.
const SCHEMA = `CREATE TABLE IF NOT EXISTS snapshot (owner TEXT PRIMARY KEY NOT NULL, answers TEXT NOT NULL);
PRAGMA user_version = 1;`

/** A row's JSON as the answers it holds; a row that no longer parses is read as none. */
function answersOf(text: string): ReadSnapshot {
  try {
    const parsed = JSON.parse(text) as Partial<ReadSnapshot> | null
    if (parsed === null || typeof parsed !== "object") return EMPTY_SNAPSHOT
    return { me: parsed.me ?? null, routes: parsed.routes ?? {} }
  } catch {
    return EMPTY_SNAPSHOT
  }
}

export async function openReadSnapshot(sql: Sql): Promise<ReadSnapshotStore> {
  await sql.exec(SCHEMA)
  return {
    read: async (owner, now) => {
      const [row] = await sql.all<{ answers: string }>("SELECT answers FROM snapshot WHERE owner = ?", [owner])
      return row === undefined ? EMPTY_SNAPSHOT : kept(answersOf(row.answers), now)
    },
    write: (owner, snapshot) =>
      sql.run("INSERT INTO snapshot (owner, answers) VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET answers = excluded.answers", [owner, JSON.stringify({ me: snapshot.me, routes: snapshot.routes } satisfies ReadSnapshot)]),
    forget: (owner) => sql.run("DELETE FROM snapshot WHERE owner = ?", [owner]),
    close: () => sql.close(),
  }
}
