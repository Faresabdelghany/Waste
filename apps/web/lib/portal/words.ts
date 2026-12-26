// The portal's words for its customer (#383): where a Ticket stands and what
// it ended in, how an Invoice is to be read, and when something happened.
// Plain words, not the office's statuses: a customer is told what it means to
// them. A colour is left to what asks something of them, an overdue invoice.
import type { PortalInvoice, PortalTicket } from "@waste/contracts/portal"
import type { TicketKind, TicketResolution, TicketStatus } from "@waste/domain/resolution/vocabulary"

import type { StatusTone } from "@/components/ui/status-badge"
import { formatMinor } from "@/lib/commercial/money"
import { formatShortDate } from "@/lib/format/dates"

/** A date or an amount kept on one line, however narrow the phone. */
const together = (text: string): string => text.replaceAll(" ", "\u00a0")

const STATUS_WORDS: Readonly<Record<TicketStatus, string>> = { open: "Received", "in-progress": "Being handled", pending: "Waiting", "on-hold": "On hold", completed: "Done", rejected: "Closed" }

const RESOLUTION_WORDS: Readonly<Record<TicketResolution, string>> = { recollected: "New collection arranged", serviced: "Done", answered: "Answered", "no-action": "Closed", duplicate: "Closed, already reported" }

/** What a kind of case is called to the customer; null where the word says nothing. */
const KIND_WORDS: Readonly<Record<TicketKind, string | null>> = {
  "missed-collection": "Missed collection",
  overflow: "Overfull container",
  "access-issue": "Access",
  "container-request": "Container request",
  "container-defect": "Damaged container",
  complaint: "Complaint",
  "fly-tipping": "Fly-tipping",
  // The office's own work, seen only once the office has written to the customer on it.
  "proof-follow-up": null,
  "reported-problem": null,
  "rejected-command": null,
  "internal-task": null,
  other: null,
}

/** Where a ticket stands, or what it ended in. */
export const ticketStanding = ({ status, resolution }: Pick<PortalTicket, "status" | "resolution">): string => (status === "completed" && resolution !== null ? RESOLUTION_WORDS[resolution] : STATUS_WORDS[status])

/** The line under a ticket's subject: `T-8831 · Missed collection · 5 Oct 2026`. */
export const ticketLine = ({ label, kind, occurredAt }: Pick<PortalTicket, "label" | "kind" | "occurredAt">, timeZone?: string): string => [label, KIND_WORDS[kind], together(dayOf(occurredAt, timeZone))].filter((part) => part !== null).join(" · ")

const PAYMENT_WORDS: Readonly<Record<NonNullable<PortalInvoice["paymentStatus"]>, { word: string; tone: StatusTone }>> = {
  open: { word: "To pay", tone: "neutral" },
  "partially-paid": { word: "Partly paid", tone: "neutral" },
  paid: { word: "Paid", tone: "success" },
  overdue: { word: "Overdue", tone: "destructive" },
  credited: { word: "Credited", tone: "neutral" },
}

/** How a document stands for its payer: a credit note asks nothing of them. */
export const invoiceStanding = ({ paymentStatus }: Pick<PortalInvoice, "paymentStatus">): { word: string; tone: StatusTone } => (paymentStatus === null ? { word: "Credit note", tone: "neutral" } : PAYMENT_WORDS[paymentStatus])

/** The line under a document's label: when it was issued, when it is due while something is owed, and what is left of it once a part is paid. */
export function invoiceLine({ issuedOn, dueOn, grossMinor, outstandingMinor, currency }: Pick<PortalInvoice, "issuedOn" | "dueOn" | "grossMinor" | "outstandingMinor" | "currency">): string {
  const parts = [together(`Issued ${formatShortDate(issuedOn)}`)]
  if (outstandingMinor > 0) parts.push(together(`due ${formatShortDate(dueOn)}`))
  if (outstandingMinor > 0 && outstandingMinor < grossMinor) parts.push(together(`${formatMinor(outstandingMinor, currency)} left to pay`))
  return parts.join(" · ")
}

/** The day of an instant on the reader's own clock, `5 Oct 2026`; `timeZone` for a test. */
export const dayOf = (instant: string, timeZone?: string): string => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(instant))

/** The day and the time of an instant on the reader's own clock, `5 Oct 2026, 14:02`. */
export const momentOf = (instant: string, timeZone?: string): string => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(instant))
