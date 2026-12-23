// A connection's statements in order (ADR-0014): a transaction is one turn,
// so nothing another caller runs meanwhile joins it or is rolled back with it.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { inOrder } from "../sql"
import { nodeConnection } from "./node-sql"

const opened = async () => {
  const sql = inOrder(nodeConnection())
  await sql.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)")
  return sql
}
const bodies = async (sql: Awaited<ReturnType<typeof opened>>) => (await sql.all<{ body: string }>("SELECT body FROM notes ORDER BY id")).map((row) => row.body)

describe("a connection's statements in order", () => {
  test("a statement run while a transaction's task waits is not part of it: it lands after, and stays when the transaction is rolled back", async () => {
    const sql = await opened()
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    const failing = sql.transaction(async (inside) => {
      await inside.run("INSERT INTO notes (body) VALUES (?)", ["inside"])
      await held
      throw new Error("the task failed")
    })
    const outside = sql.run("INSERT INTO notes (body) VALUES (?)", ["outside"])
    release()
    await assert.rejects(failing, { message: "the task failed" })
    await outside
    assert.deepEqual(await bodies(sql), ["outside"])
  })

  test("a transaction's statements all land, in the order asked, between the statements around it", async () => {
    const sql = await opened()
    const work = [
      sql.run("INSERT INTO notes (body) VALUES (?)", ["first"]),
      sql.transaction(async (inside) => {
        await inside.run("INSERT INTO notes (body) VALUES (?)", ["second"])
        assert.deepEqual((await inside.all<{ body: string }>("SELECT body FROM notes ORDER BY id")).map((row) => row.body), ["first", "second"])
        await inside.run("INSERT INTO notes (body) VALUES (?)", ["third"])
      }),
      sql.run("INSERT INTO notes (body) VALUES (?)", ["fourth"]),
    ]
    await Promise.all(work)
    assert.deepEqual(await bodies(sql), ["first", "second", "third", "fourth"])
  })

  test("a statement that fails is its caller's alone: the next still runs", async () => {
    const sql = await opened()
    await assert.rejects(sql.run("INSERT INTO nowhere (body) VALUES (?)", ["lost"]))
    await sql.run("INSERT INTO notes (body) VALUES (?)", ["kept"])
    assert.deepEqual(await bodies(sql), ["kept"])
  })

  test("closing waits for what was already asked", async () => {
    const sql = await opened()
    const last = sql.run("INSERT INTO notes (body) VALUES (?)", ["before the close"])
    sql.close()
    await last
  })
})
