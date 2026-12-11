// Commodity sales at a sorting facility (M25 of #293, #413, row 28.6), part a:
// the company's Grades, the Bales pressed at a transfer station, and the Sales
// Contracts that sell a grade to a buyer, with their price chains.
//
// A sorting facility is M17's Transfer Station, an Unloading Station that holds
// what is tipped there; nothing here makes another kind of place. A Bale is
// pressed there from the station's loose material of its grade's fraction, so
// M17's stock reading (`GET /unloading-stations/:id/stock`) subtracts the bales
// not voided (`baledKg`) and the station's Commodity Stock reads the bales
// standing there: the material is counted once, loose or baled. Neither
// reading is stored.
//
// `commodity_grade` is the company's master data beside its contaminant codes
// and decommission reasons (Settings › Master data, `configure.master`): a
// slug set once, a name, and the one fraction the grade is sorted from, set
// once too, since every bale of the grade was counted out of it. Retired by
// its status, never deleted.
//
// `bale` is a project's (Resources, `resources.bales`): its number in the
// company's series (one past the highest, `nextNumberOf`), the station, the
// grade, its net, when it was pressed and where it stands. It is re-weighed
// and moved by an update, which the audit trail keeps, and voided with why
// (`void_shape`), never deleted. Shipped joins the statuses with part b's
// Shipment, which draws bales against a contract; `projectKey` is what its
// line will point at.
//
// `sales_contract` is a project's (Finance & Contracting,
// `commercial.sales-contracts`): a buyer, who is a Customer, a grade, the
// kilograms and a period, numbered like an Agreement — unique among the
// contracts in force at one time, which the exclusion constraint over the
// number holds (ADR-0005), and minted one past the highest. Cancelled with why
// (`cancel_shape`). Its prices are `sales_contract_price`, effective-dated
// rows under an exclusion constraint per contract, which together cover the
// contract's period: integer minor units per tonne in the project's currency
// (finance/money.ts), changed from a day as a new row and never rewritten.
import { BALE_STATUSES, COMMODITY_GRADE_STATUSES, SALES_CONTRACT_STATUSES } from "@waste/domain/commodities/vocabulary"
import { sql } from "drizzle-orm"
import { check, index, integer, text, timestamp, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { wasteFraction } from "./catalogue"
import { lowercase, oneOf, positive } from "./checks"
import { id, projectScoped, tenant, timestamps, validity, validPeriod } from "./columns"
import { customer } from "./customers"
import { company, project } from "./organisation"
import { unloadingStation } from "./places"
import { policies } from "./policies"
import { companyReference, projectKey, projectReference, tenantIndex, tenantKey, tenantReference, tenantUnique } from "./references"
import { wms } from "./wms"

const instant = () => timestamp({ withTimezone: true })

export const commodityGrade = wms.table(
  "commodity_grade",
  {
    ...id,
    ...tenant,
    ...timestamps,
    /** The stable slug a report quotes: `occ-11`. Set once; unique per company. */
    code: text().notNull(),
    /** What a person and a buyer read; unique per company. */
    name: text().notNull(),
    /** The fraction the grade is sorted from, whose loose stock a bale of it leaves. Set once. */
    wasteFractionId: uuid().notNull(),
    status: text({ enum: COMMODITY_GRADE_STATUSES }).notNull().default("active"),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.wasteFractionId], wasteFraction),
    tenantUnique(t, t.code),
    tenantUnique(t, t.name),
    tenantKey(t),
    lowercase(t.code),
    oneOf(t.status),
    tenantIndex(t, t.wasteFractionId),
  ],
)

export const commodityGradePolicies = policies(commodityGrade, { audited: {} })

export const bale = wms.table(
  "bale",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** One past the highest of the company's bales, read as `BL-<n>`. */
    number: integer().notNull(),
    /** The transfer station it was pressed at and stands at. */
    unloadingStationId: uuid().notNull(),
    gradeId: uuid().notNull(),
    /** Whole kilograms, as last weighed. */
    netKg: integer().notNull(),
    /** When it was pressed. */
    baledAt: instant().notNull(),
    /** Where it stands in the yard, in the yard's words. */
    location: text(),
    note: text(),
    status: text({ enum: BALE_STATUSES }).notNull(),
    voidedAt: instant(),
    voidReason: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.unloadingStationId], unloadingStation),
    tenantReference(t, [t.gradeId], commodityGrade),
    // What part b's shipment line will point at: a bale of the shipment's own project.
    projectKey(t),
    tenantUnique(t, t.number),
    positive(t.number),
    positive(t.netKg),
    oneOf(t.status),
    // A voided bale says when and why, and a standing one neither.
    check(tableObjectName(t.id.table, "void_shape", "bale"), sql`(${t.status} = 'voided') = (${t.voidedAt} is not null) and (${t.voidedAt} is null) = (${t.voidReason} is null)`),
    // A station's bales of a grade, which the commodity stock and M17's loose stock read.
    index(tableObjectName(t.companyId.table, "station_idx", "bale")).on(t.companyId, t.unloadingStationId, t.gradeId),
    tenantIndex(t, t.gradeId),
  ],
)

export const balePolicies = policies(bale, { audited: {} })

export const salesContract = wms.table(
  "sales_contract",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    /** One past the highest of the company's contracts, read as `SC-<n>`; unique among the contracts in force at one time, which the exclusion constraint holds. */
    number: integer().notNull(),
    /** The buyer. */
    customerId: uuid().notNull(),
    gradeId: uuid().notNull(),
    /** The kilograms the buyer takes over the period. */
    quantityKg: integer().notNull(),
    /** The buyer's own reference. */
    reference: text(),
    terms: text(),
    status: text({ enum: SALES_CONTRACT_STATUSES }).notNull(),
    cancelReason: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.customerId], customer),
    tenantReference(t, [t.gradeId], commodityGrade),
    // What its price rows, and part b's shipments, point at: a contract of their own project.
    projectKey(t),
    validPeriod(t),
    positive(t.number),
    positive(t.quantityKg),
    oneOf(t.status),
    check(tableObjectName(t.id.table, "cancel_shape", "salesContract"), sql`(${t.status} = 'cancelled') = (${t.cancelReason} is not null)`),
    // The number is looked up by hand and is not a unique constraint, so it needs an index of its own.
    tenantIndex(t, t.number),
    tenantIndex(t, t.customerId),
    tenantIndex(t, t.gradeId),
  ],
)

export const salesContractPolicies = policies(salesContract, { audited: {} })

export const salesContractPrice = wms.table(
  "sales_contract_price",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    salesContractId: uuid().notNull(),
    /** Integer minor units of the project's currency per tonne. */
    pricePerTonneMinor: integer().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.salesContractId], salesContract),
    validPeriod(t),
    check(tableObjectName(t.id.table, "price_not_negative", "salesContractPrice"), sql`${t.pricePerTonneMinor} >= 0`),
    tenantIndex(t, t.salesContractId),
  ],
)

export const salesContractPricePolicies = policies(salesContractPrice, { audited: { parent: salesContractPrice.salesContractId } })
