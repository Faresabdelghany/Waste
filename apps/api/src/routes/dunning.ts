// Dunning (#291 C17): a project's payment reminder policy, read and replaced
// whole, and the reminders an invoice was sent.
//
// `GET /projects/:id/dunning-policy` reads the policy with the legal cap of
// the project's currency, and `PUT` replaces it, under `configure.finance`,
// the module the project's finance settings are written under. A project
// with no policy, or with no steps, reminds nobody and charges nothing: off
// is the default (the coordinator's on #379). The worker's sweep
// (apps/worker/src/finance/dunning.ts) reads the policy each morning on the
// project's clock and sends what it says through the messaging door.
//
// The body is judged in the project's currency (400, by path): the steps at
// least ten days apart, each fee within the cap the domain names for the
// currency (`@waste/domain/finance/dunning`, renteloven § 9 b for DKK) and
// no fee where no cap is known, a fee product wherever a fee is charged. Each
// template is the project's (400), for billing (400: a reminder is about the
// customer's account, sent whatever their consent to service messages),
// names no value a reminder does not fill (400) and is active (409); the fee
// product is the project's (400), active (409) and at 0 % VAT (400), since a
// reminder fee is compensation and not a supply. `appliesFrom` is the first
// due day the policy reminds: absent, it keeps the policy's own day while the
// policy has steps, and is today on the project's clock when the policy is
// switched on, so switching it on does not remind the project's history.
//
// The steps are written in place by position under an advisory lock on the
// policy, so the audit log reads one row's history per step.
import { DunningPolicy, DunningPolicyPut, InvoiceReminders } from "@waste/contracts/dunning"
import type { Tx } from "@waste/db/client"
import { templateInactive } from "@waste/db/commands/messaging"
import { advisoryLock } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { projectCurrency, projectToday } from "@waste/db/query/project-clock"
import { product } from "@waste/db/schema/catalogue"
import { dunningPolicy, dunningStep } from "@waste/db/schema/dunning"
import { billableEvent, invoiceReminder } from "@waste/db/schema/finance"
import { messageTemplate } from "@waste/db/schema/messaging"
import { dunningPolicyIssues, REMINDER_FEE_VAT_PERCENT, reminderFeeCapOf, unfilledByReminder } from "@waste/domain/finance/dunning"
import { ACTIVE_TEMPLATE_STATUSES } from "@waste/domain/messaging/vocabulary"
import { OFFERED_PRODUCT_STATUSES } from "@waste/domain/registry/vocabulary"
import { refuseUnless } from "@waste/domain/status-gates"
import { and, asc, eq, gt, inArray } from "drizzle-orm"

import { requireOwnProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { describeJson, IdParam, routes } from "../operation"
import { describeProblem, invalidRequest } from "../problem"
import { getInvoice } from "./billing-shapes"

const MODULE = "configure.finance"

/** What a step naming a template that is not the project's is told. */
export const PICK_A_PROJECT_TEMPLATE = "Pick a message template of this project"
/** What a step naming a service template is told. */
export const A_BILLING_TEMPLATE = "A payment reminder is a billing message: pick a template for billing"
/** What a step naming a template with a value a reminder does not fill is told. */
export const notFilledByReminder = (template: string, names: readonly string[]) => `The template ${template} names ${names.map((name) => `{{${name}}}`).join(", ")}, which a payment reminder does not fill`
/** What a fee product that is not the project's is told. */
export const PICK_A_PROJECT_PRODUCT = "Pick a product of this project"
/** What a fee product with VAT is told. */
export const A_FEE_HAS_NO_VAT = `A reminder fee is not subject to VAT: pick a product at ${REMINDER_FEE_VAT_PERCENT} % VAT`
/** What an inactive fee product is told. */
export const productInactive = (name: string) => `The product ${name} is not active; make it active, or pick another`

type Body = DunningPolicyPut
type StepRow = { id: string; position: number; daysOverdue: number; templateId: string; feeMinor: number }
const stepColumns = { id: dunningStep.id, position: dunningStep.position, daysOverdue: dunningStep.daysOverdue, templateId: dunningStep.templateId, feeMinor: dunningStep.feeMinor }

async function policyRowOf(tx: Tx, companyId: string, projectId: string) {
  const [row] = await tx
    .select({ id: dunningPolicy.id, appliesFrom: dunningPolicy.appliesFrom, feeProductId: dunningPolicy.feeProductId })
    .from(dunningPolicy)
    .where(and(eq(dunningPolicy.companyId, companyId), eq(dunningPolicy.projectId, projectId)))
    .limit(1)
  return row
}

async function stepsOf(tx: Tx, companyId: string, policyId: string): Promise<StepRow[]> {
  return await tx
    .select(stepColumns)
    .from(dunningStep)
    .where(and(eq(dunningStep.companyId, companyId), eq(dunningStep.policyId, policyId)))
    .orderBy(asc(dunningStep.position))
}

async function readPolicy(tx: Tx, companyId: string, projectId: string): Promise<DunningPolicy> {
  const currency = await projectCurrency(tx, companyId, projectId)
  const row = await policyRowOf(tx, companyId, projectId)
  const steps = row === undefined ? [] : await stepsOf(tx, companyId, row.id)
  return {
    projectId,
    appliesFrom: row?.appliesFrom ?? null,
    feeProductId: row?.feeProductId ?? null,
    steps: steps.map(({ id: _id, ...step }) => step),
    feeCap: reminderFeeCapOf(currency),
  }
}

async function requireTemplates(tx: Tx, companyId: string, projectId: string, steps: Body["steps"]): Promise<void> {
  const ids = [...new Set(steps.map((step) => step.templateId))]
  if (ids.length === 0) return
  const found = new Map(
    (
      await tx
        .select({ id: messageTemplate.id, name: messageTemplate.name, purpose: messageTemplate.purpose, status: messageTemplate.status, subject: messageTemplate.subject, body: messageTemplate.body })
        .from(messageTemplate)
        .where(and(eq(messageTemplate.companyId, companyId), eq(messageTemplate.projectId, projectId), inArray(messageTemplate.id, ids)))
    ).map((row) => [row.id, row]),
  )
  const issues = steps.flatMap((step, index) => {
    const template = found.get(step.templateId)
    const path = `steps.${index}.templateId`
    if (template === undefined) return [{ path, message: PICK_A_PROJECT_TEMPLATE }]
    if (template.purpose !== "billing") return [{ path, message: A_BILLING_TEMPLATE }]
    const unfilled = [...new Set([...unfilledByReminder(template.subject ?? ""), ...unfilledByReminder(template.body)])]
    if (unfilled.length > 0) return [{ path, message: notFilledByReminder(template.name, unfilled) }]
    return []
  })
  if (issues.length > 0) throw invalidRequest("body", issues)
  for (const template of found.values()) refuseUnless(template.status, ACTIVE_TEMPLATE_STATUSES, templateInactive(template.name))
}

async function requireFeeProduct(tx: Tx, companyId: string, projectId: string, productId: string | null): Promise<void> {
  if (productId === null) return
  const [row] = await tx
    .select({ name: product.name, status: product.status, vatPercent: product.vatPercent })
    .from(product)
    .where(and(eq(product.companyId, companyId), eq(product.projectId, projectId), eq(product.id, productId)))
    .limit(1)
  if (row === undefined) throw invalidRequest("body", [{ path: "feeProductId", message: PICK_A_PROJECT_PRODUCT }])
  if (row.vatPercent !== REMINDER_FEE_VAT_PERCENT) throw invalidRequest("body", [{ path: "feeProductId", message: A_FEE_HAS_NO_VAT }])
  refuseUnless(row.status, OFFERED_PRODUCT_STATUSES, productInactive(row.name))
}

export function dunningRoutes(deps: RouteDeps) {
  const { now } = deps
  return routes(deps)
    .get(
      "/projects/:id/dunning-policy",
      {
        operationId: "getDunningPolicy",
        summary: "A project's payment reminder policy",
        description:
          "The payment reminders the project sends about its overdue invoices (#291 C17): up to three steps, each a number of days past the invoice's due day, a billing template of the project and a fee; the product a fee is invoiced as; the first due day it reminds; and the legal cap the fees are held to in the project's currency, null where none is known and no fee may be charged. A project that never set one answers no steps and reminds nobody.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The project's policy.", DunningPolicy),
          404: describeProblem("No project with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const principal = c.get("principal")
        requireOwnProject(principal, id)
        return c.json(await readPolicy(c.get("tx"), principal.companyId, id))
      },
    )
    .put(
      "/projects/:id/dunning-policy",
      {
        operationId: "putDunningPolicy",
        summary: "Replace a project's payment reminder policy",
        description: `Replaces the whole policy with the body; an empty \`steps\` switches it off. Judged in the project's currency: each step at least ten days after the one before (400 at \`steps.N.daysOverdue\`), each fee within the legal cap (400 at \`steps.N.feeMinor\`) and none where no cap is known, a \`feeProductId\` wherever a fee is charged (400). Each template is the project's (\`${PICK_A_PROJECT_TEMPLATE}\`), for billing (\`${A_BILLING_TEMPLATE}\`), naming no value a reminder does not fill (400) and active (409); the fee product is the project's, at ${REMINDER_FEE_VAT_PERCENT} % VAT (400) and active (409). \`appliesFrom\` absent keeps the policy's day while it has steps and is today on the project's clock when it is switched on. The worker's sweep sends from its next morning on, through the deployment's messaging provider — a log-only sender until one is chosen — and charges each fee as a \`reminder-fee\` Billable Event on the payer's next invoice.`,
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: DunningPolicyPut,
        invalid: ["the body is missing `steps`, names a member it does not own, has steps too close together or a fee above the cap of the project's currency, charges a fee without a fee product, or names a template or a product that is not the project's, a template not for billing or with a value a reminder does not fill, or a product with VAT"],
        responses: {
          200: describeJson("The project's policy as it now stands.", DunningPolicy),
          404: describeProblem("No project with that id in the projects this account works in."),
          409: describeProblem("A template or the fee product named is not active."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        requireOwnProject(principal, id)
        const scope = { companyId: principal.companyId, projectId: id }
        const feeProductId = body.feeProductId ?? null
        const issues = dunningPolicyIssues({ steps: body.steps, feeProductId }, await projectCurrency(tx, scope.companyId, id))
        if (issues.length > 0) throw invalidRequest("body", issues)
        await requireTemplates(tx, scope.companyId, id, body.steps)
        await requireFeeProduct(tx, scope.companyId, id, feeProductId)
        await advisoryLock(tx, `dunning-policy:${scope.companyId}:${id}`)

        const current = await policyRowOf(tx, scope.companyId, id)
        const held = current === undefined ? [] : await stepsOf(tx, scope.companyId, current.id)
        // A policy switched on reminds from today; one already on keeps its day unless the body names another.
        const appliesFrom = body.appliesFrom ?? (current !== undefined && held.length > 0 ? current.appliesFrom : await projectToday(tx, scope, now)())
        let policyId: string
        if (current === undefined) {
          policyId = newId()
          await tx.insert(dunningPolicy).values({ id: policyId, ...scope, appliesFrom, feeProductId })
        } else {
          policyId = current.id
          if (current.appliesFrom !== appliesFrom || current.feeProductId !== feeProductId) {
            await tx.update(dunningPolicy).set({ appliesFrom, feeProductId }).where(and(eq(dunningPolicy.companyId, scope.companyId), eq(dunningPolicy.id, policyId)))
          }
        }
        await tx.delete(dunningStep).where(and(eq(dunningStep.companyId, scope.companyId), eq(dunningStep.policyId, policyId), gt(dunningStep.position, body.steps.length)))
        const byPosition = new Map(held.map((row) => [row.position, row]))
        for (const [index, step] of body.steps.entries()) {
          const position = index + 1
          const before = byPosition.get(position)
          if (before === undefined) {
            await tx.insert(dunningStep).values({ id: newId(), ...scope, policyId, position, ...step })
          } else if (before.daysOverdue !== step.daysOverdue || before.templateId !== step.templateId || before.feeMinor !== step.feeMinor) {
            await tx.update(dunningStep).set(step).where(and(eq(dunningStep.companyId, scope.companyId), eq(dunningStep.id, before.id)))
          }
        }
        return c.json(await readPolicy(tx, scope.companyId, id))
      },
    )
    .get(
      "/invoices/:id/reminders",
      {
        operationId: "listInvoiceReminders",
        summary: "The payment reminders an invoice was sent",
        description:
          "The reminders the project's policy sent about the invoice while it was overdue (#291 C17), in the order they were sent: the step, the day on the project's clock, what the invoice still owed that day, the fee it charged and its `reminder-fee` Billable Event, and the message that carried it, which the delivery log reads. None on an invoice never overdue, or under a project with no policy.",
        module: "commercial.invoices",
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The invoice's reminders.", InvoiceReminders),
          404: describeProblem("No invoice with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getInvoice(tx, principal, id)
        const reminders = await tx
          .select({
            id: invoiceReminder.id,
            recordedAt: invoiceReminder.recordedAt,
            projectId: invoiceReminder.projectId,
            invoiceId: invoiceReminder.invoiceId,
            position: invoiceReminder.position,
            remindedOn: invoiceReminder.remindedOn,
            outstandingMinor: invoiceReminder.outstandingMinor,
            currency: invoiceReminder.currency,
            feeMinor: invoiceReminder.feeMinor,
            feeEventId: billableEvent.id,
            messageId: invoiceReminder.messageId,
          })
          .from(invoiceReminder)
          .leftJoin(billableEvent, and(eq(billableEvent.companyId, invoiceReminder.companyId), eq(billableEvent.reminderId, invoiceReminder.id)))
          .where(and(eq(invoiceReminder.companyId, principal.companyId), eq(invoiceReminder.invoiceId, row.id)))
          .orderBy(asc(invoiceReminder.position))
        return c.json({ invoiceId: row.id, reminders: reminders.map((reminder) => ({ ...reminder, recordedAt: reminder.recordedAt.toISOString() })) })
      },
    )
}
