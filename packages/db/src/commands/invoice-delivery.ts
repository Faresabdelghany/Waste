// An issued document delivered to its payer (#291 C16), once: the worker's
// `invoice-delivery` consumer calls it for every `invoice-issued` event, and
// the API's `POST /invoices/:id/deliveries` when the office sends a document
// again, so both write the same rows the same way.
//
// Under a transaction-scoped advisory lock on the document — an invoice is a
// ledger row neither role may lock — it reads the project's notification
// rule for the document's notice (`invoice-issued`, `credit-note-issued`):
// a project with none e-mails no such document, and nothing is written. The
// address is the payer's billing contact, else its own (`billingContactOf`),
// or the contact person the office named; the template's values are the
// document's label, its gross and an invoice's due day in the project's
// language (`deliveryValues`). The message is queued through messaging's one
// door, `queueMessage`, and the delivery row is written beside it naming the
// message — or, where `queueMessage` refused (no e-mail address, an inactive
// template or contact), naming none and keeping the refusal's sentence, which
// reads as `failed`. The worker keeps that row, so the office sees why a
// document did not go; the API answers the refusal instead, and its
// transaction takes the row back with it.
//
// A delivery for an event already delivered answers that delivery and writes
// nothing: the event keys it (`invoice_delivery_source_event_id_idx`), as it
// keys the message. A resend is refused while the document's latest delivery
// is still being sent (`resendRefusal`), so the office never queues two at
// once by a double click.
import { billingContactOf, deliveryNoticeOf, deliveryStatusOf, deliveryValues, notSetUp, resendRefusal } from "@waste/domain/finance/delivery"
import { documentLanguageOf } from "@waste/domain/document-text"
import type { InvoiceDeliveryTrigger } from "@waste/domain/finance/vocabulary"
import type { Refusal } from "@waste/domain/refusal"
import { and, desc, eq } from "drizzle-orm"

import type { Tx } from "../client"
import type { Send } from "../jobs"
import { customerContact } from "../schema/customers"
import { invoice } from "../schema/finance"
import { invoiceDelivery } from "../schema/invoice-delivery"
import { message } from "../schema/messaging"
import { notificationRule } from "../schema/notifications"
import { project } from "../schema/organisation"
import { invoiceColumns, labelOf } from "../shapes/invoices"
import { advisoryLock } from "./shared"
import { queueMessage } from "./messaging"

/** What a delivery is asked for: the document, why, and the ids the caller minted for the row and its message. */
export type DeliveryDraft = {
  companyId: string
  invoiceId: string
  /** The delivery row's id and its message's, minted by the caller. */
  id: string
  messageId: string
} & (
  | { trigger: Extract<InvoiceDeliveryTrigger, "issued">; sourceEventId: string }
  | {
      trigger: Extract<InvoiceDeliveryTrigger, "resend">
      requestedBy: string
      /** A contact person of the payer the office named; absent sends it where it goes on issue. */
      contactId?: string | null
    }
)

/**
 * What a delivery came to: the row written, naming its message or the
 * refusal it could not be queued for; or nothing written — the project
 * e-mails no such document, or a resend while one is still being sent.
 */
export type Delivered =
  | { kind: "delivered"; deliveryId: string; messageId: string | null; refusal: Refusal | null }
  | { kind: "not-delivered"; refusal: Refusal }

/** Delivers one document as the draft says, in `tx`. */
export async function deliverInvoice(tx: Tx, send: Send, draft: DeliveryDraft): Promise<Delivered> {
  const { companyId, invoiceId } = draft
  await advisoryLock(tx, `invoice-delivery:${companyId}:${invoiceId}`)
  if (draft.trigger === "issued") {
    const [already] = await tx
      .select({ id: invoiceDelivery.id, messageId: invoiceDelivery.messageId, reason: invoiceDelivery.reason })
      .from(invoiceDelivery)
      .where(and(eq(invoiceDelivery.companyId, companyId), eq(invoiceDelivery.sourceEventId, draft.sourceEventId)))
      .limit(1)
    if (already !== undefined) return { kind: "delivered", deliveryId: already.id, messageId: already.messageId, refusal: already.reason === null ? null : { reason: "conflict", sentence: already.reason } }
  }
  const [row] = await tx
    .select({ ...invoiceColumns, language: project.language })
    .from(invoice)
    .innerJoin(project, and(eq(project.companyId, invoice.companyId), eq(project.id, invoice.projectId)))
    .where(and(eq(invoice.companyId, companyId), eq(invoice.id, invoiceId)))
    .limit(1)
  if (row === undefined) throw new Error(`deliverInvoice: no invoice ${invoiceId} under company ${companyId}`)
  const label = labelOf(row)

  if (draft.trigger === "resend") {
    const [latest] = await tx
      .select({ messageId: invoiceDelivery.messageId, status: message.status })
      .from(invoiceDelivery)
      .leftJoin(message, and(eq(message.companyId, invoiceDelivery.companyId), eq(message.id, invoiceDelivery.messageId)))
      .where(and(eq(invoiceDelivery.companyId, companyId), eq(invoiceDelivery.invoiceId, invoiceId)))
      .orderBy(desc(invoiceDelivery.id))
      .limit(1)
    const refused = resendRefusal(label, latest === undefined ? null : deliveryStatusOf(latest.messageId === null ? null : latest.status))
    if (refused !== null) return { kind: "not-delivered", refusal: { reason: "conflict", sentence: refused } }
  }

  const notice = deliveryNoticeOf(row.kind)
  const [rule] = await tx
    .select({ templateId: notificationRule.templateId })
    .from(notificationRule)
    .where(and(eq(notificationRule.companyId, companyId), eq(notificationRule.projectId, row.projectId), eq(notificationRule.event, notice)))
    .limit(1)
  if (rule === undefined) return { kind: "not-delivered", refusal: { reason: "conflict", sentence: notSetUp(notice) } }

  let contactId: string | null
  if (draft.trigger === "resend" && draft.contactId !== undefined) contactId = draft.contactId
  else {
    const contacts = await tx
      .select({ id: customerContact.id, role: customerContact.role, status: customerContact.status, email: customerContact.email })
      .from(customerContact)
      .where(and(eq(customerContact.companyId, companyId), eq(customerContact.customerId, row.customerId)))
    contactId = billingContactOf(contacts)
  }

  const queued = await queueMessage(tx, send, {
    id: draft.messageId,
    companyId,
    templateId: rule.templateId,
    customerId: row.customerId,
    contactId,
    ...(draft.trigger === "issued" ? { sourceEventId: draft.sourceEventId } : {}),
    values: deliveryValues({ kind: row.kind, label, grossMinor: row.grossMinor, currency: row.currency, dueOn: row.dueOn }, documentLanguageOf(row.language)),
  })
  const messageId = queued.kind === "queued" ? queued.message.id : null
  const refusal = queued.kind === "refused" ? queued.refusal : null
  await tx.insert(invoiceDelivery).values({
    id: draft.id,
    companyId,
    projectId: row.projectId,
    invoiceId,
    trigger: draft.trigger,
    sourceEventId: draft.trigger === "issued" ? draft.sourceEventId : null,
    requestedBy: draft.trigger === "resend" ? draft.requestedBy : null,
    messageId,
    reason: refusal?.sentence ?? null,
  })
  return { kind: "delivered", deliveryId: draft.id, messageId, refusal }
}
