// Refunds of a payer's credit on the Pilot (#429): money the office paid back,
// recorded through `/refunds` (apps/api/src/routes/refunds.ts). A customer's
// details read what each source of its credit holds to refund — a payment's
// remainder, or what a credit note leaves owing once its invoice is paid —
// and its refunds, through the client rather than the store, since a refund
// is no module's row: it is read on its payer. Recording one names its one
// source; a wrong one is undone by its reversal until a bank statement shows
// it paid out. The system records that a refund was paid; it moves no money.
import type { CustomerRefundable, Refund, RefundableSource, RefundCreate, RefundReason, RefundStatus } from "@waste/contracts/refunds"
import { minorDigitsOf } from "@waste/domain/finance/payments"
import { PAYEE_ACCOUNT_PATTERN, PAYEE_ACCOUNT_SHAPE } from "@waste/domain/finance/refunds"

import { formatMinor, minorOf } from "@/lib/commercial/money"

import { command, create, get, listAll, type ApiClient } from "../client"

export const REFUND_REASON_LABELS: Readonly<Record<RefundReason, string>> = {
  overpaid: "Paid more than owed",
  credited: "Credited after payment",
  "paid-twice": "Paid twice",
  "account-closed": "Account closed",
  other: "Other",
}

export const REFUND_STATUS_LABELS: Readonly<Record<RefundStatus, string>> = { recorded: "Recorded", "paid-out": "Paid out", reversed: "Reversed" }

/** `GET /customers/:id/refundable`: the payer's sources of credit holding something to refund, oldest first. */
export async function customerRefundable(client: ApiClient, customerServerId: string): Promise<RefundableSource[]> {
  return (await get<CustomerRefundable>(client, `/customers/${customerServerId}/refundable`)).sources
}

/** `GET /refunds?customerId=`: the refunds paid back to one payer, oldest first. */
export function customerRefunds(client: ApiClient, customerServerId: string): Promise<Refund[]> {
  return listAll<Refund>(client, "/refunds", { customerId: customerServerId })
}

/** `POST /refunds`: one refund, drawn on the source its body names. */
export async function recordRefund(client: ApiClient, body: RefundCreate): Promise<Refund> {
  return (await create<Refund>(client, "/refunds", body)).body
}

/** `POST /refunds/:id/reverse`: the refund undone, its reversal on it. */
export function reverseRefund(client: ApiClient, refundServerId: string): Promise<Refund> {
  return command<Refund>(client, `/refunds/${refundServerId}/reverse`)
}

/** What the refund dialog holds as a person types it. */
export type RefundDraft = { amount: string; refundedOn: string; reason: RefundReason | ""; payeeName: string; payeeAccount: string; note: string }

/** A draft for one source: all it holds, paid out today or on its own day if that is later, the reason its kind suggests. */
export const blankRefundDraft = (source: RefundableSource, today: string): RefundDraft => ({
  amount: (source.refundableMinor / 10 ** minorDigitsOf(source.currency)).toFixed(minorDigitsOf(source.currency)),
  refundedOn: today < source.on ? source.on : today,
  reason: source.source === "credit-note" ? "credited" : "overpaid",
  payeeName: "",
  payeeAccount: "",
  note: "",
})

/** A field the dialog says is wrong before the API is asked. */
export type RefundRefusal = { field: keyof RefundDraft; message: string }

/** The body a draft sends for one source, or the field that will not do; the API judges the rest — what the source holds, the days — under its locks. */
export function refundBodyOf(draft: RefundDraft, source: RefundableSource): RefundCreate | RefundRefusal {
  const amountMinor = minorOf(draft.amount, source.currency)
  if (Number.isNaN(amountMinor) || amountMinor <= 0) return { field: "amount", message: `Type an amount in ${source.currency} above zero` }
  if (amountMinor > source.refundableMinor) return { field: "amount", message: `At most ${formatMinor(source.refundableMinor, source.currency)}` }
  if (draft.refundedOn === "") return { field: "refundedOn", message: "Pick the day it was paid out" }
  if (draft.reason === "") return { field: "reason", message: "Pick why it was refunded" }
  const account = draft.payeeAccount.replace(/\s+/g, "").toUpperCase()
  if (account !== "" && !new RegExp(PAYEE_ACCOUNT_PATTERN).test(account)) return { field: "payeeAccount", message: `Type ${PAYEE_ACCOUNT_SHAPE}` }
  const payeeName = draft.payeeName.trim()
  const note = draft.note.trim()
  return {
    ...(source.source === "payment" ? { paymentId: source.id } : { creditNoteId: source.id }),
    amountMinor,
    refundedOn: draft.refundedOn,
    reason: draft.reason,
    ...(payeeName === "" ? {} : { payeeName }),
    ...(account === "" ? {} : { payeeAccount: account }),
    ...(note === "" ? {} : { note }),
  }
}

export const isRefundRefusal = (value: RefundCreate | RefundRefusal): value is RefundRefusal => "field" in value && "message" in value

/** A source as its line says it: what it is, from when, and what it holds to refund. */
export function refundableLine(source: RefundableSource): string {
  const what = source.source === "credit-note" ? `Credit note ${source.label ?? ""}`.trim() : `Payment${source.label === null ? "" : ` ${source.label}`}`
  return `${what} of ${source.on} · ${formatMinor(source.refundableMinor, source.currency)} to refund`
}

/** A refund as its line says it: its label, amount and day, why, and where it stands. */
export function refundLine(refund: Refund): string {
  const standing =
    refund.status === "paid-out" ? `paid out on ${refund.paidOutOn ?? ""}` : refund.status === "reversed" ? `reversed on ${refund.reversal?.refundedOn ?? ""}` : "not yet on a bank statement"
  return `${refund.label} · ${formatMinor(refund.amountMinor, refund.currency)} on ${refund.refundedOn} · ${REFUND_REASON_LABELS[refund.reason]} · ${standing}`
}

/** Only a refund recorded and not yet paid out is undone: paid out, the money is gone; reversed, it is undone already. */
export const refundUndoable = (refund: Refund): boolean => refund.status === "recorded"
