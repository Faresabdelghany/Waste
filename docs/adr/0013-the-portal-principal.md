---
status: deprecated
date: 2026-12-11
---

# The portal principal

*Deprecated 2026-12-28: the portal door was removed with the Customers and their Portal Accounts, and nothing takes its place.*

Until now every signed-in caller was a User Account: the office, a Service Provider's account or a driver, each with a role, grants and projects. The citizen portal (#291 C20, #382) is read by a Customer's people, who are not part of a company's staff. They have no role and no projects, and what they may see is set by the Customer they speak for. The portal needs its own kind of signed-in caller, and that caller must never reach an office route.

## Decision

**A Portal Account binds a Login to a Customer, and a Login is one kind or the other.** `wms.portal_account` names the company, the Customer, the address it was invited under and, after the first sign-in, the Login (`auth_user_id`). An address is unique within a company's portal accounts, and a Customer may have several. The trigger `login_is_one_kind`, on both `portal_account` and `user_account`, refuses with 23505 a Login that is already the other kind's. The rule therefore holds whatever any route does. The office invites under `customers.citizen-portal` (`POST /customers/:id/portal-accounts`), and deactivates and reactivates there. An invitation is the row alone: it sends no e-mail and makes no Login.

**The access token hook names the Customer.** On a first sign-in, the hook binds the address only when exactly one open invitation of either kind carries it. It then puts `app_metadata.company_id` into every token, as before, and for a Portal Account also `app_metadata.customer_id`. It drops any `customer_id` already in the metadata, so an office token never carries one, and it refuses a deactivated portal account as it refuses a deactivated user.

**The API has a fourth door, `portalDoor` (`apps/api/src/auth/portal.ts`), and the office's guards refuse its tokens.** A portal route declares `portal: true` and asks no grant. The door verifies the token through the same function as the office's guards. It then resolves the Portal Account by Login, company and Customer together on every request, inside `withCompany`, so a deactivation or a changed binding takes effect on the next call. An office token at the portal, and a token whose claims disagree with the row, are refused with the account's 403 (`NO_ACTIVE_ACCOUNT`). A portal token at any office route is refused with a plain 403 before the database is asked.

**The fence is the Property's parties.** Every portal statement carries the company and `reachesProperty`: a party of the Customer's in force on the project's today. A row outside that is a 404 in the same words whoever's it is. The portal's later reads (#383) and requests (#384) stand behind the same condition.

**RLS stays the tenant fence.** A portal transaction runs as `wms_api` under the company, like the office's. The per-Customer boundary is the API's check, as ADR-0001 has it for projects.

## Considered options

- **A Portal Account as a User Account with a "customer" role.** The office's grants and project fences would then have to exclude it everywhere, and one forgotten route would hand a customer the office's reads. Rejected: the boundary would be every route's code.
- **A database role for the portal, `wms_portal`, with policies by Customer** (the public door's pattern, ADR-0010). The database would then hold the fence. But every portal table would need a policy that joins the parties, and #383's reads span routes, pickups, tickets and invoices. Deferred: it can be added under the same door without changing the wire if the API's fence proves too weak.
- **The Customer resolved from the Login alone, without the claim.** It works, but the office's guards could then tell a portal token apart only by asking the database. The claim lets them refuse it first, and the door still checks it against the row.

## Consequences

- The migration `portal_accounts` adds the table, the trigger, the hook's new body and the portal e-mail index. A Pilot release runs the new hook.
- The web tells a portal session by the claim. It signs in at `/portal/sign-in` by Auth's magic link for an existing Login (`create_user: false`) and keeps the session to `/portal`.
- **Open, for the owner:** where the Pilot's portal Logins come from, and how a portal link is mailed. The built-in mailer reaches only the Team, two messages an hour. Today a Login is made by the Owner, as for the office, and nothing here sends mail. The Pilot's redirect allow-list follows that decision.
- **Open, for #384:** whose name a portal write is audited under. The portal's transaction names no writer yet.
