// Who is asking, and the transaction they ask in. The request path of
// ADR-0001 in one middleware (Issue #70): the bearer token is verified
// (verify.ts), its two claims are read — `sub` is the auth user id, and
// `app_metadata.company_id` is the home company the access token hook put
// there — and then everything else happens inside `withCompany(companyId)`
// on the request pool: the account bound to that login, active, in that
// company; its role and the role's grants, normalised through the one rule in
// @waste/domain/access/grants; the projects it works in (all of the company's
// when `all_projects`, else its Project Access rows); its Service Provider or
// none; the active driver profile bound to it or none (Issue #150: what the
// web lands a driver by). That is the Principal, looked up once per request,
// so a revoked grant or a deactivated account is refused on the very next
// call and nothing is cached anywhere.
//
// The API binds the claim to the tenant itself: every lookup below carries
// `company_id = companyId`, and the company in the Principal is the joined
// row's, not the claim's. The tenant fence is the second stop, not the only
// one (ADR-0001: the API is the authority, RLS the backstop), so a pool that
// ever ran as a role with BYPASSRLS, or a table that lost its fence, would
// still refuse company A's account for a company-B claim. Either way a login
// with an account in another company, an unknown `sub`, a `sub` that is not
// even a UUID, a deactivated account and a company that does not exist are
// all the same "no active account here", a 403 with the problem body (a 401
// would say "get a better token", and no token would help). A token with no
// company claim is the hook's "no account at all", also 403. Both carry the
// one problem kind beyond `about:blank`, `NO_ACTIVE_ACCOUNT`
// (@waste/contracts/problem), because it is the account that is refused and
// not the request: a client ends its session on that kind, and on nothing a
// grant refused (require.ts stays `about:blank`).
//
// The handler runs inside that same transaction and receives it as `tx`:
// no handler opens a transaction of its own, so a request's reads and writes
// are one atomic, fenced unit. A route that calls another service is the
// exception, declared `transaction: false` (operation.ts): no transaction may
// be held across that call (#124 §4), so its guard, `identify`, makes the
// same checks through the same function and ends the transaction before the
// handler runs, which opens short ones of its own, each fenced: `transact`
// for rows the audit keeps, written by the Principal as the request's own
// would be, and `fenced` for the rest. Hono answers a thrown error at the
// handler (its compose catches the throw and calls the app's error handler there), so
// the throw never reaches this middleware; what does is `c.error`, set on the
// context when that happened. The transaction is therefore rolled back when
// the context carries an error or the response is an error status, and
// committed otherwise: a request that failed leaves nothing behind, whether
// the handler threw a problem or returned one.
//
// An API Client (M8 of #293, ADR-0012) comes the same way with another
// credential: a bearer token that begins `wsk_` is an API Key, never a JWT
// (api-key.ts). The key names its company, and inside `withCompany` for it
// the key's row is read by its id, its secret's hash compared, and the
// account it belongs to resolved by the same function a Login's is, with two
// differences: the account must be an API Client's, and the modules that
// administer accounts are withheld from its grants (`machineGrants`). A key
// malformed, unknown, revoked, of another company, or of a deactivated
// client is one 401 with one sentence, `invalid_token`: a machine is never
// told which, and never gets the account refusal a person's session ends on.
// Each key's requests are counted against its own allowance a minute, a 429
// with Retry-After beyond it, after the key is proven, so a key nobody holds
// cannot spend another's allowance.
import type { Database, Tx } from "@waste/db/client"
import type { Actor } from "@waste/db/commands/shared"
import { apiKey, platformOperator, projectAccess, role, roleGrant, userAccount } from "@waste/db/schema/access"
import { driver } from "@waste/db/schema/fleet"
import { company, project, serviceProvider } from "@waste/db/schema/organisation"
import { actorSettings, withCompany } from "@waste/db/tenant"
import { NO_ACTIVE_ACCOUNT } from "@waste/domain/access/accounts"
import { API_KEY_REFUSED, machineGrants } from "@waste/domain/access/api-clients"
import { PORTAL_CUSTOMER_CLAIM, PORTAL_LOGIN_ON_OFFICE_ROUTE } from "@waste/domain/access/portal"
import type { Grant } from "@waste/domain/access/grants"
import { CHANGE_REASON_HEADER } from "@waste/domain/audit/vocabulary"
import type { DriverStatus } from "@waste/domain/resources/vocabulary"
import { and, eq, isNull, sql, type SQL } from "drizzle-orm"
import type { MiddlewareHandler } from "hono"

import { grantsOfRows } from "../access-shape"
import { problem } from "../problem"
import { isApiKey, presentedKey, secretMatches, type PresentedKey } from "./api-key"
import { changeReasonOf, writtenBy } from "./audit"
import { bearerToken, type VerifiedClaims, type Verifier } from "./verify"

export type Principal = {
  /** The auth user id: the token's `sub`, what `user_account.auth_user_id` is bound to; null for an API Client, which no Login is bound to. */
  userId: string | null
  /** The home company from the token, and the company the request's transaction is set to. */
  companyId: string
  user: { id: string; email: string; fullName: string; allProjects: boolean; primaryAdministrator: boolean }
  company: { id: string; name: string }
  role: { id: string; key: string | null; name: string; scope: string; system: boolean }
  /** Normalised (`view` wherever anything else is granted, one entry per module, sorted): what requireGrant reads. */
  grants: Grant[]
  /** Sorted by name; every project of the company when `user.allProjects`. */
  projects: { id: string; name: string; timezone: string; currency: string }[]
  serviceProvider: { id: string; legalName: string } | null
  /** The driver profile bound to the account (`driver.user_account_id`) while it is `active`; null otherwise. The driver door resolves the whole profile itself (driver.ts). */
  driver: { id: string } | null
  /** Whether the account runs the platform itself (ADR-0015), marked by the owner alone; never an API Client. What the operator's door (operator.ts) asks. */
  platformOperator: boolean
  /** The API Key the request presented (M8 of #293); null for a Login's token. The account is the API Client's, in `user`. */
  apiKey: { id: string } | null
}

/** The context variables an authenticated route reads: `c.get("principal")` and `c.get("tx")`, on a `Hono<AuthEnv>`. */
export type AuthEnv = { Variables: { principal: Principal; tx: Tx } }

/** Opens one short transaction under the Principal's company fence. */
export type Transact = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>

/**
 * What a route behind `identify` reads: the principal, and its short
 * transactions, since the guard's ended before the handler (#173) — `transact`
 * for rows the audit keeps, written by the Principal with the request's reason
 * (read as each opens, so a reason that will not do is refused there), and
 * `fenced` for the rest, the reads and the routing quota, which names no
 * writer and reads no reason.
 */
export type IdentifiedEnv = { Variables: { principal: Principal; transact: Transact; fenced: Transact } }

/** Who a shared statement of `@waste/db/commands` acts for when the principal asks: its company, and its account recording the rows. */
export const actorOf = (principal: Principal): Actor => ({ companyId: principal.companyId, userAccountId: principal.user.id })

/** The name of the security scheme in the OpenAPI document, and the requirement every authenticated route declares. */
export const BEARER_AUTH = "bearerAuth"
export const BEARER_SECURITY_SCHEME = {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT or API key",
  description:
    "A signed-in user's Supabase access token (a JWT), or an API client's key (`wsk_…`, M8 of #293), which holds its role's grants in its one project, less `configure.access`. A key malformed, unknown, revoked or of a deactivated client is a 401 `invalid_token`; past its requests a minute, a 429 with Retry-After.",
} as const
export const BEARER_SECURITY = [{ [BEARER_AUTH]: [] }]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The one driver status a profile drives under; `inactive` and `suspended` land the account as anyone else. */
const ACTIVE_DRIVER: DriverStatus = "active"

/** The hook's claim, `app_metadata.company_id`, when it is there and a UUID; undefined otherwise. */
export function companyIdOf(claims: VerifiedClaims): string | undefined {
  const metadata = claims.app_metadata
  if (typeof metadata !== "object" || metadata === null) return undefined
  const value = (metadata as Record<string, unknown>).company_id
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : undefined
}

/**
 * The portal's claim, `app_metadata.customer_id`, when it is there and a
 * UUID; undefined otherwise. Only the hook writes it, and only into a token
 * of a Login bound to a Portal Account (#382): a token that carries it is a
 * portal token, whichever door it knocks on.
 */
export function customerIdOf(claims: VerifiedClaims): string | undefined {
  const metadata = claims.app_metadata
  if (typeof metadata !== "object" || metadata === null) return undefined
  const value = (metadata as Record<string, unknown>)[PORTAL_CUSTOMER_CLAIM]
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : undefined
}

/** Whether the token carries the portal's claim at all, well-formed or not: an office door refuses either. */
const claimsACustomer = (claims: VerifiedClaims): boolean => {
  const metadata = claims.app_metadata
  return typeof metadata === "object" && metadata !== null && PORTAL_CUSTOMER_CLAIM in metadata
}

export type Login = {
  /** The token's `sub`. */
  userId: string
  companyId: string
}

/**
 * Who a request's transaction is written by, for the audit trail (#291): the
 * resolved account, with the request's reason. Handed to the principal's
 * lookup, the statement that finds the account names it (#707).
 */
export type Writer = { reason: string | null }

/**
 * The Principal for a login, inside a transaction `withCompany` opened for
 * the claim's company; null when that company holds no active account bound
 * to the login. Given a `writer`, the account found is named the
 * transaction's writer by the same statement (`resolveAccount`).
 */
export async function resolvePrincipal(tx: Tx, { userId, companyId }: Login, writer?: Writer): Promise<Principal | null> {
  // `user_account.auth_user_id` is a uuid column. A validly signed token whose
  // `sub` is not a UUID is bound to no account here, and it is answered as
  // such: handing it to Postgres would be a 22P02 and a logged 500 for a
  // request that was only ever going to be refused.
  if (!UUID.test(userId)) return null
  // A Login signs in as a person's account alone: the hook binds none to an API Client, and the shape check holds its `auth_user_id` null besides.
  const resolved = await resolveAccount(tx, companyId, and(eq(userAccount.authUserId, userId), eq(userAccount.kind, "person")), writer)
  return resolved === null ? null : { ...resolved, userId, apiKey: null }
}

/**
 * The Principal for an API Key as presented (M8 of #293), inside a
 * transaction `withCompany` opened for the company the key names; null when
 * that company holds no such key, the key is revoked, its secret is not the
 * one whose hash the row keeps, or its API Client is deactivated. Its grants
 * are its role's less the modules that administer accounts.
 */
export async function resolveApiClient(tx: Tx, { companyId, keyId, secret }: PresentedKey, writer?: Writer): Promise<Principal | null> {
  const [key] = await tx
    .select({ userAccountId: apiKey.userAccountId, secretSha256: apiKey.secretSha256 })
    .from(apiKey)
    .where(and(eq(apiKey.companyId, companyId), eq(apiKey.id, keyId), isNull(apiKey.revokedAt)))
    .limit(1)
  if (key === undefined || !secretMatches(secret, key.secretSha256)) return null
  const resolved = await resolveAccount(tx, companyId, and(eq(userAccount.id, key.userAccountId), eq(userAccount.kind, "api-client")), writer)
  return resolved === null ? null : { ...resolved, grants: machineGrants(resolved.grants), platformOperator: false, userId: null, apiKey: { id: keyId } }
}

/** A project as `/me` names it, as the account's one statement aggregates it (in the column's own order by name). */
const projectSummaries = (where: SQL) =>
  sql`(select json_agg(json_build_object('id', ${project.id}, 'name', ${project.name}, 'timezone', ${project.timezone}, 'currency', ${project.currency}) order by ${project.name}) ${where})`

/** A json column the raw face hands over as text (client.ts), read back. */
const parsedJson = <T>(value: unknown): T => (typeof value === "string" ? JSON.parse(value) : value) as T

/**
 * The account `which` names in the company, active, as a Principal but for
 * its credential. One statement, so one round trip (#707): the account, its
 * role, its company and its active driver profile joined, its grants, its
 * projects and its Service Provider beside them as subqueries, each carrying
 * the company as the separate reads did. Given a `writer`, the same statement
 * names the account as the transaction's writer for the audit trail
 * (`actorSettings`, @waste/db/tenant), as `actAs` would once the account was
 * known: a statement that finds no account sets nothing.
 */
async function resolveAccount(tx: Tx, companyId: string, which: SQL | undefined, writer?: Writer): Promise<Omit<Principal, "userId" | "apiKey"> | null> {
  const [found] = await tx
    .select({
      id: userAccount.id,
      email: userAccount.email,
      fullName: userAccount.fullName,
      allProjects: userAccount.allProjects,
      primaryAdministrator: userAccount.primaryAdministrator,
      roleId: role.id,
      roleKey: role.key,
      roleName: role.name,
      roleScope: role.scope,
      roleSystem: role.system,
      companyId: company.id,
      companyName: company.name,
      driverId: driver.id,
      grants: sql<string>`coalesce((select json_agg(json_build_object('moduleKey', ${roleGrant.moduleKey}, 'action', ${roleGrant.action})) from ${roleGrant} where ${roleGrant.companyId} = ${companyId} and ${roleGrant.roleId} = ${role.id}), '[]'::json)`,
      // Every project of the company when `all_projects`, else its Project Access rows.
      projects: sql<string>`coalesce(case when ${userAccount.allProjects} then ${projectSummaries(sql`from ${project} where ${project.companyId} = ${companyId}`)} else ${projectSummaries(
        sql`from ${projectAccess} inner join ${project} on ${project.companyId} = ${projectAccess.companyId} and ${project.id} = ${projectAccess.projectId} where ${projectAccess.companyId} = ${companyId} and ${projectAccess.userAccountId} = ${userAccount.id}`,
      )} end, '[]'::json)`,
      serviceProvider: sql<string | null>`(select json_build_object('id', ${serviceProvider.id}, 'legalName', ${serviceProvider.legalName}) from ${serviceProvider} where ${serviceProvider.companyId} = ${companyId} and ${serviceProvider.id} = ${userAccount.serviceProviderId} limit 1)`,
      platformOperator: sql<boolean>`exists (select 1 from ${platformOperator} where ${platformOperator.companyId} = ${companyId} and ${platformOperator.userAccountId} = ${userAccount.id})`,
      ...(writer === undefined ? {} : { writer: actorSettings(userAccount.id, writer.reason) }),
    })
    .from(userAccount)
    // The joins spell the composite keys, as the fence already implies them;
    // the where binds the account to the claim's company, which the fence
    // alone would leave to itself. The driver profile rides on the same
    // statement, the claim's company on its join too: at most one profile
    // names an account (the partial unique index on its login), and one that
    // is not active is no driver, so it joins nothing.
    .innerJoin(role, and(eq(role.companyId, userAccount.companyId), eq(role.id, userAccount.roleId)))
    .innerJoin(company, eq(company.id, userAccount.companyId))
    .leftJoin(driver, and(eq(driver.companyId, companyId), eq(driver.userAccountId, userAccount.id), eq(driver.status, ACTIVE_DRIVER)))
    .where(and(eq(userAccount.companyId, companyId), which, isNull(userAccount.deactivatedAt)))
    .limit(1)
  if (found === undefined) return null

  return {
    companyId: found.companyId,
    user: {
      id: found.id,
      email: found.email,
      fullName: found.fullName,
      allProjects: found.allProjects,
      primaryAdministrator: found.primaryAdministrator,
    },
    company: { id: found.companyId, name: found.companyName },
    role: { id: found.roleId, key: found.roleKey, name: found.roleName, scope: found.roleScope, system: found.roleSystem },
    // One spelling of "these rows, as the set they grant", shared with the
    // role routes: a row outside the vocabulary grants nothing (access-shape.ts).
    grants: grantsOfRows(parsedJson<{ moduleKey: string; action: string }[]>(found.grants)),
    projects: parsedJson<Principal["projects"]>(found.projects),
    serviceProvider: parsedJson<Principal["serviceProvider"]>(found.serviceProvider),
    driver: found.driverId === null ? null : { id: found.driverId },
    platformOperator: found.platformOperator,
  }
}

/** What counts an API Key's requests a minute (the public door's `Allowance`, by the key's id). */
export type KeyAllowance = { take(key: string): { allowed: true } | { allowed: false; retryAfterSeconds: number } }

export type AuthenticateOptions = {
  /** The request pool, as the API role; every authenticated request is one of its transactions. */
  pool: Database
  verifier: Verifier
  /** Each API Key's requests a minute (M8 of #293); unbounded where none is given, as in a test that does not count. */
  apiKeyAllowance?: KeyAllowance
}

/** Thrown out of the transaction to roll it back when the response is already decided; never an Error, so nothing logs it. */
class Discard {}

const CHALLENGE = "Bearer"
const CHALLENGE_INVALID_REQUEST = 'Bearer error="invalid_request"'
const CHALLENGE_INVALID_TOKEN = 'Bearer error="invalid_token"'

/**
 * The Bearer credential a request presents, or the 401 every door answers
 * without one: none sent, or not one Bearer credential.
 */
function presentedBearer(authorization: string | undefined): string {
  const header = bearerToken(authorization)
  if (header.kind === "absent") {
    throw problem(401, {
      detail: "This route needs a signed-in user: send `Authorization: Bearer <access token>`",
      headers: { "www-authenticate": CHALLENGE },
    })
  }
  if (header.kind === "malformed") {
    throw problem(401, { detail: header.detail, headers: { "www-authenticate": CHALLENGE_INVALID_REQUEST } })
  }
  return header.token
}

/** An access token's verified claims, or the 401 for one this project did not sign. */
async function claimsOfToken(token: string, verifier: Verifier): Promise<VerifiedClaims> {
  const verified = await verifier(token)
  if (!verified.ok) {
    throw problem(401, { detail: verified.refusal.detail, headers: { "www-authenticate": CHALLENGE_INVALID_TOKEN } })
  }
  return verified.claims
}

/**
 * The token's verified claims, or the 401 every door answers without one:
 * none sent, not one Bearer token, or one this project did not sign. The
 * office's guards and the portal's door (portal.ts) read a token through
 * these same two steps, so they cannot disagree on what a usable token is.
 * An API Key (#396) is no access token, so the portal's door refuses one as
 * a token this project did not sign.
 */
export async function verifiedClaims(authorization: string | undefined, verifier: Verifier): Promise<VerifiedClaims> {
  return claimsOfToken(presentedBearer(authorization), verifier)
}

/**
 * The checks both guards make, spelled once so the two cannot drift: 401
 * without a usable credential; an API Key's checks (`guardKey`); for an
 * access token, 403 for a portal token, 403 without a company claim, and —
 * inside the transaction `withCompany` opens for the claim's company — 403
 * without an active account there; then `within` runs in that transaction
 * with the Principal, and whatever it throws rolls it back.
 *
 * A portal token (#382) is refused before the database is asked, by its
 * claim, and as a plain 403 rather than the account's refusal: the Login is
 * sound and its session stands, it has only knocked on a door that is not
 * its own. The trigger `login_is_one_kind` means no User Account is bound to
 * its Login anyway, so the lookup below would refuse it too; the claim makes
 * that refusal the API's own rule and not an accident of the data.
 */
async function guard(authorization: string | undefined, options: AuthenticateOptions, within: (principal: Principal, tx: Tx) => Promise<void>, writer?: Writer): Promise<void> {
  const { pool, verifier } = options
  const token = presentedBearer(authorization)
  if (isApiKey(token)) return guardKey(token, options, within, writer)
  const claims = await claimsOfToken(token, verifier)
  if (claimsACustomer(claims)) throw problem(403, { detail: PORTAL_LOGIN_ON_OFFICE_ROUTE })
  const companyId = companyIdOf(claims)
  if (companyId === undefined) {
    throw problem(403, { kind: NO_ACTIVE_ACCOUNT, detail: "The token names no company: this login has no account here" })
  }
  await withCompany(pool.db, companyId, async (tx) => {
    const principal = await resolvePrincipal(tx, { userId: claims.sub, companyId }, writer)
    if (principal === null) {
      throw problem(403, { kind: NO_ACTIVE_ACCOUNT, detail: "No active account in this company is bound to this login" })
    }
    await within(principal, tx)
  })
}

/** The API Key's half of the guard: 401 for anything but a live key of an active API Client, 429 past the key's allowance, then `within` in the key's company. */
async function guardKey(token: string, { pool, apiKeyAllowance }: AuthenticateOptions, within: (principal: Principal, tx: Tx) => Promise<void>, writer?: Writer): Promise<void> {
  const refused = () => problem(401, { detail: API_KEY_REFUSED, headers: { "www-authenticate": CHALLENGE_INVALID_TOKEN } })
  const key = presentedKey(token)
  if (key === null) throw refused()
  await withCompany(pool.db, key.companyId, async (tx) => {
    const principal = await resolveApiClient(tx, key, writer)
    if (principal === null) throw refused()
    const taken = apiKeyAllowance?.take(key.keyId) ?? { allowed: true }
    if (!taken.allowed) {
      throw problem(429, {
        detail: `Too many requests with this API key; send again in ${taken.retryAfterSeconds} s`,
        headers: { "Retry-After": String(taken.retryAfterSeconds) },
      })
    }
    await within(principal, tx)
  })
}

/**
 * The guard an authenticated route puts before its handler: the checks
 * above, and then the handler runs inside the request's fenced transaction
 * with `principal` and `tx` set on the context.
 */
export function authenticate(options: AuthenticateOptions): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    // The audit trail's writer (#291): the Principal, never the client's word,
    // and the reason the request gives, named by the principal's own statement
    // (#707). A reason that will not do is still refused only once the account
    // is found, as it always was: a refused account or key hears its refusal first.
    let reason: string | null = null
    let refusedReason: unknown
    try {
      reason = changeReasonOf(c.req.header(CHANGE_REASON_HEADER))
    } catch (error) {
      refusedReason = error
    }
    try {
      await guard(
        c.req.header("authorization"),
        options,
        async (principal, tx) => {
          if (refusedReason !== undefined) throw refusedReason
          c.set("principal", principal)
          c.set("tx", tx)
          await next()
          if (c.error !== undefined || c.res.status >= 400) throw new Discard()
        },
        refusedReason === undefined ? { reason } : undefined,
      )
    } catch (error) {
      if (!(error instanceof Discard)) throw error
    }
  }
}

/**
 * The guard of a route that calls another service (`transaction: false`):
 * the same checks, the Principal resolved in a transaction that ends before
 * the handler runs, so no transaction is held open across the call (#124 §4)
 * and no pooled connection sits idle through it. The handler reads
 * `principal` and no `tx`, and opens the short transactions it needs through
 * `transact` or `fenced`, none of them across the call.
 */
export function identify(options: AuthenticateOptions): MiddlewareHandler<IdentifiedEnv> {
  return async (c, next) => {
    let resolved: Principal | undefined
    await guard(c.req.header("authorization"), options, async (principal) => {
      resolved = principal
    })
    if (resolved === undefined) throw new Error("identify: the guard answered without a principal")
    const principal = resolved
    c.set("principal", principal)
    c.set("transact", (work) =>
      withCompany(options.pool.db, principal.companyId, async (tx) => {
        await writtenBy(tx, principal, c.req.header(CHANGE_REASON_HEADER))
        return await work(tx)
      }),
    )
    c.set("fenced", (work) => withCompany(options.pool.db, principal.companyId, work))
    await next()
  }
}
