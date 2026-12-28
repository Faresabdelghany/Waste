// The organisation half of Organisation & Access (Issue #70): the tenant
// itself, its Projects, and the Service Providers it works with. The tables
// `company_id` and `project_id` have pointed at since the foundation. Statuses
// are text with a check (checks.ts), not an enum; the contracts' zod enum is
// the vocabulary. None of this is effective-dated (ADR-0005): a Company, a
// Project and a Service Provider carry a status, and the relationship dates
// of a provider belong to its Service Areas (schema/service-areas.ts).
//
// `company` is its own tenant: `company_id = id` (the `company_self` check, and
// no foreign key to itself), so the fence applies to it like to every other
// table and a transaction set to a company sees exactly its own row. A Company
// is created by the seed or an operator, never through a tenant's request.
//
// The Service Provider record is the external organisation (legal name,
// registration, country, contact), placed beside Company because a Service
// Provider Access grants for it; what it is assigned to is its
// Service Areas'.
//
// A Project carries its working week (Issue #97): `weekend` is the set of
// days it rests on, held to the seven by `subsetOf` and to fewer than all of
// them by `project_weekend_not_every_day` — a project has a working day, or a
// holiday policy shifting a collection to the next one would walk off the
// calendar — and never derived from a weekday number, since Cairo rests
// Friday–Saturday; its default is the domain's `DEFAULT_WEEKEND`, the same
// constant the contracts default from, spelled into the column as an array
// literal. `holiday_list` is the name of the list its holidays are looked up
// under, and null is "no list" — a project without one rests on its weekend
// only, whatever calendars it has (CONTEXT.md). Both arrived with migration
// 0006, the first `ALTER TABLE` to a table already applied.
//
// A Company carries the route-number counter (Issue #104): `next_route_number`,
// the next `RC-<n>` it mints, per company and not per project since a person
// reads "route 1042" across the company (#104 §7.17). Generation takes a
// block in one statement, `update company set next_route_number =
// next_route_number + N where id = ? returning next_route_number`, whose row
// lock is the serialisation, so two runs never share a number and no route
// is ever renumbered; the prototype hashed the identity and tolerated
// collisions. It arrived with migration 0008, the first `ALTER TABLE company`.
// The ticket-number counter (Issue #109) sits beside it on the same rule:
// `next_ticket_number`, the next `T-<n>`, taken one at a time and not in a
// block, since a ticket is one create and generation's block was for a run of
// hundreds; the company's row lock is held for the rest of the request, which
// tens of tickets a day do not notice. The scale-ticket counter,
// `next_scale_ticket_number`, is the third, on the same rule.
import { COMPANY_STATUSES, PROJECT_STATUSES } from "@waste/domain/access/vocabulary"
import { COUNTRY_PATTERN, LANGUAGE_PATTERN } from "@waste/domain/codes"
import { DEFAULT_WEIGHT_TOLERANCE_PERCENT, WEIGHT_TOLERANCE_PERCENT } from "@waste/domain/execution/unloads"
import { DEFAULT_WEEKEND, SERVICE_DAYS } from "@waste/domain/planning/vocabulary"
import { SERVICE_PROVIDER_STATUSES } from "@waste/domain/service-providers/vocabulary"
import { sql } from "drizzle-orm"
import { check, date, integer, text, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { oneOf, subsetOf } from "./checks"
import { id, tenant, timestamps } from "./columns"
import { policies } from "./policies"
import { companyReference, tenantIndex, tenantKey, tenantReference, tenantUnique, uniqueOn } from "./references"
import { wms } from "./wms"

export const company = wms.table(
  "company",
  {
    ...id,
    ...tenant,
    ...timestamps,
    name: text().notNull(),
    legalName: text().notNull(),
    /** As the company registry spells it (a CVR number in Denmark). */
    registrationNumber: text().notNull(),
    /** ISO 3166-1 alpha-2. */
    country: text().notNull(),
    status: text({ enum: COMPANY_STATUSES }).notNull(),
    /** The route-number counter (Issue #104): the next `RC-<n>` this company mints. Generation allocates a block in one `update … returning`, whose row lock is the serialisation; the default keeps a demo number from reading as a count. */
    nextRouteNumber: integer().notNull().default(1000),
    /** The ticket-number counter (Issue #109): the next `T-<n>` this company mints, one per ticket in one `update … returning` under the same row lock. */
    nextTicketNumber: integer().notNull().default(1000),
    /** The scale-ticket counter (M16a of #293): the next `ST-<n>` the window hands a visitor, one per ticket under the same row lock. */
    nextScaleTicketNumber: integer().notNull().default(1000),
    /** Where the company is written to (#291 C5): the address a transfer note prints, its lines separated by newlines; null until the company sets it. */
    postalAddress: text(),
    /** The company's own language, a BCP 47 tag; each project has its own. Null for a company made before 2026-12-27 whose projects did not share one, until the operator sets it. */
    language: text(),
  },
  (t) => [
    // The registration is the one identity a registry gives a company: once per country.
    uniqueOn(t.country, t.registrationNumber),
    check(tableObjectName(t.id.table, "language_shape", "company"), sql`${t.language} ~ ${sql.raw(`'${LANGUAGE_PATTERN}'`)}`),
    // The company is its own tenant. There is no helper for a check this
    // table alone needs, so the label the refusal would print names the check
    // itself, the way every other call here names the helper that built it.
    check(tableObjectName(t.id.table, "self", "companySelf"), sql`${t.companyId} = ${t.id}`),
    oneOf(t.status),
  ],
)

/** The company's document counters, one per series a document is numbered in (`nextNumber`, commands/shared.ts). */
export const COMPANY_COUNTERS = {
  nextRouteNumber: company.nextRouteNumber,
  nextTicketNumber: company.nextTicketNumber,
  nextScaleTicketNumber: company.nextScaleTicketNumber,
} as const

export const companyPolicies = policies(company, { audited: {}, kept: true, counters: COMPANY_COUNTERS })

/**
 * A Holiday List (Settings › Operations › Holiday lists, 2026-11-05): the
 * company's own named set of holidays for one country, which every Project
 * that rests on it names (`project.holiday_list`). Its country is ISO 3166-1
 * alpha-2, once per company, as is its name; the Project's reference reaches
 * the list by name, so a rename cascades to every project on it.
 */
export const holidayList = wms.table(
  "holiday_list",
  {
    ...id,
    ...tenant,
    ...timestamps,
    /** ISO 3166-1 alpha-2 (`DK`); once per company. */
    country: text().notNull(),
    /** What a person reads and a project names (`Danish public holidays`); once per company. */
    name: text().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantUnique(t, t.country),
    tenantUnique(t, t.name),
    tenantKey(t),
    check(tableObjectName(t.id.table, "country_shape", "holidayList"), sql`${t.country} ~ ${sql.raw(`'${COUNTRY_PATTERN}'`)}`),
  ],
)

/** Kept by the reset, since a kept project names the list by key; its days are swept, and the seed writes its own back. */
export const holidayListPolicies = policies(holidayList, { audited: {}, kept: true })

/** One day of a Holiday List, with the name a person gave it; null where nobody named it. The set is replaced whole with `PUT /holiday-lists/:id/holidays`. */
export const holidayListHoliday = wms.table(
  "holiday_list_holiday",
  {
    ...id,
    ...tenant,
    ...timestamps,
    holidayListId: uuid().notNull(),
    day: date().notNull(),
    /** What the day is called (`Grundlovsdag`); null where nobody named it. */
    name: text(),
  },
  (t) => [companyReference(t, company), tenantReference(t, [t.holidayListId], holidayList), tenantUnique(t, t.holidayListId, t.day)],
)

export const holidayListHolidayPolicies = policies(holidayListHoliday, { audited: { parent: holidayListHoliday.holidayListId } })

export const project = wms.table(
  "project",
  {
    ...id,
    ...tenant,
    ...timestamps,
    name: text().notNull(),
    /** Free text: Municipality, Business unit, Contract, Region. */
    kind: text().notNull(),
    /** BCP 47 (`da`). */
    language: text().notNull(),
    /** IANA (`Europe/Copenhagen`). */
    timezone: text().notNull(),
    status: text({ enum: PROJECT_STATUSES }).notNull(),
    /** The days the project rests on; the domain's default (Saturday and Sunday) unless it says otherwise, and never all seven. */
    weekend: text({ enum: SERVICE_DAYS })
      .array()
      .notNull()
      .default(sql.raw(`'{${DEFAULT_WEEKEND.join(",")}}'`)),
    /** The name of the company's Holiday List it rests on (`Danish public holidays`), a key into `holiday_list` that follows a rename; null is no list, and then the project rests on its weekend only. */
    holidayList: text(),
    /**
     * How far a weighbridge's net may differ from what the stops weighed on
     * board, in whole percent of the on-board load, before an unload reads as
     * above tolerance (O9 of #290).
     */
    weightTolerancePercent: integer().notNull().default(DEFAULT_WEIGHT_TOLERANCE_PERCENT),
  },
  (t) => [
    companyReference(t, company),
    tenantUnique(t, t.name),
    tenantKey(t),
    tenantReference(t, [t.holidayList], holidayList, [holidayList.name]).onUpdate("cascade"),
    tenantIndex(t, t.holidayList),
    oneOf(t.status),
    subsetOf(t.weekend),
    // A weekend leaves a working day: `subsetOf` holds the days to the seven,
    // this holds them to fewer than all seven. No helper spells it because no
    // other table has it; the label names the check itself.
    check(tableObjectName(t.id.table, "weekend_not_every_day", "project"), sql`cardinality(${t.weekend}) < ${sql.raw(String(SERVICE_DAYS.length))}`),
    check(
      tableObjectName(t.id.table, "weight_tolerance_percent_range", "project"),
      sql`${t.weightTolerancePercent} between ${sql.raw(String(WEIGHT_TOLERANCE_PERCENT.min))} and ${sql.raw(String(WEIGHT_TOLERANCE_PERCENT.max))}`,
    ),
  ],
)

export const projectPolicies = policies(project, { audited: {}, kept: true })

export const serviceProvider = wms.table(
  "service_provider",
  {
    ...id,
    ...tenant,
    ...timestamps,
    legalName: text().notNull(),
    registrationNumber: text().notNull(),
    /** ISO 3166-1 alpha-2. */
    country: text().notNull(),
    contactName: text().notNull(),
    contactEmail: text().notNull(),
    /** Where the provider stands with the company (#739): moved by the API's deactivate and reactivate, every provider written before it `active`. */
    status: text({ enum: SERVICE_PROVIDER_STATUSES }).notNull().default("active"),
  },
  (t) => [companyReference(t, company), tenantUnique(t, t.country, t.registrationNumber), tenantKey(t), oneOf(t.status)],
)

export const serviceProviderPolicies = policies(serviceProvider, { audited: {}, kept: true })
