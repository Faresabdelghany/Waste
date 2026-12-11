// A settlement statement's PDF (#291 slice 25, #292 C25): the model
// @waste/domain/finance/settlement-statement makes of the statement's frozen
// row, laid out exactly as an invoice is — the seller heading every page, the
// facts, the lines running on as many pages as they need, the total and the
// notes closing the last — since a self-billing statement is read as the
// invoice its provider would otherwise have sent. One layout, so the two
// documents never drift apart; the same model renders the same bytes, and
// pdf-lib still loads inside the render alone (#134's 256 MiB).
import type { InvoiceDocument } from "@waste/domain/finance/invoice-document"

import { renderInvoiceDocument } from "./invoice"

/** The statement's PDF, its bytes the same for the same model. */
export async function renderSettlementStatement(document: InvoiceDocument): Promise<Uint8Array> {
  return await renderInvoiceDocument(document)
}
