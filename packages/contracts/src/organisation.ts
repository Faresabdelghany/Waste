// The organisation half of Organisation & Access on the wire (Issue #70): the
// tenant itself, its Projects, and the Service Providers it works with. One
// schema per resource and one per write body, because they are different
// things: a resource carries what the server owns (the id it minted, the
// instants the database stamped), a write body carries only what a caller may
// say, and the write bodies are strict, so a member the server owns — an id,
// a timestamp — is refused by name instead of silently dropped.
//
// A patch is every field optional and at least one given: a patch with
// nothing in it is a request that means nothing, and answering 200 to it
// would hide a client bug. The company's `status` is among them: no rule
// moves it, so an administrator sets it as a Platform Operator does
// (platform.ts). Nothing the database derives is.
//
// The coded fields are checked by shape and not against a list (codes.ts).
// `kind` is free text on purpose: the prototype's Municipality, Business
// unit, Contract and Region are labels, not a vocabulary.
//
// The statuses are text with a CHECK in the database and this enum at the
// boundary, both over the domain's lists (@waste/domain/access/vocabulary).
//
// A Project carries its working week (Issue #97): `weekend`, the days it
// rests on, as a set of `ServiceDay`s from `planning.ts` (each named once,
// possibly none), never derived from a weekday number since Cairo rests
// Friday–Saturday; and `holidayList`, the name its holidays are looked up
// under, null for a project that rests on its weekend only, whatever calendars
// it has. A create body may leave both out and gets the database's defaults,
// Saturday–Sunday and no list, which the schema says so the document does too;
// the default is the domain's `DEFAULT_WEEKEND`, the same constant the column
// default is built from. A weekend never holds all seven days
// (@waste/domain/access/projects): the holiday policy shifts a collection to
// the next working day, and a project with none would send it two months out.
import { A_WORKING_DAY, WEEKEND_MAX } from "@waste/domain/access/projects"
import { COMPANY_STATUSES, PROJECT_STATUSES } from "@waste/domain/access/vocabulary"
import { DEFAULT_WEIGHT_TOLERANCE_PERCENT, WEIGHT_TOLERANCE_PERCENT } from "@waste/domain/execution/unloads"
import { DEFAULT_WEEKEND } from "@waste/domain/planning/vocabulary"
import { SERVICE_PROVIDER_STATUSES } from "@waste/domain/service-providers/vocabulary"
import { changesSomething } from "@waste/domain/requests"
import * as z from "zod"

import { Country, KnownTimezone, Language, Timezone } from "./codes"
import { ServiceDays } from "./planning"
import { PageRequest } from "./pagination"
import { PositiveInt, resourceBodies, somethingToChange, stamped } from "./resource"
import { Label, Paragraph } from "./text"

/** A company's status: onboarding until its first project runs. */
export const CompanyStatus = z.enum(COMPANY_STATUSES)
export type CompanyStatus = z.infer<typeof CompanyStatus>

/** A project's status: onboarding until it runs. */
export const ProjectStatus = z.enum(PROJECT_STATUSES)
export type ProjectStatus = z.infer<typeof ProjectStatus>

export const Company = z.object({
  ...stamped,
  name: Label,
  legalName: Label,
  /** As the company registry spells it (a CVR number in Denmark); unique per country. */
  registrationNumber: Label,
  country: Country,
  /** The company's own language; null until the operator sets it. */
  language: Language.nullable(),
  status: CompanyStatus,
  /** Where the company is written to (#291 C5), its lines by newlines: the address a transfer note prints; null until set. */
  postalAddress: Paragraph.nullable(),
})
export type Company = z.infer<typeof Company>

/** What an administrator may change about their own company, its status included. */
export const CompanyPatch = z
  .strictObject({
    name: Label.optional(),
    legalName: Label.optional(),
    registrationNumber: Label.optional(),
    country: Country.optional(),
    status: CompanyStatus.optional(),
    /** Null clears it. */
    postalAddress: Paragraph.nullable().optional(),
  })
  .refine(changesSomething, somethingToChange)
export type CompanyPatch = z.infer<typeof CompanyPatch>

/** A project's weighbridge tolerance, in whole percent, within the domain's bounds (O9 of #290). */
const ProjectTolerance = PositiveInt.max(WEIGHT_TOLERANCE_PERCENT.max)

/** The days a project rests on: distinct weekdays, at most six. */
const Weekend = ServiceDays.max(WEEKEND_MAX, { error: A_WORKING_DAY })

export const Project = z.object({
  ...stamped,
  name: Label,
  /** Free text: Municipality, Business unit, Contract, Region. */
  kind: Label,
  language: Language,
  timezone: Timezone,
  status: ProjectStatus,
  /** The days the project rests on, at most six; a holiday policy shifts a collection past them. */
  weekend: Weekend,
  /** The name its holidays are looked up under (`Danish public holidays`); null is no list, and then the project rests on its weekend only. */
  holidayList: Label.nullable(),
  /** How far a weighbridge's net may differ from what the stops weighed on board, in whole percent, before an unload reads as above tolerance (O9 of #290); absent from a payload before it, read as the default. */
  weightTolerancePercent: ProjectTolerance.default(DEFAULT_WEIGHT_TOLERANCE_PERCENT),
})
export type Project = z.infer<typeof Project>

/** A patch's null holiday list drops the list, a name sets it. */
const projectBodies = resourceBodies({
  name: Label,
  kind: Label,
  language: Language,
  timezone: KnownTimezone,
  status: ProjectStatus.default("onboarding").describe("Defaults to onboarding when absent: a project is onboarding until it runs."),
  weekend: Weekend.default([...DEFAULT_WEEKEND]).describe("Defaults to Saturday and Sunday when absent: the days the project rests on, each named once, at most six."),
  holidayList: Label.nullable().optional().describe("Null or absent is no holiday list: the project then rests on its weekend only, whatever calendars it has."),
  weightTolerancePercent: ProjectTolerance.default(DEFAULT_WEIGHT_TOLERANCE_PERCENT).describe("Defaults to 5 when absent: how far a weighbridge's net may differ from the load weighed on board, in whole percent (O9 of #290)."),
})

export const ProjectCreate = projectBodies.create
export type ProjectCreate = z.infer<typeof ProjectCreate>

export const ProjectPatch = projectBodies.patch
export type ProjectPatch = z.infer<typeof ProjectPatch>

/**
 * Where a provider stands with the company (#739). The server's alone: a
 * create is `active`, and only `POST /service-providers/{id}/deactivate` and
 * `/reactivate` move it, so neither write body carries it and a body that
 * names it is refused by name.
 */
export const ServiceProviderStatus = z.enum(SERVICE_PROVIDER_STATUSES)
export type ServiceProviderStatus = z.infer<typeof ServiceProviderStatus>

export const ServiceProvider = z.object({
  ...stamped,
  legalName: Label,
  /** Unique per country within the company. */
  registrationNumber: Label,
  country: Country,
  contactName: Label,
  contactEmail: z.email(),
  status: ServiceProviderStatus,
})
export type ServiceProvider = z.infer<typeof ServiceProvider>

/** `GET /service-providers`: a page, narrowed to one status where `status` is given. */
export const ServiceProviderListQuery = PageRequest.extend({ status: ServiceProviderStatus.optional() })
export type ServiceProviderListQuery = z.infer<typeof ServiceProviderListQuery>

const serviceProviderBodies = resourceBodies({
  legalName: Label,
  registrationNumber: Label,
  country: Country,
  contactName: Label,
  contactEmail: z.email(),
})

export const ServiceProviderCreate = serviceProviderBodies.create
export type ServiceProviderCreate = z.infer<typeof ServiceProviderCreate>

export const ServiceProviderPatch = serviceProviderBodies.patch
export type ServiceProviderPatch = z.infer<typeof ServiceProviderPatch>
