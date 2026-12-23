// A message queued (#291 C15), once: the office's `POST /messages` calls it
// in the request's transaction today, and the slices that send on their own
// account — an invoice delivered (C16), a reminder (C17), a service notice
// (C18) — call it from the worker's job under `withCompany`, so every
// message reaches the delivery log and the send queue by one write.
//
// `queueMessage` reads the template, the customer and, where one is named,
// the contact; picks the recipient's address on the template's channel — the
// contact's where the message goes to a contact, the customer's own
// otherwise; renders the subject and the body from the values
// (@waste/domain/messaging/template), copying what was rendered and to whom
// onto the row, so a template or an address changed later never rewrites
// what was sent; writes the row `queued`; and sends the worker's job in the
// same transaction (`sendInTransaction`), so the job commits with the row or
// not at all. Consent is not judged here: the worker judges it at the send
// (apps/worker/src/messaging/send-message.ts), against the customer as they stand
// then, so a consent withdrawn while a message waits is honoured.
//
// It answers a refusal as its outcome rather than throwing it, since the
// worker's senders count a customer they could not tell and go on to the
// next: a template that is not active, a contact that is not the customer's
// or has left, a recipient with no address on the channel, and a template
// naming a value its sender does not have (a `{{collectionDate}}` the
// office's send has no day for). Every one is judged before anything is
// written, so a refused draft leaves the transaction as it found it. A
// sender on an outbox event names it (`sourceEventId`, O16 of #290 part b):
// a draft for an event already queued to the customer answers that message
// and writes nothing, and `message_source_event_id_customer_id_idx` is the
// word behind it for two workers at once. A template, a customer or a
// contact the company does not have is the caller's to have answered first
// (each its family's 404); here it is an invalid input all the same, in case
// a worker's caller did not.
//
// `queueStaffMessage` (O16 of #290) is the staff notices' writer: an e-mail
// to one of the company's own user accounts, its text rendered by the domain
// (@waste/domain/notifications/notices) from the outbox event it is sent
// for. The event and the recipient key it once, so a redelivered event
// writes nothing and sends nothing the second time.
import { renderTemplate, unfilledPlaceholders, unfilledSentence, type MessageValues } from "@waste/domain/messaging/template"
import { ACTIVE_TEMPLATE_STATUSES, type MessageChannel, type MessagePurpose } from "@waste/domain/messaging/vocabulary"
import { Refused, type Refusal } from "@waste/domain/refusal"
import { ACTIVE_CONTACT_STATUSES } from "@waste/domain/registry/vocabulary"
import { takesReference } from "@waste/domain/status-gates"
import { and, eq, sql } from "drizzle-orm"

import type { Tx } from "../client"
import { sendInTransaction, type Send } from "../jobs"
import { userAccount } from "../schema/access"
import { customer, customerContact } from "../schema/customers"
import { message, messageTemplate } from "../schema/messaging"
import { company } from "../schema/organisation"

/** The worker's queue a queued message is sent on. */
export const SEND_MESSAGE_QUEUE = "messaging.send"

/** The job's payload: which company's message to send. */
export type SendMessageData = { companyId: string; messageId: string }

/** What a message is queued from: a template, a customer, and the contact it goes to where it goes to one. */
export type MessageDraft = {
  /** The message's id, minted by the caller (the API's `newId()`, a job's own). */
  id: string
  companyId: string
  templateId: string
  customerId: string
  contactId: string | null
  /** The outbox event a sender queues it for (O16 of #290, part b): with the customer, the message's key, so a redelivered event queues it once. */
  sourceEventId?: string
  /** The values its sender has beyond the three every message fills: a notice's collection day, a ticket's number and reply (`NOTICE_VALUES`). */
  values?: Partial<Omit<MessageValues, "recipientName" | "customerName" | "companyName">>
}

export const templateInactive = (name: string) => `The template ${name} is inactive; make it active, or pick another`
export const noAddress = (who: string, channel: MessageChannel) => `${who} has no ${channel === "email" ? "e-mail address" : "phone number"} to send this ${channel === "email" ? "e-mail" : "text message"} to`
export const CONTACT_NOT_THE_CUSTOMERS = "Pick a contact person of this customer"
export const contactInactive = (name: string) => `${name} is inactive: they no longer speak for this customer`

export type QueuedMessage = { id: string; projectId: string; channel: MessageChannel; purpose: MessagePurpose; recipient: string }

/** What queueing a draft came to: the message as written, or why it was not — a refusal judged before anything was written. */
export type Queued = { kind: "queued"; message: QueuedMessage } | { kind: "refused"; refusal: Refusal }

const refusedAs = (refusal: Refusal): Queued => ({ kind: "refused", refusal })

/** Writes the message `queued` and sends its job, both in `tx`, or answers why it cannot be sent and writes nothing. A draft for an event already queued answers that message and writes nothing. */
export async function queueMessage(tx: Tx, send: Send, draft: MessageDraft): Promise<Queued> {
  if (draft.sourceEventId !== undefined) {
    const [already] = await tx
      .select({ id: message.id, projectId: message.projectId, channel: message.channel, purpose: message.purpose, recipient: message.recipient })
      .from(message)
      .where(and(eq(message.companyId, draft.companyId), eq(message.sourceEventId, draft.sourceEventId), eq(message.customerId, draft.customerId)))
      .limit(1)
    if (already !== undefined) return { kind: "queued", message: { ...already, channel: already.channel, purpose: already.purpose } }
  }
  const [template] = await tx
    .select({ projectId: messageTemplate.projectId, name: messageTemplate.name, purpose: messageTemplate.purpose, channel: messageTemplate.channel, subject: messageTemplate.subject, body: messageTemplate.body, status: messageTemplate.status })
    .from(messageTemplate)
    .where(and(eq(messageTemplate.companyId, draft.companyId), eq(messageTemplate.id, draft.templateId)))
    .limit(1)
  if (template === undefined) return refusedAs({ reason: "invalid", input: "templateId", sentence: "Pick a template the company has" })
  if (!takesReference(template.status, ACTIVE_TEMPLATE_STATUSES)) return refusedAs({ reason: "conflict", sentence: templateInactive(template.name) })
  const channel = template.channel

  const [holder] = await tx
    .select({ name: customer.name, email: customer.email, phone: customer.phone })
    .from(customer)
    .where(and(eq(customer.companyId, draft.companyId), eq(customer.id, draft.customerId)))
    .limit(1)
  if (holder === undefined) return refusedAs({ reason: "invalid", input: "customerId", sentence: "Pick a customer the company has" })

  let to: { name: string; email: string | null; phone: string | null } = holder
  if (draft.contactId !== null) {
    const [contact] = await tx
      .select({ customerId: customerContact.customerId, name: customerContact.name, email: customerContact.email, phone: customerContact.phone, status: customerContact.status })
      .from(customerContact)
      .where(and(eq(customerContact.companyId, draft.companyId), eq(customerContact.id, draft.contactId)))
      .limit(1)
    if (contact === undefined || contact.customerId !== draft.customerId) return refusedAs({ reason: "invalid", input: "contactId", sentence: CONTACT_NOT_THE_CUSTOMERS })
    if (!takesReference(contact.status, ACTIVE_CONTACT_STATUSES)) return refusedAs({ reason: "conflict", sentence: contactInactive(contact.name) })
    to = contact
  }
  const recipient = channel === "email" ? to.email : to.phone
  if (recipient === null) return refusedAs({ reason: "conflict", sentence: noAddress(to.name, channel) })

  const [sender] = await tx.select({ name: company.name }).from(company).where(eq(company.id, draft.companyId)).limit(1)
  const values: MessageValues = { recipientName: to.name, customerName: holder.name, companyName: sender?.name ?? "", ...draft.values }
  const unfilled = [...new Set([...unfilledPlaceholders(template.subject ?? "", values), ...unfilledPlaceholders(template.body, values)])]
  if (unfilled.length > 0) return refusedAs({ reason: "conflict", sentence: unfilledSentence(template.name, unfilled) })
  await tx.insert(message).values({
    id: draft.id,
    companyId: draft.companyId,
    projectId: template.projectId,
    templateId: draft.templateId,
    customerId: draft.customerId,
    contactId: draft.contactId,
    sourceEventId: draft.sourceEventId ?? null,
    channel,
    purpose: template.purpose,
    recipient,
    subject: template.subject === null ? null : renderTemplate(template.subject, values),
    body: renderTemplate(template.body, values),
    status: "queued",
  })
  const data: SendMessageData = { companyId: draft.companyId, messageId: draft.id }
  await sendInTransaction(send, tx, SEND_MESSAGE_QUEUE, data)
  return { kind: "queued", message: { id: draft.id, projectId: template.projectId, channel, purpose: template.purpose, recipient } }
}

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
      purpose: "staff",
      recipient: user.email,
      subject: draft.subject,
      body: draft.body,
      status: "queued",
    })
    .onConflictDoNothing({
      target: [message.companyId, message.sourceEventId, message.userAccountId],
      where: sql`${message.sourceEventId} is not null and ${message.userAccountId} is not null`,
    })
    .returning({ id: message.id })
  if (written.length === 0) return null
  const data: SendMessageData = { companyId: draft.companyId, messageId: draft.id }
  await sendInTransaction(send, tx, SEND_MESSAGE_QUEUE, data)
  return { id: draft.id, projectId: draft.projectId, channel: "email", purpose: "staff", recipient: user.email }
}
