// A subscription's and an agreement's lifecycle on the Pilot (#291, slice
// 10c): the dialogs of a change of service, a pause and a termination, and
// the readings their answers are told in. The dialogs spell the office's
// days as every effective-dated form here does — a change by the first day
// of the new service, a pause and a termination by their last day in — and
// the adapter's actions turn them into the wire's, whose ends are the first
// day out (lib/api/records/agreements.ts). What a pause offers and how it
// reads is judged on the project's day, the day the API's own clock rules
// are judged on.
import type { StopToRemove, SubscriptionPause } from "@waste/contracts/agreements"
import { lastDayIn, periodOn, type PeriodStanding } from "@waste/domain/periods"
import { count } from "@waste/domain/text"

import { AGREEMENTS_MODULE } from "./agreements"
import type { BusinessFormField, BusinessFormOption, BusinessFormSchema } from "./business-form-types"

const dialog = (recordKind: string, title: string, description: string, submitLabel: string, fields: readonly BusinessFormField[], warning?: string): BusinessFormSchema => ({
  key: "customers.agreements",
  mode: "action",
  recordKind,
  title,
  description,
  ...(warning === undefined ? {} : { warning }),
  submitLabel,
  sections: [{ id: "command", title, fields }],
  // The form dialog shows no dialog without an execution: what it does is append to the row's lifecycle.
  execution: { kind: "append-event", completionMessage: `${title} recorded.` },
})

/** Change service: the replacement's first day, and the product or the quantity it takes — what is left blank stays as it is. The products are the subscription's project's. */
export const CHANGE_SERVICE_FORM = (products: readonly BusinessFormOption[]): BusinessFormSchema =>
  dialog("Subscription", "Change service", "The subscription ends the day before and a new one begins with the product or the quantity given, at the same place; its bins go on serving it, with nothing moved.", "Change service", [
    { id: "from", label: "New service from", type: "date", required: true, description: "The first day of the new service." },
    { id: "productId", label: "Product", type: "select", options: products, description: "Blank keeps the product." },
    { id: "quantity", label: "Quantity", type: "number", min: 1, description: "Blank keeps the quantity." },
  ], "The subscription ends the day before the new service begins.")

/**
 * Move containers (#771): every container serving the subscription, or any of the agreement's, the day before goes on under
 * the subscription picked from that day, at the same place, all or none; the subscriptions offered are the picker's
 * (`moveTargetOptions`), judged on the day given.
 */
export const MOVE_CONTAINERS_FORM = (recordKind: string): BusinessFormSchema =>
  dialog(recordKind, "Move containers", "Every container serving it the day before goes on under the new subscription from that day, where it stands: its placement ends the day before, with no warehouse movement. One that cannot move stops them all.", "Move containers", [
    { id: "from", label: "Under the new subscription from", type: "date", required: true, description: "The first day its containers serve the new subscription." },
    { id: "toSubscriptionId", label: "New subscription", type: "select", required: true, relation: AGREEMENTS_MODULE, emptyLabel: "No subscription of this project at its place, in force from that day", description: "A subscription of the project at the same place, in force from that day." },
  ])

export const PAUSE_FORM: BusinessFormSchema = {
  ...dialog("Subscription pause", "Pause", "No collection is planned for the subscription's bins while it is paused; a stop already dispatched is named for removal by hand.", "Pause", [
    { id: "from", label: "Paused from", type: "date", required: true, description: "Today or later." },
    { id: "lastDay", label: "Last day paused", type: "date", description: "Blank pauses it until it is resumed." },
  ]),
  // Told at the field rather than as the wire's refusal, which names validFrom and validTo.
  validationRules: [{ type: "date-order", startField: "from", endField: "lastDay", message: "The last day paused comes on or after the first.", allowSame: true }],
}

export const TERMINATE_FORM: BusinessFormSchema = dialog("Agreement", "Terminate", "The agreement, its subscriptions and their placements end after this day; the bins stay in service until they are collected.", "Terminate", [
  { id: "lastDay", label: "Last day of service", type: "date", required: true },
], "The agreement, its subscriptions and their placements end after this day.")

/**
 * What a pause offers on the project's day: its cancel before it begins and on
 * its first day — a resume that day would leave it no day, which the API
 * refuses, so the API removes it instead — its resume while it runs after
 * that, and nothing once it has ended.
 */
export function pauseOffers(pause: Pick<SubscriptionPause, "validFrom" | "validTo">, today: string): "cancel" | "resume" | null {
  const standing = periodOn(pause, today)
  if (standing === "in-force" && pause.validFrom === today) return "cancel"
  return PAUSE_OFFERS[standing]
}

const PAUSE_OFFERS: Record<PeriodStanding, "cancel" | "resume" | null> = { upcoming: "cancel", "in-force": "resume", ended: null }

const PAUSE_STANDS: Record<PeriodStanding, string> = { upcoming: "planned", "in-force": "running", ended: "ended" }

export function pauseLine(pause: Pick<SubscriptionPause, "validFrom" | "validTo">, today: string): string {
  const span = pause.validTo === null ? `from ${pause.validFrom} until resumed` : `${pause.validFrom} – ${lastDayIn(pause.validTo)}`
  return `Paused ${span} · ${PAUSE_STANDS[periodOn(pause, today)]}`
}

const NAMED = 3

/** The sentence the stops a command left standing are told in, by route and day; null where it left none. */
export function stopsToRemoveSentence(stops: readonly StopToRemove[]): string | null {
  if (stops.length === 0) return null
  const named = stops.slice(0, NAMED).map((stop) => `${stop.routeLabel} on ${stop.operatingDate}`)
  const rest = stops.length > NAMED ? ` and ${stops.length - NAMED} more` : ""
  return `${count(stops.length, "stop")} to remove by hand: ${named.join(", ")}${rest}`
}
