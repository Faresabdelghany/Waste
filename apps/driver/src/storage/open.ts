// The stores' `Sql` over the phone's own SQLite (expo-sqlite, ADR-0014): a
// file in the app's private directory, which outlives the app's process and
// is never cleared to make room, as a browser's IndexedDB may be.
import { openDatabaseAsync } from "expo-sqlite"

import { inOrder, type Sql, type SqlValue } from "./sql"

export async function openSql(file: string): Promise<Sql> {
  const database = await openDatabaseAsync(file)
  // A tap is on the disk before it is shown as waiting: the journal that survives the app being killed mid-write.
  await database.execAsync("PRAGMA journal_mode = WAL")
  return inOrder({
    exec: (source) => database.execAsync(source),
    run: async (source, values = []) => {
      await database.runAsync(source, [...values])
    },
    all: <Row>(source: string, values: readonly SqlValue[] = []) => database.getAllAsync<Row>(source, [...values]),
    close: () => {
      void database.closeAsync().catch(() => undefined)
    },
  })
}
