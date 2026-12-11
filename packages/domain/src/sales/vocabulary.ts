// The sales pipeline's closed lists (M9 of #293, row 27.1): a Lead, what the
// office did about it, and the Quotation it was offered. Spelled once for the
// database's CHECK and the contracts' `z.enum`, as the Registry's are
// (registry/vocabulary.ts says why one tuple serves both).

/** Where a Lead came from. */
export const LEAD_SOURCES = ["phone", "email", "web-form", "referral", "tender", "walk-in", "other"] as const

/**
 * Where a Lead stands: open as it arrives, qualified once the office judges it
 * worth a quotation, won by the acceptance of one of its quotations (never set
 * by hand), or lost with the reason. A lost lead may be reopened; a won one is
 * final, and further sales to its customer are a new lead naming them.
 */
export const LEAD_STATUSES = ["open", "qualified", "won", "lost"] as const

/** What the office did about a Lead, appended to its activities: a call, an e-mail, a meeting, a site visit, or a note. */
export const LEAD_ACTIVITY_KINDS = ["call", "email", "meeting", "site-visit", "note"] as const

/**
 * Where a Quotation stands: a draft the office prices and edits; sent, its
 * lines and validity frozen; accepted, converted into a Customer, an Agreement
 * and Subscriptions in the same transaction; declined by the prospect; or
 * withdrawn by the office. Whether a sent quotation has expired is a reading
 * of its validity against a day (ADR-0005), never a status.
 */
export const QUOTATION_STATUSES = ["draft", "sent", "accepted", "declined", "withdrawn"] as const

/** How a prospect's acceptance reached the office, which records it: a signed copy by letter or scan, an e-mail, a call, or at the counter. */
export const ACCEPTANCE_CHANNELS = ["signed-copy", "email", "phone", "counter"] as const

export type LeadSource = (typeof LEAD_SOURCES)[number]
export type LeadStatus = (typeof LEAD_STATUSES)[number]
export type LeadActivityKind = (typeof LEAD_ACTIVITY_KINDS)[number]
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number]
export type AcceptanceChannel = (typeof ACCEPTANCE_CHANNELS)[number]

/** A Lead a quotation may be made for: one still being worked. A won lead's customer gets further quotations through a new lead naming them. */
export const QUOTABLE_LEAD_STATUSES = ["open", "qualified"] as const satisfies readonly LeadStatus[]

/** Every list of this module by its name. */
export const SALES_VOCABULARIES = {
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_ACTIVITY_KINDS,
  QUOTATION_STATUSES,
  ACCEPTANCE_CHANNELS,
} as const satisfies Record<string, readonly [string, ...string[]]>
