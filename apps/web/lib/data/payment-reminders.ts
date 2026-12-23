// Settings › Finance & invoicing's payment reminders on the Pilot (#291 C17):
// for the project picked, which reminders an overdue invoice is sent — up to
// three steps, each a number of days past the due day, one of the project's
// billing templates and a fee — and the product a fee is invoiced as, read
// from and replaced whole at the API's `/projects/:id/dunning-policy` under
// `configure.finance`. No steps is off, the default: nothing is sent and
// nothing charged.
//
// What is typed is judged here as the API judges it, by the domain's own
// rule (`dunningPolicyIssues`, @waste/domain/finance/dunning): steps ten
// days apart, each fee within the legal cap of the project's currency and
// none where no cap is known, a fee product wherever a fee is charged. A
// template is offered only where the API would take it (the project's, for
// billing, active, naming no value a reminder does not fill), and a product
// only where it is the project's, active and at 0 % VAT.
import type { Product } from "@waste/contracts/catalogue"
import type { DunningPolicy, DunningPolicyPut, ReminderFeeCap } from "@waste/contracts/dunning"
import type { MessageTemplate } from "@waste/contracts/messaging"
import type { ModuleKey } from "@waste/domain/access/modules"
import { dunningPolicyIssues, REMINDER_DAYS_OVERDUE, REMINDER_FEE_VAT_PERCENT, REMINDER_STEPS_MAX, unfilledByReminder } from "@waste/domain/finance/dunning"

import { formatMinor, majorOf, minorOf } from "@/lib/commercial/money"
import { type Grants, mayOn } from "@/lib/modules/grants"
import { settingsHref } from "@/lib/modules/settings-panes"

export const PAYMENT_REMINDERS_MODULE_KEY: ModuleKey = "configure.finance"

export const paymentRemindersAccessOf = (grants: Grants | null) => ({
  view: mayOn(grants, PAYMENT_REMINDERS_MODULE_KEY, "view"),
  edit: mayOn(grants, PAYMENT_REMINDERS_MODULE_KEY, "edit"),
})

/** One step as the form holds it: what was typed. */
export type ReminderRow = { daysOverdue: string; templateId: string; fee: string }

/** The form's draft: the steps in order and the fee product, "" for none. */
export type RemindersDraft = { rows: ReminderRow[]; feeProductId: string }

/** What the form refuses, by the body's path (`steps.0.feeMinor`, `feeProductId`). */
export type RemindersRefusal = Record<string, string>

export const NO_FEE_PRODUCT = ""

export const remindersDraftOf = (policy: DunningPolicy, currency: string): RemindersDraft => ({
  rows: policy.steps.map((step) => ({ daysOverdue: String(step.daysOverdue), templateId: step.templateId, fee: majorOf(step.feeMinor, currency) })),
  feeProductId: policy.feeProductId ?? NO_FEE_PRODUCT,
})

/** The step a person adds: ten days after the last, no fee. */
export const nextRow = (rows: readonly ReminderRow[], templateId: string): ReminderRow => {
  const last = Number(rows.at(-1)?.daysOverdue)
  return { daysOverdue: String(Number.isInteger(last) ? Math.min(last + 10, REMINDER_DAYS_OVERDUE.max) : 7), templateId, fee: "0" }
}

export const mayAddRow = (rows: readonly ReminderRow[]): boolean => rows.length < REMINDER_STEPS_MAX

const DAYS_REFUSAL = `A whole number of days from ${REMINDER_DAYS_OVERDUE.min} to ${REMINDER_DAYS_OVERDUE.max}`
export const PICK_A_TEMPLATE = "Pick the template it is sent from"

/** The body the API takes, or the refusals by path the API would answer. */
export function remindersBodyOf(draft: RemindersDraft, currency: string): DunningPolicyPut | RemindersRefusal {
  const refusal: RemindersRefusal = {}
  const steps = draft.rows.map((row, index) => {
    const days = /^\d+$/.test(row.daysOverdue.trim()) ? Number(row.daysOverdue.trim()) : Number.NaN
    if (!(days >= REMINDER_DAYS_OVERDUE.min && days <= REMINDER_DAYS_OVERDUE.max)) refusal[`steps.${index}.daysOverdue`] = DAYS_REFUSAL
    if (row.templateId === "") refusal[`steps.${index}.templateId`] = PICK_A_TEMPLATE
    const feeMinor = row.fee.trim() === "" ? 0 : minorOf(row.fee, currency)
    if (Number.isNaN(feeMinor)) refusal[`steps.${index}.feeMinor`] = `An amount in ${currency}, such as ${majorOf(10_000, currency)}`
    return { daysOverdue: days, templateId: row.templateId, feeMinor }
  })
  const feeProductId = draft.feeProductId === NO_FEE_PRODUCT ? null : draft.feeProductId
  if (Object.keys(refusal).length === 0) {
    for (const issue of dunningPolicyIssues({ steps, feeProductId }, currency)) refusal[issue.path] ??= issue.message
  }
  return Object.keys(refusal).length > 0 ? refusal : { steps, feeProductId }
}

export const isRemindersRefusal = (body: DunningPolicyPut | RemindersRefusal): body is RemindersRefusal => !("steps" in body && Array.isArray(body.steps))

export const reminderTemplateOptions = (templates: readonly MessageTemplate[]): MessageTemplate[] =>
  templates.filter((template) => template.purpose === "billing" && template.status === "active" && unfilledByReminder(`${template.subject ?? ""} ${template.body}`).length === 0)

export const feeProductOptions = (products: readonly Product[], projectId: string): Product[] =>
  products.filter((product) => product.projectId === projectId && product.status === "active" && product.vatPercent === REMINDER_FEE_VAT_PERCENT)

/** The cap the fees are held to, as the pane says it. */
export function feeCapSentence(cap: ReminderFeeCap | null, currency: string): string {
  if (cap === null) return `No reminder fee may be charged in ${currency}: no legal cap for it is known here.`
  return `A fee is at most ${formatMinor(cap.feeMaxMinor, cap.currency)} a reminder, on at most ${cap.feeRemindersMax} reminders to a payer while it stays in arrears, across its invoices, at least ${cap.minDaysApart} days apart (${cap.basis}). A letter past that is sent without a fee.`
}

/** The policy in a line. */
export function remindersLine(policy: DunningPolicy, currency: string): string {
  if (policy.steps.length === 0) return "Off: no reminder is sent and no fee charged."
  const steps = policy.steps.map((step) => `${step.daysOverdue} days${step.feeMinor > 0 ? ` (${formatMinor(step.feeMinor, currency)})` : ""}`).join(", ")
  return `${policy.steps.length === 1 ? "One reminder" : `${policy.steps.length} reminders`} past the due day: ${steps}; invoices due from ${policy.appliesFrom ?? "today"}.`
}

/** One thing a project still lacks for its reminders, with where it is added. */
export type RemindersMissing = { key: "template" | "fee-product"; sentence: string; where: string; href: string }

/**
 * What the pane says a project lacks before its reminders can be turned on,
 * or a fee charged: a billing template a reminder can be sent from (without
 * one no reminder can be added), and a 0 % VAT product to invoice a fee as,
 * where the currency allows a fee at all.
 */
export function remindersMissing(projectName: string, templates: number, feeProducts: number, feesAllowed = true): RemindersMissing[] {
  const missing: RemindersMissing[] = []
  if (templates === 0) {
    missing.push({
      key: "template",
      sentence: `Reminders can't be turned on for ${projectName} yet: it has no active billing message template a reminder can be sent from. Add one with the purpose Billing, using only the placeholders a reminder fills.`,
      where: "Open Message templates",
      href: settingsHref("message-templates"),
    })
  }
  if (feesAllowed && feeProducts === 0) {
    missing.push({
      key: "fee-product",
      sentence: `To charge a reminder fee, ${projectName} needs an active product at 0 % VAT to invoice it as. Reminders without a fee need none.`,
      where: "Open Products",
      href: settingsHref("commercial-products"),
    })
  }
  return missing
}
