// What a move to another subscription offers (#771): the subscriptions a
// container, or every container of a subscription or an agreement, may go on
// under where it stands — the project's, another than the one it serves, at
// the same property or shared point, in force on the first day of the move —
// by the domain's own rule (`movableTo`), which the API's body checks agree
// with. A row read from the store carries its place and its project by web
// id, and its last day in as every form here spells an end, so the period is
// turned back into the wire's half-open one before it is judged. One
// container's move is held, as the API holds it, to the new product's type
// and fraction — the move keeps the placement's fraction (#779) — and a
// subscription holding its quantity is listed disabled, saying so, as Issue
// into service lists it (#754).
import { firstDayOut } from "@waste/domain/periods"
import { peakInForce, productCollects, productTakes } from "@waste/domain/registry/subscription-fit"
import { movableTo, type MoveSource, type MoveTarget, type ServedAt } from "@waste/domain/registry/subscription-moves"

import { servingReadingOf } from "@/lib/prototype/route-schemes/matching"
import { typed } from "@/lib/records/fields"

import { isSubscriptionRecord } from "./agreements"
import type { BusinessFormOption } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { fullLabel } from "./place-pickers"

const valueOf = (record: BusinessRecord, key: string): string | null => {
  const value = record.submittedValues?.[key]
  return typeof value === "string" && value !== "" ? value : null
}

/** Where a subscription's record serves, by its place's web id. */
const placeOf = (record: BusinessRecord): ServedAt => ({ propertyId: valueOf(record, "propertyId"), sharedCollectionPointId: valueOf(record, "sharedPointId") })

/** A subscription's record as a target the domain judges; undefined without a project or a first day. */
function targetOf(record: BusinessRecord): MoveTarget | undefined {
  const projectId = valueOf(record, "projectId")
  const validFrom = valueOf(record, "validFrom")
  if (projectId === null || validFrom === null) return undefined
  const lastDay = valueOf(record, "validTo")
  return { id: record.id, projectId, ...placeOf(record), validFrom, validTo: lastDay === null ? null : firstDayOut(lastDay) }
}

/** Where a container's record serves: its subscription's place, or its public placement's point; undefined where it serves nowhere the store can read. */
export function containerSource(container: BusinessRecord, subscriptions: readonly BusinessRecord[]): MoveSource | undefined {
  const projectId = valueOf(container, "projectId")
  if (projectId === null) return undefined
  const subscriptionId = valueOf(container, "subscriptionId")
  if (subscriptionId === null) {
    const point = valueOf(container, "sharedPointId")
    return point === null ? undefined : { projectId, place: { propertyId: null, sharedCollectionPointId: point }, subscriptionId: null }
  }
  const served = subscriptions.find((record) => record.id === subscriptionId)
  return served === undefined ? undefined : { projectId, place: placeOf(served), subscriptionId }
}

/** Where a subscription's containers serve: at its own place, under it. */
export function subscriptionSource(record: BusinessRecord): MoveSource | undefined {
  const projectId = valueOf(record, "projectId")
  return projectId === null ? undefined : { projectId, place: placeOf(record), subscriptionId: record.id }
}

/** Where an agreement's containers serve: under each of its subscriptions, at each one's place. */
export function agreementSources(agreement: BusinessRecord, subscriptions: readonly BusinessRecord[]): MoveSource[] {
  return subscriptions.filter((record) => isSubscriptionRecord(record) && valueOf(record, "agreementId") === agreement.id).flatMap((record) => subscriptionSource(record) ?? [])
}

/** What one container's move is held to beyond the place and the day: the container, the products the subscriptions name and the containers whose serving counts against a quantity. */
export type MoveFit = { container: BusinessRecord; products: readonly BusinessRecord[]; containers: readonly BusinessRecord[] }

/**
 * Whether a subscription's product takes the container's type and collects
 * the fraction its placement serves (#754, #779): a product naming neither
 * takes any, and one the store holds no product of is offered for the API
 * to judge, as a container whose type or fraction it does not read is.
 */
function productFits(subscription: BusinessRecord, fit: MoveFit): boolean {
  const productId = typed(subscription, "productId")
  const sold = productId === undefined ? undefined : fit.products.find((candidate) => candidate.id === productId)
  if (sold === undefined) return true
  const containerType = typed(fit.container, "containerType")
  const fraction = typed(fit.container, "wasteFraction")
  return (containerType === undefined || productTakes(typed(sold, "containerType") ?? null, containerType)) && (fraction === undefined || productCollects(typed(sold, "wasteFraction") ?? null, fraction))
}

/** A subscription holding its quantity from `on` on, counted off the other containers' serving at the fullest day (`peakInForce`, the API's own count): its option disabled, saying so. */
function withRoom(option: BusinessFormOption, subscription: BusinessRecord, fit: MoveFit, on: string): BusinessFormOption {
  const quantity = Number(typed(subscription, "quantity") ?? "1")
  if (!Number.isInteger(quantity) || quantity < 1) return option
  const placed = fit.containers
    .filter((record) => record.id !== fit.container.id)
    .flatMap((record) => servingReadingOf(record)?.periods ?? [])
    .filter((period) => period.subscriptionId === subscription.id)
    .map((period) => ({ validFrom: period.from, validTo: period.until }))
  const inService = peakInForce(placed, on)
  return inService < quantity ? option : { ...option, label: `${option.label} · ${fullLabel(inService, quantity)}`, disabled: true }
}

/**
 * The subscriptions a move from any of `sources` may go to from `on`, each
 * named with the place it is delivered at, as the issue's picker names one.
 * One container's move (`fit`) offers only those whose product takes its
 * type and fraction, a full one listed disabled. Nothing before the first
 * day is known.
 */
export function moveTargetOptions(subscriptions: readonly BusinessRecord[], sources: readonly MoveSource[], on: string | undefined, fit?: MoveFit): BusinessFormOption[] {
  if (on === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(on)) return []
  return subscriptions
    .filter(isSubscriptionRecord)
    .filter((record) => {
      const target = targetOf(record)
      return target !== undefined && sources.some((source) => movableTo(target, source, on)) && (fit === undefined || productFits(record, fit))
    })
    .map((record) => {
      const place = record.facts.Property ?? record.facts["Shared collection point"]
      const option = { value: record.id, label: place === undefined ? record.name : `${record.name} · ${place}` }
      return fit === undefined ? option : withRoom(option, record, fit, on)
    })
}
