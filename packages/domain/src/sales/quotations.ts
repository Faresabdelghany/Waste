// Leads and their Quotations (M9 of #293, row 27.1): the sales pipeline that
// ends in a Customer, an Agreement and Subscriptions without re-entry.
//
// A Lead is a prospect the office works: open, qualified, lost with a reason
// and reopened, and won only by the acceptance of one of its quotations. A
// Quotation is an offer to a lead: lines of the project's products, each at a
// place and priced by the Price Engine (finance/pricing) on the day service
// would start, under the list the agreement would be priced under; a validity;
// and the cadence the agreement would bill at.
//
// The decisions this module holds (#397's scope note):
//
// - The status moves by command alone (LEAD_MOVES, QUOTATION_MOVES). A lead is
//   `won` by the acceptance, never by hand, and a won lead moves no more.
// - A draft is priced when its lines are written and again whenever what they
//   are priced on moves (the list, the day service starts); the price, the
//   winning row and what it matched are frozen on the line, so the quotation
//   reads as it was offered. Sending freezes the whole quotation: a sent one
//   is never edited, and a changed offer is a new quotation.
// - The validity is half-open (ADR-0005): `validFrom` is the day it was sent,
//   `validTo` the first day the offer no longer stands. Expired is a reading
//   of the period against a day, never a status.
// - Accepting converts in the same transaction. Each line is priced again on
//   the day service starts, and a line whose price is not what was quoted
//   refuses the acceptance: the customer is never billed other than they
//   accepted without the office seeing it, and a new quotation is the mend.
import { inForceOn } from "../periods"
import type { LeadStatus, QuotationStatus } from "./vocabulary"

export type LeadCommand = "qualify" | "lose" | "reopen" | "win"

/** How each command moves a Lead; `win` is the acceptance's, never a route of its own. */
export const LEAD_MOVES: Readonly<Record<LeadCommand, { from: readonly LeadStatus[]; to: LeadStatus }>> = {
  qualify: { from: ["open"], to: "qualified" },
  lose: { from: ["open", "qualified"], to: "lost" },
  reopen: { from: ["lost"], to: "open" },
  win: { from: ["open", "qualified"], to: "won" },
}

export type QuotationCommand = "send" | "decline" | "withdraw" | "accept"

export const QUOTATION_MOVES: Readonly<Record<QuotationCommand, { from: readonly QuotationStatus[]; to: QuotationStatus }>> = {
  send: { from: ["draft"], to: "sent" },
  decline: { from: ["sent"], to: "declined" },
  withdraw: { from: ["draft", "sent"], to: "withdrawn" },
  accept: { from: ["sent"], to: "accepted" },
}

/** The status a command moves a lead to from where it stands, or null where it may not. */
export function leadMoveOf(status: LeadStatus, command: LeadCommand): LeadStatus | null {
  const move = LEAD_MOVES[command]
  return move.from.includes(status) ? move.to : null
}

/** The status a command moves a quotation to from where it stands, or null where it may not. */
export function quotationMoveOf(status: QuotationStatus, command: QuotationCommand): QuotationStatus | null {
  const move = QUOTATION_MOVES[command]
  return move.from.includes(status) ? move.to : null
}

const or = (words: readonly string[]): string => words.join(" or ")

/** What a refused move of a lead is told: "Lead L-4 is won; lose takes one open or qualified". */
export function leadMoveRefusal(label: string, status: LeadStatus, command: LeadCommand): string {
  return `${label} is ${status}; ${command} takes one ${or(LEAD_MOVES[command].from)}`
}

/** What a refused move of a quotation is told: "Quotation Q-12 is accepted; withdraw takes one draft or sent". */
export function quotationMoveRefusal(label: string, status: QuotationStatus, command: QuotationCommand): string {
  return `${label} is ${status}; ${command} takes one ${or(QUOTATION_MOVES[command].from)}`
}

/** What a quotation for a lead no longer worked is told. */
export const leadNotQuotable = (label: string, status: LeadStatus): string =>
  status === "won" ? `${label} is won; a further offer to its customer is a new lead naming them` : `${label} is ${status}; reopen it before quoting`

/** What a change to a quotation that is no longer a draft is told. */
export const notADraft = (label: string, status: QuotationStatus): string => `${label} is ${status}; only a draft is changed, and a changed offer is a new quotation`

// The quotation's validity (ADR-0005).

/** The offer's period once sent: from the day sent to the first day it no longer stands. */
export type Validity = { validFrom: string; validTo: string }

/** Whether a sent quotation's offer has run out on the day: on or after its first day out. */
export const expiredOn = (validity: Pick<Validity, "validTo">, day: string): boolean => day >= validity.validTo

/** A quotation as the office reads it on a day: its status, a sent one's validity standing beside it. */
export function quotationReading(status: QuotationStatus, validTo: string | null, day: string): string {
  const word = status.charAt(0).toUpperCase() + status.slice(1)
  if (status !== "sent" || validTo === null) return word
  return expiredOn({ validTo }, day) ? "Sent · expired" : `Sent · valid until ${validTo}`
}

/** The lines and the days a send is judged on. */
export type SendCheck = {
  lines: readonly { position: number; blocked: boolean }[]
  validTo: string | null
  serviceStartsOn: string | null
  /** The project's today: the day the offer is sent on, its `validFrom`. */
  today: string
}

export const NO_LINES = "A quotation is sent with at least one line"
// Told in the office's words, the last day the offer stands until ("Offer stands until"), which is the day before the wire's `validTo`.
export const VALIDITY_NEEDED = "A quotation is sent with the last day its offer stands until"
export const VALIDITY_AHEAD = "The offer stands at least until today: its last day is not in the past"
export const START_NEEDED = "A quotation is sent with the day service would start"
export const lineBlocked = (position: number): string => `Line ${position} has no price; mend the price list or the line before sending`

/** The first reason a draft may not be sent, with the field it sits on, or null: a line, the validity and the start each given, every line priced. */
export function sendRefusal(check: SendCheck): { path: string; message: string } | null {
  if (check.lines.length === 0) return { path: "lines", message: NO_LINES }
  const blocked = check.lines.find((line) => line.blocked)
  if (blocked !== undefined) return { path: "lines", message: lineBlocked(blocked.position) }
  if (check.validTo === null) return { path: "validTo", message: VALIDITY_NEEDED }
  if (check.validTo <= check.today) return { path: "validTo", message: VALIDITY_AHEAD }
  if (check.serviceStartsOn === null) return { path: "serviceStartsOn", message: START_NEEDED }
  return null
}

export const ACCEPTED_BEFORE_SENT = "An acceptance falls on or after the day the quotation was sent"
export const acceptedAfterExpiry = (validTo: string): string => `The offer no longer stood on that day: it ran until ${validTo}, its first day out`

/** Whether an acceptance on the day falls inside the offer's validity; the sentence where it does not. */
export function acceptanceRefusal(validity: Validity, acceptedOn: string): string | null {
  if (acceptedOn < validity.validFrom) return ACCEPTED_BEFORE_SENT
  if (!inForceOn(validity, acceptedOn)) return acceptedAfterExpiry(validity.validTo)
  return null
}

// The price, quoted and priced again at the acceptance.

/** What a line was quoted at, or is priced at now: the unit price and the rate, or none where it is blocked. */
export type LinePrice = { unitPriceMinor: number; vatPercent: number; currency: string } | null

const amount = (minor: number, currency: string): string => `${(minor / 100).toFixed(2)} ${currency}`

/** What an acceptance whose line the Price Engine prices otherwise now is told, naming the line and both prices. */
export function priceDrift(position: number, quoted: LinePrice, now: LinePrice, on: string): string | null {
  if (quoted === null) return lineBlocked(position)
  if (now === null) return `Line ${position} has no price on ${on} any more; withdraw this quotation and quote again`
  if (now.unitPriceMinor === quoted.unitPriceMinor && now.vatPercent === quoted.vatPercent && now.currency === quoted.currency) return null
  return `Line ${position} was quoted at ${amount(quoted.unitPriceMinor, quoted.currency)} (${quoted.vatPercent} % VAT) and is priced at ${amount(now.unitPriceMinor, now.currency)} (${now.vatPercent} % VAT) on ${on}; withdraw this quotation and quote again`
}

/** A quotation's totals: the lines' nets and VAT summed, the priced ones alone, in its one currency. */
export function quotationTotals(lines: readonly { netMinor: number | null; vatMinor: number | null }[]): { netMinor: number; vatMinor: number; grossMinor: number } {
  const netMinor = lines.reduce((sum, line) => sum + (line.netMinor ?? 0), 0)
  const vatMinor = lines.reduce((sum, line) => sum + (line.vatMinor ?? 0), 0)
  return { netMinor, vatMinor, grossMinor: netMinor + vatMinor }
}

/** The most lines a quotation holds: a quotation is read whole, never paged. */
export const QUOTATION_LINES_MAX = 50

/** A line is a subscription to be: one product at one place. */
export const ONE_PLACE_A_LINE = "A line is delivered at one place: a property or a shared collection point"
export const EACH_LINE_ONCE = "Name each product at a place once: the agreement would subscribe to it once there"
