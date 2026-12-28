// A message queued, once: a staff notice, the e-mail to one of the company's
// own user accounts that `queueStaffMessage` writes from the worker's
// notifications consumer, its text rendered by the domain
// (@waste/domain/notifications/notices) from the outbox event it is sent for.
// It copies the recipient's address and the text onto the row, so an address
// changed later never rewrites what was sent; writes the row `queued`; and
// sends the worker's job in the same transaction (`sendInTransaction`), so
// the job commits with the row or not at all. The event and the recipient key
// it once (`message_source_event_id_user_account_id_idx`), so a redelivered
// event writes nothing and sends nothing the second time.
import type { MessageChannel } from "@waste/domain/messaging/vocabulary"
import { Refused } from "@waste/domain/refusal"
import { and, eq, sql } from "drizzle-orm"

import type { Tx } from "../client"
import { sendInTransaction, type Send } from "../jobs"
import { userAccount } from "../schema/access"
import { message } from "../schema/messaging"

/** The worker's queue a queued message is sent on. */
export const SEND_MESSAGE_QUEUE = "messaging.send"

/** The job's payload: which company's message to send. */
export type SendMessageData = { companyId: string; messageId: string }

/** A message as it was queued. */
export type QueuedMessage = { id: string; projectId: string; channel: MessageChannel; recipient: string }

/** A staff notice: the text the domain rendered, to one of the company's user accounts, for the event that raised it. */
export type StaffMessageDraft = {
  id: string
  companyId: string
  projectId: string
  userAccountId: string
  sourceEventId: string
  subject: string
  body: string
}

/** Writes the staff notice `queued` and sends its job, both in `tx`; null where the event already told this user. */
export async function queueStaffMessage(tx: Tx, send: Send, draft: StaffMessageDraft): Promise<QueuedMessage | null> {
  const [user] = await tx
    .select({ email: userAccount.email })
    .from(userAccount)
    // A person's account alone (M8 of #293): an API Client's address is a reserved one no mailbox answers.
    .where(and(eq(userAccount.companyId, draft.companyId), eq(userAccount.id, draft.userAccountId), eq(userAccount.kind, "person")))
    .limit(1)
  if (user === undefined) throw Refused.invalid("userAccountId", "Pick a user account the company has")
  const written = await tx
    .insert(message)
    .values({
      id: draft.id,
      companyId: draft.companyId,
      projectId: draft.projectId,
      userAccountId: draft.userAccountId,
      sourceEventId: draft.sourceEventId,
      channel: "email",
      recipient: user.email,
      subject: draft.subject,
      body: draft.body,
      status: "queued",
    })
    .onConflictDoNothing({
      target: [message.companyId, message.sourceEventId, message.userAccountId],
      where: sql`${message.sourceEventId} is not null`,
    })
    .returning({ id: message.id })
  if (written.length === 0) return null
  const data: SendMessageData = { companyId: draft.companyId, messageId: draft.id }
  await sendInTransaction(send, tx, SEND_MESSAGE_QUEUE, data)
  return { id: draft.id, projectId: draft.projectId, channel: "email", recipient: user.email }
}
