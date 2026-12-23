// Invoice delivery (#291 C16): the consumer of `invoice-issued` that e-mails
// an issued invoice or credit note to its payer. `invoice-issued` lost its
// one consumer with the accounting export (migration 0109); the relay sends
// each kind to every consumer that takes it (#339), so a later consumer of
// the kind, an e-invoicing door, would sit beside this one on its own queue.
//
// The work is `deliverInvoice` (@waste/db/commands/invoice-delivery), which
// the API's resend runs too: a project with no notification rule for the
// document's notice e-mails nothing and nothing is written; otherwise a
// message is queued through messaging's one door and a delivery row names
// it, or keeps the refusal it could not be queued for (no e-mail address, an
// inactive template), which no retry would change — that row reads as
// `failed` on the document, so the office sees why it did not go, and the
// job completes. Anything else fails the job for pg-boss's retries.
//
// It starts fresh (`startsFresh`): the documents issued before it existed,
// whose events waited up to the outbox queue's retention on the kind's own
// queue, are not e-mailed on the day it is deployed; the office sends any of
// them from the document. pg-boss delivers at least once; the event keys the
// delivery and its message, so a redelivery answers the first and writes
// nothing. The document is the event's aggregate, read from its row: the
// payload is not parsed, so an event written before the Invoice carried its
// `delivery` reading is delivered all the same. Every read and write is
// `wms_api`'s under `withCompany`.
import { deliverInvoice, type Delivered } from "@waste/db/commands/invoice-delivery"
import { newId } from "@waste/db/ids"
import { withCompany } from "@waste/db/tenant"

import { defineOutboxConsumer, type RelayedEvent } from "../runtime/outbox"
import type { JobContext } from "../runtime/definition"

export async function deliverIssued(event: RelayedEvent<"invoice-issued">, { api, send, log }: Pick<JobContext, "api" | "send" | "log">): Promise<Delivered> {
  const delivered = await withCompany(api.db, event.companyId, (tx) =>
    deliverInvoice(tx, send, { companyId: event.companyId, invoiceId: event.aggregateId, trigger: "issued", sourceEventId: event.id, id: newId(), messageId: newId() }),
  )
  const about = `invoice-delivery: ${event.kind} ${event.id} (invoice ${event.aggregateId})`
  if (delivered.kind === "not-delivered") log(`${about} not e-mailed: ${delivered.refusal.sentence}`)
  else if (delivered.messageId === null) log(`${about} failed: ${delivered.refusal?.sentence ?? "no message"}`)
  else log(`${about} queued as message ${delivered.messageId}`)
  return delivered
}

/** The registry entry; spread into `CONSUMERS` (../jobs.ts). */
export const deliverInvoices = defineOutboxConsumer({
  name: "invoice-delivery",
  kinds: ["invoice-issued"],
  description:
    "E-mails an issued invoice or credit note to its payer, with the document as a PDF, where the project's notification rule maps its notice to a billing template; records the delivery, or why none could be queued; once per event however often it is delivered.",
  startsFresh: true,
  handler: (event, context) => deliverIssued(event, context),
})
