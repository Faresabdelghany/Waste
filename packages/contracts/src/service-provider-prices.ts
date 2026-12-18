// What the company pays a provider per product under an assignment, on the
// wire (Issue #112): "the contractually locked bid and the indexed current
// fee". A price is effective-dated, and an indexation is a **new row**, never
// an update — the fee on a day is a `validOn` read, so a settlement
// recalculated for March after a June indexation reads March's fee, and the
// prototype's indexation history is the chain of rows through
// `indexedFromId`. The bid is set on the first row of a chain and copied onto
// every indexed row, so the patch never takes it; the fee moves through
// `POST /service-provider-prices/:id/index` alone, which ends this row on
// `appliedFrom` and writes the next from it with the new fee (the domain's
// `indexedFee`, half away from zero), the label, the basis points — negative
// allowed, a deflator — and what was multiplied. The currency is the
// project's and not on the create. Whether a price's period lies inside its
// assignment's is the route's question. A Service Provider's manager reads
// the prices of its own assignments through the list, bounded by the route.
import { PERIOD_STANDINGS } from "@waste/domain/periods"
import { PROVIDER_OR_AWARD } from "@waste/domain/service-providers/service-areas"
import * as z from "zod"

import { ProductUnit } from "./catalogue"
import { Currency } from "./codes"
import { IsoDate } from "./dates"
import { IndexBase, indexBody } from "./finance"
import { Id } from "./ids"
import { ProjectScopedListQuery } from "./queries"
import { Int4, NonNegativeMinor, stamped } from "./resource"
import { Label, Paragraph } from "./text"
import { effectiveDated, effectiveDatedBodies } from "./validity"

export const ServiceProviderPrice = effectiveDated(
  z.object({
    ...stamped,
    projectId: Id,
    /** The award priced: provider and area at once. */
    serviceAreaAssignmentId: Id,
    productId: Id,
    /** The contractually locked bid, set on the first row of a chain and copied onto every indexed row. */
    bidMinor: NonNegativeMinor,
    /** The current fee, per the product's unit, in the project's currency. */
    unitPriceMinor: NonNegativeMinor,
    currency: Currency,
    /** The row this one was indexed from; null on the first row of a chain. */
    indexedFromId: Id.nullable(),
    /** What the indexation was: `CPI`. */
    indexLabel: Label.nullable(),
    /** 500 for +5 %; a negative figure is a deflator. */
    indexBasisPoints: z.int().nullable(),
    /** What was multiplied: the bid, or the fee it replaced. */
    indexBase: IndexBase.nullable(),
    notes: Paragraph.nullable(),
  }),
)
export type ServiceProviderPrice = z.infer<typeof ServiceProviderPrice>

/**
 * `POST /service-provider-prices`: the first row of a chain; the fee is the
 * bid when absent, the currency the project's. `PATCH
 * /service-provider-prices/:id` moves the notes and the end, a null reopening
 * the price; the bid never, the fee by `index` alone.
 */
const priceBodies = effectiveDatedBodies(
  {
    serviceAreaAssignmentId: Id,
    productId: Id,
    bidMinor: NonNegativeMinor,
    unitPriceMinor: NonNegativeMinor.optional().describe("The bid when absent: a price starts at what was bid."),
    notes: Paragraph.nullable().optional(),
  },
  { createOnly: { serviceAreaAssignmentId: true, productId: true, bidMinor: true, unitPriceMinor: true, validFrom: true } },
)

export const ServiceProviderPriceCreate = priceBodies.create
export type ServiceProviderPriceCreate = z.infer<typeof ServiceProviderPriceCreate>

export const ServiceProviderPricePatch = priceBodies.patch
export type ServiceProviderPricePatch = z.infer<typeof ServiceProviderPricePatch>

/** `POST /service-provider-prices/:id/index`: the indexation as a new row from `appliedFrom`, this row ended on it. */
export const ServiceProviderPriceIndex = z.strictObject({
  /** What the indexation is: `CPI`. */
  label: Label,
  /** 500 for +5 %; negative allowed, a deflator. Within an `integer`, the column it is kept in. */
  basisPoints: Int4,
  base: IndexBase,
  /** The first day the new fee holds: after this row's start, and inside its period when it has an end. */
  appliedFrom: IsoDate,
})
export type ServiceProviderPriceIndex = z.infer<typeof ServiceProviderPriceIndex>

export const ServiceProviderPriceListQuery = ProjectScopedListQuery.extend({
  serviceAreaAssignmentId: Id.optional(),
  /** The prices under every assignment naming this provider. */
  serviceProviderId: Id.optional(),
  productId: Id.optional(),
  validOn: IsoDate.optional(),
})
export type ServiceProviderPriceListQuery = z.infer<typeof ServiceProviderPriceListQuery>

/**
 * `GET /service-provider-prices/standings`: a price as the provider it pays
 * reads it in its own workspace. A provider's account reads no product and
 * no project, so the answer names the product (its name and the unit the fee
 * is per, nothing else of it: a product's customer price is the office's)
 * and says where the period stands on its project's day, the day it was read
 * on. The price's notes are the office's and are left out.
 */
export const ServiceProviderPriceStanding = z.object({
  id: Id,
  /** The award priced: provider and area at once. */
  serviceAreaAssignmentId: Id,
  productId: Id,
  productName: Label,
  productUnit: ProductUnit,
  bidMinor: NonNegativeMinor,
  unitPriceMinor: NonNegativeMinor,
  currency: Currency,
  indexedFromId: Id.nullable(),
  indexLabel: Label.nullable(),
  indexBasisPoints: z.int().nullable(),
  indexBase: IndexBase.nullable(),
  validFrom: IsoDate,
  /** The first day out of force; null is open ended. */
  validTo: IsoDate.nullable(),
  /** Where the period stands on `readOn`: not begun, in force, or ended. */
  standing: z.enum(PERIOD_STANDINGS),
  /** The project's day the standing was read on. */
  readOn: IsoDate,
})
export type ServiceProviderPriceStanding = z.infer<typeof ServiceProviderPriceStanding>

/**
 * `POST /service-provider-prices/index`: an Apply index over many prices
 * (#291 C8), every price under one provider's assignments or under one
 * award, each in force on `appliedFrom` ended on it and its successor written
 * over the bid or the current fee; `dryRun` previews it. Exactly one of the
 * two scopes.
 */
export const ServiceProviderPriceBulkIndex = z
  .strictObject({
    /** Every price under the assignments naming this provider, in the caller's projects. */
    serviceProviderId: Id.optional(),
    /** Every price under this award. */
    serviceAreaAssignmentId: Id.optional(),
    base: IndexBase,
    ...indexBody,
  })
  .refine((body) => (body.serviceProviderId === undefined) !== (body.serviceAreaAssignmentId === undefined), {
    message: PROVIDER_OR_AWARD,
    path: ["serviceProviderId"],
  })
export type ServiceProviderPriceBulkIndex = z.infer<typeof ServiceProviderPriceBulkIndex>
