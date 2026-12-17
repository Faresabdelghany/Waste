// A closed settlement's statement, issued (#291 C25, #386): the consumer of
// `settlement-closed`, which `POST /settlements/:id/close` emits with the
// settlement as it answered it. The statement is the settlement frozen as
// the self-billing document the provider is told — its lines, its total and
// both parties — numbered in the company's `SB-<n>` series; the API reads it
// (`GET /settlements/:id/statements`) and answers its PDF.
//
// Once per close. The statement carries the event's id, so a redelivery finds
// it and writes nothing; and it is issued only while the settlement is still
// closed by the close the event announced, under the settlement's row lock,
// the lock `reopen` takes: a close undone before the job ran issues nothing,
// and the next close's own event issues the next statement
// (`issueSettlementStatement`, @waste/db/commands/settlement-statements).
//
// It does not start fresh: the closes that waited on the kind's queue before
// it ran are drained at its first start, so every closed settlement still
// standing gets its statement. Booking the statement into an accounting
// system is not done here: the accounting export it was to be handed to was
// removed (#559), and whether the statement is the provider's legal
// self-billing invoice waits on the owner.
import { issueSettlementStatement } from "@waste/db/commands/settlement-statements"
import { withCompany } from "@waste/db/tenant"

import { defineOutboxConsumer, payloadOf, type RelayedEvent } from "../runtime/outbox"
import type { JobContext } from "../runtime/definition"

export type StatementOutcome = { event: string; did: "issued" | "replayed" | "superseded"; statementId: string | null; number: number | null }

export async function issueStatementFor(event: RelayedEvent<"settlement-closed">, { api, log }: Pick<JobContext, "api" | "log">): Promise<StatementOutcome> {
  const closed = payloadOf(event)
  if (closed.closedAt === null) throw new Error(`settlement-closed ${event.id} carries settlement ${closed.id} without its closedAt`)
  const closedAt = closed.closedAt
  const issued = await withCompany(api.db, event.companyId, (tx) => issueSettlementStatement(tx, { companyId: event.companyId, settlementId: closed.id, sourceEventId: event.id, closedAt }))
  const outcome: StatementOutcome = { event: event.id, ...issued }
  log(`finance.issue-settlement-statements: settlement-closed ${event.id} → ${outcome.did}${outcome.number === null ? "" : ` (SB-${outcome.number})`}`)
  return outcome
}

/** The finance entry on `outbox.settlement-closed`; spread into `CONSUMERS` (../jobs.ts). */
export const issueSettlementStatements = defineOutboxConsumer({
  name: "finance",
  kinds: ["settlement-closed"],
  description: "Issues a closed settlement's statement — the settlement frozen as the self-billing document the provider is told, numbered SB-<n> — once per close, and none for a close undone before the job ran.",
  handler: (event, context) => issueStatementFor(event, context),
})
