// The Command Queue's storage on a phone (ADR-0004, ADR-0014): the durable,
// ordered queue of the commands a driver's taps produce, each kept until the
// server has answered it (CONTEXT.md, Command Queue). It is the hand-built
// SQLite outbox ADR-0004 kept as its fallback, behind the same
// `CommandQueueStore` the web's IndexedDB one answers
// (@waste/driver-app/command-queue), so the one controller drains either.
// One SQLite database in the app's own files, two tables:
//
//   installation — the device's id, `android-<uuid>` or `ios-<uuid>`, minted
//                  once and read back on every later open. Uninstalling the
//                  app makes a new device, and the server's receipts keep
//                  the commands sent before idempotent all the same;
//   queue        — one row per command, keyed by the command's own id, so a
//                  row is written once at the tap and rewritten in place
//                  when its location arrives or its bytes reach Storage,
//                  and the key order — the UUIDv7 ids' — is the order of the
//                  taps. The envelope is kept as the JSON the door takes; a
//                  photo's or a signature's bytes ride beside it as a BLOB,
//                  never inside the JSON.
//
// Only storage: what a row's state means, when the queue drains and what an
// answer does to it is the controller's.
import type { CommandQueueStore, QueueEntry } from "@waste/driver-app/command-queue"
import type { PilotCommand, ProofBytes } from "@waste/driver-app/commands"
import type { ImageExtension } from "@waste/domain/storage-objects"

import type { Sql } from "./sql"

/** The database's file name in the app's own files. */
export const COMMAND_QUEUE_FILE = "waste-driver-command-queue.db"

// The shape's number is written with it: a later shape reads `PRAGMA user_version` before this runs and alters the tables from there.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS installation (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS queue (
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  state TEXT NOT NULL,
  command TEXT NOT NULL,
  object_extension TEXT,
  object_content_type TEXT,
  object_bytes BLOB
);
PRAGMA user_version = 1;
`

/** The installation table's one key. */
const DEVICE = "device"

type Row = {
  owner: string
  state: QueueEntry["state"]
  command: string
  object_extension: ImageExtension | null
  object_content_type: string | null
  object_bytes: Uint8Array | null
}

/** A BLOB's bytes as the `ArrayBuffer` a queue row holds: a copy of its own, whatever the driver's buffer is a view into. */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function entryOf(row: Row): QueueEntry {
  const object: ProofBytes | undefined =
    row.object_bytes === null || row.object_extension === null || row.object_content_type === null ? undefined : { extension: row.object_extension, contentType: row.object_content_type, bytes: bufferOf(row.object_bytes) }
  return { owner: row.owner, state: row.state, command: JSON.parse(row.command) as PilotCommand, ...(object === undefined ? {} : { object }) }
}

/** The installation's id, minted by the insert that finds none, so the row read back is the one every later open reads. */
async function installationOf(sql: Sql, mint: () => string): Promise<string> {
  await sql.run("INSERT OR IGNORE INTO installation (key, value) VALUES (?, ?)", [DEVICE, mint()])
  const [row] = await sql.all<{ value: string }>("SELECT value FROM installation WHERE key = ?", [DEVICE])
  if (row === undefined) throw new Error("the Command Queue's installation id was neither read nor minted")
  return row.value
}

export async function openCommandQueue(sql: Sql, { mintDeviceId }: { mintDeviceId: () => string }): Promise<CommandQueueStore> {
  await sql.exec(SCHEMA)
  const deviceId = await installationOf(sql, mintDeviceId)
  return {
    deviceId,
    list: async () => (await sql.all<Row>("SELECT owner, state, command, object_extension, object_content_type, object_bytes FROM queue WHERE device_id = ? ORDER BY id", [deviceId])).map(entryOf),
    put: (entry) =>
      sql.run(
        `INSERT INTO queue (id, device_id, owner, state, command, object_extension, object_content_type, object_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET device_id = excluded.device_id, owner = excluded.owner, state = excluded.state, command = excluded.command,
           object_extension = excluded.object_extension, object_content_type = excluded.object_content_type, object_bytes = excluded.object_bytes`,
        [
          entry.command.id,
          entry.command.deviceId,
          entry.owner,
          entry.state,
          JSON.stringify(entry.command),
          entry.object?.extension ?? null,
          entry.object?.contentType ?? null,
          entry.object === undefined ? null : new Uint8Array(entry.object.bytes),
        ],
      ),
    remove: async (ids) => {
      if (ids.length === 0) return
      await sql.transaction(async (inside) => {
        for (const id of ids) await inside.run("DELETE FROM queue WHERE device_id = ? AND id = ?", [deviceId, id])
      })
    },
    close: () => sql.close(),
  }
}
