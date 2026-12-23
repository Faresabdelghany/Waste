// The stores' `Sql` over Node's own SQLite, for their tests: the same
// statements the phone runs through expo-sqlite (open.ts), on a database in
// memory or in a file a test opens twice.
import { DatabaseSync, type SQLInputValue } from "node:sqlite"

import { inOrder, type Sql, type SqlConnection, type SqlValue } from "../sql"

const bound = (values: readonly SqlValue[] = []): SQLInputValue[] => values.map((value) => value)

/** Node's SQLite as a bare connection; every statement answers a turn later, as the phone's does. */
export function nodeConnection(location = ":memory:"): SqlConnection {
  const database = new DatabaseSync(location)
  const later = () => new Promise<void>((resolve) => setImmediate(resolve))
  return {
    exec: async (source) => {
      await later()
      database.exec(source)
    },
    run: async (source, values) => {
      await later()
      database.prepare(source).run(...bound(values))
    },
    all: async <Row>(source: string, values?: readonly SqlValue[]) => {
      await later()
      return database.prepare(source).all(...bound(values)) as Row[]
    },
    close: () => database.close(),
  }
}

export const nodeSql = (location?: string): Sql => inOrder(nodeConnection(location))
