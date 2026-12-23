// The unsent messages' storage on a phone (O24 of #290, ADR-0014), over
// Node's SQLite: what was written is there for the next launch, in order.
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import type { UnsentMessage } from "@waste/driver-app/message-outbox"
import { ROUTE_ID } from "@waste/driver-app/testing/driver-fixtures"

import { openMessageOutbox } from "../message-outbox"
import { nodeSql } from "./node-sql"

const message = (n: number, overrides: Partial<UnsentMessage> = {}): UnsentMessage => ({ id: `01950000-0000-7000-8000-00000000060${n}`, owner: "mads", routeId: ROUTE_ID, route: "RC-1042", text: `It's stop ${n}`, refused: null, ...overrides })

test("messages outlive the app in the order they were written, a refusal is kept with its words, and one removed is gone", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "waste-driver-messages-")), "messages.db")
  const first = await openMessageOutbox(nodeSql(file))
  await first.put(message(2))
  await first.put(message(1))
  await first.put(message(3, { owner: "freja" }))
  await first.put(message(1, { refused: "The route has ended" }))
  await first.remove(message(2).id)
  first.close()
  const next = await openMessageOutbox(nodeSql(file))
  assert.deepEqual(await next.list(), [message(1, { refused: "The route has ended" }), message(3, { owner: "freja" })])
  next.close()
})
