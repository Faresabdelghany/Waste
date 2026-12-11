// The dunning sweep's statements (#291 C17), shared by the worker's job and
// any later office door: a project's policy read, the overdue invoices a
// project's sweep reads in id order, and one invoice reminded.
//
// `remindInvoice` takes the lock of the run that issued the invoice — the
// lock a payment and a credit note against it take (routes/payments.ts) — so
// two sweeps on one invoice take turns and the second reads the first's
// reminder; `invoice_reminder_invoice_position_key` is the backstop — and then
// a transaction-scoped advisory lock on its payer in the project, so two
// sweeps over two invoices of one payer take turns too: the legal cap counts
// a payer's fees across its invoices (renteloven § 9 b, stk. 2, 2. and 3.
// pkt.). Under the locks it reads how the invoice stands on the project's day
// and what it was sent, the payer's days in arrears invoice by invoice and
// every reminder sent the payer (`payerArrears`), asks the domain for the
// next reminder, queues its message
// (`queueMessage`, keyed by the reminder's id), appends the reminder and,
// where it charges one, the fee as a `reminder-fee` Billable Event on the
// agreement of the invoice's first line, priced by the policy at no VAT. A
// message the queue refuses — no address, a template made inactive — writes
// nothing, and the next sweep tries again.
import { addDays } from "@waste/domain/days"
import { nextReminder, REMINDER_FEE_VAT_PERCENT, reminderValues, type ArrearsSpan, type PayerArrears, type ReminderStep, type SentReminder } from "@waste/domain/finance/dunning"
import type { Refusal } from "@waste/domain/refusal"
import { and, asc, eq, sql } from "drizzle-orm"

import type { Tx } from "../client"
import type { IdMinter } from "../ids"
import type { Send } from "../jobs"
import { projectTimezone, type Scope } from "../query/project-clock"
import { dunningPolicy, dunningStep } from "../schema/dunning"
import { billableEvent, billingRun, invoice, invoiceLine, invoiceReminder } from "../schema/finance"
import { invoiceColumns, labelOf, standingsOf } from "../shapes/invoices"
import { recordBillableEvent } from "./billable-writes"
import { queueMessage } from "./messaging"
import { advisoryLock, lockRow } from "./shared"

/** A project's policy as the sweep reads it: its first due day, its fee product and its steps in order; null where it has none or no steps. */
export type PolicyRead = { appliesFrom: string; feeProductId: string | null; steps: (ReminderStep & { position: number })[] }

export async function readDunningPolicy(tx: Tx, scope: Scope): Promise<PolicyRead | null> {
  const [policy] = await tx
    .select({ id: dunningPolicy.id, appliesFrom: dunningPolicy.appliesFrom, feeProductId: dunningPolicy.feeProductId })
    .from(dunningPolicy)
    .where(and(eq(dunningPolicy.companyId, scope.companyId), eq(dunningPolicy.projectId, scope.projectId)))
    .limit(1)
  if (policy === undefined) return null
  const steps = await tx
    .select({ position: dunningStep.position, daysOverdue: dunningStep.daysOverdue, templateId: dunningStep.templateId, feeMinor: dunningStep.feeMinor })
    .from(dunningStep)
    .where(and(eq(dunningStep.companyId, scope.companyId), eq(dunningStep.policyId, policy.id)))
    .orderBy(asc(dunningStep.position))
  return steps.length === 0 ? null : { appliesFrom: policy.appliesFrom, feeProductId: policy.feeProductId, steps }
}

/**
 * The project's invoices due a reminder on `today`, after `after` in id
 * order, at most `limit`: due on or after the policy's first day and before
 * today, still owing, and with a next step whose day has come — its days past
 * the due day and its spacing after the last reminder. The domain judges each
 * again under its lock.
 */
export async function overdueInvoices(tx: Tx, scope: Scope, today: string, after: string | null, limit: number): Promise<string[]> {
  const rows = await tx.execute<{ id: string }>(sql`
    select i.id
      from wms.invoice i
      join wms.dunning_policy p on p.company_id = i.company_id and p.project_id = i.project_id
      cross join lateral (
        select count(*)::int as sent, max(r.reminded_on) as last_on
          from wms.invoice_reminder r
         where r.company_id = i.company_id and r.invoice_id = i.id
      ) r
      join wms.dunning_step s on s.company_id = p.company_id and s.policy_id = p.id and s.position = r.sent + 1
      left join wms.dunning_step b on b.company_id = p.company_id and b.policy_id = p.id and b.position = r.sent
     where i.company_id = ${scope.companyId} and i.project_id = ${scope.projectId} and i.kind = 'invoice'
       and i.due_on >= p.applies_from and i.due_on < ${today}::date
       and i.due_on + s.days_overdue <= ${today}::date
       and (r.last_on is null or r.last_on + greatest(s.days_overdue - coalesce(b.days_overdue, 0), 10) <= ${today}::date)
       and i.gross_minor
         + coalesce((select sum(c.gross_minor) from wms.invoice c where c.company_id = i.company_id and c.credits_invoice_id = i.id), 0)
         - coalesce((select sum(a.amount_minor) from wms.payment_allocation a where a.company_id = i.company_id and a.invoice_id = i.id), 0) > 0
       ${after === null ? sql`` : sql`and i.id > ${after}`}
     order by i.id
     limit ${limit}
  `)
  return rows.map((row) => row.id)
}

/**
 * What the sweep knows of a payer on `today` (#291 C17): each of its invoices
 * in the project that fell due before today, in arrears from the day after
 * its due day to the last day money moved on it — a credit note's issue, an
 * allocation's or a reversal's day, which is the later of the payment's day
 * and the day it was recorded — or still in arrears while it owes; and every
 * reminder the payer was sent in the project, with its fee. Reading the last
 * day money moved rather than the day the invoice was first settled can only
 * lengthen a period, which charges fewer fees, never more.
 */
export async function payerArrears(tx: Tx, scope: Scope, payerId: string, today: string): Promise<PayerArrears> {
  const timezone = await projectTimezone(tx, scope.companyId, scope.projectId)
  const rows = await tx.execute<{ due_on: string; outstanding: string; last_on: string | null }>(sql`
    select i.due_on::text as due_on,
           (i.gross_minor + coalesce(c.gross, 0) - coalesce(a.amount, 0))::text as outstanding,
           greatest(c.last_on, a.last_on)::text as last_on
      from wms.invoice i
      left join lateral (
        select sum(c.gross_minor) as gross, max(c.issued_on) as last_on
          from wms.invoice c
         where c.company_id = i.company_id and c.credits_invoice_id = i.id
      ) c on true
      left join lateral (
        select sum(a.amount_minor) as amount, max(greatest(p.paid_on, (a.recorded_at at time zone ${timezone})::date)) as last_on
          from wms.payment_allocation a
          join wms.payment p on p.company_id = a.company_id and p.id = a.payment_id
         where a.company_id = i.company_id and a.invoice_id = i.id
      ) a on true
     where i.company_id = ${scope.companyId} and i.project_id = ${scope.projectId} and i.kind = 'invoice'
       and i.customer_id = ${payerId} and i.due_on < ${today}::date
  `)
  // Settled with no money moved (an invoice of nothing): in arrears on no day.
  const spans: ArrearsSpan[] = rows.map((row) => ({ from: addDays(row.due_on, 1), to: Number(row.outstanding) > 0 ? null : (row.last_on ?? row.due_on) }))
  const reminders = await tx
    .select({ remindedOn: invoiceReminder.remindedOn, feeMinor: invoiceReminder.feeMinor })
    .from(invoiceReminder)
    .innerJoin(invoice, and(eq(invoice.companyId, invoiceReminder.companyId), eq(invoice.id, invoiceReminder.invoiceId)))
    .where(and(eq(invoiceReminder.companyId, scope.companyId), eq(invoiceReminder.projectId, scope.projectId), eq(invoice.customerId, payerId)))
  return { spans, reminders }
}

export type Reminded =
  | { kind: "reminded"; reminderId: string; position: number; feeMinor: number; feeEventId: string | null; messageId: string }
  | { kind: "not-due" }
  | { kind: "refused"; refusal: Refusal }

/** One invoice reminded of its next step on `today`, in `tx`, or why not. */
export async function remindInvoice(
  tx: Tx,
  send: Send,
  input: { scope: Scope; invoiceId: string; today: string; policy: PolicyRead; policyCurrency: string; newId: IdMinter },
): Promise<Reminded> {
  const { scope, today, policy } = input
  const [row] = await tx
    .select(invoiceColumns)
    .from(invoice)
    .where(and(eq(invoice.companyId, scope.companyId), eq(invoice.projectId, scope.projectId), eq(invoice.id, input.invoiceId), eq(invoice.kind, "invoice")))
    .limit(1)
  if (row === undefined || row.billingRunId === null || row.dueOn < policy.appliesFrom) return { kind: "not-due" }
  await lockRow(tx, billingRun, { companyId: scope.companyId, id: row.billingRunId })
  await advisoryLock(tx, `dunning-payer:${scope.companyId}:${scope.projectId}:${row.customerId}`)
  const standing = (await standingsOf(tx, scope.companyId, [row], async () => today)).get(row.id)
  const sent: SentReminder[] = await tx
    .select({ position: invoiceReminder.position, remindedOn: invoiceReminder.remindedOn, feeMinor: invoiceReminder.feeMinor })
    .from(invoiceReminder)
    .where(and(eq(invoiceReminder.companyId, scope.companyId), eq(invoiceReminder.invoiceId, row.id)))
  const owed = { dueOn: row.dueOn, currency: row.currency, outstandingMinor: standing?.outstandingMinor ?? 0 }
  const due = nextReminder({ steps: policy.steps, currency: input.policyCurrency }, owed, sent, today, await payerArrears(tx, scope, row.customerId, today))
  if (due === null) return { kind: "not-due" }

  // The fee goes on the payer's next invoice under the agreement of this invoice's first line; with no fee product, none.
  const [first] = await tx
    .select({ agreementId: billableEvent.agreementId })
    .from(invoiceLine)
    .innerJoin(billableEvent, and(eq(billableEvent.companyId, invoiceLine.companyId), eq(billableEvent.id, invoiceLine.billableEventId)))
    .where(and(eq(invoiceLine.companyId, scope.companyId), eq(invoiceLine.invoiceId, row.id)))
    .orderBy(asc(invoiceLine.position))
    .limit(1)
  const agreementId = first?.agreementId ?? null
  const feeMinor = agreementId !== null && policy.feeProductId !== null ? due.feeMinor : 0

  const reminderId = input.newId()
  const messageId = input.newId()
  const queued = await queueMessage(tx, send, {
    id: messageId,
    companyId: scope.companyId,
    templateId: due.step.templateId,
    customerId: row.customerId,
    contactId: null,
    sourceEventId: reminderId,
    values: reminderValues({ label: labelOf(row), dueOn: row.dueOn, currency: row.currency, outstandingMinor: owed.outstandingMinor }, feeMinor),
  })
  if (queued.kind === "refused") return { kind: "refused", refusal: queued.refusal }
  // A message an earlier, rolled-back attempt queued under this id is not there; one queued for the reminder is, and is the one it names.
  const carried = queued.message.id

  await tx.insert(invoiceReminder).values({
    id: reminderId,
    companyId: scope.companyId,
    projectId: scope.projectId,
    invoiceId: row.id,
    position: due.position,
    remindedOn: today,
    outstandingMinor: owed.outstandingMinor,
    currency: row.currency,
    feeMinor,
    messageId: carried,
  })
  let feeEventId: string | null = null
  if (feeMinor > 0 && agreementId !== null && policy.feeProductId !== null) {
    const { row: fee } = await recordBillableEvent(tx, {
      companyId: scope.companyId,
      projectId: scope.projectId,
      draft: {
        kind: "reminder-fee",
        serviceDate: today,
        agreementId,
        subscriptionId: null,
        productId: policy.feeProductId,
        quantity: 1,
        price: { priceListRowId: null, unitPriceMinor: feeMinor, netMinor: feeMinor, vatPercent: REMINDER_FEE_VAT_PERCENT, vatMinor: 0, currency: row.currency },
        blockReason: null,
        links: { routeId: null, pickupId: null, ticketId: null, reversesEventId: null, proofId: null, visitId: null, unloadId: null, scaleTicketLineId: null, reminderId },
      },
      overrideReason: null,
      note: `Reminder ${due.position} of ${labelOf(row)}`,
      createdBy: null,
      sourceEventId: null,
      newId: input.newId,
    })
    feeEventId = fee.id
  }
  return { kind: "reminded", reminderId, position: due.position, feeMinor, feeEventId, messageId: carried }
}
