// Dunning (#291 slice 17, #292 C17): a project's payment reminders, pure. A
// project's policy is up to three reminder steps, each sent a number of days
// past an invoice's due day from one of its billing templates, each with a
// fee; a project with no steps sends and charges nothing, which is every
// project until its office writes a policy. The worker's sweep asks
// `nextReminder` of each overdue invoice once its project's clock has passed
// `DUNNING_HOUR`, records the reminder, queues its message and charges its
// fee as a Billable Event of its own (`reminder-fee`), which the payer's next
// invoice carries: an invoice is a ledger, never edited.
//
// The legal cap is a named rule the policy cannot exceed, by currency, since
// the first market is Denmark: the Interest Act, renteloven § 9 b, stk. 2,
// lets a creditor charge "højst 100 kr. for hver rykkerskrivelse", for at
// most three letters about the same debt, only for letters "sendt med mindst
// 10 dages mellemrum", and stk. 1 only for a letter sent with reasonable
// grounds — here, never before the debt is overdue. The municipal fee act
// (gebyrloven § 2, up to 250 kr. a letter for a claim that carries
// udpantningsret) is not applied: whether a project's invoices are such
// claims is the owner's call, and the stricter cap is the reversible default.
// A currency no rule names may be reminded but never charged a fee.
//
// The cap counts across a payer's invoices, not per invoice: stk. 2's second
// sentence holds a debtor "til stadighed" in arrears on the same debt
// relationship within one continuous period to fees on at most three letters
// about all its arrears in that period, and its last sentence spaces every
// letter with a fee ten days from the one before. The same debt relationship
// is read as the same payer in the project, the widest reading and so the
// one that charges fewest fees; the continuous period is the run of days in
// which some invoice of the payer was overdue and owing, each invoice from
// the day after its due day to the last day money moved on it, or to today
// while it still owes (`ArrearsSpan`). Where the period cannot be read, the
// letter is sent without a fee (`payerFeeAllowed`).
//
// A reminder fee is compensation for the creditor's cost and no supply, so it
// carries no VAT (`REMINDER_FEE_VAT_PERCENT`); the policy's fee product, which
// names the fee's line and its account, must say the same.
//
// The reminders of one invoice are a sequence: the next is the one after the
// last recorded, never two in one sweep, and it waits for both its own day
// past the due day and its spacing after the one before, so a sweep that ran
// late never sends two letters closer than the policy's gap. A partly paid
// invoice is reminded of what it still owes; a paid or fully credited one,
// and a credit note, never.
import { addDays } from "../days"
import { EVERY_MESSAGE_FILLS, MESSAGE_VARIABLES, placeholdersOf, type MessageVariable } from "../messaging/template"
import { minorDigitsOf } from "./payments"

/** The most reminder steps a project's policy has: the legal cap's three letters with a fee, after which a debt goes to collection. */
export const REMINDER_STEPS_MAX = 3

/** How many days past the due day a step may be sent: from the day after it, within a year. */
export const REMINDER_DAYS_OVERDUE = { min: 1, max: 365 } as const

/** The fewest days between two reminders of one invoice, whatever the currency: renteloven § 9 b, stk. 2's spacing, kept everywhere. */
export const REMINDER_MIN_DAYS_APART = 10

/** The VAT a reminder fee carries: none, since it compensates the creditor's cost and pays for no supply. */
export const REMINDER_FEE_VAT_PERCENT = 0

/** The hour on a project's clock from which its day's reminders are sent: office hours, never at midnight. */
export const DUNNING_HOUR = 8

/** A market's legal cap on a reminder fee: the most a letter may charge, on how many letters to a payer in one continuous period in arrears across its invoices, how far apart any two letters with a fee to the payer, and the law it is read from. */
export type ReminderFeeCap = {
  currency: string
  feeMaxMinor: number
  feeRemindersMax: number
  minDaysApart: number
  basis: string
}

/** The legal caps by currency. Denmark's: 100 kr. a letter, three letters with a fee in a payer's continuous period in arrears, ten days apart (renteloven § 9 b, stk. 2, all three sentences; LBK nr 459 af 13/05/2014). */
export const REMINDER_FEE_CAPS: Readonly<Record<string, ReminderFeeCap>> = {
  DKK: { currency: "DKK", feeMaxMinor: 10_000, feeRemindersMax: 3, minDaysApart: 10, basis: "Renteloven § 9 b, stk. 2" },
}

/** The cap a fee in this currency is held to, or null where no rule names the currency and no fee may be charged. */
export const reminderFeeCapOf = (currency: string): ReminderFeeCap | null => REMINDER_FEE_CAPS[currency] ?? null

/** The highest fee any cap allows: the database's bound on a step's fee, the currencies' own being the API's to judge. */
export const REMINDER_FEE_MAX_MINOR = Math.max(...Object.values(REMINDER_FEE_CAPS).map((cap) => cap.feeMaxMinor))

/** One step of a policy: how many days past the due day it is sent, from which template, with which fee. */
export type ReminderStep = { daysOverdue: number; templateId: string; feeMinor: number }

/** An amount as a reminder and a sentence spell it: `300.00 DKK`, the currency's minor digits after the point. */
export function moneyText(minor: number, currency: string): string {
  const digits = minorDigitsOf(currency)
  const sign = minor < 0 ? "-" : ""
  const whole = Math.abs(minor)
  return `${sign}${(whole / 10 ** digits).toFixed(digits)} ${currency}`
}

export const tooManySteps = `A policy has at most ${REMINDER_STEPS_MAX} reminders`
export const stepTooSoon = (days: number) => `Send this reminder at least ${days} days after the one before`
export const feeOverCap = (cap: ReminderFeeCap) => `A reminder fee is at most ${moneyText(cap.feeMaxMinor, cap.currency)} (${cap.basis})`
export const noFeeIn = (currency: string) => `No reminder fee may be charged in ${currency}: no legal cap for it is known here; set the fee to 0`
export const NAME_A_FEE_PRODUCT = "Name the product a reminder fee is invoiced as"

/** What a policy's steps and fee product are told, by path, judged in the project's currency; empty where they hold. */
export function dunningPolicyIssues(policy: { steps: readonly ReminderStep[]; feeProductId: string | null }, currency: string): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = []
  if (policy.steps.length > REMINDER_STEPS_MAX) issues.push({ path: "steps", message: tooManySteps })
  const cap = reminderFeeCapOf(currency)
  policy.steps.forEach((step, index) => {
    const before = policy.steps[index - 1]
    if (before !== undefined && step.daysOverdue - before.daysOverdue < REMINDER_MIN_DAYS_APART) issues.push({ path: `steps.${index}.daysOverdue`, message: stepTooSoon(REMINDER_MIN_DAYS_APART) })
    if (step.feeMinor > 0 && cap === null) issues.push({ path: `steps.${index}.feeMinor`, message: noFeeIn(currency) })
    else if (cap !== null && step.feeMinor > cap.feeMaxMinor) issues.push({ path: `steps.${index}.feeMinor`, message: feeOverCap(cap) })
  })
  if (policy.feeProductId === null && policy.steps.some((step) => step.feeMinor > 0)) issues.push({ path: "feeProductId", message: NAME_A_FEE_PRODUCT })
  return issues
}

/** One invoice's days in arrears: from the day after its due day to the last day it owed, or null while it still owes. A span ending before it starts was settled in time. */
export type ArrearsSpan = { from: string; to: string | null }

/** What the sweep knows of the payer: every invoice's days in arrears, and every reminder sent the payer, with its fee. */
export type PayerArrears = { spans: readonly ArrearsSpan[]; reminders: readonly Pick<SentReminder, "remindedOn" | "feeMinor">[] }

/**
 * The first day of the payer's continuous period in arrears that holds
 * `today`, or null where no span holds it: the spans that overlap or touch
 * day to day are one period, an open span reaching today.
 */
export function arrearsPeriodStart(spans: readonly ArrearsSpan[], today: string): string | null {
  const days = spans
    .map((span) => ({ from: span.from, to: span.to === null || span.to > today ? today : span.to }))
    .filter((span) => span.from <= span.to)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  let start: string | null = null
  let end: string | null = null
  for (const span of days) {
    if (end === null || span.from > addDays(end, 1)) {
      if (start !== null && end !== null && start <= today && today <= end) return start
      start = span.from
      end = span.to
    } else if (span.to > end) end = span.to
  }
  return start !== null && end !== null && start <= today && today <= end ? start : null
}

/**
 * Whether the payer may be charged a fee on a letter sent `today` under the
 * cap (renteloven § 9 b, stk. 2, 2. and 3. pkt.): fewer than the cap's
 * letters with a fee in the continuous period in arrears, and the last letter
 * with a fee to the payer, of any invoice and any period, the cap's days
 * behind. A period that cannot be read charges nothing.
 */
export function payerFeeAllowed(payer: PayerArrears, cap: Pick<ReminderFeeCap, "feeRemindersMax" | "minDaysApart">, today: string): boolean {
  const start = arrearsPeriodStart(payer.spans, today)
  if (start === null) return false
  const charged = payer.reminders.filter((reminder) => reminder.feeMinor > 0)
  if (charged.filter((reminder) => reminder.remindedOn >= start).length >= cap.feeRemindersMax) return false
  return charged.every((reminder) => addDays(reminder.remindedOn, cap.minDaysApart) <= today)
}

/** A reminder already recorded on an invoice: its step, its day on the project's clock and the fee it charged. */
export type SentReminder = { position: number; remindedOn: string; feeMinor: number }

/** What the sweep knows of an invoice: its due day, its currency, what it still owes on the project's day. */
export type RemindedInvoice = { dueOn: string; currency: string; outstandingMinor: number }

/** The reminder an invoice is due today: its step's position, the step, and the fee it may charge. */
export type DueReminder = { position: number; step: ReminderStep; feeMinor: number }

/** The day the step at `position` (from 1) falls due: its days past the due day, and no sooner than its spacing after the reminder before it. */
export function reminderDayOf(steps: readonly ReminderStep[], position: number, dueOn: string, previous: SentReminder | undefined): string | null {
  const step = steps[position - 1]
  if (step === undefined) return null
  const ownDay = addDays(dueOn, step.daysOverdue)
  if (previous === undefined) return ownDay
  const gap = Math.max(step.daysOverdue - (steps[position - 2]?.daysOverdue ?? 0), REMINDER_MIN_DAYS_APART)
  const spaced = addDays(previous.remindedOn, gap)
  return spaced > ownDay ? spaced : ownDay
}

/**
 * The fee a reminder charges: the step's, where a cap names the invoice's
 * currency and it is the policy's currency, no more than the cap, and only
 * while fewer than the cap's letters have charged one and the last that did
 * is the cap's days behind; nothing otherwise.
 */
export function chargeableFee(stepFeeMinor: number, invoiceCurrency: string, policyCurrency: string, sent: readonly SentReminder[], today: string): number {
  if (stepFeeMinor <= 0 || invoiceCurrency !== policyCurrency) return 0
  const cap = reminderFeeCapOf(invoiceCurrency)
  if (cap === null) return 0
  const charged = sent.filter((reminder) => reminder.feeMinor > 0)
  if (charged.length >= cap.feeRemindersMax) return 0
  const last = charged.reduce<string | null>((latest, reminder) => (latest === null || reminder.remindedOn > latest ? reminder.remindedOn : latest), null)
  if (last !== null && addDays(last, cap.minDaysApart) > today) return 0
  return Math.min(stepFeeMinor, cap.feeMaxMinor)
}

/**
 * The reminder an invoice is due on `today` (the project's day), or null: an
 * invoice that owes nothing, has had every step, or whose next step's day has
 * not come is reminded of nothing. The next step is the one after the last
 * recorded; `sent` is the invoice's reminders in any order. Its fee is the
 * invoice's (`chargeableFee`) where the payer's arrears allow one
 * (`payerFeeAllowed`); the letter goes either way.
 */
export function nextReminder(policy: { steps: readonly ReminderStep[]; currency: string }, invoice: RemindedInvoice, sent: readonly SentReminder[], today: string, payer: PayerArrears): DueReminder | null {
  if (invoice.outstandingMinor <= 0 || today <= invoice.dueOn) return null
  const ordered = [...sent].sort((a, b) => a.position - b.position)
  const position = ordered.length + 1
  const step = policy.steps[position - 1]
  if (step === undefined) return null
  const day = reminderDayOf(policy.steps, position, invoice.dueOn, ordered.at(-1))
  if (day === null || day > today) return null
  const fee = chargeableFee(step.feeMinor, invoice.currency, policy.currency, ordered, today)
  const cap = reminderFeeCapOf(invoice.currency)
  return { position, step, feeMinor: fee > 0 && cap !== null && payerFeeAllowed(payer, cap, today) ? fee : 0 }
}

/** The values a reminder fills beyond the three every message does: the invoice's label and due day, what it still owes, and the reminder's fee. */
export const REMINDER_VALUES = ["invoiceNumber", "invoiceDueDate", "amountOwed", "reminderFee"] as const satisfies readonly MessageVariable[]

/** The placeholders of a template's text a reminder does not fill: what a step naming the template is refused for. */
export function unfilledByReminder(text: string): string[] {
  const filled = new Set<string>([...EVERY_MESSAGE_FILLS, ...REMINDER_VALUES])
  return placeholdersOf(text).filter((name) => (MESSAGE_VARIABLES as readonly string[]).includes(name) && !filled.has(name))
}

/** A reminder's values, as its message renders them. */
export function reminderValues(invoice: { label: string; dueOn: string; currency: string; outstandingMinor: number }, feeMinor: number): Record<(typeof REMINDER_VALUES)[number], string> {
  return { invoiceNumber: invoice.label, invoiceDueDate: invoice.dueOn, amountOwed: moneyText(invoice.outstandingMinor, invoice.currency), reminderFee: moneyText(feeMinor, invoice.currency) }
}
