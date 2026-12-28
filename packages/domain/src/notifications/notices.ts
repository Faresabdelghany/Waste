// What a staff member is told (O16 of #290), pure: whether an alert reaches
// the severity a person picked, and the e-mail an alert raised, a ticket
// assigned or a counting rule's ticket becomes. The worker's notifications
// consumer queues it through @waste/db's `queueStaffMessage` to each person
// who opted in. A ticket's number reads as the API spells it, `T-<number>`.
import type { AlertSeverity, TicketPriority } from "../resolution/vocabulary"
import { ALERT_SEVERITIES } from "../resolution/vocabulary"

/** Whether an alert of `severity` reaches a person's `threshold`: the tuple runs from critical down to low. */
export const severityReaches = (severity: AlertSeverity, threshold: AlertSeverity): boolean => ALERT_SEVERITIES.indexOf(severity) <= ALERT_SEVERITIES.indexOf(threshold)

/** One e-mail to one person: its subject and its plain-text body. */
export type Notice = { subject: string; body: string }

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
const signed = (companyName: string) => `— ${companyName}`

/** An alert raised, as its e-mail reads. */
export function alertNotice(alert: { severity: AlertSeverity; title: string; details: string; detectedAt: string }, where: { projectName: string; companyName: string }): Notice {
  return {
    subject: `${capitalised(alert.severity)} alert · ${alert.title}`,
    body: [`A ${alert.severity} alert was raised in ${where.projectName}.`, "", alert.title, alert.details, "", `Detected ${alert.detectedAt}.`, "", signed(where.companyName)].join("\n"),
  }
}

/** A ticket assigned to its new assignee, as its e-mail reads. */
export function ticketAssignedNotice(ticket: { number: number; subject: string; priority: TicketPriority; dueAt: string | null }, where: { projectName: string; companyName: string; recipientName: string }): Notice {
  const label = `T-${ticket.number}`
  return {
    subject: `Ticket ${label} assigned to you · ${ticket.subject}`,
    body: [
      `${where.recipientName}, ticket ${label} in ${where.projectName} is now yours.`,
      "",
      ticket.subject,
      `Priority: ${ticket.priority}.`,
      ...(ticket.dueAt === null ? [] : [`Due ${ticket.dueAt}.`]),
      "",
      signed(where.companyName),
    ].join("\n"),
  }
}

/** A ticket a counting rule opened (#547 of #544), as its e-mail to each member of the team it waits with reads: told whatever their own choices, since the rule's administrator asked for it. */
export function countingTicketNotice(ticket: { number: number; subject: string; description: string }, where: { projectName: string; companyName: string; teamName: string }): Notice {
  const label = `T-${ticket.number}`
  return {
    subject: `Ticket ${label} for ${where.teamName} · ${ticket.subject}`,
    body: [`A counting rule opened ticket ${label} in ${where.projectName}, waiting with ${where.teamName}.`, "", ticket.subject, ticket.description, "", signed(where.companyName)].join("\n"),
  }
}
