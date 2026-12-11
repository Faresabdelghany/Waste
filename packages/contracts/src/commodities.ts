// Commodity sales on the wire (M25 of #293, #413, row 28.6), part a: the
// company's Grades, the Bales pressed at a sorting facility, the Commodity
// Stock they add up to, and the Sales Contracts that sell a grade to a buyer.
//
// A Grade (`/commodity-grades`, Settings › Master data) is the company's own
// name for a sorted, saleable material — "OCC 11", "PET clear" — sorted from
// one waste fraction, which is set once: a bale's kilograms leave the
// station's loose stock of that fraction. Retired by its status, never
// deleted, since a bale and a contract keep the grade they name.
//
// A Bale (`/bales`) is so many kilograms of a grade pressed at a transfer
// station for a project, numbered `BL-<n>` in the company's series, where it
// stands named in the yard's own words (`location`). It is re-weighed and
// moved by a patch while it stands, and voided saying why; the grade, the
// station and when it was pressed are the bale's, and a wrong one is voided
// and pressed again. The station's Commodity Stock (`GET
// /unloading-stations/:id/commodity-stock`) is a reading: the bales standing
// there by project and grade, never stored.
//
// A Sales Contract (`/sales-contracts`) sells a grade to a buyer, one of the
// company's Customers, over a period: so many kilograms, at a price per tonne
// in its project's currency, numbered `SC-<n>`. The price is a chain of
// effective-dated rows covering the contract (`prices`), changed from a day
// by `POST /sales-contracts/:id/prices` and never rewritten; the contract's
// end moved carries its last price's with it. Cancelled saying why, for a
// contract that should never have been.
import { BALE_STATUSES, COMMODITY_GRADE_STATUSES, SALES_CONTRACT_STATUSES } from "@waste/domain/commodities/vocabulary"
import * as z from "zod"

import { Currency } from "./codes"
import { IsoDate, IsoDateTime } from "./dates"
import { Id } from "./ids"
import { PageRequest } from "./pagination"
import { ProjectScopedListQuery } from "./queries"
import { NonNegativeInt, PositiveInt, resourceBodies, stamped } from "./resource"
import { Label, Paragraph, Slug } from "./text"
import { effectiveDated, effectiveDatedBodies } from "./validity"

export const CommodityGradeStatus = z.enum(COMMODITY_GRADE_STATUSES)
export type CommodityGradeStatus = z.infer<typeof CommodityGradeStatus>
export const BaleStatus = z.enum(BALE_STATUSES)
export type BaleStatus = z.infer<typeof BaleStatus>
export const SalesContractStatus = z.enum(SALES_CONTRACT_STATUSES)
export type SalesContractStatus = z.infer<typeof SalesContractStatus>

/** A company's Grade: a sorted, saleable material, sorted from one waste fraction. */
export const CommodityGrade = z.object({
  ...stamped,
  /** The stable slug a report quotes; unique per company, set once. */
  code: Slug(),
  /** What a person and a buyer read; unique per company. */
  name: Label,
  /** The fraction the grade is sorted from, whose loose stock a bale of it leaves; set once. */
  wasteFractionId: Id,
  status: CommodityGradeStatus,
})
export type CommodityGrade = z.infer<typeof CommodityGrade>

/** A patch takes the name and the status: the code is the slug a report quotes, and the fraction is what every bale of the grade was counted out of. */
const commodityGradeBodies = resourceBodies(
  {
    code: Slug(),
    name: Label,
    wasteFractionId: Id,
    status: CommodityGradeStatus.default("active"),
  },
  { createOnly: { code: true, wasteFractionId: true } },
)

export const CommodityGradeCreate = commodityGradeBodies.create
export type CommodityGradeCreate = z.infer<typeof CommodityGradeCreate>

export const CommodityGradePatch = commodityGradeBodies.patch
export type CommodityGradePatch = z.infer<typeof CommodityGradePatch>

export const CommodityGradeListQuery = PageRequest.extend({ status: CommodityGradeStatus.optional(), wasteFractionId: Id.optional() })
export type CommodityGradeListQuery = z.infer<typeof CommodityGradeListQuery>

/** A Bale as the yard reads it. */
export const Bale = z.object({
  ...stamped,
  projectId: Id,
  /** Its number in the company's series, read as `BL-<n>`. */
  number: PositiveInt,
  /** The transfer station it was pressed at and stands at. */
  unloadingStationId: Id,
  gradeId: Id,
  /** The grade's fraction, whose loose stock the bale left. */
  wasteFractionId: Id,
  /** Whole kilograms, as last weighed. */
  netKg: PositiveInt,
  /** When it was pressed. */
  baledAt: IsoDateTime,
  /** Where it stands in the yard, in the yard's words: a bay, a row. */
  location: Label.nullable(),
  note: Paragraph.nullable(),
  status: BaleStatus,
  /** When it was voided and why; null while it stands. */
  voidedAt: IsoDateTime.nullable(),
  voidReason: Paragraph.nullable(),
})
export type Bale = z.infer<typeof Bale>

/** `POST /bales`: the number and the status are the server's. A patch re-weighs a bale or moves it, a null clearing the location or the note; the station, the grade and when it was pressed are the bale's. */
const baleBodies = resourceBodies(
  {
    projectId: Id,
    unloadingStationId: Id,
    gradeId: Id,
    netKg: PositiveInt,
    baledAt: IsoDateTime,
    location: Label.optional(),
    note: Paragraph.optional(),
  },
  {
    createOnly: { projectId: true, unloadingStationId: true, gradeId: true, baledAt: true },
    patch: { location: Label.nullable().optional(), note: Paragraph.nullable().optional() },
  },
)

export const BaleCreate = baleBodies.create
export type BaleCreate = z.infer<typeof BaleCreate>

export const BalePatch = baleBodies.patch
export type BalePatch = z.infer<typeof BalePatch>

/** `POST /bales/:id/void`: why. */
export const BaleVoid = z.strictObject({ reason: Paragraph })
export type BaleVoid = z.infer<typeof BaleVoid>

export const BaleListQuery = ProjectScopedListQuery.extend({
  status: BaleStatus.optional(),
  unloadingStationId: Id.optional(),
  gradeId: Id.optional(),
})
export type BaleListQuery = z.infer<typeof BaleListQuery>

/** What a station holds of one grade for one project: its bales standing there. */
export const CommodityStockRow = z.object({
  projectId: Id,
  gradeId: Id,
  wasteFractionId: Id,
  bales: z.int(),
  netKg: z.int(),
})
export type CommodityStockRow = z.infer<typeof CommodityStockRow>

/** `GET /unloading-stations/:id/commodity-stock`: the station's bales standing by project and grade, in the caller's projects. */
export const CommodityStock = z.object({
  unloadingStationId: Id,
  rows: z.array(CommodityStockRow),
})
export type CommodityStock = z.infer<typeof CommodityStock>

export const CommodityStockQuery = z.object({ projectId: Id.optional() })
export type CommodityStockQuery = z.infer<typeof CommodityStockQuery>

/** One row of a contract's price chain: the price per tonne over a period inside the contract's. */
export const SalesContractPrice = effectiveDated(
  z.object({
    id: Id,
    /** Integer minor units of the contract's currency per tonne. */
    pricePerTonneMinor: NonNegativeInt,
  }),
)
export type SalesContractPrice = z.infer<typeof SalesContractPrice>

/** A Sales Contract as the office reads it, with its price chain in order. */
export const SalesContract = effectiveDated(
  z.object({
    ...stamped,
    projectId: Id,
    /** Its number in the company's series, read as `SC-<n>`. */
    number: PositiveInt,
    /** The buyer: one of the company's Customers. */
    customerId: Id,
    gradeId: Id,
    /** The kilograms the buyer takes over the period. */
    quantityKg: PositiveInt,
    /** The project's currency, which every price of the contract is in. */
    currency: Currency,
    /** The buyer's own reference: a purchase order, a contract number. */
    reference: Label.nullable(),
    /** Delivery and quality terms, in the contract's words. */
    terms: Paragraph.nullable(),
    status: SalesContractStatus,
    /** Why it was cancelled; null while it stands. */
    cancelReason: Paragraph.nullable(),
    prices: z.array(SalesContractPrice),
  }),
)
export type SalesContract = z.infer<typeof SalesContract>

/**
 * `POST /sales-contracts`: the period, the buyer, the grade and the
 * kilograms, and the first price, which runs over the whole period until a
 * change cuts it. A patch takes the kilograms, the reference, the terms and
 * the end, which the last price follows; the start, the buyer, the grade and
 * the project are the contract's, and a price changes through its own route.
 */
const salesContractBodies = effectiveDatedBodies(
  {
    projectId: Id,
    customerId: Id,
    gradeId: Id,
    quantityKg: PositiveInt,
    pricePerTonneMinor: NonNegativeInt.describe("The first price, from the contract's first day; a later one is a change from its day."),
    reference: Label.optional(),
    terms: Paragraph.optional(),
  },
  {
    createOnly: { projectId: true, customerId: true, gradeId: true, pricePerTonneMinor: true, validFrom: true },
    patch: { reference: Label.nullable().optional(), terms: Paragraph.nullable().optional() },
  },
)

export const SalesContractCreate = salesContractBodies.create
export type SalesContractCreate = z.infer<typeof SalesContractCreate>

export const SalesContractPatch = salesContractBodies.patch
export type SalesContractPatch = z.infer<typeof SalesContractPatch>

/** `POST /sales-contracts/:id/prices`: the price from a day, which cuts the price in force on it. */
export const SalesContractPriceChange = z.strictObject({
  validFrom: IsoDate,
  pricePerTonneMinor: NonNegativeInt,
})
export type SalesContractPriceChange = z.infer<typeof SalesContractPriceChange>

/** `POST /sales-contracts/:id/cancel`: why. */
export const SalesContractCancel = z.strictObject({ reason: Paragraph })
export type SalesContractCancel = z.infer<typeof SalesContractCancel>

export const SalesContractListQuery = ProjectScopedListQuery.extend({
  status: SalesContractStatus.optional(),
  customerId: Id.optional(),
  gradeId: Id.optional(),
})
export type SalesContractListQuery = z.infer<typeof SalesContractListQuery>
