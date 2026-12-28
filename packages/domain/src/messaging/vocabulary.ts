// Messaging's closed lists (#291 C15), spelled once for the database's CHECK
// and the contracts' `z.enum`, as the Registry's are (registry/vocabulary.ts
// says why one tuple serves both). A message goes to one of the company's own
// user accounts, gated by that person's notification preferences, and its text
// is rendered by the domain from its event (notifications/notices.ts).

/** How a message reaches its recipient: e-mail first, SMS second. A channel added here needs its provider's door in the worker. */
export const MESSAGE_CHANNELS = ["email", "sms"] as const

/** Where a message on the delivery log stands: queued for the worker, sent by the provider, or failed past its attempts. Sent and failed are final. */
export const MESSAGE_STATUSES = ["queued", "sent", "failed"] as const

export type MessageChannel = (typeof MESSAGE_CHANNELS)[number]
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]

/** Every list of this module by its name. */
export const MESSAGING_VOCABULARIES = {
  MESSAGE_CHANNELS,
  MESSAGE_STATUSES,
} as const satisfies Record<string, readonly string[]>
