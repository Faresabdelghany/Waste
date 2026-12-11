// A Lead, its activities and a Quotation on the wire (M9 of #293): the
// columns each route selects, the row types, and the functions that turn a
// row into the contracts' resource. A quotation is answered with its lines,
// in position order, and its totals, which `quotationTotals` sums.
import type { Lead, LeadActivity, Quotation, QuotationLine } from "@waste/contracts/sales"
import { quotationTotals } from "@waste/domain/sales/quotations"
import { and, asc, eq, inArray } from "drizzle-orm"

import type { Tx } from "../client"
import { lead, leadActivity, quotation, quotationLine } from "../schema/sales"
import { instantOf, stampsOf } from "./times"

export const leadColumns = {
  id: lead.id,
  projectId: lead.projectId,
  number: lead.number,
  kind: lead.kind,
  name: lead.name,
  registrationNumber: lead.registrationNumber,
  email: lead.email,
  phone: lead.phone,
  billingAddress: lead.billingAddress,
  source: lead.source,
  status: lead.status,
  customerId: lead.customerId,
  notes: lead.notes,
  lostReason: lead.lostReason,
  createdAt: lead.createdAt,
  updatedAt: lead.updatedAt,
}
export type LeadRow = Pick<typeof lead.$inferSelect, keyof typeof leadColumns>

export const leadOf = ({ createdAt, updatedAt, ...row }: LeadRow): Lead => ({ ...row, ...stampsOf({ createdAt, updatedAt }) })

export const activityColumns = {
  id: leadActivity.id,
  leadId: leadActivity.leadId,
  kind: leadActivity.kind,
  occurredAt: leadActivity.occurredAt,
  summary: leadActivity.summary,
  recordedBy: leadActivity.recordedBy,
  recordedAt: leadActivity.recordedAt,
}
export type ActivityRow = Pick<typeof leadActivity.$inferSelect, keyof typeof activityColumns>

export const activityOf = (row: ActivityRow): LeadActivity => ({ ...row, occurredAt: row.occurredAt.toISOString(), recordedAt: row.recordedAt.toISOString() })

export const quotationColumns = {
  id: quotation.id,
  projectId: quotation.projectId,
  number: quotation.number,
  leadId: quotation.leadId,
  status: quotation.status,
  currency: quotation.currency,
  priceListId: quotation.priceListId,
  billingCadence: quotation.billingCadence,
  serviceStartsOn: quotation.serviceStartsOn,
  offeredFrom: quotation.offeredFrom,
  offeredTo: quotation.offeredTo,
  notes: quotation.notes,
  sentAt: quotation.sentAt,
  sentBy: quotation.sentBy,
  sentTo: quotation.sentTo,
  messageId: quotation.messageId,
  acceptedBy: quotation.acceptedBy,
  acceptedOn: quotation.acceptedOn,
  acceptanceChannel: quotation.acceptanceChannel,
  acceptanceRecordedBy: quotation.acceptanceRecordedBy,
  customerId: quotation.customerId,
  agreementId: quotation.agreementId,
  closedReason: quotation.closedReason,
  createdAt: quotation.createdAt,
  updatedAt: quotation.updatedAt,
}
export type QuotationRow = Pick<typeof quotation.$inferSelect, keyof typeof quotationColumns>

export const lineColumns = {
  id: quotationLine.id,
  quotationId: quotationLine.quotationId,
  position: quotationLine.position,
  productId: quotationLine.productId,
  quantity: quotationLine.quantity,
  propertyId: quotationLine.propertyId,
  sharedCollectionPointId: quotationLine.sharedCollectionPointId,
  note: quotationLine.note,
  unitPriceMinor: quotationLine.unitPriceMinor,
  netMinor: quotationLine.netMinor,
  vatPercent: quotationLine.vatPercent,
  vatMinor: quotationLine.vatMinor,
  blockReason: quotationLine.blockReason,
  priceListId: quotationLine.priceListId,
  pricedOn: quotationLine.pricedOn,
  planningAreaId: quotationLine.planningAreaId,
  priceListRowId: quotationLine.priceListRowId,
  matched: quotationLine.matched,
}
export type LineRow = Pick<typeof quotationLine.$inferSelect, keyof typeof lineColumns>

export const lineOf = ({ quotationId: _quotation, ...row }: LineRow): QuotationLine => row

export const quotationOf = (row: QuotationRow, lines: readonly LineRow[]): Quotation => {
  const { offeredFrom, offeredTo, sentAt, createdAt, updatedAt, ...rest } = row
  return {
    ...rest,
    validFrom: offeredFrom,
    validTo: offeredTo,
    sentAt: instantOf(sentAt),
    lines: lines.map(lineOf),
    totals: quotationTotals(lines),
    ...stampsOf({ createdAt, updatedAt }),
  }
}

/** The lines of each quotation named, in position order. */
export async function linesOf(tx: Tx, companyId: string, quotationIds: readonly string[]): Promise<Map<string, LineRow[]>> {
  const byQuotation = new Map<string, LineRow[]>(quotationIds.map((id) => [id, []]))
  if (quotationIds.length === 0) return byQuotation
  const rows = await tx
    .select(lineColumns)
    .from(quotationLine)
    .where(and(eq(quotationLine.companyId, companyId), inArray(quotationLine.quotationId, [...quotationIds])))
    .orderBy(asc(quotationLine.quotationId), asc(quotationLine.position))
  for (const row of rows) byQuotation.get(row.quotationId)?.push(row)
  return byQuotation
}
