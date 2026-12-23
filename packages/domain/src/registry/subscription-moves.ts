// A container moved to another subscription where it stands (#771): the
// placement under its subscription ends on a day and the same container's
// placement under the new one begins there, at the same property or shared
// point, with no stock movement, since nothing moved. It is how a bin goes on
// serving when its agreement is replaced or renewed. The new subscription is
// the container's project's, another than the one it serves, at the place it
// serves, and in force on the day; the issue's own checks (#754,
// `subscription-fit`) hold the container to the product's type and the
// quantity. Each refusal is a sentence here, spelled once for the API and the
// web's pickers alike.
import { inForceOn, type Period } from "../periods"

/** Where a subscription or a placement serves: a property or a shared collection point, the other null. */
export type ServedAt = { propertyId: string | null; sharedCollectionPointId: string | null }

/** Whether two rows serve at the same place: the same property, or the same point, and a place at all. */
export function samePlace(a: ServedAt, b: ServedAt): boolean {
  if (a.propertyId !== null) return a.propertyId === b.propertyId
  return a.sharedCollectionPointId !== null && a.sharedCollectionPointId === b.sharedCollectionPointId
}

/** A subscription a container might move to: its project, its place and its period. */
export type MoveTarget = ServedAt & Period & { id: string; projectId: string }

/** Where the container serves now: its project, the place, and the subscription it serves, null for a public placement. */
export type MoveSource = { projectId: string; place: ServedAt; subscriptionId: string | null }

/**
 * Whether a container serving at `from` may move to the subscription from
 * `on`: the same project, another subscription, the same place, and in force
 * on the day (ADR-0005, half-open). What the pickers offer and the API's
 * body checks agree on; the product's type and the quantity are judged apart.
 */
export const movableTo = (target: MoveTarget, from: MoveSource, on: string): boolean =>
  target.projectId === from.projectId && target.id !== from.subscriptionId && samePlace(from.place, target) && inForceOn(target, on)

/** A move to the subscription the container already serves. */
export const ALREADY_SERVES = "The container already serves that subscription"

/** A move to a subscription at another place: a container that changes place is returned and issued again. */
export const notAtThePlace = (label: string): string => `Not at the place ${label} serves; a container that changes place is returned and issued again`

/** A move on or before the first day of the placement it would end, which would leave that placement no day. */
export const movesAfterItStarted = (label: string, from: string): string => `${label} serves there from ${from}: it moves to another subscription on a later day`

/** A move of a container no placement serves before the day. */
export const servesNowhereBefore = (label: string, on: string): string => `${label} serves at no placement before ${on}; issue it into service instead`

/** A move before a placement of the container that begins later, a change planned for then, which the new placement would run into. */
export const placedAgainFrom = (label: string, day: string): string => `${label} is placed again from ${day}; end that placement before moving it earlier`

/** A bulk move from a subscription or an agreement no container serves on the day before. */
export const NOTHING_TO_MOVE = "No container serves it on the day before; there is nothing to move"

/** The history's line for a move: the subscription it serves now, and from when. */
export const movedTo = (subscription: string, on: string): string => `Moved to subscription ${subscription} from ${on}`
