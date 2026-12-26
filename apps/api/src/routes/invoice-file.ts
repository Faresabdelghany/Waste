// An invoice's or a credit note's PDF as a route answers it (#291 C5), for the
// office (`GET /invoices/:id/document`) and for its payer in the portal
// (#383). Made of the rows as issued, so the same document is the same bytes,
// whose sha256 is the ETag. The renderer is imported here on the first
// document asked for, so no boot holds pdf-lib (#134's 256 MiB).
import { createHash } from "node:crypto"

import type { Tx } from "@waste/db/client"
import { invoiceDocumentInputOf } from "@waste/db/commands/invoice-document"
import { labelOf, type InvoiceRow } from "@waste/db/shapes/invoices"
import { invoiceDocumentOf } from "@waste/domain/finance/invoice-document"
import type { Context } from "hono"

/** The 200 and the 304 both routes declare. */
export const INVOICE_FILE_RESPONSES = {
  200: { description: "The PDF.", content: { "application/pdf": { schema: { type: "string" as const, format: "binary" } } } },
  304: { description: "The ETag named is the document's: nothing has changed, since nothing can." },
}

/** The PDF of a document the caller was found to read, or 304 where `If-None-Match` names it. */
export async function answerInvoiceFile(c: Context, tx: Tx, companyId: string, row: InvoiceRow): Promise<Response> {
  const model = invoiceDocumentOf(await invoiceDocumentInputOf(tx, companyId, row))
  const { renderInvoiceDocument } = await import("@waste/documents/invoice")
  const bytes = await renderInvoiceDocument(model)
  const etag = `"${createHash("sha256").update(bytes).digest("hex")}"`
  if (c.req.header("If-None-Match") === etag) return c.body(null, 304, { etag })
  return c.body(bytes, 200, {
    "content-type": "application/pdf",
    "content-disposition": `inline; filename="${labelOf(row)}.pdf"`,
    etag,
    "cache-control": "private, no-cache",
  })
}
