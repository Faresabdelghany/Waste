// API Clients and their API Keys (M8 of #293, ADR-0012): a company's machine
// principals — a gate system, a contractor's in-cab system, a reader — and the
// keys they present instead of a Login's token. `GET`/`POST /api-clients`
// list and make one, `GET`/`PATCH /api-clients/:id` read it and change its
// name or role, two commands switch it off and on again, `GET`/`POST
// /api-clients/:id/api-keys` list and mint its keys, `GET /api-keys/:id`
// reads one, and `POST /api-keys/:id/revoke` revokes one for good. No delete:
// a client that has written has rows behind it, which its account names.
//
// An API Client is a User Account of kind `api-client` (the database's shape
// check holds it to no Login, no provider, not every project and not the
// primary administrator), written with one Project Access row: its project,
// fixed for life. Its address is a reserved one no mailbox answers
// (`.invalid`, RFC 2606), since the column is the account's and unique, and
// no Login is ever bound to it whatever the address (the hook, migration
// 0117). It is listed here and never under `/users`.
//
// Who may: `configure.access`, the module that administers accounts — view,
// create to make a client or mint a key, edit to change, switch off and on and
// revoke. A machine principal never holds that module (`machineGrants`), so
// no key mints a key. And a client is never made wider than its maker: its
// role, less what no machine holds, allows nothing the caller's own role does
// not (400 at `roleId`, naming the first action beyond it), the rule a
// provider's manager is held to when it gives a role (routes/users.ts). Its
// project is one the caller works in (400 at `projectId`), and a client of a
// project the caller does not work in is the family's 404, its keys too.
//
// A key is minted with an id the server chooses and a secret of 32 random
// bytes (auth/api-key.ts); the answer carries the whole key once, with
// `Cache-Control: no-store`, and the row keeps its SHA-256 and its last four
// characters. A deactivated client is given no new key (409): a status gates
// a new reference. Revoking is for good and answers the key as revoked; a key
// already revoked answers 200 unchanged. Both a revocation and a switched-off
// client are refused on the very next request, since every request reads the
// key and its account (auth/principal.ts).
import { ApiClient, ApiClientCreate, ApiClientPatch, ApiKey, ApiKeyMinted } from "@waste/contracts/api-clients"
import { Page, PageRequest } from "@waste/contracts/pagination"
import type { Tx } from "@waste/db/client"
import { newId } from "@waste/db/ids"
import { apiKey, projectAccess, role, roleGrant, userAccount } from "@waste/db/schema/access"
import { stampsOf } from "@waste/db/shapes/times"
import { machineGrants } from "@waste/domain/access/api-clients"
import type { ModuleKey } from "@waste/domain/access/modules"
import { and, eq, sql } from "drizzle-orm"

import { grantsOfRows } from "../access-shape"
import { mintApiKey } from "../auth/api-key"
import type { Principal } from "../auth/principal"
import { inProjects, requireProject } from "../auth/projects"
import { allows } from "../auth/require"
import type { RouteDeps } from "../deps"
import { describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem, invalidRequest, problem } from "../problem"
import { scoped } from "../scoped"
import { widerThanYours } from "./users"

const MODULE: ModuleKey = "configure.access"

/** Where an API Client's account says it is one: a reserved address no mailbox answers, unique as the column wants. */
export const apiClientAddress = (id: string): string => `api-client-${id}@api-clients.invalid`

/** What minting a key for a switched-off client is told. */
export const DEACTIVATED_GETS_NO_KEY = "A deactivated API client is given no new key: reactivate it first"

const clientColumns = {
  id: userAccount.id,
  createdAt: userAccount.createdAt,
  updatedAt: userAccount.updatedAt,
  name: userAccount.fullName,
  roleId: userAccount.roleId,
  projectId: projectAccess.projectId,
  deactivatedAt: userAccount.deactivatedAt,
}

type ClientRow = { id: string; createdAt: Date; updatedAt: Date; name: string; roleId: string; projectId: string; deactivatedAt: Date | null }

/** The account and its one Project Access row, the project it works in. */
const clientRead = (tx: Tx) =>
  tx
    .select(clientColumns)
    .from(userAccount)
    .innerJoin(projectAccess, and(eq(projectAccess.companyId, userAccount.companyId), eq(projectAccess.userAccountId, userAccount.id)))

/** The API Clients of the projects the caller works in. */
const clients = scoped(userAccount, {
  noun: "API client",
  reach: (principal: Principal) => and(eq(userAccount.kind, "api-client"), inProjects(projectAccess.projectId, principal)),
  read: clientRead,
})

const keyColumns = {
  id: apiKey.id,
  createdAt: apiKey.createdAt,
  updatedAt: apiKey.updatedAt,
  apiClientId: apiKey.userAccountId,
  hint: apiKey.hint,
  revokedAt: apiKey.revokedAt,
}

type KeyRow = { id: string; createdAt: Date; updatedAt: Date; apiClientId: string; hint: string; revokedAt: Date | null }

/** A key and its client's project, through the client's one Project Access row. */
const keyRead = (tx: Tx) =>
  tx
    .select(keyColumns)
    .from(apiKey)
    .innerJoin(projectAccess, and(eq(projectAccess.companyId, apiKey.companyId), eq(projectAccess.userAccountId, apiKey.userAccountId)))

/** The keys of the API Clients the caller reaches. */
const keys = scoped(apiKey, {
  noun: "API key",
  reach: (principal: Principal) => inProjects(projectAccess.projectId, principal),
  read: keyRead,
})

const clientOf = (row: ClientRow): ApiClient => ({
  id: row.id,
  ...stampsOf(row),
  name: row.name,
  roleId: row.roleId,
  projectId: row.projectId,
  status: row.deactivatedAt === null ? "active" : "deactivated",
  deactivatedAt: row.deactivatedAt === null ? null : row.deactivatedAt.toISOString(),
})

const keyOf = (row: KeyRow): ApiKey => ({
  id: row.id,
  ...stampsOf(row),
  apiClientId: row.apiClientId,
  hint: row.hint,
  status: row.revokedAt === null ? "active" : "revoked",
  revokedAt: row.revokedAt === null ? null : row.revokedAt.toISOString(),
})

/**
 * The role a client is given: this company's (400 at `roleId` otherwise),
 * allowing — less what no machine holds — nothing the caller's own role does
 * not, so no one makes a principal above themselves.
 */
async function requireClientRole(tx: Tx, principal: Principal, roleId: string): Promise<void> {
  const { companyId } = principal
  const [given] = await tx
    .select({ id: role.id, name: role.name })
    .from(role)
    .where(and(eq(role.companyId, companyId), eq(role.id, roleId)))
    .limit(1)
  if (given === undefined) throw invalidRequest("body", [{ path: "roleId", message: `No role ${roleId} in this company` }])
  const grants = machineGrants(
    grantsOfRows(
      await tx
        .select({ moduleKey: roleGrant.moduleKey, action: roleGrant.action })
        .from(roleGrant)
        .where(and(eq(roleGrant.companyId, companyId), eq(roleGrant.roleId, given.id))),
    ),
  )
  for (const grant of grants) {
    const beyond = grant.actions.find((action) => !allows(principal.grants, grant.moduleKey, action))
    if (beyond !== undefined) throw invalidRequest("body", [{ path: "roleId", message: widerThanYours(given.name, beyond, grant.moduleKey) }])
  }
}

/** The client's account switched off or on again, under its lock; unchanged where it already stands so. */
async function switchClient(tx: Tx, principal: Principal, id: string, off: boolean): Promise<ApiClient> {
  const current = await clients.locked(tx, principal, id)
  if ((current.deactivatedAt !== null) === off) return clientOf(current)
  await tx
    .update(userAccount)
    .set({ deactivatedAt: off ? sql`now()` : null })
    .where(and(eq(userAccount.companyId, principal.companyId), eq(userAccount.id, id)))
  return clientOf(await clients.get(tx, principal, id))
}

const NOT_FOUND_CLIENT = "No API client with that id in the projects this account works in."
const NOT_FOUND_KEY = "No API key with that id among the API clients of the projects this account works in."

export function apiClientRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/api-clients",
      {
        operationId: "listApiClients",
        summary: "The company's API clients",
        description:
          "One page of the API clients of the projects the caller works in, oldest first: each machine principal's name, role, project and status. A client signs in with an API key, never a login, and is never listed under `/users`.",
        module: MODULE,
        action: "view",
        query: PageRequest,
        responses: { 200: describeJson("One page of API clients.", Page(ApiClient)) },
      },
      async (c) => {
        const page = await clients.list(c.get("tx"), c.get("principal"), pageAt(c.req.valid("query")))
        return c.json(mapPage(page, clientOf))
      },
    )
    .post(
      "/api-clients",
      {
        operationId: "createApiClient",
        summary: "Make an API client",
        description:
          "Makes a machine principal in one project the caller works in, holding one role of this company: on every request it holds the role's grants as they stand then, less the modules that administer accounts (`configure.access` and a provider's own team), which no API client ever holds. The role, so reduced, allows nothing the caller's own role does not. The client starts with no key: mint one with `POST /api-clients/{id}/api-keys`. Its writes are kept in the audit log under its name. The server mints the id.",
        module: MODULE,
        action: "create",
        body: ApiClientCreate,
        invalid: ["the body is missing a field, names a project the caller does not work in or a role that is not this company's, or a role that allows more than the caller's own"],
        responses: { 201: describeCreated("The API client as it was written.", ApiClient) },
      },
      async (c) => {
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const { companyId } = principal
        requireProject(principal, body.projectId)
        await requireClientRole(tx, principal, body.roleId)
        const id = newId()
        await tx.insert(userAccount).values({ id, companyId, kind: "api-client", authUserId: null, email: apiClientAddress(id), fullName: body.name, roleId: body.roleId, allProjects: false })
        await tx.insert(projectAccess).values({ id: newId(), companyId, userAccountId: id, projectId: body.projectId })
        const answer = clientOf(await clients.get(tx, principal, id))
        return c.json(answer, 201, { location: `/api-clients/${id}` })
      },
    )
    .get(
      "/api-clients/:id",
      {
        operationId: "getApiClient",
        summary: "One API client",
        description: "One API client of a project the caller works in.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: { 200: describeJson("The API client.", ApiClient), 404: describeProblem(NOT_FOUND_CLIENT) },
      },
      async (c) => c.json(clientOf(await clients.get(c.get("tx"), c.get("principal"), c.req.valid("param").id))),
    )
    .patch(
      "/api-clients/:id",
      {
        operationId: "patchApiClient",
        summary: "Change an API client",
        description:
          "Changes the client's name or its role; at least one must be given. A new role, less the modules no API client holds, allows nothing the caller's own role does not. The project is the client's for life. Its keys stand, and hold the new role from the next request.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: ApiClientPatch,
        invalid: ["the patch is empty, names a field the caller does not own, or names a role that is not this company's or allows more than the caller's own"],
        responses: { 200: describeJson("The API client as it now stands.", ApiClient), 404: describeProblem(NOT_FOUND_CLIENT) },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        await clients.locked(tx, principal, id)
        if (patch.roleId !== undefined) await requireClientRole(tx, principal, patch.roleId)
        await tx
          .update(userAccount)
          .set({ ...(patch.name === undefined ? {} : { fullName: patch.name }), ...(patch.roleId === undefined ? {} : { roleId: patch.roleId }) })
          .where(and(eq(userAccount.companyId, principal.companyId), eq(userAccount.id, id)))
        return c.json(clientOf(await clients.get(tx, principal, id)))
      },
    )
    .post(
      "/api-clients/:id/deactivate",
      {
        operationId: "deactivateApiClient",
        summary: "Switch an API client off",
        description: "Sets `deactivatedAt`: every key the client holds is refused from the next request on, and stays its own, so reactivating the client accepts them again. A client already switched off answers 200 unchanged.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: { 200: describeJson("The API client, switched off.", ApiClient), 404: describeProblem(NOT_FOUND_CLIENT) },
      },
      async (c) => c.json(await switchClient(c.get("tx"), c.get("principal"), c.req.valid("param").id, true)),
    )
    .post(
      "/api-clients/:id/reactivate",
      {
        operationId: "reactivateApiClient",
        summary: "Switch an API client on again",
        description: "Clears `deactivatedAt`: its keys that were never revoked are accepted again. A client already active answers 200 unchanged.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: { 200: describeJson("The API client, active again.", ApiClient), 404: describeProblem(NOT_FOUND_CLIENT) },
      },
      async (c) => c.json(await switchClient(c.get("tx"), c.get("principal"), c.req.valid("param").id, false)),
    )
    .get(
      "/api-clients/:id/api-keys",
      {
        operationId: "listApiKeys",
        summary: "An API client's keys",
        description: "One page of the client's keys, oldest first, revoked ones included: each with its hint, the last four characters of the key, and never the key itself.",
        module: MODULE,
        action: "view",
        params: IdParam,
        query: PageRequest,
        responses: { 200: describeJson("One page of the client's keys.", Page(ApiKey)), 404: describeProblem(NOT_FOUND_CLIENT) },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        await clients.get(tx, principal, id)
        const page = await keys.list(tx, principal, pageAt(c.req.valid("query")), eq(apiKey.userAccountId, id))
        return c.json(mapPage(page, keyOf))
      },
    )
    .post(
      "/api-clients/:id/api-keys",
      {
        operationId: "mintApiKey",
        summary: "Mint an API key",
        description:
          "Mints a key for the client and answers it whole, once: send it as `Authorization: Bearer <key>`. The API keeps only its SHA-256 and its last four characters, so a key lost is revoked and another minted. The answer is never cached (`Cache-Control: no-store`). A client may hold several keys at once, which is how a key is rotated: mint the next, move the integration to it, revoke the last. A deactivated client is given none (409).",
        module: MODULE,
        action: "create",
        params: IdParam,
        responses: {
          201: describeCreated("The key's row, and the whole key, which no later answer carries.", ApiKeyMinted),
          404: describeProblem(NOT_FOUND_CLIENT),
          409: describeProblem("The client is deactivated."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const { companyId } = principal
        const client = await clients.locked(tx, principal, id)
        if (client.deactivatedAt !== null) throw problem(409, { detail: DEACTIVATED_GETS_NO_KEY })
        const keyId = newId()
        const minted = mintApiKey(companyId, keyId)
        await tx.insert(apiKey).values({ id: keyId, companyId, userAccountId: id, secretSha256: minted.secretSha256, hint: minted.hint })
        const answer: ApiKeyMinted = { apiKey: keyOf(await keys.get(tx, principal, keyId)), key: minted.token }
        return c.json(answer, 201, { location: `/api-keys/${keyId}`, "cache-control": "no-store" })
      },
    )
    .get(
      "/api-keys/:id",
      {
        operationId: "getApiKey",
        summary: "One API key",
        description: "One key of an API client of a project the caller works in: its hint and its status, never the key.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: { 200: describeJson("The key.", ApiKey), 404: describeProblem(NOT_FOUND_KEY) },
      },
      async (c) => c.json(keyOf(await keys.get(c.get("tx"), c.get("principal"), c.req.valid("param").id))),
    )
    .post(
      "/api-keys/:id/revoke",
      {
        operationId: "revokeApiKey",
        summary: "Revoke an API key",
        description: "Revokes the key for good: it is refused from the next request on, and nothing brings it back. A key already revoked answers 200 unchanged.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: { 200: describeJson("The key, revoked.", ApiKey), 404: describeProblem(NOT_FOUND_KEY) },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await keys.locked(tx, principal, id)
        if (current.revokedAt === null) {
          await tx
            .update(apiKey)
            .set({ revokedAt: sql`now()` })
            .where(and(eq(apiKey.companyId, principal.companyId), eq(apiKey.id, id)))
        }
        return c.json(keyOf(await keys.get(tx, principal, id)))
      },
    )
}
