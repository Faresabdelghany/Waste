// What a move to another subscription offers (#771): the subscriptions a
// container, or every container of a subscription or an agreement, may go on
// under where it stands — the project's, another than the one it serves, at
// the same property or shared point, in force on the first day of the move —
// by the domain's own rule (`movableTo`), which the API's body checks agree
// with. A row read from the store carries its place and its project by web
// id, and its last day in as every form here spells an end, so the period is
// turned back into the wire's half-open one before it is judged. The
// product's type and the quantity are the API's to judge (#754).
import { firstDayOut } from "@waste/domain/periods"
import { movableTo, type MoveSource, type MoveTarget, type ServedAt } from "@waste/domain/registry/subscription-moves"

import { isSubscriptionRecord } from "./agreements"
import type { BusinessFormOption } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"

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

/**
 * The subscriptions a move from any of `sources` may go to from `on`, each
 * named with the place it is delivered at, as the issue's picker names one.
 * Nothing before the first day is known.
 */
export function moveTargetOptions(subscriptions: readonly BusinessRecord[], sources: readonly MoveSource[], on: string | undefined): BusinessFormOption[] {
  if (on === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(on)) return []
  return subscriptions
    .filter(isSubscriptionRecord)
    .filter((record) => {
      const target = targetOf(record)
      return target !== undefined && sources.some((source) => movableTo(target, source, on))
    })
    .map((record) => {
      const place = record.facts.Property ?? record.facts["Shared collection point"]
      return { value: record.id, label: place === undefined ? record.name : `${record.name} · ${place}` }
    })
}
