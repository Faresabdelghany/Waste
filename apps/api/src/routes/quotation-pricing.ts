// A quotation line priced by the Price Engine (M9 of #293): the same reads
// and the same `priceOccurrence` a pickup's billable event is priced with, on
// the day service would start, so the price a prospect is quoted is the price
// the agreement's first collection is billed at. What differs is what there is
// to price under: no agreement yet, so the list is the one the quotation names
// or the project's default in force on the day (`listInForce`, the rule an
// agreement's pricing keeps), the customer's kind and id are the lead's, and
// the agreement stands in as active, the status the acceptance writes it in,
// as a walk-in's window line stands one in (@waste/db/commands/window-prices).
// The rest is the line's: the product's container type, waste fraction and
// rate, and the planning area of route planning that holds its place on the
// day — the zone a route's scheme would price it in.
import type { Tx } from "@waste/db/client"
import { listInForce, rowsOn } from "@waste/db/commands/billable-writes"
import { product } from "@waste/db/schema/catalogue"
import { property, sharedCollectionPoint } from "@waste/db/schema/customers"
import { planningAreasAt, type PlacePoint } from "@waste/db/query/zones"
import { priceOccurrence } from "@waste/domain/finance/pricing"
import type { BlockReason } from "@waste/domain/finance/vocabulary"
import type { CustomerKind } from "@waste/domain/registry/vocabulary"
import type { LinePrice } from "@waste/domain/sales/quotations"
import { and, eq } from "drizzle-orm"

import type { Scope } from "./references"

/** What every line of one quotation is priced with: the list it names (null the project's default), the day, and who the prospect is. */
export type QuoteContext = { priceListId: string | null; on: string; customerKind: CustomerKind; customerId: string | null }

/** What a line names. */
export type LineInput = { productId: string; quantity: number; propertyId: string | null; sharedCollectionPointId: string | null }

/** A line's price as it is frozen: the amounts or the block reason, the question it was asked and the row that answered. */
export type PricedLine = {
  unitPriceMinor: number | null
  netMinor: number | null
  vatPercent: number | null
  vatMinor: number | null
  blockReason: BlockReason | null
  priceListId: string | null
  pricedOn: string
  planningAreaId: string | null
  priceListRowId: string | null
  matched: string[]
}

const flat = (coordinates: readonly [number, number, number?] | undefined): PlacePoint | null => (coordinates === undefined ? null : [coordinates[0], coordinates[1]])

async function placePoint(tx: Tx, scope: Scope, line: LineInput): Promise<PlacePoint | null> {
  if (line.propertyId !== null) {
    const [row] = await tx
      .select({ location: property.location })
      .from(property)
      .where(and(eq(property.companyId, scope.companyId), eq(property.projectId, scope.projectId), eq(property.id, line.propertyId)))
      .limit(1)
    return flat(row?.location?.coordinates)
  }
  if (line.sharedCollectionPointId !== null) {
    const [row] = await tx
      .select({ location: sharedCollectionPoint.location })
      .from(sharedCollectionPoint)
      .where(and(eq(sharedCollectionPoint.companyId, scope.companyId), eq(sharedCollectionPoint.projectId, scope.projectId), eq(sharedCollectionPoint.id, line.sharedCollectionPointId)))
      .limit(1)
    return flat(row?.location?.coordinates)
  }
  return null
}

/** One line priced. The product and the place are held to the project before this is called; a product gone between statements is thrown. */
export async function priceLine(tx: Tx, scope: Scope, context: QuoteContext, line: LineInput): Promise<PricedLine> {
  const [facts] = await tx
    .select({ vatPercent: product.vatPercent, containerTypeId: product.containerTypeId, wasteFractionId: product.wasteFractionId })
    .from(product)
    .where(and(eq(product.companyId, scope.companyId), eq(product.projectId, scope.projectId), eq(product.id, line.productId)))
    .limit(1)
  if (facts === undefined) throw new Error(`priceLine: product ${line.productId} is not in project ${scope.projectId}; the route holds a line's product before pricing it`)
  const point = await placePoint(tx, scope, line)
  const [area] = point === null ? [] : await planningAreasAt(tx, scope, point, context.on, "route-planning")
  const list = await listInForce(tx, scope, context.priceListId, context.on)
  const rows = list === undefined ? [] : await rowsOn(tx, scope.companyId, list.id, line.productId, context.on)
  const outcome = priceOccurrence({
    agreement: { status: "active" },
    priceList: list === undefined ? null : { id: list.id, currency: list.currency, rows },
    product: { vatPercent: facts.vatPercent },
    quantity: line.quantity,
    input: {
      on: context.on,
      planningAreaId: area?.id ?? null,
      customerKind: context.customerKind,
      containerTypeId: facts.containerTypeId,
      wasteFractionId: facts.wasteFractionId,
      customerId: context.customerId,
    },
  })
  return {
    unitPriceMinor: outcome.price?.unitPriceMinor ?? null,
    netMinor: outcome.price?.netMinor ?? null,
    vatPercent: outcome.price?.vatPercent ?? null,
    vatMinor: outcome.price?.vatMinor ?? null,
    blockReason: outcome.blockReason,
    priceListId: list?.id ?? null,
    pricedOn: context.on,
    planningAreaId: area?.id ?? null,
    priceListRowId: outcome.price?.priceListRowId ?? null,
    matched: outcome.blockReason === null ? (outcome.resolution.winner?.matched ?? []) : [],
  }
}

/** A frozen or a fresh price as the drift check compares them; null where the line has no price. */
export const linePriceOf = (line: Pick<PricedLine, "unitPriceMinor" | "vatPercent">, currency: string): LinePrice =>
  line.unitPriceMinor === null || line.vatPercent === null ? null : { unitPriceMinor: line.unitPriceMinor, vatPercent: line.vatPercent, currency }
