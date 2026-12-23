// API Clients and their API Keys on the wire (M8 of #293, ADR-0012): a
// company's machine principals, each held to one project and to its role's
// grants, and the keys they present as their bearer token.
//
// An API Client is a User Account no Login is ever bound to, but the wire
// never calls it a user: it has a name and no e-mail, and its status is its
// own two (`active`, `deactivated`), since it is never `invited`. Its project
// is fixed when it is made, as a project-scoped record's is: a client for
// another project is another client. Its role may change, and the role's
// grants are read on every request, less the modules that administer
// accounts, which no key ever holds.
//
// A key is shown once: the answer that mints it carries the whole key beside
// the row, and nothing ever answers it again. The row keeps its last four
// characters (`hint`) so the office can tell two keys apart, and it is
// revoked for good, never deleted.
import { API_KEY_HINT_CHARS, API_KEY_PREFIX } from "@waste/domain/access/api-clients"
import { API_CLIENT_STATUSES, API_KEY_STATUSES } from "@waste/domain/access/vocabulary"
import * as z from "zod"

import { IsoDateTime } from "./dates"
import { Id } from "./ids"
import { resourceBodies, stamped } from "./resource"
import { Label } from "./text"

/** `deactivated` while the client is switched off, which refuses every key it holds; else `active`. Derived, never stored. */
export const ApiClientStatus = z.enum(API_CLIENT_STATUSES)
export type ApiClientStatus = z.infer<typeof ApiClientStatus>

export const ApiClient = z.object({
  ...stamped,
  /** What the office calls it: the gate system, the contractor's in-cab system. The audit trail names its writes by it. */
  name: Label,
  /** The role whose grants it holds, less the modules that administer accounts. */
  roleId: Id,
  /** The one project it works in. */
  projectId: Id,
  status: ApiClientStatus,
  deactivatedAt: IsoDateTime.nullable(),
})
export type ApiClient = z.infer<typeof ApiClient>

const apiClientBodies = resourceBodies({ name: Label, roleId: Id, projectId: Id }, { createOnly: { projectId: true } })

/** A new client: its name, its role and its project, which must be a project the caller works in. It starts with no key. */
export const ApiClientCreate = apiClientBodies.create
export type ApiClientCreate = z.infer<typeof ApiClientCreate>

/** Its name or its role; the project is the client's for life. */
export const ApiClientPatch = apiClientBodies.patch
export type ApiClientPatch = z.infer<typeof ApiClientPatch>

/** `revoked` once revoked, for good; else `active`. Derived, never stored. */
export const ApiKeyStatus = z.enum(API_KEY_STATUSES)
export type ApiKeyStatus = z.infer<typeof ApiKeyStatus>

export const ApiKey = z.object({
  ...stamped,
  apiClientId: Id,
  /** The key's last four characters, which tell two keys apart; never enough of it to use. */
  hint: z.string().length(API_KEY_HINT_CHARS),
  status: ApiKeyStatus,
  revokedAt: IsoDateTime.nullable(),
})
export type ApiKey = z.infer<typeof ApiKey>

/** A key as it is minted: the row, and the whole key, which this answer alone ever carries. */
export const ApiKeyMinted = z.object({
  apiKey: ApiKey,
  /** Send it as `Authorization: Bearer <key>`. Shown once: the API keeps only its hash. */
  key: z.string().startsWith(API_KEY_PREFIX),
})
export type ApiKeyMinted = z.infer<typeof ApiKeyMinted>
