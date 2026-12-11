// A document's deliveries on the wire (#291 C16): each `invoice_delivery`
// row with what its message says — the address it went to, how its sending
// stands, why it failed, when it was sent — and the reading the invoice
// carries, `delivery`, the latest delivery's status. Both are read from the
// message the worker's send moves, so neither is ever written as a column.
import type { InvoiceDelivery } from "@waste/contracts/invoices"
import { deliveryStatusOf } from "@waste/domain/finance/delivery"
import type { InvoiceDeliveryStatus } from "@waste/domain/finance/vocabulary"
import { and, asc, desc, eq, inArray } from "drizzle-orm"

import type { Tx } from "../client"
import { invoiceDelivery } from "../schema/invoice-delivery"
import { message } from "../schema/messaging"
import { instantOf } from "./times"

const columns = {
  id: invoiceDelivery.id,
  recordedAt: invoiceDelivery.recordedAt,
  projectId: invoiceDelivery.projectId,
  invoiceId: invoiceDelivery.invoiceId,
  trigger: invoiceDelivery.trigger,
  requestedBy: invoiceDelivery.requestedBy,
  messageId: invoiceDelivery.messageId,
  refusal: invoiceDelivery.reason,
  contactId: message.contactId,
  recipient: message.recipient,
  messageStatus: message.status,
  messageReason: message.reason,
  sentAt: message.sentAt,
}

/** A document's deliveries, oldest first, each read with its message. */
export async function deliveriesOf(tx: Tx, companyId: string, invoiceId: string): Promise<InvoiceDelivery[]> {
  const rows = await tx
    .select(columns)
    .from(invoiceDelivery)
    .leftJoin(message, and(eq(message.companyId, invoiceDelivery.companyId), eq(message.id, invoiceDelivery.messageId)))
    .where(and(eq(invoiceDelivery.companyId, companyId), eq(invoiceDelivery.invoiceId, invoiceId)))
    .orderBy(asc(invoiceDelivery.id))
  return rows.map((row) => {
    const status = deliveryStatusOf(row.messageId === null ? null : row.messageStatus)
    return {
      id: row.id,
      recordedAt: row.recordedAt.toISOString(),
      projectId: row.projectId,
      invoiceId: row.invoiceId,
      trigger: row.trigger,
      requestedBy: row.requestedBy,
      messageId: row.messageId,
      contactId: row.contactId,
      recipient: row.recipient,
      status,
      // A refused delivery says why none was queued; a message says why its last attempt failed, or nothing once sent.
      reason: row.refusal ?? (status === "sent" ? null : row.messageReason),
      sentAt: instantOf(row.sentAt),
    }
  })
}

/** How each document's latest delivery stands, by document; a document never delivered is not in the answer. One statement for the whole set. */
export async function deliveryReadingsOf(tx: Tx, companyId: string, invoiceIds: readonly string[]): Promise<Map<string, InvoiceDeliveryStatus>> {
  if (invoiceIds.length === 0) return new Map()
  const rows = await tx
    .selectDistinctOn([invoiceDelivery.invoiceId], { invoiceId: invoiceDelivery.invoiceId, messageId: invoiceDelivery.messageId, messageStatus: message.status })
    .from(invoiceDelivery)
    .leftJoin(message, and(eq(message.companyId, invoiceDelivery.companyId), eq(message.id, invoiceDelivery.messageId)))
    .where(and(eq(invoiceDelivery.companyId, companyId), inArray(invoiceDelivery.invoiceId, [...invoiceIds])))
    .orderBy(invoiceDelivery.invoiceId, desc(invoiceDelivery.id))
  return new Map(rows.map((row) => [row.invoiceId, deliveryStatusOf(row.messageId === null ? null : row.messageStatus)]))
}
