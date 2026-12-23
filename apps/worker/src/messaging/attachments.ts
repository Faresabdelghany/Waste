// The files a message carries (#291 C16): a message an invoice delivery
// queued (`invoice_delivery.message_id`) carries its document as a PDF, the
// same file `GET /invoices/:id/document` answers, rendered from the ledger's
// rows as issued. Nothing is rendered here: the attachment's `render` reads
// the document in a short transaction of its own and renders it only when a
// provider asks, outside the send's own transactions, and pdf-lib is loaded
// by a dynamic import then, never at boot (#134).
import type { Db, Tx } from "@waste/db/client"
import { invoiceDocumentInputOf } from "@waste/db/commands/invoice-document"
import { invoice } from "@waste/db/schema/finance"
import { invoiceDelivery } from "@waste/db/schema/invoice-delivery"
import { invoiceColumns, labelOf } from "@waste/db/shapes/invoices"
import { withCompany } from "@waste/db/tenant"
import { invoiceDocumentOf } from "@waste/domain/finance/invoice-document"
import { and, eq } from "drizzle-orm"

import type { OutgoingAttachment } from "./provider"

export const PDF = "application/pdf"

/** The files one message carries, read in `tx`; `db` is the pool a provider's `render` reads the document through. */
export async function attachmentsOf(tx: Tx, db: Db, companyId: string, messageId: string): Promise<OutgoingAttachment[]> {
  const [delivered] = await tx
    .select({ invoiceId: invoiceDelivery.invoiceId })
    .from(invoiceDelivery)
    .where(and(eq(invoiceDelivery.companyId, companyId), eq(invoiceDelivery.messageId, messageId)))
    .limit(1)
  if (delivered === undefined) return []
  const [row] = await tx
    .select(invoiceColumns)
    .from(invoice)
    .where(and(eq(invoice.companyId, companyId), eq(invoice.id, delivered.invoiceId)))
    .limit(1)
  if (row === undefined) throw new Error(`message ${messageId} delivers invoice ${delivered.invoiceId}, which is not in company ${companyId}`)
  return [
    {
      fileName: `${labelOf(row)}.pdf`,
      contentType: PDF,
      render: async () => {
        const model = invoiceDocumentOf(await withCompany(db, companyId, (read) => invoiceDocumentInputOf(read, companyId, row)))
        const { renderInvoiceDocument } = await import("@waste/documents/invoice")
        return await renderInvoiceDocument(model)
      },
    },
  ]
}
