// A settlement statement on the wire (#291 C25): the ledger's row as the
// API answers it, its label the number under the self-billing prefix and
// `superseded` a reading over the rows — a statement stands while it is the
// latest of its settlement and the settlement is still closed; a reopening
// supersedes it, and so does the next close's statement. Also the input the
// domain's model makes its document of.
import type { SettlementStatement } from "@waste/contracts/settlements"
import { documentLanguageOf } from "@waste/domain/document-text"
import type { SettlementStatementInput } from "@waste/domain/finance/settlement-statement"
import { settlementStatementLabel } from "@waste/domain/numbering"
import type { SettlementStatus } from "@waste/domain/finance/vocabulary"
import { and, desc, eq } from "drizzle-orm"

import type { Tx } from "../client"
import { settlement, settlementStatement } from "../schema/finance"
import { project } from "../schema/organisation"

export const statementColumns = {
  id: settlementStatement.id,
  recordedAt: settlementStatement.recordedAt,
  projectId: settlementStatement.projectId,
  settlementId: settlementStatement.settlementId,
  sourceEventId: settlementStatement.sourceEventId,
  number: settlementStatement.number,
  issuedOn: settlementStatement.issuedOn,
  periodFrom: settlementStatement.periodFrom,
  periodTo: settlementStatement.periodTo,
  currency: settlementStatement.currency,
  lineCount: settlementStatement.lineCount,
  netMinor: settlementStatement.netMinor,
  closedBy: settlementStatement.closedBy,
  parties: settlementStatement.parties,
  lines: settlementStatement.lines,
}

export type StatementRow = Pick<typeof settlementStatement.$inferSelect, keyof typeof statementColumns>

/** Whether a statement still stands: the latest of its settlement while the settlement is closed. */
export const supersededOf = (row: { id: string }, standing: { status: SettlementStatus; latestId: string | null }): boolean => standing.status !== "closed" || standing.latestId !== row.id

/** What a settlement's statements are read against: its status now and its latest statement's id (ids are time-ordered), or null before the first. */
export async function standingOf(tx: Tx, companyId: string, settlementId: string): Promise<{ status: SettlementStatus; latestId: string | null }> {
  const [[row], [latest]] = await Promise.all([
    tx.select({ status: settlement.status }).from(settlement).where(and(eq(settlement.companyId, companyId), eq(settlement.id, settlementId))),
    tx
      .select({ id: settlementStatement.id })
      .from(settlementStatement)
      .where(and(eq(settlementStatement.companyId, companyId), eq(settlementStatement.settlementId, settlementId)))
      .orderBy(desc(settlementStatement.id))
      .limit(1),
  ])
  if (row === undefined) throw new Error(`standingOf: no settlement ${settlementId} under company ${companyId}`)
  return { status: row.status, latestId: latest?.id ?? null }
}

export const statementOf = (row: StatementRow, superseded: boolean): SettlementStatement => ({
  id: row.id,
  recordedAt: row.recordedAt.toISOString(),
  projectId: row.projectId,
  settlementId: row.settlementId,
  number: row.number,
  label: settlementStatementLabel(row.number),
  issuedOn: row.issuedOn,
  periodFrom: row.periodFrom,
  periodTo: row.periodTo,
  currency: row.currency,
  lineCount: row.lineCount,
  netMinor: row.netMinor,
  closedBy: row.closedBy,
  sourceEventId: row.sourceEventId,
  superseded,
  parties: row.parties,
  lines: row.lines,
})

/** The rows one statement's document is rendered from: the frozen row and its project's language now, as an invoice's is. */
export async function statementDocumentInputOf(tx: Tx, companyId: string, row: StatementRow): Promise<SettlementStatementInput> {
  const [scope] = await tx.select({ language: project.language }).from(project).where(and(eq(project.companyId, companyId), eq(project.id, row.projectId)))
  if (scope === undefined) throw new Error(`statementDocumentInputOf: ${settlementStatementLabel(row.number)} has no project under company ${companyId}`)
  return {
    label: settlementStatementLabel(row.number),
    language: documentLanguageOf(scope.language),
    currency: row.currency,
    issuedOn: row.issuedOn,
    periodFrom: row.periodFrom,
    periodTo: row.periodTo,
    netMinor: row.netMinor,
    lines: row.lines,
    parties: row.parties,
  }
}
