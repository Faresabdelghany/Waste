// The display cache's storage on a phone (O25 of #290, ADR-0014), over Node's
// SQLite: each login's answers apart, and the bound and the start screen's
// naming applied on the way out, as the web's store is tested for.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { SNAPSHOT_MAX_AGE_MS, type ReadSnapshot } from "@waste/driver-app/read-snapshot"
import { driverMe, NOW, ROUTE_ID, route, routeDetail } from "@waste/driver-app/testing/driver-fixtures"

import { openReadSnapshot } from "../read-snapshot"
import type { Sql } from "../sql"
import { nodeSql } from "./node-sql"

const at = (ms: number) => new Date(ms).toISOString()

const answers = (readAt = at(NOW)): ReadSnapshot => ({ me: { answer: driverMe({ routes: [route()] }), readAt }, routes: { [ROUTE_ID]: { answer: routeDetail(), readAt } } })

describe("the display cache's storage on a phone", () => {
  test("keeps each login's answers apart, and forgets one login's alone", async () => {
    const store = await openReadSnapshot(nodeSql())
    await store.write("mads", answers())
    await store.write("freja", { me: null, routes: {} })
    assert.deepEqual(await store.read("mads", NOW), answers())
    assert.deepEqual(await store.read("freja", NOW), { me: null, routes: {} })
    assert.deepEqual(await store.read("nobody", NOW), { me: null, routes: {} })
    await store.forget("mads")
    assert.deepEqual(await store.read("mads", NOW), { me: null, routes: {} })
    assert.deepEqual(await store.read("freja", NOW), { me: null, routes: {} })
  })

  test("writes a login's answers whole: the later write replaces the earlier", async () => {
    const store = await openReadSnapshot(nodeSql())
    await store.write("mads", answers())
    await store.write("mads", { me: answers().me, routes: {} })
    assert.deepEqual(await store.read("mads", NOW), { me: answers().me, routes: {} })
  })

  test("reads an answer older than the bound as none", async () => {
    const store = await openReadSnapshot(nodeSql())
    await store.write("mads", answers(at(NOW - SNAPSHOT_MAX_AGE_MS - 1)))
    assert.deepEqual(await store.read("mads", NOW), { me: null, routes: {} })
    await store.write("mads", answers(at(NOW - SNAPSHOT_MAX_AGE_MS)))
    assert.deepEqual(await store.read("mads", NOW), answers(at(NOW - SNAPSHOT_MAX_AGE_MS)))
  })

  test("drops a kept route the start screen kept beside it no longer names", async () => {
    const store = await openReadSnapshot(nodeSql())
    await store.write("mads", { me: { answer: driverMe({ routes: [] }), readAt: at(NOW) }, routes: { [ROUTE_ID]: { answer: routeDetail(), readAt: at(NOW) } } })
    assert.deepEqual((await store.read("mads", NOW)).routes, {})
  })

  test("reads a row that no longer parses as none, rather than failing the app's start", async () => {
    const sql: Sql = nodeSql()
    const store = await openReadSnapshot(sql)
    await sql.run("INSERT INTO snapshot (owner, answers) VALUES (?, ?)", ["mads", "{not json"])
    assert.deepEqual(await store.read("mads", NOW), { me: null, routes: {} })
  })
})
