// An issued document delivered to its payer (#291 C16), pure: which notice a
// document's e-mail is, the values its template fills, which of the payer's
// addresses it goes to, how a delivery stands, and when the office may send
// it again. The worker's `invoice-delivery` consumer and the API's resend
// both deliver through `deliverInvoice` (@waste/db/commands/invoice-delivery),
// which asks these questions; the message itself is queued through
// messaging's one door (`queueMessage`), so the delivery log keeps what was
// sent and to whom.
//
// The coordinator's defaults on #378, each reversible:
// - A project e-mails its documents only where a notification rule maps the
//   notice to one of its billing templates: the rule is the opt-in, as for
//   every customer notice, and there is no default text.
// - The payer is `invoice.customer_id`. The e-mail goes to its billing
//   contact — the active contact person of role `billing` with an e-mail
//   address, the oldest where there are several — and to the customer's own
//   address where it has none.
// - The document rides as an attachment the provider renders at the send;
//   the log-only sender names it and renders nothing.
// - Failed is the message failed past its attempts, or a delivery the worker
//   could not queue at all — the payer has no e-mail address, the template
//   was made inactive — whose reason the row keeps.
// - The office sends a document again at any time but while a delivery of it
//   is still being sent.
import type { MessageStatus } from "../messaging/vocabulary"
import type { BillingNotice } from "../notifications/vocabulary"
import type { ContactRole, ContactStatus } from "../registry/vocabulary"
import { documentDate, type DocumentLanguage } from "../document-text"
import { documentAmount } from "./invoice-document"
import type { InvoiceDeliveryStatus, InvoiceKind } from "./vocabulary"

/** The notice a document's e-mail is: an invoice's or a credit note's. */
export const deliveryNoticeOf = (kind: InvoiceKind): BillingNotice => (kind === "invoice" ? "invoice-issued" : "credit-note-issued")

/** What a document's template fills (`NOTICE_VALUES`): its label, its gross with its currency, and an invoice's due day, in the project's language. */
export function deliveryValues(document: { kind: InvoiceKind; label: string; grossMinor: number; currency: string; dueOn: string }, language: DocumentLanguage): { invoiceNumber: string; invoiceAmount: string; dueDate?: string } {
  const values = { invoiceNumber: document.label, invoiceAmount: `${documentAmount(document.grossMinor, document.currency, language)} ${document.currency}` }
  return document.kind === "invoice" ? { ...values, dueDate: documentDate(document.dueOn, language) } : values
}

/** A contact person as the address is picked from. */
export type DeliveryContact = { id: string; role: ContactRole; status: ContactStatus; email: string | null }

/** The contact a document goes to: the oldest active billing contact with an e-mail address (ids are time-ordered); null for the customer's own address. */
export function billingContactOf(contacts: readonly DeliveryContact[]): string | null {
  const candidates = contacts.filter((contact) => contact.role === "billing" && contact.status === "active" && contact.email !== null)
  return [...candidates].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]?.id ?? null
}

/** How a delivery stands, read from its message: none is a delivery never queued, which failed with its reason; a message withheld (a billing one never is) failed too. */
export function deliveryStatusOf(messageStatus: MessageStatus | null): InvoiceDeliveryStatus {
  switch (messageStatus) {
    case "queued":
      return "sending"
    case "sent":
      return "sent"
    case null:
    case "failed":
    case "withheld":
      return "failed"
  }
}

/** What a resend while a delivery is still being sent is told. */
export const stillSending = (label: string): string => `${label} is being sent; send it again once that delivery has been sent or has failed`

/** What a delivery of a document whose project sends no such e-mail is told. */
export const notSetUp = (notice: BillingNotice): string =>
  `This project e-mails no ${notice === "invoice-issued" ? "invoices" : "credit notes"}: map ${notice === "invoice-issued" ? "Invoice issued" : "Credit note issued"} to a billing template in Settings › Message templates first`

/** Why the office may not send a document again now, or null: only while its latest delivery is still being sent. */
export function resendRefusal(label: string, latest: InvoiceDeliveryStatus | null): string | null {
  return latest === "sending" ? stillSending(label) : null
}
