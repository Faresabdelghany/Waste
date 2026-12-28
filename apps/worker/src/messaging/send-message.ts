// A message sent (#291 C15): `messaging.send` takes one message of the
// delivery log that `queueStaffMessage` (@waste/db/commands/messaging) wrote
// `queued` and sends it through the deployment's provider
// (../messaging/select.ts: the log-only sender until a card-free provider is
// verified, the owner's decision on #291).
//
// An attempt is counted, in its own short transaction, and the provider is
// called outside any transaction, as every call to another service is
// (#124 §4); the answer is recorded in a second one: `sent` with the
// provider and its id, or the failure's sentence as the reason. A failure
// before the last attempt throws, and pg-boss tries again with backoff; the
// last one marks the message `failed` and completes the job. A message that
// is no longer `queued` — a redelivered job — writes nothing.
//
// The provider may be asked twice for one message where the worker dies
// between its answer and the record of it: a send is at least once, and the
// log-only sender makes that harmless today. A provider with an idempotency
// key takes the message's id as it (`OutgoingMessage.id`).
//
// Every write is `wms_api`'s under `withCompany`, fenced like a request's.
import { SEND_MESSAGE_QUEUE, type SendMessageData } from "@waste/db/commands/messaging"
import { message } from "@waste/db/schema/messaging"
import { messageWithoutStatement } from "@waste/db/sqlstate"
import { withCompany } from "@waste/db/tenant"
import { and, eq, sql } from "drizzle-orm"

import { defineJob, type JobContext } from "../runtime/definition"
import type { MessagingDoor } from "./provider"

/** The tries a message gets: the first and pg-boss's two retries. */
export const MAX_ATTEMPTS = 3

export type SendOutcome = "sent" | "failed" | "settled"

/** A failed attempt as the log's reason says it: the error's sentence, never a statement's parameters, bounded. */
export const reasonOf = (error: unknown): string => (error instanceof Error ? messageWithoutStatement(error.message) : String(error)).slice(0, 500)

/** Sends one message, recording each step; throws to have pg-boss retry a failed attempt that was not the last. */
export async function sendMessage(data: SendMessageData, context: Pick<JobContext, "api" | "now" | "log"> & MessagingDoor): Promise<SendOutcome> {
  const provider = context.messaging
  const fence = () => and(eq(message.companyId, data.companyId), eq(message.id, data.messageId), eq(message.status, "queued"))

  const begun = await withCompany(context.api.db, data.companyId, async (tx) => {
    const [row] = await tx
      .select({ channel: message.channel, recipient: message.recipient, subject: message.subject, body: message.body, attempts: message.attempts })
      .from(message)
      .where(fence())
      .limit(1)
      .for("no key update")
    if (row === undefined) return { kind: "settled" as const }
    const [counted] = await tx.update(message).set({ attempts: sql`${message.attempts} + 1` }).where(fence()).returning({ attempts: message.attempts })
    return { kind: "attempt" as const, row, attempts: counted.attempts }
  })
  if (begun.kind !== "attempt") return begun.kind

  const { row, attempts } = begun
  try {
    const receipt = await provider.send({ id: data.messageId, channel: row.channel, to: row.recipient, subject: row.subject, body: row.body })
    await withCompany(context.api.db, data.companyId, (tx) =>
      tx.update(message).set({ status: "sent", provider: provider.name, providerMessageId: receipt.providerMessageId, sentAt: context.now(), reason: null }).where(fence()),
    )
    return "sent"
  } catch (error) {
    const reason = reasonOf(error)
    const last = attempts >= MAX_ATTEMPTS
    await withCompany(context.api.db, data.companyId, (tx) => tx.update(message).set(last ? { status: "failed", reason } : { reason }).where(fence()))
    context.log(`messaging: ${data.messageId} attempt ${attempts} of ${MAX_ATTEMPTS} failed${last ? ", giving up" : ""}: ${reason}`)
    if (last) return "failed"
    throw error
  }
}

export const sendMessageJob = defineJob<SendMessageData, JobContext & MessagingDoor>({
  queue: SEND_MESSAGE_QUEUE,
  description: "Sends one queued message of the delivery log through the messaging provider (#291 C15).",
  queueOptions: { retryLimit: MAX_ATTEMPTS - 1, retryDelay: 30, retryBackoff: true },
  handler: async (jobs, context) => {
    const outcomes: SendOutcome[] = []
    for (const job of jobs) outcomes.push(await sendMessage(job.data, context))
    return outcomes
  },
})
