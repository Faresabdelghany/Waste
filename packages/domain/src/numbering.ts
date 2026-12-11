// A numbered document as a person reads it: the number the database keeps in
// its company's unbroken series, under the series' prefix — a route `RC-1042`,
// a ticket `T-8831`, an invoice `INV-26007188` and a credit note
// `CN-26007189` (one series, the prefix telling the kinds apart), a scale
// ticket `ST-12`, a bale `BL-7` and a sales contract `SC-3` (M25 of #293), a
// refund `RF-7` (#429), a settlement statement `SB-3` (self-billing, #291
// C25), a lead `L-4` and a quotation `Q-17` (M9 of #293). The prefix is
// presentation, never stored, so a series is renamed here alone; a label read
// back — a bank line naming an invoice — is parsed by the same table.
import { WHOLE_NUMBER_PATTERN } from "./requests"

export const NUMBER_PREFIXES = {
  route: "RC-",
  ticket: "T-",
  invoice: "INV-",
  "credit-note": "CN-",
  "scale-ticket": "ST-",
  bale: "BL-",
  "sales-contract": "SC-",
  refund: "RF-",
  "settlement-statement": "SB-",
  lead: "L-",
  quotation: "Q-",
} as const

export type NumberedDocument = keyof typeof NUMBER_PREFIXES

/** The label a document is named by, from the number its series gave it. */
export const numberLabel = (document: NumberedDocument, number: number): string => `${NUMBER_PREFIXES[document]}${number}`

/** The number a label names under a document's prefix, or null where it is another document's or no number at all. */
export function numberOf(document: NumberedDocument, label: string): number | null {
  const prefix = NUMBER_PREFIXES[document]
  if (!label.startsWith(prefix)) return null
  const digits = label.slice(prefix.length)
  return new RegExp(WHOLE_NUMBER_PATTERN).test(digits) ? Number(digits) : null
}

/** A route's label: `RC-1042`. */
export const routeLabel = (number: number): string => numberLabel("route", number)

/** A ticket's label: `T-8831`. */
export const ticketLabel = (number: number): string => numberLabel("ticket", number)

/** An invoice's or a credit note's label, by the kind the row carries: `INV-26007188`, `CN-26007189`. */
export const invoiceLabel = (kind: "invoice" | "credit-note", number: number): string => numberLabel(kind, number)

/** A bale's label: `BL-7`. */
export const baleLabel = (number: number): string => numberLabel("bale", number)

/** A sales contract's label: `SC-3`. */
export const salesContractLabel = (number: number): string => numberLabel("sales-contract", number)

/** A scale ticket's label: `ST-12`. */
export const scaleTicketLabel = (number: number): string => numberLabel("scale-ticket", number)

/** A refund's label: `RF-7`, which the transfer paying it out quotes so its bank line finds it (#429). */
export const refundLabel = (number: number): string => numberLabel("refund", number)

/** A settlement statement's label (#291 C25): `SB-3`, the company's self-billing series. */
export const settlementStatementLabel = (number: number): string => numberLabel("settlement-statement", number)

/** A lead's label: `L-4`. */
export const leadLabel = (number: number): string => numberLabel("lead", number)

/** A quotation's label: `Q-17`. */
export const quotationLabel = (number: number): string => numberLabel("quotation", number)
