// Dunning (#291 C17): the legal cap a project's policy cannot exceed, the
// policy's shape, and which reminder an overdue invoice is due on a day.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  arrearsPeriodStart,
  chargeableFee,
  dunningPolicyIssues,
  moneyText,
  NAME_A_FEE_PRODUCT,
  nextReminder,
  payerFeeAllowed,
  REMINDER_FEE_CAPS,
  REMINDER_FEE_MAX_MINOR,
  REMINDER_MIN_DAYS_APART,
  REMINDER_STEPS_MAX,
  reminderDayOf,
  reminderFeeCapOf,
  reminderValues,
  unfilledByReminder,
  type PayerArrears,
  type ReminderStep,
  type SentReminder,
} from "../dunning"

const step = (daysOverdue: number, feeMinor = 0): ReminderStep => ({ daysOverdue, templateId: "t", feeMinor })
const STEPS = [step(7), step(17, 10_000), step(27, 10_000)]
const owing = { dueOn: "2026-10-31", currency: "DKK", outstandingMinor: 125_000 }
/** The payer of one invoice and no other: one open span from the day after its due day, and the invoice's own reminders. */
const alone = (sent: readonly SentReminder[] = []): PayerArrears => ({ spans: [{ from: "2026-11-01", to: null }], reminders: sent })

describe("the legal cap", () => {
  test("is Denmark's renteloven § 9 b, stk. 2: 100 kr. a letter, three letters, ten days apart", () => {
    assert.deepEqual(reminderFeeCapOf("DKK"), { currency: "DKK", feeMaxMinor: 10_000, feeRemindersMax: 3, minDaysApart: 10, basis: "Renteloven § 9 b, stk. 2" })
    assert.equal(REMINDER_FEE_MAX_MINOR, 10_000)
    assert.equal(REMINDER_STEPS_MAX, 3)
    assert.equal(REMINDER_MIN_DAYS_APART, 10)
  })

  test("names no other currency, which may be reminded and never charged", () => {
    assert.equal(reminderFeeCapOf("EUR"), null)
    assert.equal(chargeableFee(5_000, "EUR", "EUR", [], "2026-11-10"), 0)
  })
})

describe("a policy", () => {
  test("holds with up to three steps ten days apart, fees within the cap and a fee product", () => {
    assert.deepEqual(dunningPolicyIssues({ steps: STEPS, feeProductId: "p" }, "DKK"), [])
    assert.deepEqual(dunningPolicyIssues({ steps: [], feeProductId: null }, "DKK"), [], "no steps is off")
    assert.deepEqual(dunningPolicyIssues({ steps: [step(3), step(13)], feeProductId: null }, "DKK"), [], "a policy without fees needs no product")
  })

  test("refuses a fourth step, steps closer than ten days, a fee above the cap, a fee in a currency no cap names, and fees with no product", () => {
    assert.deepEqual(
      dunningPolicyIssues({ steps: [step(5), step(14, 10_001), step(30), step(40)], feeProductId: null }, "DKK").map((issue) => issue.path),
      ["steps", "steps.1.daysOverdue", "steps.1.feeMinor", "feeProductId"],
    )
    assert.deepEqual(dunningPolicyIssues({ steps: [step(5, 100)], feeProductId: "p" }, "EUR"), [{ path: "steps.0.feeMinor", message: "No reminder fee may be charged in EUR: no legal cap for it is known here; set the fee to 0" }])
    assert.equal(dunningPolicyIssues({ steps: [step(5, 100)], feeProductId: null }, "DKK")[0]?.message, NAME_A_FEE_PRODUCT)
  })
})

describe("the next reminder", () => {
  const policy = { steps: STEPS, currency: "DKK" }

  test("waits until the day after the due day at the soonest, and for its step's days", () => {
    assert.equal(nextReminder(policy, owing, [], "2026-10-31", alone([])), null, "due on the day itself is in time")
    assert.equal(nextReminder(policy, owing, [], "2026-11-06", alone([])), null)
    assert.deepEqual(nextReminder(policy, owing, [], "2026-11-07", alone([])), { position: 1, step: STEPS[0], feeMinor: 0 })
    assert.deepEqual(nextReminder(policy, owing, [], "2026-12-30", alone([])), { position: 1, step: STEPS[0], feeMinor: 0 }, "a late sweep sends the first step, never the third")
  })

  test("is the step after the last recorded, spaced from it however late the last was sent", () => {
    const first = { position: 1, remindedOn: "2026-11-20", feeMinor: 0 }
    // Its own day is 2026-11-17, but the first went out on the 20th: ten days after it.
    assert.equal(reminderDayOf(STEPS, 2, owing.dueOn, first), "2026-11-30")
    assert.equal(nextReminder(policy, owing, [first], "2026-11-29", alone([first])), null)
    assert.deepEqual(nextReminder(policy, owing, [first], "2026-11-30", alone([first])), { position: 2, step: STEPS[1], feeMinor: 10_000 })
    const second = { position: 2, remindedOn: "2026-11-30", feeMinor: 10_000 }
    const third = { position: 3, remindedOn: "2026-12-10", feeMinor: 10_000 }
    assert.equal(nextReminder(policy, owing, [third, first, second], "2027-03-01", alone([third, first, second])), null, "every step sent")
  })

  test("is none for an invoice that owes nothing", () => {
    assert.equal(nextReminder(policy, { ...owing, outstandingMinor: 0 }, [], "2026-12-01", alone([])), null)
  })

  test("charges a fee only in the policy's currency, within the cap, three times at most, ten days apart", () => {
    assert.equal(chargeableFee(10_000, "DKK", "DKK", [], "2026-11-10"), 10_000)
    assert.equal(chargeableFee(25_000, "DKK", "DKK", [], "2026-11-10"), 10_000, "a policy written before a cap fell is held to it")
    assert.equal(chargeableFee(10_000, "EUR", "DKK", [], "2026-11-10"), 0, "an invoice in another currency than the policy's")
    const charged = (day: string) => ({ position: 1, remindedOn: day, feeMinor: 10_000 })
    assert.equal(chargeableFee(10_000, "DKK", "DKK", [charged("2026-11-01")], "2026-11-10"), 0)
    assert.equal(chargeableFee(10_000, "DKK", "DKK", [charged("2026-11-01")], "2026-11-11"), 10_000)
    assert.equal(chargeableFee(10_000, "DKK", "DKK", [charged("2026-09-01"), charged("2026-10-01"), charged("2026-11-01")], "2026-12-01"), 0)
  })
  test("reads the payer's continuous period in arrears: spans that overlap or touch are one, a gap starts another, and a span settled in time is none", () => {
    const spans = [
      { from: "2026-10-01", to: "2026-10-20" },
      { from: "2026-10-21", to: "2026-11-05" },
      { from: "2026-11-03", to: null },
    ]
    assert.equal(arrearsPeriodStart(spans, "2026-11-20"), "2026-10-01", "touching and overlapping spans are one period")
    assert.equal(arrearsPeriodStart([{ from: "2026-10-01", to: "2026-10-20" }, { from: "2026-11-10", to: null }], "2026-11-20"), "2026-11-10", "paid up in between: a new period")
    assert.equal(arrearsPeriodStart([{ from: "2026-10-01", to: "2026-09-25" }, { from: "2026-11-10", to: null }], "2026-11-20"), "2026-11-10", "paid before it fell due: never in arrears")
    assert.equal(arrearsPeriodStart([{ from: "2026-10-01", to: "2026-10-20" }], "2026-11-20"), null, "nothing owing today: no period")
    assert.equal(arrearsPeriodStart([], "2026-11-20"), null)
  })

  test("charges a payer at most three fees in one period in arrears, across its invoices, and ten days after its last fee on any invoice", () => {
    const cap = REMINDER_FEE_CAPS.DKK
    const open = [{ from: "2026-10-01", to: null }]
    const fee = (remindedOn: string) => ({ remindedOn, feeMinor: 10_000 })
    assert.equal(payerFeeAllowed({ spans: open, reminders: [fee("2026-10-08"), fee("2026-10-18")] }, cap, "2026-10-28"), true)
    assert.equal(payerFeeAllowed({ spans: open, reminders: [fee("2026-10-08"), fee("2026-10-18"), fee("2026-10-28")] }, cap, "2026-11-20"), false, "three fees in the period, whichever invoices they were on")
    assert.equal(payerFeeAllowed({ spans: open, reminders: [fee("2026-10-08"), { remindedOn: "2026-10-12", feeMinor: 0 }] }, cap, "2026-10-17"), false, "nine days after the last fee, on another invoice")
    assert.equal(payerFeeAllowed({ spans: open, reminders: [fee("2026-10-08")] }, cap, "2026-10-18"), true)
    const anew = [{ from: "2026-09-01", to: "2026-11-30" }, { from: "2027-01-10", to: null }]
    assert.equal(payerFeeAllowed({ spans: anew, reminders: [fee("2026-10-08"), fee("2026-10-18"), fee("2026-10-28")] }, cap, "2027-01-17"), true, "paid up, then behind again: a new period")
    assert.equal(payerFeeAllowed({ spans: [], reminders: [] }, cap, "2027-01-17"), false, "a period that cannot be read charges nothing")
  })

  test("sends the letter without its fee where the payer's arrears allow none", () => {
    const first = { position: 1, remindedOn: "2026-11-07", feeMinor: 0 }
    const others = [{ remindedOn: "2026-11-01", feeMinor: 10_000 }, { remindedOn: "2026-11-11", feeMinor: 10_000 }, { remindedOn: "2026-11-21", feeMinor: 10_000 }]
    assert.deepEqual(nextReminder(policy, owing, [first], "2026-11-30", { spans: [{ from: "2026-10-01", to: null }], reminders: [first, ...others] }), { position: 2, step: STEPS[1], feeMinor: 0 })
    assert.deepEqual(nextReminder(policy, owing, [first], "2026-11-30", { spans: [], reminders: [first] }), { position: 2, step: STEPS[1], feeMinor: 0 }, "a period that cannot be read")
  })
})

describe("a reminder's message", () => {
  test("fills the invoice's label and due day, what it owes and its fee", () => {
    assert.deepEqual(reminderValues({ label: "INV-26007188", dueOn: "2026-10-31", currency: "DKK", outstandingMinor: 125_050 }, 10_000), {
      invoiceNumber: "INV-26007188",
      invoiceDueDate: "2026-10-31",
      amountOwed: "1250.50 DKK",
      reminderFee: "100.00 DKK",
    })
    assert.equal(moneyText(500, "JPY"), "500 JPY")
  })

  test("refuses a template naming a value a reminder does not fill", () => {
    assert.deepEqual(unfilledByReminder("{{customerName}} owes {{amountOwed}} for {{invoiceNumber}} by {{collectionDate}} {{unknown}}"), ["collectionDate"])
  })
})
