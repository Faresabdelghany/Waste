// API Clients and their API Keys (M8 of #293, ADR-0012): the office makes a
// client and mints its keys, and a key is a principal held to its company,
// its project and its role's grants less `configure.access`, refused from the
// next request once revoked or its client is switched off, counted a minute,
// and named in the audit trail as its client.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { ApiClient, ApiKey, ApiKeyMinted } from "@waste/contracts/api-clients"
import { AuditEvent } from "@waste/contracts/audit"
import { Me } from "@waste/contracts/me"
import { Page } from "@waste/contracts/pagination"
import { Depot } from "@waste/contracts/places"
import { User } from "@waste/contracts/access"
import { createDb, type Database } from "@waste/db/client"
import { apiKey, role, userAccount } from "@waste/db/schema/access"
import { withCompany } from "@waste/db/tenant"
import { API_KEY_PREFIX, API_KEY_REFUSED } from "@waste/domain/access/api-clients"
import { SYSTEM_ROLES } from "@waste/domain/access/system-roles"
import { eq } from "drizzle-orm"

import { createApp } from "../app"
import { presentedKey } from "../auth/api-key"
import { Allowance } from "../auth/public-door"
import { DEACTIVATED_GETS_NO_KEY } from "../routes/api-clients"
import { callingAs, type Call, type Callable } from "./calls"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { dropTenant, grantRole, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
const ownerDatabase = ownerUnderTest()

/** Calls with an API Key as the bearer token, the way an integration does. */
const callingWithKey =
  (app: Callable, key: string): Call =>
  async (path, { method = "GET", body, headers = {} } = {}) =>
    app.request(path, {
      method,
      headers: { ...headers, authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

describe("API clients and their keys", { skip: database.skip || ownerDatabase.skip }, () => {
  let pool: Database
  let owner: Database
  let keys: SigningKeys
  let a: Tenant
  let b: Tenant
  let app: ReturnType<typeof createApp>
  let olivia: Call
  let viewer: Call
  let otherOlivia: Call
  /** A custom role of A's on the Integration Writer's grants, and the depots viewed and registered. */
  const writerRole = testId()

  const read = async <T>(response: Response, schema: { parse: (value: unknown) => T }, status = 200): Promise<T> => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return schema.parse(await response.json())
  }
  const refused = async (response: Response, status: number): Promise<{ detail: string; errors: { path: string; message: string }[] }> => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    const problem = await readProblem(response)
    return { detail: problem.detail ?? "", errors: (problem.errors ?? []) as { path: string; message: string }[] }
  }
  const makeClient = async (call: Call, body: { name: string; roleId: string; projectId: string }): Promise<ApiClient> =>
    read(await call("/api-clients", { method: "POST", body }), ApiClient, 201)
  const mint = async (call: Call, clientId: string): Promise<ApiKeyMinted> => read(await call(`/api-clients/${clientId}/api-keys`, { method: "POST" }), ApiKeyMinted, 201)
  const depotIn = (projectId: string) => ({ projectId, code: `D-${testId().slice(-10)}`, name: `Depot ${testId().slice(-10)}`, address: "Havnevej 2", location: { type: "Point", coordinates: [12.6, 55.7] } })

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    owner = createDb(ownerDatabase.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    const writer = SYSTEM_ROLES.find((systemRole) => systemRole.key === "integration-writer")
    assert.ok(writer)
    await withCompany(pool.db, a.companyId, (tx) => tx.insert(role).values({ id: writerRole, companyId: a.companyId, name: "Gate writer", scope: "Explicit API scope", description: "A gate system", system: false }))
    await grantRole(pool, a.companyId, writerRole, [...writer.grants, { moduleKey: "resources.depots", actions: ["view", "create"] }])
    app = createApp({ probe: pool, pool, verifier: keys.verifier })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    otherOlivia = callingAs(app, keys, b.users.olivia, b.companyId)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, owner)
    if (b) await dropTenant(pool, b.companyId, owner)
    await pool?.close()
    await owner?.close()
  })

  test("the office makes a client and mints a key, shown once and kept as its hash; the client is no user", async () => {
    const client = await makeClient(olivia, { name: "Gate system", roleId: writerRole, projectId: a.projects.copenhagen.id })
    assert.deepEqual({ name: client.name, roleId: client.roleId, projectId: client.projectId, status: client.status }, { name: "Gate system", roleId: writerRole, projectId: a.projects.copenhagen.id, status: "active" })

    const response = await olivia(`/api-clients/${client.id}/api-keys`, { method: "POST" })
    assert.equal(response.headers.get("cache-control"), "no-store")
    const minted = await read(response, ApiKeyMinted, 201)
    assert.equal(response.headers.get("location"), `/api-keys/${minted.apiKey.id}`)
    assert.ok(minted.key.startsWith(API_KEY_PREFIX))
    assert.equal(minted.apiKey.hint, minted.key.slice(-4))
    assert.deepEqual(presentedKey(minted.key)?.companyId, a.companyId)

    const listed = await read(await olivia(`/api-clients/${client.id}/api-keys`), Page(ApiKey))
    assert.deepEqual(listed.items, [minted.apiKey])
    assert.equal(JSON.stringify(listed).includes(minted.key), false, "a key is never answered again")
    const [row] = await owner.db.select({ email: userAccount.email, kind: userAccount.kind }).from(userAccount).where(eq(userAccount.id, client.id))
    assert.deepEqual(row, { email: `api-client-${client.id}@api-clients.invalid`, kind: "api-client" })

    const users = await read(await olivia("/users?limit=100"), Page(User))
    assert.equal(users.items.some((user) => user.id === client.id), false, "an API client is not listed as a user")
    await refused(await olivia(`/users/${client.id}`), 404)
  })

  test("a key is a principal: its client's account, its one project, its role's grants less configure.access", async () => {
    const administrator = await makeClient(olivia, { name: "Wide client", roleId: a.roles.administrator.id, projectId: a.projects.copenhagen.id })
    const call = callingWithKey(app, (await mint(olivia, administrator.id)).key)
    const me = await read(await call("/me"), Me)
    assert.equal(me.user.id, administrator.id)
    assert.equal(me.user.fullName, "Wide client")
    assert.deepEqual(
      me.projects.map((project) => project.id),
      [a.projects.copenhagen.id],
    )
    assert.equal(me.role.grants.some((grant) => grant.moduleKey === "configure.access"), false)
    assert.equal(me.role.grants.some((grant) => grant.moduleKey === "resources.depots"), true)

    // No key administers accounts, whatever its role: no users, no roles, no other clients, no keys.
    await refused(await call("/users"), 403)
    await refused(await call("/roles"), 403)
    await refused(await call("/api-clients"), 403)
    await refused(await call(`/api-clients/${administrator.id}/api-keys`, { method: "POST" }), 403)
  })

  test("a key is held to its project: another project's rows are not there, and a write naming one is refused", async () => {
    const client = await makeClient(olivia, { name: "Copenhagen depots", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const call = callingWithKey(app, (await mint(olivia, client.id)).key)
    const harbor = await read(await olivia("/depots", { method: "POST", body: depotIn(a.projects.harbor.id) }), Depot, 201)
    await refused(await call(`/depots/${harbor.id}`), 404)
    const page = await read(await call("/depots?limit=100"), Page(Depot))
    assert.equal(page.items.some((depot) => depot.id === harbor.id), false)
    const { errors } = await refused(await call("/depots", { method: "POST", body: depotIn(a.projects.harbor.id) }), 400)
    assert.deepEqual(
      errors.map((error) => error.path),
      ["projectId"],
    )
    await read(await call("/depots", { method: "POST", body: depotIn(a.projects.copenhagen.id) }), Depot, 201)
  })

  test("a key is held to its grants: a module its role does not grant is refused", async () => {
    const client = await makeClient(olivia, { name: "Narrow", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const call = callingWithKey(app, (await mint(olivia, client.id)).key)
    await read(await call("/depots"), Page(Depot))
    await refused(await call("/customers"), 403)
    await refused(await call("/vehicles"), 403)
  })

  test("a key of company A is refused for company B's rows, and a key re-addressed to B is no key at all", async () => {
    const client = await makeClient(olivia, { name: "A's gate", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const { key } = await mint(olivia, client.id)
    const call = callingWithKey(app, key)
    const theirs = await read(await otherOlivia("/depots", { method: "POST", body: depotIn(b.projects.copenhagen.id) }), Depot, 201)
    await refused(await call(`/depots/${theirs.id}`), 404)
    const page = await read(await call("/depots?limit=100"), Page(Depot))
    assert.equal(page.items.some((depot) => depot.id === theirs.id), false)

    // The company is the key's first field: naming B's there, with A's key id and secret, finds no key in B.
    const encode = (uuid: string) => Buffer.from(uuid.replaceAll("-", ""), "hex").toString("base64url")
    const readdressed = `${API_KEY_PREFIX}${encode(b.companyId)}${key.slice(API_KEY_PREFIX.length + 22)}`
    assert.equal(presentedKey(readdressed)?.companyId, b.companyId)
    const response = await callingWithKey(app, readdressed)(`/depots/${theirs.id}`)
    assert.equal((await refused(response, 401)).detail, API_KEY_REFUSED)
  })

  test("a revoked key is refused on the next call, and stays revoked", async () => {
    const client = await makeClient(olivia, { name: "Revoked", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const minted = await mint(olivia, client.id)
    const call = callingWithKey(app, minted.key)
    await read(await call("/me"), Me)
    const revoked = await read(await olivia(`/api-keys/${minted.apiKey.id}/revoke`, { method: "POST" }), ApiKey)
    assert.equal(revoked.status, "revoked")
    const response = await call("/me")
    assert.equal(response.headers.get("www-authenticate"), 'Bearer error="invalid_token"')
    assert.equal((await refused(response, 401)).detail, API_KEY_REFUSED)
    const again = await read(await olivia(`/api-keys/${minted.apiKey.id}/revoke`, { method: "POST" }), ApiKey)
    assert.equal(again.revokedAt, revoked.revokedAt, "a second revocation changes nothing")
  })

  test("a switched-off client's keys are refused until it is switched on, and it is minted no new key meanwhile", async () => {
    const client = await makeClient(olivia, { name: "Paused", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const call = callingWithKey(app, (await mint(olivia, client.id)).key)
    const off = await read(await olivia(`/api-clients/${client.id}/deactivate`, { method: "POST" }), ApiClient)
    assert.equal(off.status, "deactivated")
    await refused(await call("/me"), 401)
    assert.equal((await refused(await olivia(`/api-clients/${client.id}/api-keys`, { method: "POST" }), 409)).detail, DEACTIVATED_GETS_NO_KEY)
    await read(await olivia(`/api-clients/${client.id}/reactivate`, { method: "POST" }), ApiClient)
    await read(await call("/me"), Me)
  })

  test("anything but a live key's exact shape and secret is one 401, never the account refusal", async () => {
    const client = await makeClient(olivia, { name: "Shapes", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const { key } = await mint(olivia, client.id)
    const last = key.at(-1) === "A" ? "B" : "A"
    for (const token of [`${API_KEY_PREFIX}short`, `${key.slice(0, -1)}${last}`, `${key}A`, `${API_KEY_PREFIX}${"A".repeat(key.length - API_KEY_PREFIX.length)}`]) {
      const response = await callingWithKey(app, token)("/me")
      assert.equal((await refused(response, 401)).detail, API_KEY_REFUSED, token)
    }
  })

  test("a client's writes are its own in the audit trail", async () => {
    const client = await makeClient(olivia, { name: "Audited gate", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const call = callingWithKey(app, (await mint(olivia, client.id)).key)
    const depot = await read(await call("/depots", { method: "POST", body: depotIn(a.projects.copenhagen.id) }), Depot, 201)
    const history = await read(await olivia(`/audit-events?table=depot&rowId=${depot.id}`), Page(AuditEvent))
    assert.deepEqual(
      history.items.map((event) => [event.action, event.actor]),
      [["insert", { id: client.id, fullName: "Audited gate" }]],
    )
    // The key's own history is its client's, and never carries its hash.
    const clientHistory = await read(await olivia(`/audit-events?table=user_account&rowId=${client.id}`), Page(AuditEvent))
    const keyEvent = clientHistory.items.find((event) => event.table === "api_key")
    assert.ok(keyEvent)
    assert.equal("secret_sha256" in keyEvent.changed, false)
  })

  test("no one makes a client wider than themselves, or in a project they do not work in", async () => {
    // The viewer administers accounts in Copenhagen alone, and holds none of the writer's grants.
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: "configure.access", actions: ["view", "create", "edit"] }])
    const wider = await refused(await viewer("/api-clients", { method: "POST", body: { name: "Too wide", roleId: writerRole, projectId: a.projects.copenhagen.id } }), 400)
    assert.deepEqual(
      wider.errors.map((error) => error.path),
      ["roleId"],
    )
    assert.match(wider.errors[0].message, /^Gate writer allows \w+ on [a-z.-]+, which this account does not/)
    const elsewhere = await refused(await viewer("/api-clients", { method: "POST", body: { name: "Elsewhere", roleId: a.roles.viewer.id, projectId: a.projects.harbor.id } }), 400)
    assert.deepEqual(
      elsewhere.errors.map((error) => error.path),
      ["projectId"],
    )
    // Its own role, less configure.access, is no wider than its own.
    await makeClient(viewer, { name: "Own role", roleId: a.roles.viewer.id, projectId: a.projects.copenhagen.id })
    // A client of Harbor is not there for it.
    const harbor = await makeClient(olivia, { name: "Harbor gate", roleId: writerRole, projectId: a.projects.harbor.id })
    await refused(await viewer(`/api-clients/${harbor.id}`), 404)
  })

  test("another company's client and key are not there", async () => {
    const client = await makeClient(olivia, { name: "A only", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const minted = await mint(olivia, client.id)
    await refused(await otherOlivia(`/api-clients/${client.id}`), 404)
    await refused(await otherOlivia(`/api-keys/${minted.apiKey.id}`), 404)
    await refused(await otherOlivia(`/api-keys/${minted.apiKey.id}/revoke`, { method: "POST" }), 404)
    const [still] = await owner.db.select({ revokedAt: apiKey.revokedAt }).from(apiKey).where(eq(apiKey.id, minted.apiKey.id))
    assert.deepEqual(still, { revokedAt: null }, "B's revoke reached nothing of A's")
  })

  test("each key's requests are counted a minute, a 429 with Retry-After beyond", async () => {
    const client = await makeClient(olivia, { name: "Chatty", roleId: writerRole, projectId: a.projects.copenhagen.id })
    const { key } = await mint(olivia, client.id)
    const counted = createApp({ probe: pool, pool, verifier: keys.verifier, apiKeyAllowance: new Allowance(2, () => new Date()) })
    const call = callingWithKey(counted, key)
    await read(await call("/me"), Me)
    await read(await call("/me"), Me)
    const response = await call("/me")
    assert.ok(Number(response.headers.get("retry-after")) >= 1)
    await refused(response, 429)
    // Another key has an allowance of its own.
    await read(await callingWithKey(counted, (await mint(olivia, client.id)).key)("/me"), Me)
  })
})
