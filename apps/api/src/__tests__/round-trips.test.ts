// How many round trips to the database an authenticated request makes (#707).
// On the Pilot each one crosses from the API's host to the database's region,
// and every request pays them in sequence, so their count is the floor under
// every list's time. The request pool prepares its statements (server.ts), so
// a statement a connection has run before is one round trip, and the guard
// resolves the Principal and names the writer in one statement: a warm
// request is BEGIN, the company's setting, the Principal, the handler's own
// statements, and COMMIT. The count is read off the wire through a loopback
// proxy that counts each time the client speaks after the server has.
import assert from "node:assert/strict"
import net from "node:net"
import { after, before, describe, test } from "node:test"

import { createDb, type Database } from "@waste/db/client"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { databaseUnderTest } from "./database"
import { dropTenant, seedTenant, type Tenant } from "./tenant"
import { signingKeys } from "./tokens"

const database = databaseUnderTest()

/** A loopback proxy to the database that counts round trips: each burst the client sends once the server has answered. */
async function countingProxy(url: string) {
  const target = new URL(url)
  let roundTrips = 0
  const sockets = new Set<net.Socket>()
  const server = net.createServer((client) => {
    const upstream = net.connect(Number(target.port || 5432), target.hostname)
    let answered = true
    sockets.add(client).add(upstream)
    client.on("data", (chunk: Uint8Array) => {
      if (answered) roundTrips += 1
      answered = false
      upstream.write(chunk)
    })
    upstream.on("data", (chunk: Uint8Array) => {
      answered = true
      client.write(chunk)
    })
    client.on("close", () => upstream.destroy())
    upstream.on("close", () => client.destroy())
    client.on("error", () => {})
    upstream.on("error", () => {})
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const proxied = new URL(target)
  proxied.hostname = "127.0.0.1"
  proxied.port = String((server.address() as net.AddressInfo).port)
  return {
    url: proxied.toString(),
    /** The round trips `work` made. */
    async count(work: () => Promise<unknown>): Promise<number> {
      const before = roundTrips
      await work()
      return roundTrips - before
    },
    close: () => {
      for (const socket of sockets) socket.destroy()
      return new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

describe("round trips per authenticated request", { skip: database.skip }, () => {
  let direct: Database
  let proxy: Awaited<ReturnType<typeof countingProxy>>
  let pool: Database
  let tenant: Tenant
  let olivia: Call
  let lars: Call

  before(async () => {
    direct = createDb(database.url, { max: 2 })
    tenant = await seedTenant(direct)
    proxy = await countingProxy(database.url)
    // One connection, prepared as server.ts's request pool is, so every request below meets the statements its predecessors left.
    pool = createDb(proxy.url, { max: 1, prepare: true })
    const keys = await signingKeys()
    const app = createApp({ probe: pool, pool, verifier: keys.verifier })
    olivia = callingAs(app, keys, tenant.users.olivia, tenant.companyId)
    lars = callingAs(app, keys, tenant.users.lars, tenant.companyId)
  })
  after(async () => {
    if (tenant) await dropTenant(direct, tenant.companyId)
    await pool?.close()
    await proxy?.close()
    await direct?.close()
  })

  const answered = (call: Call, path: string) => async () => {
    const response = await call(path)
    assert.equal(response.status, 200, path)
    await response.text()
  }

  test("GET /me is four once the connection is warm: BEGIN, the company's setting, the Principal with its writer, COMMIT", async () => {
    await answered(olivia, "/me")()
    assert.equal(await proxy.count(answered(olivia, "/me")), 4)
    // A provider's account, whose Service Provider rides on the same statement.
    await answered(lars, "/me")()
    assert.equal(await proxy.count(answered(lars, "/me")), 4)
  })

  test("a list is five: the handler's one statement beside the guard's", async () => {
    await answered(olivia, "/customers?limit=200")()
    assert.equal(await proxy.count(answered(olivia, "/customers?limit=200")), 5)
  })
})
