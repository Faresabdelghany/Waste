// What a container put into service under a subscription holds to (#754):
// the subscription's product says which container type it collects, where it
// names one, and the subscription's quantity how many of it the place has. A
// container of another type, or one more than the quantity on any day of the
// placement, does not serve under it. A product naming no container type
// takes any. The rules judge a new issue only: the placements already there
// stand, though they count against the quantity. A move to another
// subscription (#771) keeps its placement's fraction, so it is held to the
// new product's fraction too (#779), and an issue the fraction it names
// (#792): a product naming none collects any.
import type { Period } from "../periods"

/** Whether a product takes a container of the type: any where the product names none. */
export const productTakes = (productContainerTypeId: string | null | undefined, containerTypeId: string): boolean =>
  productContainerTypeId == null || productContainerTypeId === containerTypeId

/** Whether a product collects the fraction a placement serves: any where the product names none. */
export const productCollects = (productWasteFractionId: string | null | undefined, wasteFractionId: string): boolean =>
  productWasteFractionId == null || productWasteFractionId === wasteFractionId

/** What an issue or a move of a container to a subscription whose product collects another fraction than its placement serves is told, at the subscription (#779, #792). */
export const wrongFraction = (named: { product: string; productFraction: string; container: string; containerFraction: string }): string =>
  `${named.product} collects ${named.productFraction}; ${named.container} is placed for ${named.containerFraction}`

/** What an issue of a container of another type than its subscription's product collects is told, at the subscription. */
export const wrongContainerType = (named: { product: string; productType: string; container: string; containerType: string }): string =>
  `${named.product} collects ${named.productType}; ${named.container} is a ${named.containerType}`

/**
 * The most of the periods in force on any one day from `from` on, each
 * half-open (ADR-0005): what an open placement starting on `from` would
 * stand beside at its fullest. A period ending on or before `from` counts on
 * none of those days, and one ending on the day another starts never stands
 * beside it.
 */
export function peakInForce(periods: readonly Period[], from: string): number {
  const steps: { day: string; by: 1 | -1 }[] = []
  for (const period of periods) {
    if (period.validTo !== null && period.validTo <= from) continue
    steps.push({ day: period.validFrom < from ? from : period.validFrom, by: 1 })
    if (period.validTo !== null) steps.push({ day: period.validTo, by: -1 })
  }
  // An end on a day comes before a start on it: the day out of one is the day in of the next.
  steps.sort((a, b) => (a.day === b.day ? a.by - b.by : a.day < b.day ? -1 : 1))
  let standing = 0
  let peak = 0
  for (const step of steps) {
    standing += step.by
    if (standing > peak) peak = standing
  }
  return peak
}

/** Whether a subscription of `quantity` has room for one more container from `from` on, beside the placements it holds. */
export const subscriptionHasRoom = (quantity: number, placements: readonly Period[], from: string): boolean => peakInForce(placements, from) < quantity

const containers = (count: number) => `${count} container${count === 1 ? "" : "s"}`

/** What an issue into a subscription already holding its quantity is told: the quantity, and how many stand in service from the placement's first day at the fullest. */
export const subscriptionFull = (quantity: number, inService: number): string =>
  `The subscription is for ${containers(quantity)} and ${inService} ${inService === 1 ? "is" : "are"} already in service from that day; end a placement or raise the quantity first`
