// The access half of Organisation & Access (Issue #70): who may sign in to a
// company and what they may do there. Supabase Auth is the identity provider
// and knows nothing of companies; these tables do. A grant is present or
// absent, never effective-dated (ADR-0005): revocation is immediate because
// every request looks its grants up (ADR-0001).
//
// `user_account` (the wire object is `User`; `user` is reserved in SQL). Its
// status is derived, never stored: `invited` while `auth_user_id` is null,
// `deactivated` while `deactivated_at` is set, else `active`. `auth_user_id` is
// a soft reference to `auth.users`, not a foreign key: the access token hook
// (migration 0002, replaced whole in 0005) binds it on first sign-in, our own
// commands deactivate and reactivate, and the auth user's lifecycle stays
// Supabase's; a foreign key would couple `wms` to a schema another service
// migrates and make every API test seed `auth.users` as the owner. `unique
// (auth_user_id)` is one company per login for now, the one line to relax when
// a person has accounts in more than one; until then, an address two companies
// have invited is bound to neither (#76, the hook of 0005). The e-mail is
// stored lowercase (the hook binds by `lower(claims.email)`), is unique within
// the company, and carries a plain index of its own for that lookup, which
// crosses companies and so cannot use the tenant-led unique (#75). At most one
// account per company is the primary administrator: a partial unique index
// over `company_id where primary_administrator`. An account belongs to a Service
// Provider or to none; `unique (company_id, id, service_provider_id)` is what
// a Service Provider Access points at, so a grant can only name the provider
// the account belongs to.
//
// `role`: the eleven seeded roles carry a stable `key`
// (`company-administrator`, ..., `integration-writer`, spelled in
// @waste/domain/access/system-roles from slice 2) and `system = true`; a custom
// role has neither. `role_grant` is one `(module_key, action)` a role allows;
// `module_key` is a `workspace.module` key of the vocabulary and `action` one
// of view, edit, create, delete, both text checked at the API boundary by the
// contracts, so adding a module is a code change and not a migration.
//
// An account is a person's or an API Client's (`kind`, M8 of #293, ADR-0012):
// a machine principal no Login is ever bound to, which presents an `api_key`
// instead. `user_account_api_client_shape` holds an API Client to what the
// hook and the request path rely on: no Login bound, no Service Provider, not
// every project and not the primary administrator, so it reaches exactly its
// Project Access row and cannot be the tenant's last way in. The access token
// hook (migration 0123) binds a Login to a person's account alone.
//
// `api_key` is an API Client's credential. The secret is never stored: the
// row keeps its SHA-256 and its last four characters, the hint the office
// tells two keys apart by. A key is revoked for good (`revoked_at`), never
// deleted, so its row says when it stopped. Its account's key carries the
// kind (`api_key_account_kind`, fixed at `api-client`), so a key can name only
// an API Client's account, and an account with keys cannot change its kind.
// The hash is no history: the audit trigger leaves it out of the log.
//
// `project_access` is which projects a user works in (or `all_projects` on the
// account); `service_provider_access` is a provider user's grant for their
// provider. What that unlocks (the Service Areas assigned to the provider) is
// resolved when Finance & Contracting lands.
//
// `platform_operator` (ADR-0015) marks the User Accounts that run the platform
// itself: they see every Company and add one. The owner alone writes it
// (`grant-operator`); the API's role reads it and may write nothing in it, so
// no route, and no Company Administrator, can make an operator.
import { API_KEY_HINT_CHARS } from "@waste/domain/access/api-clients"
import { USER_ACCOUNT_KINDS } from "@waste/domain/access/vocabulary"
import { sql } from "drizzle-orm"
import { boolean, check, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { lowercase, oneOf } from "./checks"
import { id, tenant, timestamps } from "./columns"
import { company, project, serviceProvider } from "./organisation"
import { policies } from "./policies"
import { companyReference, indexOn, tenantIndex, tenantKey, tenantReference, tenantUnique, uniqueOn } from "./references"
import { wms } from "./wms"

export const role = wms.table(
  "role",
  {
    ...id,
    ...tenant,
    ...timestamps,
    /** The stable key of a seeded role; null for a custom one. */
    key: text(),
    name: text().notNull(),
    /** The label of what the role reaches: Company, Assigned projects, Own service provider, ... */
    scope: text().notNull(),
    description: text().notNull(),
    system: boolean().notNull(),
  },
  (t) => [companyReference(t, company), tenantUnique(t, t.key), tenantUnique(t, t.name), tenantKey(t)],
)

export const rolePolicies = policies(role, { audited: {}, kept: true })

export const userAccount = wms.table(
  "user_account",
  {
    ...id,
    ...tenant,
    ...timestamps,
    /** `auth.users.id`, once the hook has bound the account; null while invited. */
    authUserId: uuid(),
    email: text().notNull(),
    fullName: text().notNull(),
    roleId: uuid().notNull(),
    allProjects: boolean().notNull().default(false),
    serviceProviderId: uuid(),
    primaryAdministrator: boolean().notNull().default(false),
    deactivatedAt: timestamp({ withTimezone: true }),
    /** A person's, or an API Client's: a machine principal no Login is ever bound to. */
    kind: text({ enum: USER_ACCOUNT_KINDS }).notNull().default("person"),
  },
  (t) => [
    tenantReference(t, [t.roleId], role),
    tenantReference(t, [t.serviceProviderId], serviceProvider),
    uniqueOn(t.authUserId),
    tenantUnique(t, t.email),
    tenantKey(t),
    tenantUnique(t, t.id, t.serviceProviderId),
    lowercase(t.email),
    // The hook's first-sign-in lookup, `email = lower(claims.email)` across the
    // whole database, which `unique (company_id, email)` does not lead with (#75).
    indexOn(t.email),
    uniqueIndex(tableObjectName(t.companyId.table, "primary_administrator_idx", "userAccount")).on(t.companyId).where(sql`${t.primaryAdministrator}`),
    tenantIndex(t, t.roleId),
    tenantIndex(t, t.serviceProviderId),
    oneOf(t.kind),
    check(
      tableObjectName(t.id.table, "api_client_shape", "userAccount"),
      sql`${t.kind} = 'person' or (${t.authUserId} is null and ${t.serviceProviderId} is null and not ${t.allProjects} and not ${t.primaryAdministrator})`,
    ),
    // What an API Key points at: an account of this company, of the kind its key says.
    tenantUnique(t, t.id, t.kind),
  ],
)

export const userAccountPolicies = policies(userAccount, { audited: {}, kept: true })

export const roleGrant = wms.table(
  "role_grant",
  {
    ...id,
    ...tenant,
    ...timestamps,
    roleId: uuid().notNull(),
    /** A `workspace.module` key of the vocabulary. */
    moduleKey: text().notNull(),
    /** view, edit, create or delete. */
    action: text().notNull(),
  },
  (t) => [tenantReference(t, [t.roleId], role), tenantUnique(t, t.roleId, t.moduleKey, t.action)],
)

export const roleGrantPolicies = policies(roleGrant, { audited: { parent: roleGrant.roleId }, kept: true })

export const apiKey = wms.table(
  "api_key",
  {
    ...id,
    ...tenant,
    ...timestamps,
    /** The API Client the key is a credential of. */
    userAccountId: uuid().notNull(),
    /** Always `api-client`: half of the key into the account, so a key names an API Client's account alone. */
    accountKind: text({ enum: USER_ACCOUNT_KINDS }).notNull().default("api-client"),
    /** The SHA-256 of the key's secret, lowercase hex; the secret itself is shown once and kept nowhere. */
    secretSha256: text().notNull(),
    /** The secret's last four characters, which tell two keys apart. */
    hint: text().notNull(),
    /** When the key was revoked, for good; null while it is accepted. */
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    tenantReference(t, [t.userAccountId, t.accountKind], userAccount, [userAccount.id, userAccount.kind]),
    check(tableObjectName(t.id.table, "account_kind", "apiKey"), sql`${t.accountKind} = 'api-client'`),
    check(tableObjectName(t.id.table, "secret_sha256_shape", "apiKey"), sql`${t.secretSha256} ~ '^[0-9a-f]{64}$'`),
    check(tableObjectName(t.id.table, "hint_shape", "apiKey"), sql`length(${t.hint}) = ${sql.raw(String(API_KEY_HINT_CHARS))}`),
    // An API Client's keys, listed; the reference leads with the kind as well.
    tenantIndex(t, t.userAccountId),
  ],
)

export const apiKeyPolicies = policies(apiKey, { audited: { parent: apiKey.userAccountId, ignored: [apiKey.secretSha256] }, kept: true })

export const projectAccess = wms.table(
  "project_access",
  {
    ...id,
    ...tenant,
    ...timestamps,
    userAccountId: uuid().notNull(),
    projectId: uuid().notNull(),
  },
  (t) => [
    tenantReference(t, [t.userAccountId], userAccount),
    tenantReference(t, [t.projectId], project),
    tenantUnique(t, t.userAccountId, t.projectId),
    tenantIndex(t, t.projectId),
  ],
)

export const projectAccessPolicies = policies(projectAccess, { audited: { parent: projectAccess.userAccountId }, kept: true })

export const serviceProviderAccess = wms.table(
  "service_provider_access",
  {
    ...id,
    ...tenant,
    ...timestamps,
    userAccountId: uuid().notNull(),
    serviceProviderId: uuid().notNull(),
  },
  (t) => [
    tenantReference(t, [t.userAccountId, t.serviceProviderId], userAccount, [userAccount.id, userAccount.serviceProviderId]),
    tenantUnique(t, t.userAccountId, t.serviceProviderId),
  ],
)

export const serviceProviderAccessPolicies = policies(serviceProviderAccess, { audited: { parent: serviceProviderAccess.userAccountId }, kept: true })

export const platformOperator = wms.table(
  "platform_operator",
  {
    ...id,
    ...tenant,
    ...timestamps,
    userAccountId: uuid().notNull(),
  },
  (t) => [tenantReference(t, [t.userAccountId], userAccount), tenantUnique(t, t.userAccountId)],
)

export const platformOperatorPolicies = policies(platformOperator, { exempt: "the owner alone writes it, outside any request, so there is no Principal to record", kept: true })
