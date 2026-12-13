// A container moved to another subscription where it stands (#771): the
// placement it serves ends on `on` and the same container's placement under
// the new subscription begins there, at the same property or shared point,
// with the same fraction and frequency override. Nothing moved, so no stock
// movement is written: the ledger still reads the container in service, and
// its next return ends whichever placement is in force then (`endPlacement`).
// The two placement rows are one request, so the audit trail reads them as
// one change of the container.
//
// The order is the ledger's and the API's: the container's lock and its state
// first (in service, `requireDeparture`'s sentence), then the subscriptions'
// locks — the one it serves and the new one, in id order, so two moves
// between the same pair take turns — and the rows read again underneath; then
// every invalid input (the new subscription the project's, another than the
// one it serves, at the same place, in force on the day, its product taking
// the container's type and collecting the placement's fraction (#779), the
// day after the placement's first), then every
// conflict (a placement of the container beginning on or after the day, the
// place no longer served, the subscription's quantity full). A bulk move
// (`moveServingContainers`) takes every container's lock first, in id order,
// and moves them one by one in the caller's transaction, so a refusal of any
// leaves none moved.
import { inForceOn } from "@waste/domain/periods"
import { Refused } from "@waste/domain/refusal"
import { refuseUnservedPlace } from "@waste/domain/registry/served-places"
import { productCollects, wrongFraction } from "@waste/domain/registry/subscription-fit"
import { ALREADY_SERVES, movesAfterItStarted, NOTHING_TO_MOVE, notAtThePlace, placedAgainFrom, samePlace, servesNowhereBefore, type ServedAt } from "@waste/domain/registry/subscription-moves"
import { and, asc, desc, eq, gte, inArray, isNull, lt, or } from "drizzle-orm"

import type { Tx } from "../client"
import { newId } from "../ids"
import { subscription } from "../schema/agreements"
import { product, wasteFraction } from "../schema/catalogue"
import { container, containerServicePlacement } from "../schema/containers"
import { property, sharedCollectionPoint } from "../schema/customers"
import { lockRow, lockRows, refuseOverlap, type Actor } from "./shared"
import { ALREADY_PLACED, alreadyPlaced, OUTSIDE_SUBSCRIPTION, requireDeparture, requireFitsProduct, requireRoom, type ContainerRef } from "./stock-ledger"

/** What a move names: the subscription the container serves from `on`, the first day under it. */
export type SubscriptionMoveValues = { subscriptionId: string; on: string }

/** What a move of a subscription that is not the container's project's is told; the issue's lookup says the same. */
const NOT_A_SUBSCRIPTION = "Not a subscription of this container's project"

type Within = { companyId: string; projectId: string }

/** The subscription a move names, held to the container's project, with its place, its period and the state of its place. */
async function findTarget(tx: Tx, within: Within, id: string) {
  const [row] = await tx
    .select({
      id: subscription.id,
      propertyId: subscription.propertyId,
      sharedCollectionPointId: subscription.sharedCollectionPointId,
      validFrom: subscription.validFrom,
      validTo: subscription.validTo,
      propertyStatus: property.status,
      sharedCollectionPointStatus: sharedCollectionPoint.status,
    })
    .from(subscription)
    .leftJoin(property, and(eq(property.companyId, within.companyId), eq(property.id, subscription.propertyId)))
    .leftJoin(sharedCollectionPoint, and(eq(sharedCollectionPoint.companyId, within.companyId), eq(sharedCollectionPoint.id, subscription.sharedCollectionPointId)))
    .where(and(eq(subscription.companyId, within.companyId), eq(subscription.projectId, within.projectId), eq(subscription.id, id)))
    .limit(1)
  if (row === undefined) throw Refused.invalid("subscriptionId", NOT_A_SUBSCRIPTION)
  return row
}

/**
 * The new subscription's product collects the fraction the placement serves
 * (#779): the move keeps the placement's fraction, so a product naming
 * another — a Paper collection for a Residual bin — is refused at the
 * subscription, in the domain's sentence. A product naming none collects any.
 */
async function requireCollectsFraction(tx: Tx, within: Within, subject: ContainerRef, subscriptionId: string, wasteFractionId: string): Promise<void> {
  const [sold] = await tx
    .select({ product: product.name, productFractionId: product.wasteFractionId, productFraction: wasteFraction.name })
    .from(subscription)
    .innerJoin(product, and(eq(product.companyId, within.companyId), eq(product.id, subscription.productId)))
    .leftJoin(wasteFraction, and(eq(wasteFraction.companyId, within.companyId), eq(wasteFraction.id, product.wasteFractionId)))
    .where(and(eq(subscription.companyId, within.companyId), eq(subscription.id, subscriptionId)))
    .limit(1)
  if (sold === undefined || productCollects(sold.productFractionId, wasteFractionId)) return
  const [held] = await tx
    .select({ name: wasteFraction.name })
    .from(wasteFraction)
    .where(and(eq(wasteFraction.companyId, within.companyId), eq(wasteFraction.id, wasteFractionId)))
    .limit(1)
  throw Refused.invalid("subscriptionId", wrongFraction({ product: sold.product, productFraction: sold.productFraction ?? "", container: subject.label, containerFraction: held?.name ?? wasteFractionId }))
}

/** The container's placement the move ends: its latest to begin before `on`, with the place it serves at — its subscription's, or its own point for a public placement — and that subscription's end. */
async function placementBefore(tx: Tx, companyId: string, subject: ContainerRef, on: string) {
  const [row] = await tx
    .select({
      id: containerServicePlacement.id,
      subscriptionId: containerServicePlacement.subscriptionId,
      ownPointId: containerServicePlacement.sharedCollectionPointId,
      wasteFractionId: containerServicePlacement.wasteFractionId,
      serviceFrequencyId: containerServicePlacement.serviceFrequencyId,
      validFrom: containerServicePlacement.validFrom,
      validTo: containerServicePlacement.validTo,
      propertyId: subscription.propertyId,
      subscriptionPointId: subscription.sharedCollectionPointId,
      subscriptionValidTo: subscription.validTo,
    })
    .from(containerServicePlacement)
    .leftJoin(subscription, and(eq(subscription.companyId, companyId), eq(subscription.id, containerServicePlacement.subscriptionId)))
    .where(and(eq(containerServicePlacement.companyId, companyId), eq(containerServicePlacement.containerId, subject.id), lt(containerServicePlacement.validFrom, on)))
    .orderBy(desc(containerServicePlacement.validFrom))
    .limit(1)
  return row
}

/**
 * Moves one container to another subscription from `on` (#771), in the
 * caller's transaction: the placement it serves ends there, where it runs
 * past the day, and the same container's placement under the new
 * subscription begins there, open. One that already ended on or before the
 * day — a terminated agreement's, whose bin stayed — ends nothing more. The
 * caller found the container under its own scope. Answers the new
 * placement's id.
 */
export async function moveToSubscription(tx: Tx, actor: Actor, subject: ContainerRef, values: SubscriptionMoveValues): Promise<string> {
  const { companyId } = actor
  const within = { companyId, projectId: subject.projectId }
  const { on } = values

  // The container's lock and its state: in service, or the return's own sentence.
  await requireDeparture(tx, companyId, subject, "return")
  const found = await placementBefore(tx, companyId, subject, on)
  const target = await findTarget(tx, within, values.subscriptionId)

  // The subscription it serves and the new one, in id order, and both read again underneath.
  await lockRows(tx, subscription, companyId, [...new Set([found?.subscriptionId ?? null, target.id].filter((id): id is string => id !== null))])
  if (found?.ownPointId != null) await lockRow(tx, sharedCollectionPoint, { companyId, id: found.ownPointId })
  const current = await placementBefore(tx, companyId, subject, on)
  const into = await findTarget(tx, within, values.subscriptionId)

  // Every invalid input, in the order a person reads the form: which subscription, then which day.
  if (current === undefined) {
    const [first] = await tx
      .select({ validFrom: containerServicePlacement.validFrom })
      .from(containerServicePlacement)
      .where(and(eq(containerServicePlacement.companyId, companyId), eq(containerServicePlacement.containerId, subject.id)))
      .orderBy(asc(containerServicePlacement.validFrom))
      .limit(1)
    throw Refused.invalid("on", first === undefined ? servesNowhereBefore(subject.label, on) : movesAfterItStarted(subject.label, first.validFrom))
  }
  if (current.subscriptionId === into.id) throw Refused.invalid("subscriptionId", ALREADY_SERVES)
  const servedAt: ServedAt = { propertyId: current.propertyId ?? null, sharedCollectionPointId: current.subscriptionPointId ?? current.ownPointId ?? null }
  if (!samePlace(servedAt, into)) throw Refused.invalid("subscriptionId", notAtThePlace(subject.label))
  await requireFitsProduct(tx, within, subject, into.id)
  await requireCollectsFraction(tx, within, subject, into.id, current.wasteFractionId)
  if (!inForceOn(into, on)) throw Refused.invalid("on", OUTSIDE_SUBSCRIPTION)
  const ends = current.validTo === null || current.validTo > on
  // The end held inside the period of the subscription it served; a public placement has none to stay inside.
  if (ends && current.subscriptionValidTo != null && on > current.subscriptionValidTo) throw Refused.invalid("on", OUTSIDE_SUBSCRIPTION)

  // Every conflict.
  const [later] = await tx
    .select({ validFrom: containerServicePlacement.validFrom })
    .from(containerServicePlacement)
    .where(and(eq(containerServicePlacement.companyId, companyId), eq(containerServicePlacement.containerId, subject.id), gte(containerServicePlacement.validFrom, on)))
    .orderBy(asc(containerServicePlacement.validFrom))
    .limit(1)
  if (later !== undefined) throw Refused.conflict(placedAgainFrom(subject.label, later.validFrom))
  refuseUnservedPlace(into, "placement")
  await requireRoom(tx, companyId, into.id, on)

  // The old half ends before the new begins, so the exclusion constraint never sees the two at once.
  if (ends) {
    await tx
      .update(containerServicePlacement)
      .set({ validTo: on })
      .where(and(eq(containerServicePlacement.companyId, companyId), eq(containerServicePlacement.id, current.id)))
  }
  const [written] = await refuseOverlap({ [ALREADY_PLACED]: alreadyPlaced(subject.label) }, () =>
    tx
      .insert(containerServicePlacement)
      .values({
        id: newId(),
        companyId,
        projectId: subject.projectId,
        containerId: subject.id,
        subscriptionId: into.id,
        sharedCollectionPointId: null,
        wasteFractionId: current.wasteFractionId,
        serviceFrequencyId: current.serviceFrequencyId,
        validFrom: on,
      })
      .returning({ id: containerServicePlacement.id }),
  )
  return written.id
}

/**
 * Moves every container serving the subscriptions on the day before `on` —
 * a placement beginning before the day and in force on the day before it,
 * ended on the day itself by a termination or not — to the subscription the
 * values name, in the caller's transaction (#771): the bulk move from a
 * subscription or an agreement replaced or renewed. One already moved there
 * from the day is left as it stands. Every container's lock
 * first, in id order, then each moved as its own command judges it, so a
 * refusal of any one, naming its container, leaves none moved. None serving
 * is a conflict. Answers the new placements' ids in the containers' id order.
 */
export async function moveServingContainers(tx: Tx, actor: Actor, from: { projectId: string; subscriptionIds: readonly string[] }, values: SubscriptionMoveValues): Promise<string[]> {
  const { companyId } = actor
  const serving =
    from.subscriptionIds.length === 0
      ? []
      : await tx
          .selectDistinct({ id: container.id, projectId: container.projectId, label: container.label })
          .from(containerServicePlacement)
          .innerJoin(container, and(eq(container.companyId, companyId), eq(container.id, containerServicePlacement.containerId)))
          .where(
            and(
              eq(containerServicePlacement.companyId, companyId),
              eq(containerServicePlacement.projectId, from.projectId),
              inArray(containerServicePlacement.subscriptionId, [...from.subscriptionIds]),
              lt(containerServicePlacement.validFrom, values.on),
              or(isNull(containerServicePlacement.validTo), gte(containerServicePlacement.validTo, values.on)),
            ),
          )
          .orderBy(asc(container.id))
  // A container already moved there from the day, one at a time from its details, is where the bulk move would put it.
  const already =
    serving.length === 0
      ? []
      : await tx
          .select({ containerId: containerServicePlacement.containerId })
          .from(containerServicePlacement)
          .where(
            and(
              eq(containerServicePlacement.companyId, companyId),
              eq(containerServicePlacement.subscriptionId, values.subscriptionId),
              eq(containerServicePlacement.validFrom, values.on),
              inArray(containerServicePlacement.containerId, serving.map((row) => row.id)),
            ),
          )
  const moving = serving.filter((row) => !already.some((done) => done.containerId === row.id))
  if (moving.length === 0) throw Refused.conflict(NOTHING_TO_MOVE)
  await lockRows(tx, container, companyId, moving.map((row) => row.id))
  const moved: string[] = []
  for (const subject of moving) moved.push(await moveToSubscription(tx, actor, subject, values))
  return moved
}
