---
status: proposed
date: 2026-12-11
---

# Machine principals and API keys

Until now, every principal was a person: a Login that Supabase Auth issued, bound by the access token hook to one User Account (ADR-0001). Integrator access (M8 of #293, #396) brings callers with no person behind them: a gate system reporting weighings, a contractor's in-cab system reporting execution, a container reader. They need a credential that does not expire every hour and that no one signs in for. It must reach no further than its company, one project and a set of grants. It must be refused from the next request once it is withdrawn, and everything it writes must be attributable. The schema already makes this choice for us in one place: every "who did this" column (`recorded_by`, the audit trail's actor, a ticket's assignee) is a key to `user_account`.

## Decision

**An API Client is a User Account of kind `api-client`.** `user_account.kind` is `person` or `api-client`. A check holds an API Client to no Login, no Service Provider, not every project and not the primary administrator. Its one project is a single Project Access row, fixed for life. Its role is any role of its company, and it holds that role's grants as they stand on each request, less `MACHINE_WITHHELD_MODULES` (`configure.access` and a provider's own team), so no key administers accounts or mints a key. Being an account, it needs no new fence: RLS, `inProjects`, the grant checks, the audit trigger and every actor column hold it exactly as they hold a person. Where "an account" has to mean a person, the code says so: the hook binds Logins only to `kind = 'person'`; `/users` lists persons; and a ticket's assignee, a driver's login and a staff message's recipient must be persons. The trade-off is that `user_account` now holds two kinds of row, and a new place that looks up an account by e-mail or offers a person picker has to ask for the kind.

**A key is `wsk_` followed by three base64url fields: the company (16 bytes), the key's id (16 bytes) and a secret (32 random bytes).** That is 91 characters. It is sent as `Authorization: Bearer`, next to a Login's JWT, and `wsk_` tells the guard which one it has. The key names its company, so the guard opens `withCompany` before it reads anything, and RLS fences the lookup like any other read. A key re-addressed to another company finds no row there. The row (`api_key`) keeps the secret's SHA-256 and its last four characters, never the secret. The whole key is answered once, with `Cache-Control: no-store`. A key is compared in constant time. A key malformed, unknown, revoked, of another company, or of a deactivated client is one 401 `invalid_token` with one sentence. It never gets the account refusal (`NO_ACTIVE_ACCOUNT`), on which the web ends a session.

**SHA-256 without a pepper, not a password hash.** The secret is 256 random bits, so a slow hash adds nothing against guessing, and it would cost every request. A pepper would protect a stolen table only as long as the pepper itself stays secret, and the Pilot has no secret store beyond its environment. That decision is left to the owner, and adding a pepper later means re-minting every key.

**Each request reads the key and its account; no cache.** A revocation (`revoked_at`, for good) or a client switched off is refused on the very next call, as a deactivated person is (ADR-0001). Each key gets an in-memory allowance of `API_KEY_REQUESTS_PER_MINUTE` (default 600), counted after the key is proven, so a stranger cannot spend someone else's allowance. Over the limit, the answer is 429 with Retry-After. The allowance is per process, which is right for the Pilot's single API and too loose for several.

**Who may mint:** whoever holds `configure.access` in the client's project. They may give a role no wider, less what no machine holds, than their own. The API Client's writes appear in the audit trail under its name. Which of its keys made a write is not recorded: rotating keys is something a client does, not something that changes the actor.

## Consequences

- Webhooks out (M8b) and the inbound endpoint (M8c) build on this principal. An inbound report is a command idempotent by the external id it carries, as a driver's command is idempotent by the id its device mints (ADR-0004). #396 cites ADR-0011 for this, but ADR-0011 is about Pilot releases.
- A key has no expiry and no `last_used_at` yet. Both are additive columns.
- A web Settings surface for API Clients is not built. The API is the whole surface for now.
