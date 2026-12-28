// Messaging: `message` is the delivery log of the staff notices (O16 of
// #290), one row per message, sent through the worker's provider door
// (apps/worker/src/messaging). It is written `queued` with what was rendered
// and to whom — the recipient's address copied, so a changed e-mail never
// rewrites what was sent — and moved by the worker to `sent`, or `failed` past
// its attempts. It is current state with stamps rather than a ledger, since
// its status and attempts move; that movement is its history, so the audit
// trail leaves it out. A message names the company's own user account it went
// to, and the outbox event it was sent for (`source_event_id`), which with the
// recipient keys it once (`queueStaffMessage`, commands/messaging.ts).
import { MESSAGE_CHANNELS, MESSAGE_STATUSES } from "@waste/domain/messaging/vocabulary"
import { sql } from "drizzle-orm"
import { check, integer, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { oneOf } from "./checks"
import { id, projectScoped, timestamps } from "./columns"
import { userAccount } from "./access"
import { company, project } from "./organisation"
import { policies } from "./policies"
import { companyReference, tenantIndex, tenantReference } from "./references"
import { wms } from "./wms"

export const message = wms.table(
  "message",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The company's own user account it went to. */
    userAccountId: uuid().notNull(),
    /** The outbox event it was sent for, where an event sent it: with the recipient, the consumer's idempotency key. */
    sourceEventId: uuid(),
    channel: text({ enum: MESSAGE_CHANNELS }).notNull(),
    /** The address it went to, copied when it was queued: an e-mail address or a phone number. */
    recipient: text().notNull(),
    subject: text(),
    body: text().notNull(),
    status: text({ enum: MESSAGE_STATUSES }).notNull(),
    /** How many times the provider was asked to send it. */
    attempts: integer().notNull().default(0),
    /** The provider that sent it (`log` for the log-only fake), and the id it answered with. */
    provider: text(),
    providerMessageId: text(),
    /** The last attempt's failure. */
    reason: text(),
    sentAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.userAccountId], userAccount),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.userAccountId),
    // An event tells one staff member once: a redelivered event writes nothing the second time.
    uniqueIndex(tableObjectName(t.id.table, "source_event_id_user_account_id_idx", "message"))
      .on(t.companyId, t.sourceEventId, t.userAccountId)
      .where(sql`${t.sourceEventId} is not null`),
    oneOf(t.channel),
    oneOf(t.status),
    check(tableObjectName(t.id.table, "attempts_range", "message"), sql`${t.attempts} >= 0`),
    check(tableObjectName(t.id.table, "sent_shape", "message"), sql`(${t.status} = 'sent') = (${t.sentAt} is not null and ${t.provider} is not null)`),
  ],
)

export const messagePolicies = policies(message, {
  exempt: "the delivery log: written once, as the notice is queued, with what was rendered, then moved by the worker's sends; its status, attempts and stamps are its history",
})
