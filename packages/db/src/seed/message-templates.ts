// The demo projects' billing message templates (#291 C15 and C17, seeded for
// the demo's gaps): a first and a final payment reminder by e-mail for each
// project that invoices — Copenhagen Central and Harbor Commercial, the two
// with products and price lists; Cairo Operations bills nothing — so a
// project's Payment reminders can be switched on in Settings without writing
// a template first. Each names only the placeholders a reminder fills
// (`unfilledByReminder`, @waste/domain/finance/dunning), which the API holds a
// reminder step's template to. Neither names `{{reminderFee}}`: a fee needs a
// product at 0 % VAT, which the fixtures' catalogue has none of, so a policy
// with no fee reads right too. No reminder policy is seeded: switching
// reminders on stays the office's decision (off is the default, #379).
//
// A template's words are the tenant's once seeded, as a system role's name
// is: the office rewrites them in Settings › Message templates, and the next
// run leaves the rewrite alone. Its purpose and status are put back, since a
// reminder step needs an active billing template; its channel stays with its
// subject, which an e-mail has and a text message has not.
import { unfilledByReminder } from "@waste/domain/finance/dunning"

import type { Tx } from "../client"
import { messageTemplate } from "../schema/messaging"
import { DEMO_COMPANY_ID, DEMO_PROJECT_IDS, keyed, required } from "./ids"
import { upsertOwned } from "./upsert"

const COMPANY_ID = DEMO_COMPANY_ID

/** The projects that invoice: the Registry's products and Finance's price lists are theirs alone. */
const BILLING_PROJECTS = ["copenhagen", "harbor"] as const satisfies readonly (keyof typeof DEMO_PROJECT_IDS)[]

type TemplateSpec = { key: string; name: string; subject: string; body: string }

const TEMPLATES: readonly TemplateSpec[] = [
  {
    key: "payment-reminder",
    name: "Payment reminder",
    subject: "Reminder: invoice {{invoiceNumber}} is overdue",
    body: [
      "Dear {{recipientName}},",
      "",
      "We have not yet received payment of invoice {{invoiceNumber}} for {{customerName}}, which was due on {{invoiceDueDate}}. The amount owed is {{amountOwed}}.",
      "",
      "If you have already paid, please disregard this reminder.",
      "",
      "Kind regards,",
      "{{companyName}}",
    ].join("\n"),
  },
  {
    key: "final-payment-reminder",
    name: "Final payment reminder",
    subject: "Final reminder: invoice {{invoiceNumber}}",
    body: [
      "Dear {{recipientName}},",
      "",
      "Invoice {{invoiceNumber}} for {{customerName}}, due on {{invoiceDueDate}}, is still unpaid. The amount owed is {{amountOwed}}.",
      "",
      "Please pay within 10 days. If you have already paid, please disregard this reminder.",
      "",
      "Kind regards,",
      "{{companyName}}",
    ].join("\n"),
  },
]

for (const spec of TEMPLATES) {
  const unfilled = [...unfilledByReminder(spec.subject), ...unfilledByReminder(spec.body)]
  if (unfilled.length > 0) throw new Error(`message templates seed: ${spec.name} names ${unfilled.join(", ")}, which a reminder does not fill`)
}

const entries = BILLING_PROJECTS.flatMap((project) => TEMPLATES.map((spec) => ({ project, spec })))
const entryKey = (entry: (typeof entries)[number]) => `${entry.project}:${entry.spec.key}`

/** The template ids, by `<project>:<template>` (`copenhagen:payment-reminder`). */
export const MESSAGE_TEMPLATE_IDS: Readonly<Record<string, string>> = keyed(entries, entryKey, "messageTemplate")

const ROWS: readonly (typeof messageTemplate.$inferInsert)[] = entries.map((entry) => ({
  id: required(MESSAGE_TEMPLATE_IDS, entryKey(entry), "message template"),
  companyId: COMPANY_ID,
  projectId: DEMO_PROJECT_IDS[entry.project],
  name: entry.spec.name,
  purpose: "billing",
  channel: "email",
  subject: entry.spec.subject,
  body: entry.spec.body,
  status: "active",
}))

export const MESSAGE_TEMPLATES_COUNTS = { messageTemplates: ROWS.length }
export type MessageTemplatesCounts = typeof MESSAGE_TEMPLATES_COUNTS

/**
 * Writes the billing templates into an open transaction and answers how many
 * rows it changed: the whole row on insert, and from then on their purpose
 * and status alone — a reminder step names an active billing template — while
 * their name, channel and words stay the tenant's.
 */
export async function applyMessageTemplates(tx: Tx): Promise<number> {
  return upsertOwned(tx, messageTemplate, ROWS, [messageTemplate.purpose, messageTemplate.status])
}
