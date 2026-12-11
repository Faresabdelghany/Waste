// Refunds of a payer's credit (#429, the follow-up of #291 C6): money the
// office paid back, recorded as it went out. `GET /refunds` lists them, `GET
// /refunds/:id` reads one, `POST /refunds` records one, `POST
// /refunds/:id/reverse` undoes a wrong one, and `GET /customers/:id/refundable`
// reads a payer's sources of credit with what each holds to refund. The
// system records that a refund was paid; it never moves money itself.
//
// A refund is a ledger row of its own, never an edit of the payment: every
// payment read stays money that came in. It draws on exactly one source the
// office names — a payment's remainder, neither allocated nor refunded, or
// what a credit note leaves owing once its invoice is paid — and at most what
// that source holds (@waste/domain/finance/refunds), read under the same row
// locks an allocation takes: the project's, then, for a credit note, the run
// that issued its invoice, which a credit note against it takes too. The
// refund's number (`RF-7`), from its own rows under the company's row last,
// after the run's, the order issuing a credit note takes them. A reversal is
// a negative row naming the refund, once, with no number of its own; a refund
// a bank line paid out (routes/payments.ts, `POST /payments/bank-lines`) is
// not reversed, since the money is gone.
//
// The grant is `commercial.payments`, `view` to read and `create` to record or
// reverse. A refund's `payee_name`, `payee_account` and `note`, and its bank
// line's `reference` and `line_text`, are personal data the GDPR slice keeps
// and erases with the customer's (#381).
import { Page } from "@waste/contracts/pagination"
import { CustomerRefundable, Refund, RefundCreate, RefundListQuery, type RefundableSource } from "@waste/contracts/refunds"
import type { ProblemFieldError } from "@waste/contracts/problem"
import type { Tx } from "@waste/db/client"
import { lockRow, nextNumberOf, refuseDuplicate } from "@waste/db/commands/shared"
import { customer } from "@waste/db/schema/customers"
import { billingRun, invoice, payment, paymentAllocation, refund, refundBankLine } from "@waste/db/schema/finance"
import { project } from "@waste/db/schema/organisation"
import { projectToday } from "@waste/db/query/project-clock"
import { invoiceColumns, labelOf, type InvoiceRow } from "@waste/db/shapes/invoices"
import { creditNoteRefundable, paymentRefundable, refundStatus } from "@waste/domain/finance/refunds"
import { refundLabel } from "@waste/domain/numbering"
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, sum } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { newId } from "@waste/db/ids"

import type { Principal } from "../auth/principal"
import { inProjects, requireProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem, invalidRequest, problem } from "../problem"
import { scoped } from "../scoped"
import { invoiceScope } from "./billing-shapes"
import { amountText, creditOfInvoices } from "./credit"
import { noSuchCustomer } from "./customer-writes"
import { requireCustomer } from "./references"

const MODULE = "commercial.payments"

/** What a body naming a payment outside the caller's projects is told, at `paymentId`. */
export const NOT_A_PAYMENT = "Not a payment of the projects this account works in"

/** What a body naming a credit note outside the caller's projects is told, at `creditNoteId`. */
export const NOT_A_CREDIT_NOTE = "Not a credit note of the projects this account works in"

/** What a body naming an invoice as a credit note is told, at `creditNoteId`. */
export const AN_INVOICE_IS_NOT_REFUNDED = "An invoice is not refunded; name its credit note, or the payment"

/** What a refund paid out before the money it draws on was there is told, at `refundedOn`. */
export const notBefore = (day: string): string => `Not before ${day}, the day of the payment or credit note it draws on`

/** What a refund recorded ahead of its paying out is told, at `refundedOn`. */
export const notAfter = (today: string): string => `Not after ${today}: a refund is recorded once it is paid out`

/** What a refund of more than a payment holds is told. */
export const paymentHoldsOnly = (minor: number, currency: string): string => `Only ${amountText(minor, currency)} of the payment remains to refund`

/** What a refund of more than a credit note holds is told. */
export const creditNoteHoldsOnly = (label: string, minor: number, currency: string): string => `Credit note ${label} leaves only ${amountText(minor, currency)} to refund`

/** What a second reversal of one refund is told. */
export const REFUND_ALREADY_REVERSED = "This refund is reversed already"

/** What a reversal of a refund a bank line paid out is told. */
export const PAID_OUT_IS_NOT_REVERSED = "A bank statement shows this refund paid out; it is not reversed"

const RefundPage = Page(Refund)

const reversal = alias(refund, "reversal")

/** Every refund is read through here: its row, its reversal and the bank line that paid it out, each at most one, so a page, a read and a command's answer say the same. */
function refundsFrom(tx: Tx) {
  return tx
    .select({
      id: refund.id,
      recordedAt: refund.recordedAt,
      projectId: refund.projectId,
      number: refund.number,
      customerId: refund.customerId,
      amountMinor: refund.amountMinor,
      currency: refund.currency,
      refundedOn: refund.refundedOn,
      paymentId: refund.paymentId,
      creditNoteId: refund.creditNoteId,
      reason: refund.reason,
      note: refund.note,
      payeeName: refund.payeeName,
      payeeAccount: refund.payeeAccount,
      recordedBy: refund.recordedBy,
      reversalId: reversal.id,
      reversalRecordedAt: reversal.recordedAt,
      reversalRefundedOn: reversal.refundedOn,
      reversalRecordedBy: reversal.recordedBy,
      paidOutOn: refundBankLine.bookedOn,
    })
    .from(refund)
    .leftJoin(reversal, and(eq(reversal.companyId, refund.companyId), eq(reversal.reversesRefundId, refund.id)))
    .leftJoin(refundBankLine, and(eq(refundBankLine.companyId, refund.companyId), eq(refundBankLine.refundId, refund.id)))
}

type RefundRow = Awaited<ReturnType<typeof refundsFrom>>[number]

// A reversal is read on the refund it undoes, never on its own: the family is the numbered rows.
const { find: findRefund, get: getRefund, list: listRefunds } = scoped(refund, { noun: "refund", reach: "projects", also: isNotNull(refund.number), read: (tx) => refundsFrom(tx) })

function refundOf(row: RefundRow): Refund {
  const number = row.number ?? 0
  return {
    id: row.id,
    recordedAt: row.recordedAt.toISOString(),
    projectId: row.projectId,
    number,
    label: refundLabel(number),
    customerId: row.customerId,
    amountMinor: row.amountMinor,
    currency: row.currency,
    refundedOn: row.refundedOn,
    source: row.paymentId !== null ? "payment" : "credit-note",
    paymentId: row.paymentId,
    creditNoteId: row.creditNoteId,
    reason: row.reason,
    note: row.note,
    payeeName: row.payeeName,
    payeeAccount: row.payeeAccount,
    recordedBy: row.recordedBy,
    status: refundStatus({ reversed: row.reversalId !== null, paidOutOn: row.paidOutOn }),
    paidOutOn: row.paidOutOn,
    reversal:
      row.reversalId === null || row.reversalRecordedAt === null || row.reversalRefundedOn === null
        ? null
        : { id: row.reversalId, recordedAt: row.reversalRecordedAt.toISOString(), refundedOn: row.reversalRefundedOn, recordedBy: row.reversalRecordedBy },
  }
}

/** The refund as the caller reads it: what every command answers. */
async function refundRead(tx: Tx, principal: Principal, id: string): Promise<Refund> {
  const row = await findRefund(tx, principal, id)
  if (row === undefined) throw new Error(`refund ${id} was written in this request and is not read back`)
  return refundOf(row)
}

/** The source a body names, as a refund takes it: where it is, whose, in what currency and from which day. */
type Source =
  | { kind: "payment"; id: string; projectId: string; customerId: string | null; currency: string; on: string; amountMinor: number }
  | { kind: "credit-note"; id: string; projectId: string; customerId: string; currency: string; on: string; label: string; grossMinor: number; invoice: InvoiceRow }

/** What each source holds to refund, read now: under the locks a command takes, or as a read sees it. */
async function paymentsHold(tx: Tx, companyId: string, payments: readonly { id: string; amountMinor: number }[]): Promise<Map<string, number>> {
  const ids = payments.map((row) => row.id)
  if (ids.length === 0) return new Map()
  const [allocated, refunded] = await Promise.all([
    tx
      .select({ id: paymentAllocation.paymentId, amountMinor: sum(paymentAllocation.amountMinor).mapWith(Number) })
      .from(paymentAllocation)
      .where(and(eq(paymentAllocation.companyId, companyId), inArray(paymentAllocation.paymentId, ids)))
      .groupBy(paymentAllocation.paymentId),
    tx
      .select({ id: refund.paymentId, amountMinor: sum(refund.amountMinor).mapWith(Number) })
      .from(refund)
      .where(and(eq(refund.companyId, companyId), inArray(refund.paymentId, ids)))
      .groupBy(refund.paymentId),
  ])
  const allocatedBy = new Map(allocated.map((row) => [row.id, row.amountMinor]))
  const refundedBy = new Map(refunded.map((row) => [row.id ?? "", row.amountMinor]))
  return new Map(payments.map((row) => [row.id, paymentRefundable({ amountMinor: row.amountMinor, allocatedMinor: allocatedBy.get(row.id) ?? 0, refundedMinor: refundedBy.get(row.id) ?? 0 })]))
}

async function creditNotesHold(tx: Tx, companyId: string, creditNotes: readonly { id: string; creditsInvoiceId: string | null; grossMinor: number }[]): Promise<Map<string, number>> {
  const credits = await creditOfInvoices(
    tx,
    companyId,
    creditNotes.flatMap((row) => (row.creditsInvoiceId === null ? [] : [row.creditsInvoiceId])),
  )
  return new Map(
    creditNotes.map((row) => {
      const credit = row.creditsInvoiceId === null ? undefined : credits.get(row.creditsInvoiceId)
      const holds =
        credit === undefined
          ? 0
          : creditNoteRefundable({ invoice: credit, refundedOnInvoiceMinor: credit.refundedMinor, creditNoteGrossMinor: row.grossMinor, refundedOnCreditNoteMinor: credit.refundedByCreditNote.get(row.id) ?? 0 })
      return [row.id, holds]
    }),
  )
}

/** The source a body names, or a 400 at the field naming it. */
async function sourceOf(tx: Tx, principal: Principal, body: RefundCreate): Promise<Source> {
  if (body.paymentId !== undefined) {
    const [row] = await tx
      .select({ id: payment.id, projectId: payment.projectId, customerId: payment.customerId, currency: payment.currency, paidOn: payment.paidOn, amountMinor: payment.amountMinor })
      .from(payment)
      .where(and(eq(payment.companyId, principal.companyId), inProjects(payment.projectId, principal), eq(payment.id, body.paymentId)))
      .limit(1)
    if (row === undefined) throw invalidRequest("body", [{ path: "paymentId", message: NOT_A_PAYMENT }])
    return { kind: "payment", id: row.id, projectId: row.projectId, customerId: row.customerId, currency: row.currency, on: row.paidOn, amountMinor: row.amountMinor }
  }
  const id = body.creditNoteId ?? ""
  const [row] = await tx
    .select(invoiceColumns)
    .from(invoice)
    .where(and(invoiceScope(principal), eq(invoice.id, id)))
    .limit(1)
  if (row === undefined) throw invalidRequest("body", [{ path: "creditNoteId", message: NOT_A_CREDIT_NOTE }])
  if (row.kind !== "credit-note" || row.creditsInvoiceId === null) throw invalidRequest("body", [{ path: "creditNoteId", message: AN_INVOICE_IS_NOT_REFUNDED }])
  const [credited] = await tx
    .select(invoiceColumns)
    .from(invoice)
    .where(and(eq(invoice.companyId, principal.companyId), eq(invoice.id, row.creditsInvoiceId)))
    .limit(1)
  if (credited === undefined) throw new Error(`credit note ${row.id} names invoice ${row.creditsInvoiceId}, which is not read`)
  return { kind: "credit-note", id: row.id, projectId: row.projectId, customerId: row.customerId, currency: row.currency, on: row.issuedOn, label: labelOf(row), grossMinor: row.grossMinor, invoice: credited }
}

export function refundRoutes(deps: RouteDeps) {
  const { now } = deps

  return routes(deps)
    .get(
      "/refunds",
      {
        operationId: "listRefunds",
        summary: "The refunds of the caller's projects",
        description:
          "One page of refunds, oldest first, from the projects the caller works in, each with its source, its status — `recorded`, `paid-out` once a bank statement's outgoing line names it, or `reversed` — and its reversal riding on it. `projectId` narrows it to one of those projects; `customerId` to one payer's, held to a customer of this company (400 on the query); `paymentId` and `creditNoteId` to the refunds drawn on one source; `outstanding=true` to those neither paid out nor reversed; `from` and `to` a window over `refundedOn`, both inclusive. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: RefundListQuery,
        invalid: ["a filter is malformed", "the window runs backwards", "`projectId` is not a project this account works in", "`customerId` is not a customer of this company"],
        responses: {
          200: describeJson("One page of refunds.", RefundPage),
        },
      },
      async (c) => {
        const { limit, cursor, projectId, customerId, paymentId, creditNoteId, outstanding, from, to } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        if (customerId !== undefined) await requireCustomer(tx, principal.companyId, customerId, "customerId", "query")
        const page = await listRefunds(
          tx,
          principal,
          at,
          projectId === undefined ? undefined : eq(refund.projectId, projectId),
          customerId === undefined ? undefined : eq(refund.customerId, customerId),
          paymentId === undefined ? undefined : eq(refund.paymentId, paymentId),
          creditNoteId === undefined ? undefined : eq(refund.creditNoteId, creditNoteId),
          outstanding === true ? and(isNull(reversal.id), isNull(refundBankLine.id)) : undefined,
          from === undefined ? undefined : gte(refund.refundedOn, from),
          to === undefined ? undefined : lte(refund.refundedOn, to),
        )
        return c.json(mapPage(page, refundOf))
      },
    )
    .get(
      "/refunds/:id",
      {
        operationId: "getRefund",
        summary: "One refund",
        description: "One refund of a project the caller works in, with its source, its status, the day a bank line paid it out and its reversal. A reversal is read on the refund it undoes, not on its own id.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The refund.", Refund),
          404: describeProblem("No refund with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        return c.json(refundOf(await getRefund(c.get("tx"), c.get("principal"), id)))
      },
    )
    .post(
      "/refunds",
      {
        operationId: "createRefund",
        summary: "Record a refund the office paid out",
        description:
          "Records money paid back to a payer: the amount, the day it went out, why, and, where the office keeps them, who it went to and the account. It draws on exactly one source, named: `paymentId`, a payment of the caller's projects (400 at `paymentId`), for what it has neither allocated nor refunded; or `creditNoteId`, a credit note of those projects (400 at `creditNoteId`; an invoice is refused there too), for what it leaves owing once its invoice is paid — what the invoice's payments put on it past what it owes after its credit notes, less what refunds drew on them, and at most the credit note's own amount less its own refunds. Naming neither or both is a 400. The refund takes its project, payer and currency from its source, and is paid out on the source's day or after and on the project's today or before (400 at `refundedOn`). More than the source holds is a 409 (`Only 120.00 DKK of the payment remains to refund`, `Credit note CN-26007189 leaves only 400.00 DKK to refund`). Under the row locks of the project and, for a credit note, of the run that issued its invoice — the locks an allocation and a credit note take — and numbered `RF-<n>` under the company's last. The system records that the money went; it moves none.",
        module: MODULE,
        action: "create",
        body: RefundCreate,
        invalid: ["the body is missing a field, names a member the server owns, names no source or both, a payment or a credit note outside the caller's projects, an invoice as a credit note, a payee account of another shape, or a day before its source's or after the project's today — each at the field that is wrong"],
        responses: {
          201: describeCreated("The refund; read at `/refunds/{id}`.", Refund),
          409: describeProblem("The amount is more than the source holds to refund; the detail says how much it holds."),
        },
      },
      async (c) => {
        const body: RefundCreate = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const { companyId } = principal
        const source = await sourceOf(tx, principal, body)
        const today = await projectToday(tx, { companyId, projectId: source.projectId }, now)()
        const errors: ProblemFieldError[] = []
        if (body.refundedOn < source.on) errors.push({ path: "refundedOn", message: notBefore(source.on) })
        if (body.refundedOn > today) errors.push({ path: "refundedOn", message: notAfter(today) })
        if (errors.length > 0) throw invalidRequest("body", errors)
        await lockRow(tx, project, { companyId, id: source.projectId })
        if (source.kind === "credit-note" && source.invoice.billingRunId !== null) await lockRow(tx, billingRun, { companyId, id: source.invoice.billingRunId })
        // Read under the locks: what the source holds is what other refunds and allocations left it.
        if (source.kind === "payment") {
          const holds = (await paymentsHold(tx, companyId, [source])).get(source.id) ?? 0
          if (body.amountMinor > holds) throw problem(409, { detail: paymentHoldsOnly(holds, source.currency) })
        } else {
          const holds = (await creditNotesHold(tx, companyId, [{ id: source.id, creditsInvoiceId: source.invoice.id, grossMinor: source.grossMinor }])).get(source.id) ?? 0
          if (body.amountMinor > holds) throw problem(409, { detail: creditNoteHoldsOnly(source.label, holds, source.currency) })
        }
        const number = await nextNumberOf(tx, refund, companyId)
        const id = newId()
        await tx.insert(refund).values({
          id,
          companyId,
          projectId: source.projectId,
          number,
          customerId: source.customerId,
          amountMinor: body.amountMinor,
          currency: source.currency,
          refundedOn: body.refundedOn,
          paymentId: source.kind === "payment" ? source.id : null,
          creditNoteId: source.kind === "credit-note" ? source.id : null,
          reason: body.reason,
          note: body.note ?? null,
          payeeName: body.payeeName ?? null,
          payeeAccount: body.payeeAccount ?? null,
          reversesRefundId: null,
          recordedBy: principal.user.id,
        })
        return created(c, "/refunds", await refundRead(tx, principal, id))
      },
    )
    .post(
      "/refunds/:id/reverse",
      {
        operationId: "reverseRefund",
        summary: "Undo a wrong refund",
        description:
          "Appends the negative of a refund, naming it and its source, on the project's today: the source holds that amount again and the payer's statement shows the reversal as a line of its own. A refund is reversed once (409, `This refund is reversed already`), and not once a bank statement shows it paid out (409, `A bank statement shows this refund paid out; it is not reversed`). Answers 201 with the refund, its reversal on it, and no `Location`, like the ledger's commands. Under the project's row lock, which a bank statement's import takes too.",
        module: MODULE,
        action: "create",
        params: IdParam,
        responses: {
          201: describeJson("The refund with its reversal.", Refund),
          404: describeProblem("No refund with that id in the projects this account works in."),
          409: describeProblem("The refund is reversed already, or paid out; the detail says which."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const { companyId } = principal
        const current = await getRefund(tx, principal, id)
        await lockRow(tx, project, { companyId, id: current.projectId })
        // Read again under the lock: a reversal or a bank line may have landed since.
        const locked = (await findRefund(tx, principal, id)) ?? current
        if (locked.reversalId !== null) throw problem(409, { detail: REFUND_ALREADY_REVERSED })
        if (locked.paidOutOn !== null) throw problem(409, { detail: PAID_OUT_IS_NOT_REVERSED })
        const today = await projectToday(tx, { companyId, projectId: current.projectId }, now)()
        await refuseDuplicate({ refund_reverses_refund_id_idx: REFUND_ALREADY_REVERSED }, () =>
          tx.insert(refund).values({
            id: newId(),
            companyId,
            projectId: current.projectId,
            number: null,
            customerId: current.customerId,
            amountMinor: -current.amountMinor,
            currency: current.currency,
            refundedOn: today,
            paymentId: current.paymentId,
            creditNoteId: current.creditNoteId,
            reason: current.reason,
            note: null,
            payeeName: null,
            payeeAccount: null,
            reversesRefundId: current.id,
            recordedBy: principal.user.id,
          }),
        )
        return c.json(await refundRead(tx, principal, id), 201)
      },
    )
    .get(
      "/customers/:id/refundable",
      {
        operationId: "getCustomerRefundable",
        summary: "What a payer's credit holds to refund",
        description:
          "A payer's sources of credit in the projects the caller works in that hold something to refund, oldest first: each payment naming the payer with money neither allocated nor refunded, and each credit note whose invoice was paid past what it owes, with what it leaves to refund. What a source holds here is what `POST /refunds` holds a refund drawn on it to. A payment of nobody's is no payer's credit until it is matched. A customer of another company is a customer that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The payer's sources of credit.", CustomerRefundable),
          404: describeProblem("No customer with that id in this company."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const { companyId } = principal
        const [found] = await tx
          .select({ id: customer.id })
          .from(customer)
          .where(and(eq(customer.companyId, companyId), eq(customer.id, id)))
          .limit(1)
        if (found === undefined) throw noSuchCustomer(id)
        const [payments, creditNotes] = await Promise.all([
          tx
            .select({ id: payment.id, projectId: payment.projectId, reference: payment.reference, paidOn: payment.paidOn, currency: payment.currency, amountMinor: payment.amountMinor })
            .from(payment)
            .where(and(eq(payment.companyId, companyId), inProjects(payment.projectId, principal), eq(payment.customerId, id)))
            .orderBy(asc(payment.id)),
          tx
            .select(invoiceColumns)
            .from(invoice)
            .where(and(invoiceScope(principal), eq(invoice.customerId, id), eq(invoice.kind, "credit-note")))
            .orderBy(asc(invoice.id)),
        ])
        const [paymentHolds, creditNoteHolds] = await Promise.all([paymentsHold(tx, companyId, payments), creditNotesHold(tx, companyId, creditNotes)])
        const sources: RefundableSource[] = [
          ...payments.map((row) => ({ source: "payment" as const, id: row.id, projectId: row.projectId, label: row.reference, on: row.paidOn, currency: row.currency, refundableMinor: paymentHolds.get(row.id) ?? 0 })),
          ...creditNotes.map((row) => ({ source: "credit-note" as const, id: row.id, projectId: row.projectId, label: labelOf(row), on: row.issuedOn, currency: row.currency, refundableMinor: creditNoteHolds.get(row.id) ?? 0 })),
        ]
          .filter((row) => row.refundableMinor > 0)
          .sort((a, b) => a.on.localeCompare(b.on) || a.id.localeCompare(b.id))
        return c.json({ customerId: id, sources } satisfies CustomerRefundable)
      },
    )
}
