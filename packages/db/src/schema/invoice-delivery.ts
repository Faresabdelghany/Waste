// An issued document delivered to its payer (#291 C16): one row each time it
// was e-mailed — by the worker's `invoice-delivery` consumer when the
// document is issued, or by the office's resend — naming the message of the
// delivery log (`message`, C15) it was queued as. A ledger: a delivery is
// never rewritten, and how it stands — sending, sent or failed — is read from
// its message, which the worker's send moves (@waste/domain/finance/delivery,
// `deliveryStatusOf`), never a column here. A delivery the worker could not
// queue at all — the payer has no e-mail address, the template was made
// inactive — names no message and keeps the refusal's sentence as its
// reason (`invoice_delivery_message_shape`), so the office reads why the
// document did not go.
//
// The worker's delivery names the `invoice-issued` event it was made for and
// the office's names the user who asked for it, each and only each
// (`invoice_delivery_trigger_shape`); `invoice_delivery_source_event_id_idx`
// is the consumer's idempotency key, so a redelivered event delivers the
// document once, `queueMessage`'s own key on the message beside it. The
// message is the document's project's (`projectReference`), which is why the
// message table gained its project key in the same migration.
import { INVOICE_DELIVERY_TRIGGERS } from "@waste/domain/finance/vocabulary"
import { sql } from "drizzle-orm"
import { check, text, uniqueIndex, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { userAccount } from "./access"
import { oneOf } from "./checks"
import { id, projectScoped, recorded } from "./columns"
import { invoice } from "./finance"
import { message } from "./messaging"
import { company, project } from "./organisation"
import { companyReference, projectReference, tenantIndex, tenantReference } from "./references"
import { wms } from "./wms"

export const invoiceDelivery = wms.table(
  "invoice_delivery",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    invoiceId: uuid().notNull(),
    trigger: text({ enum: INVOICE_DELIVERY_TRIGGERS }).notNull(),
    /** The `invoice-issued` event the worker delivered it for; a soft uuid, as every consumer's `source_event_id` is. */
    sourceEventId: uuid(),
    /** The user who sent it again. */
    requestedBy: uuid(),
    /** The message it was queued as; null where none could be. */
    messageId: uuid(),
    /** Why no message could be queued. */
    reason: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.invoiceId], invoice),
    projectReference(t, [t.messageId], message),
    tenantReference(t, [t.requestedBy], userAccount),
    tenantIndex(t, t.invoiceId),
    tenantIndex(t, t.messageId),
    tenantIndex(t, t.requestedBy),
    uniqueIndex(tableObjectName(t.id.table, "source_event_id_idx", "invoiceDelivery"))
      .on(t.companyId, t.sourceEventId)
      .where(sql`${t.sourceEventId} is not null`),
    oneOf(t.trigger),
    check(tableObjectName(t.id.table, "message_shape", "invoiceDelivery"), sql`(${t.messageId} is null) = (${t.reason} is not null)`),
    check(
      tableObjectName(t.id.table, "trigger_shape", "invoiceDelivery"),
      sql`(${t.trigger} = 'issued') = (${t.sourceEventId} is not null) and (${t.trigger} = 'resend') = (${t.requestedBy} is not null)`,
    ),
  ],
)
