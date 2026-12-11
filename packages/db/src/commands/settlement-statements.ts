// A closed settlement's statement, issued (#291 C25, #386): what the worker's
// consumer of `settlement-closed` writes, once per close. The statement is
// the document the provider is told, so it is frozen here rather than
// rendered from the settlement as it stands: a reopening and a recalculation
// replace the lines whole, and the provider or the company may be renamed,
// while a statement issued must read the same for as long as anyone reads it.
//
// Under the settlement's row lock, the lock `close` and `reopen` take, so a
// reopening and an issue take turns: the statement is issued only while the
// settlement is still closed by the close the event announced (its
// `closedAt`); a close undone before the consumer reached it issues nothing,
// and the next close's event issues the next statement. Read under the same
// lock, the event's own statement answers a redelivery (`source_event_id`,
// once per company). The number is the company's self-billing series, kept
// by the rows and taken under the company's row lock (`nextNumberOf`), so the
// series is unbroken and a statement rolled back takes its number with it.
//
// The parties are read as they stand when the statement is issued — a moment
// after the close — as an invoice's are at issue (#291 C5); the lines are the
// settlement's, each with its event's day and its product's invoice name, a
// reversal and a weight charge marked for the document to say so.
import type { SettlementStatementLine, SettlementStatementParties } from "@waste/domain/finance/settlement-statement"
import { addDays } from "@waste/domain/days"
import { and, asc, eq, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import type { Tx } from "../client"
import { newId } from "../ids"
import { projectToday } from "../query/project-clock"
import { product } from "../schema/catalogue"
import { billableEvent, serviceArea, serviceAreaAssignment, settlement, settlementLine, settlementStatement } from "../schema/finance"
import { company, serviceProvider } from "../schema/organisation"
import { periodEnd, settlementsFrom } from "../shapes/settlements"
import { lockRow, nextNumberOf } from "./shared"

export type StatementIssue = {
  companyId: string
  settlementId: string
  /** The `settlement-closed` event the statement is issued from. */
  sourceEventId: string
  /** The close the event announced, as its payload carries it. */
  closedAt: string
}

export type StatementIssued =
  | { did: "issued" | "replayed"; statementId: string; number: number }
  /** The settlement is no longer closed by that close: reopened since, and perhaps closed again under another event. */
  | { did: "superseded"; statementId: null; number: null }

/** The settlement's lines as the statement freezes them, in event order: each event's day, its product's invoice name (its name where it has none), and a reversal's product and kilograms read through the event it undoes. */
async function frozenLines(tx: Tx, companyId: string, settlementId: string): Promise<SettlementStatementLine[]> {
  const original = alias(billableEvent, "original")
  const rows = await tx
    .select({
      billableEventId: settlementLine.billableEventId,
      description: sql<string | null>`coalesce(${product.invoiceName}, ${product.name})`,
      kind: billableEvent.kind,
      serviceDate: billableEvent.serviceDate,
      quantity: settlementLine.quantity,
      unitPriceMinor: settlementLine.unitPriceMinor,
      netMinor: settlementLine.netMinor,
      weightKg: sql<number | null>`coalesce(${billableEvent.weightKg}, ${original.weightKg})`,
    })
    .from(settlementLine)
    .innerJoin(billableEvent, and(eq(billableEvent.companyId, settlementLine.companyId), eq(billableEvent.id, settlementLine.billableEventId)))
    .leftJoin(original, and(eq(original.companyId, billableEvent.companyId), eq(original.id, billableEvent.reversesEventId)))
    .leftJoin(product, and(eq(product.companyId, billableEvent.companyId), eq(product.id, sql`coalesce(${billableEvent.productId}, ${original.productId})`)))
    .where(and(eq(settlementLine.companyId, companyId), eq(settlementLine.settlementId, settlementId)))
    .orderBy(asc(settlementLine.billableEventId))
  return rows.map((row) => {
    // `close` refuses an unpriced line, so a closed settlement's line is priced: a null here is a broken invariant.
    if (row.unitPriceMinor === null || row.netMinor === null) throw new Error(`settlement ${settlementId} is closed with the unpriced line of event ${row.billableEventId}`)
    return {
      billableEventId: row.billableEventId,
      description: row.description ?? row.kind,
      serviceDate: row.serviceDate,
      quantity: row.quantity,
      unitPriceMinor: row.unitPriceMinor,
      netMinor: row.netMinor,
      reversal: row.kind === "reversal",
      weightKg: row.weightKg === null ? null : Number(row.weightKg),
    }
  })
}

/** The provider, the company and the award as they stand now. */
async function partiesOf(tx: Tx, companyId: string, serviceAreaAssignmentId: string): Promise<SettlementStatementParties> {
  const [row] = await tx
    .select({
      providerName: serviceProvider.legalName,
      providerRegistration: serviceProvider.registrationNumber,
      providerCountry: serviceProvider.country,
      companyName: company.legalName,
      companyRegistration: company.registrationNumber,
      companyVat: company.vatNumber,
      companyAddress: company.postalAddress,
      areaCode: serviceArea.code,
      areaName: serviceArea.name,
    })
    .from(serviceAreaAssignment)
    .innerJoin(serviceProvider, and(eq(serviceProvider.companyId, serviceAreaAssignment.companyId), eq(serviceProvider.id, serviceAreaAssignment.serviceProviderId)))
    .innerJoin(serviceArea, and(eq(serviceArea.companyId, serviceAreaAssignment.companyId), eq(serviceArea.id, serviceAreaAssignment.serviceAreaId)))
    .innerJoin(company, eq(company.id, serviceAreaAssignment.companyId))
    .where(and(eq(serviceAreaAssignment.companyId, companyId), eq(serviceAreaAssignment.id, serviceAreaAssignmentId)))
  if (row === undefined) throw new Error(`no service area assignment ${serviceAreaAssignmentId} under company ${companyId}`)
  return {
    provider: { legalName: row.providerName, registrationNumber: row.providerRegistration, country: row.providerCountry },
    company: { legalName: row.companyName, registrationNumber: row.companyRegistration, vatNumber: row.companyVat, postalAddress: row.companyAddress },
    serviceArea: { code: row.areaCode, name: row.areaName },
  }
}

/** Issues the statement of the close an event announced, once; nothing where the settlement has been reopened since. */
export async function issueSettlementStatement(tx: Tx, issue: StatementIssue): Promise<StatementIssued> {
  const { companyId, settlementId, sourceEventId } = issue
  await lockRow(tx, settlement, { companyId, id: settlementId })
  const [written] = await tx
    .select({ id: settlementStatement.id, number: settlementStatement.number })
    .from(settlementStatement)
    .where(and(eq(settlementStatement.companyId, companyId), eq(settlementStatement.sourceEventId, sourceEventId)))
  if (written !== undefined) return { did: "replayed", statementId: written.id, number: written.number }

  const [current] = await settlementsFrom(tx).where(and(eq(settlement.companyId, companyId), eq(settlement.id, settlementId)))
  if (current === undefined) throw new Error(`settlement-closed ${sourceEventId} names settlement ${settlementId}, which is not in company ${companyId}`)
  if (current.status !== "closed" || current.closedAt === null || current.closedBy === null || current.closedAt.toISOString() !== new Date(issue.closedAt).toISOString()) {
    return { did: "superseded", statementId: null, number: null }
  }

  const [lines, parties, issuedOn] = await Promise.all([
    frozenLines(tx, companyId, settlementId),
    partiesOf(tx, companyId, current.serviceAreaAssignmentId),
    projectToday(tx, { companyId, projectId: current.projectId }, () => current.closedAt as Date)(),
  ])
  const net = lines.reduce((sum, line) => sum + line.netMinor, 0)
  if (lines.length !== current.lineCount || net !== current.netMinor) {
    throw new Error(`settlement ${settlementId} is closed with ${current.lineCount} lines netting ${current.netMinor}, and its lines are ${lines.length} netting ${net}`)
  }
  const number = await nextNumberOf(tx, settlementStatement, companyId)
  const id = newId()
  await tx.insert(settlementStatement).values({
    id,
    companyId,
    projectId: current.projectId,
    settlementId,
    sourceEventId,
    number,
    issuedOn,
    periodFrom: current.validFrom,
    periodTo: addDays(periodEnd(current), -1),
    currency: current.currency,
    lineCount: lines.length,
    netMinor: net,
    closedBy: current.closedBy,
    parties,
    lines,
  })
  return { did: "issued", statementId: id, number }
}
