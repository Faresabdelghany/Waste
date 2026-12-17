// The notifications' closed lists (O16 of #290), spelled once for the
// database's CHECK and the contracts' `z.enum`, as the Registry's are
// (registry/vocabulary.ts says why one tuple serves both).
import type { MessageTemplatePurpose } from "../messaging/vocabulary"
import type { OutboxKind } from "../outbox/vocabulary"

/**
 * What a staff member may be told about by e-mail: an alert raised in a
 * project they work in (at or above the severity they pick), and a ticket
 * assigned to them. Each is the outbox kind of the same name, which the
 * worker's notifications consumer takes. Nothing is sent to anyone who has
 * not opted in (the coordinator's default, pending the owner's review on #351).
 */
export const NOTIFICATION_EVENTS = ["alert-raised", "ticket-assigned"] as const satisfies readonly OutboxKind[]

export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number]

/**
 * What a customer may be told about (O16 of #290, part b): their Bulky
 * Booking booked, cancelled, collected, or not collected — the last two read
 * off its stop's `pickup-completed` and `pickup-failed`. A project sends one
 * only where a notification rule maps it to a message template; nothing has
 * a default text (the coordinator's default, pending the owner's review on
 * #351).
 *
 * C18 of #291 adds the service notifications as rows of the same rules: a
 * collection reminder the day before a scheduled collection, a reply on a
 * ticket the customer can read and the ticket completed, and a broadcast
 * to the customers of a route's stops when the route is cancelled or late.
 *
 * C16 of #291 adds a document's e-mail to its payer: an invoice issued and a
 * credit note issued, billing notices (`BILLING_NOTICES`), sent from a
 * billing template whatever the customer chose about service messages.
 */
export const CUSTOMER_NOTICE_EVENTS = [
  "bulky-booking-booked",
  "bulky-booking-cancelled",
  "bulky-booking-collected",
  "bulky-booking-not-collected",
  "collection-reminder",
  "ticket-replied",
  "ticket-completed",
  "route-cancelled",
  "route-late",
  "invoice-issued",
  "credit-note-issued",
] as const

export type CustomerNoticeEvent = (typeof CUSTOMER_NOTICE_EVENTS)[number]

/** The notices that go to every customer of a route's stops: a rule for one may narrow them to stops inside its `notification` planning areas (C18 of #291). */
export const BROADCAST_NOTICES = ["route-cancelled", "route-late"] as const satisfies readonly CustomerNoticeEvent[]

/** The notices that are billing messages (C16 of #291): a document e-mailed to its payer, from a billing template, owed whatever the customer chose; every other notice is a service message. */
export const BILLING_NOTICES = ["invoice-issued", "credit-note-issued"] as const satisfies readonly CustomerNoticeEvent[]
export type BillingNotice = (typeof BILLING_NOTICES)[number]

/** What a notice's template is for: billing for a document's e-mail, service for every other notice. */
export const noticePurpose = (notice: CustomerNoticeEvent): MessageTemplatePurpose => ((BILLING_NOTICES as readonly CustomerNoticeEvent[]).includes(notice) ? "billing" : "service")

/** Every list of this module by its name. */
export const NOTIFICATIONS_VOCABULARIES = { NOTIFICATION_EVENTS, CUSTOMER_NOTICE_EVENTS } as const satisfies Record<string, readonly [string, ...string[]]>
