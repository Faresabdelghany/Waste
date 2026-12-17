// Dunning on the wire (#291 C17): a project's payment reminder policy and the
// reminders an invoice was sent.
//
// A policy is up to three steps, each sent a number of days past an
// invoice's due day from one of the project's billing templates with a fee;
// the fee product names the fee's line on the payer's next invoice, and
// `appliesFrom` is the first due day it reminds, so an office switching it on
// does not remind its whole history. No steps is off: a project nobody set
// reminds nobody and charges nothing. The read answers the legal cap the
// fees are held to in the project's currency (`feeCap`, null where no cap
// names the currency and no fee may be charged), which is the domain's
// (@waste/domain/finance/dunning) and never the body's.
//
// A reminder is a ledger row: the invoice, its step, its day on the
// project's clock, what the invoice still owed then, the fee it charged and
// the message that carried it.
import { REMINDER_DAYS_OVERDUE, REMINDER_FEE_MAX_MINOR, REMINDER_STEPS_MAX } from "@waste/domain/finance/dunning"
import * as z from "zod"

import { Currency } from "./codes"
import { IsoDate, IsoDateTime } from "./dates"
import { Id } from "./ids"
import { Minor, NonNegativeInt, PositiveInt } from "./resource"

/** A market's legal cap on a reminder fee, as the domain names it. */
export const ReminderFeeCap = z.object({
  currency: Currency,
  feeMaxMinor: PositiveInt,
  /** How many reminders to one payer may charge a fee in one continuous period in arrears, across its invoices. */
  feeRemindersMax: PositiveInt,
  /** The fewest days between two charged reminders to one payer. */
  minDaysApart: PositiveInt,
  /** The law it is read from. */
  basis: z.string(),
})
export type ReminderFeeCap = z.infer<typeof ReminderFeeCap>

const DaysOverdue = z.int().min(REMINDER_DAYS_OVERDUE.min).max(REMINDER_DAYS_OVERDUE.max)
const FeeMinor = NonNegativeInt.max(REMINDER_FEE_MAX_MINOR)

export const ReminderStep = z.object({
  /** The step's place, from 1. */
  position: PositiveInt,
  /** Days past the due day it is sent. */
  daysOverdue: DaysOverdue,
  templateId: Id,
  /** The fee it charges, in the project's currency's minor units; 0 is none. */
  feeMinor: FeeMinor,
})
export type ReminderStep = z.infer<typeof ReminderStep>

export const DunningPolicy = z.object({
  projectId: Id,
  /** The first due day it reminds; null while it has never been switched on. */
  appliesFrom: IsoDate.nullable(),
  /** The product a fee is invoiced as; null where no step charges one. */
  feeProductId: Id.nullable(),
  /** In the order they are sent; none is off. */
  steps: z.array(ReminderStep),
  /** The legal cap the fees are held to in the project's currency; null where none is known and no fee may be charged. */
  feeCap: ReminderFeeCap.nullable(),
})
export type DunningPolicy = z.infer<typeof DunningPolicy>

/** `PUT /projects/:id/dunning-policy`: the whole policy, replaced. */
export const DunningPolicyPut = z.strictObject({
  appliesFrom: IsoDate.optional().describe("The first due day the policy reminds. Absent keeps the day it was switched on, or today on the project's clock when it is switched on now."),
  feeProductId: Id.nullable().optional().describe("The product a reminder fee is invoiced as: one of the project's, active, at a VAT rate of 0 %. Null or absent where no step charges a fee."),
  steps: z
    .array(
      z.strictObject({
        daysOverdue: DaysOverdue.describe(`Days past the invoice's due day the reminder is sent, ${REMINDER_DAYS_OVERDUE.min} to ${REMINDER_DAYS_OVERDUE.max}.`),
        templateId: Id.describe("A message template of the project, for billing and active."),
        feeMinor: FeeMinor.describe("The fee it charges, in minor units, within the legal cap of the project's currency; 0 charges none."),
      }),
    )
    .max(REMINDER_STEPS_MAX)
    .describe(`The reminders in the order they are sent, at most ${REMINDER_STEPS_MAX}; an empty list switches the policy off.`),
})
export type DunningPolicyPut = z.infer<typeof DunningPolicyPut>

export const InvoiceReminder = z.object({
  id: Id,
  recordedAt: IsoDateTime,
  projectId: Id,
  invoiceId: Id,
  position: PositiveInt,
  /** The day it was sent on, on the project's clock. */
  remindedOn: IsoDate,
  /** What the invoice still owed that day. */
  outstandingMinor: Minor,
  currency: Currency,
  /** The fee it charged; 0 where it charged none. */
  feeMinor: NonNegativeInt,
  /** The fee's Billable Event, which the payer's next invoice carries; null where it charged none. */
  feeEventId: Id.nullable(),
  /** The message that carried it, on the delivery log. */
  messageId: Id,
})
export type InvoiceReminder = z.infer<typeof InvoiceReminder>

/** `GET /invoices/:id/reminders`: an invoice's reminders, in the order they were sent. */
export const InvoiceReminders = z.object({ invoiceId: Id, reminders: z.array(InvoiceReminder) })
export type InvoiceReminders = z.infer<typeof InvoiceReminders>
