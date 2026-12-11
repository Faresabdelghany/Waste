// The citizen portal's accounts (#291 C20, #382): a Portal Account binds a
// Login to a Customer, never to a User Account. It is the portal's own
// `user_account`, kept apart from it because what it reaches is different in
// kind: an office account reaches projects through a role and its grants, a
// portal account reaches the properties its Customer is a party to, and
// nothing else, through the API's portal door (apps/api/src/auth/portal.ts).
//
// Its status is derived as a User Account's is: `invited` while `auth_user_id`
// is null, `deactivated` while `deactivated_at` is set, else `active`. The
// access token hook binds `auth_user_id` on first sign-in by the address, as
// it binds an office invitation, and puts the Customer into the token as
// `app_metadata.customer_id` beside the company. `auth_user_id` is a soft
// reference to `auth.users` for the reason `user_account.auth_user_id` is,
// and unique across the database: one Login, one Portal Account.
//
// A Login is one kind or the other, never both: the hook binds an address
// only when exactly one open invitation of either kind carries it, and the
// trigger `login_is_one_kind` (migration portal_accounts) refuses a row of
// either table naming a Login the other already holds, whoever writes it.
//
// The e-mail is stored lowercase and is unique within the company — one
// address is one Customer's way in, so the hook never has to choose between
// two of one company's customers — and carries a plain index of its own for
// the hook's lookup across companies, as `user_account_email_idx` does. A
// Customer may hold several (a household, an organisation's people), each its
// own address. Company-wide like its Customer.
import { text, timestamp, uuid } from "drizzle-orm/pg-core"

import { lowercase } from "./checks"
import { id, tenant, timestamps } from "./columns"
import { company } from "./organisation"
import { customer } from "./customers"
import { policies } from "./policies"
import { companyReference, indexOn, tenantIndex, tenantKey, tenantReference, tenantUnique, uniqueOn } from "./references"
import { wms } from "./wms"

export const portalAccount = wms.table(
  "portal_account",
  {
    ...id,
    ...tenant,
    ...timestamps,
    /** The Customer this account signs in as. */
    customerId: uuid().notNull(),
    email: text().notNull(),
    /** `auth.users.id`, once the hook has bound the account; null while invited. */
    authUserId: uuid(),
    deactivatedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.customerId], customer),
    uniqueOn(t.authUserId),
    tenantUnique(t, t.email),
    tenantKey(t),
    lowercase(t.email),
    // The hook's first-sign-in lookup, by the address across every company.
    indexOn(t.email),
    tenantIndex(t, t.customerId),
  ],
)

export const portalAccountPolicies = policies(portalAccount, { audited: { parent: portalAccount.customerId } })
