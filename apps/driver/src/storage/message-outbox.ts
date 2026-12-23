// The driver's unsent messages on a phone (O24 of #290, ADR-0014): one row a
// message, on the disk from the press of Send until the server takes it or
// the driver lets a refused one go. The key is the message's own id, a
// UUIDv7, so its order is the order they were written in. Only storage: when
// a message goes and what an answer does to it is the outbox's
// (@waste/driver-app/message-outbox).
import type { MessageOutboxStore } from "@waste/driver-app/message-outbox"

import type { Sql } from "./sql"

/** The database's file name in the app's own files. */
export const MESSAGE_OUTBOX_FILE = "waste-driver-messages.db"

// The shape's number is written with it: a later shape reads `PRAGMA user_version` before this runs and alters the tables from there.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS message (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  route_id TEXT NOT NULL,
  route TEXT NOT NULL,
  text TEXT NOT NULL,
  refused TEXT
);
PRAGMA user_version = 1;
`

type Row = { id: string; owner: string; route_id: string; route: string; text: string; refused: string | null }

export async function openMessageOutbox(sql: Sql): Promise<MessageOutboxStore> {
  await sql.exec(SCHEMA)
  return {
    list: async () => (await sql.all<Row>("SELECT id, owner, route_id, route, text, refused FROM message ORDER BY id")).map(({ route_id, ...row }) => ({ ...row, routeId: route_id })),
    put: ({ id, owner, routeId, route, text, refused }) =>
      sql.run(
        `INSERT INTO message (id, owner, route_id, route, text, refused) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET owner = excluded.owner, route_id = excluded.route_id, route = excluded.route, text = excluded.text, refused = excluded.refused`,
        [id, owner, routeId, route, text, refused],
      ),
    remove: (id) => sql.run("DELETE FROM message WHERE id = ?", [id]),
    close: () => sql.close(),
  }
}
