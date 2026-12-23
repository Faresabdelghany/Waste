// Settings › Company & projects on the Pilot (#744): a Project — the
// operating scope a municipality, a contract or a region is run in — made and
// changed through `POST /projects` and `PATCH /projects/:id`, as rows of
// `configure.organization` (lib/api/records/organisation.ts) written through
// the store. A draft is every field `ProjectCreate` takes; a public slug and
// the branding are Settings › Portals & branding's, and stay as they were
// read. What is typed is judged by the domain's own shapes, the ones the
// contracts and the database read, so a value refused here is one the API
// would refuse; the rest — a name taken, a holiday list the company does not
// hold — is the API's to say.
import { A_WORKING_DAY, WEEKEND_MAX } from "@waste/domain/access/projects"
import { PROJECT_STATUSES, type ProjectStatus } from "@waste/domain/access/vocabulary"
import { CURRENCY_PATTERN, CURRENCY_SHAPE, LANGUAGE_PATTERN, LANGUAGE_SHAPE, TIMEZONE_PATTERN, TIMEZONE_SHAPE, TIMEZONE_UNKNOWN, isKnownTimezone } from "@waste/domain/codes"
import { SERVICE_DAYS, type ServiceDay } from "@waste/domain/days"
import { DEFAULT_WEIGHT_TOLERANCE_PERCENT, WEIGHT_TOLERANCE_PERCENT } from "@waste/domain/execution/unloads"
import { PAYMENT_REFERENCE_SCHEMES, type PaymentReferenceScheme } from "@waste/domain/finance/vocabulary"
import { DEFAULT_WEEKEND } from "@waste/domain/planning/vocabulary"
import { LABEL_MAX } from "@waste/domain/text"

import type { BusinessRecord } from "@/lib/data/business-modules"
import { paymentTermsRefusalOf } from "@/lib/data/finance-settings"
import { statusLabel, statusToken } from "@/lib/records/fields"

/** The kinds the pane suggests; the wire's `kind` is free text, so any other is taken as typed. */
export const PROJECT_KIND_SUGGESTIONS = ["Municipality", "Business unit", "Contract", "Region"] as const

export type ProjectDraft = {
  name: string
  kind: string
  language: string
  currency: string
  timezone: string
  status: ProjectStatus
  weekend: ServiceDay[]
  /** The name of the company's holiday list it rests on; null is none. */
  holidayList: string | null
  paymentTermsDays: string
  paymentReferenceScheme: PaymentReferenceScheme
  weightTolerancePercent: string
  holdForReview: boolean
}

export type ProjectDraftField = Exclude<keyof ProjectDraft, "status" | "holidayList" | "paymentReferenceScheme" | "holdForReview">

/** A new project's draft: the API's own defaults where it has one, the company's first language and currency left for the person to say. */
export function newProjectDraft(): ProjectDraft {
  return {
    name: "",
    kind: "",
    language: "",
    currency: "",
    timezone: "",
    status: "onboarding",
    weekend: [...DEFAULT_WEEKEND],
    holidayList: null,
    paymentTermsDays: "30",
    paymentReferenceScheme: "none",
    weightTolerancePercent: String(DEFAULT_WEIGHT_TOLERANCE_PERCENT),
    holdForReview: false,
  }
}

const valueOf = (record: BusinessRecord, key: string): string => {
  const value = record.submittedValues?.[key]
  return typeof value === "string" ? value : ""
}

/** A project record's draft, as the organisation adapter read it. */
export function projectDraftOf(record: BusinessRecord): ProjectDraft {
  const weekend = valueOf(record, "weekend")
    .split(",")
    .map((day) => day.trim().toLowerCase())
  const holidayList = valueOf(record, "holidayList").trim()
  return {
    name: valueOf(record, "name") || record.name,
    kind: valueOf(record, "kind"),
    language: valueOf(record, "language"),
    currency: valueOf(record, "currency"),
    timezone: valueOf(record, "timezone"),
    status: PROJECT_STATUSES.find((status) => status === statusToken(record.status)) ?? "onboarding",
    weekend: SERVICE_DAYS.filter((day) => weekend.includes(day)),
    holidayList: holidayList === "" ? null : holidayList,
    paymentTermsDays: valueOf(record, "paymentTermsDays") || "30",
    paymentReferenceScheme: PAYMENT_REFERENCE_SCHEMES.find((scheme) => scheme === valueOf(record, "paymentReferenceScheme")) ?? "none",
    weightTolerancePercent: valueOf(record, "weightTolerancePercent") || String(DEFAULT_WEIGHT_TOLERANCE_PERCENT),
    holdForReview: record.submittedValues?.holdForReview === true,
  }
}

const labelRefusal = (text: string, what: string): string | null => {
  const trimmed = text.trim()
  if (trimmed === "") return `A project needs a ${what}`
  return trimmed.length > LABEL_MAX ? `A ${what} is at most ${LABEL_MAX} characters` : null
}

const shapeRefusal = (text: string, what: string, pattern: string, shape: string): string | null => {
  const trimmed = text.trim()
  if (trimmed === "") return `A project needs a ${what}`
  return new RegExp(pattern).test(trimmed) ? null : `A ${what} is ${shape}`
}

export const WEIGHT_TOLERANCE_REFUSAL = `Weight tolerance is a whole percent from ${WEIGHT_TOLERANCE_PERCENT.min} to ${WEIGHT_TOLERANCE_PERCENT.max}`

function toleranceRefusal(text: string): string | null {
  const trimmed = text.trim()
  const percent = Number(trimmed)
  return /^\d+$/.test(trimmed) && percent >= WEIGHT_TOLERANCE_PERCENT.min && percent <= WEIGHT_TOLERANCE_PERCENT.max ? null : WEIGHT_TOLERANCE_REFUSAL
}

/** What the API would refuse of a draft, field by field; a field it would take has none. */
export function projectDraftRefusals(draft: ProjectDraft): Partial<Record<ProjectDraftField, string>> {
  const refusals: Partial<Record<ProjectDraftField, string | null>> = {
    name: labelRefusal(draft.name, "name"),
    kind: labelRefusal(draft.kind, "kind"),
    language: shapeRefusal(draft.language, "language", LANGUAGE_PATTERN, LANGUAGE_SHAPE),
    currency: shapeRefusal(draft.currency, "currency", CURRENCY_PATTERN, CURRENCY_SHAPE),
    // A name of the shape is held to a zone Intl knows too, as the contract's KnownTimezone holds it.
    timezone: shapeRefusal(draft.timezone, "timezone", TIMEZONE_PATTERN, TIMEZONE_SHAPE) ?? (isKnownTimezone(draft.timezone.trim()) ? null : `A timezone is ${TIMEZONE_UNKNOWN}`),
    weekend: draft.weekend.length > WEEKEND_MAX ? A_WORKING_DAY : null,
    paymentTermsDays: paymentTermsRefusalOf(draft.paymentTermsDays),
    weightTolerancePercent: toleranceRefusal(draft.weightTolerancePercent),
  }
  return Object.fromEntries(Object.entries(refusals).filter((entry): entry is [ProjectDraftField, string] => entry[1] !== null))
}

/**
 * The record the store writes for a draft: `before`'s, the project read, with
 * the draft's values in the keys the organisation adapter reads — a new
 * project's id minted under the `project-` prefix the workspace scopes by
 * (lib/data/project-scope.ts) — so a create is `ProjectCreate` and an edit
 * the patch of what moved.
 */
export function projectRecordOf(draft: ProjectDraft, before: BusinessRecord | null, now: number = Date.now()): BusinessRecord {
  const name = draft.name.trim()
  const kind = draft.kind.trim()
  const kept = { ...before?.submittedValues }
  delete kept.holidayList
  const submittedValues = {
    ...kept,
    name,
    kind,
    language: draft.language.trim(),
    currency: draft.currency.trim(),
    timezone: draft.timezone.trim(),
    // The days as the wire names them, in the week's order; none is a project that works every day.
    weekend: SERVICE_DAYS.filter((day) => draft.weekend.includes(day)).join(", "),
    ...(draft.holidayList === null ? {} : { holidayList: draft.holidayList }),
    paymentTermsDays: draft.paymentTermsDays.trim(),
    paymentReferenceScheme: draft.paymentReferenceScheme,
    weightTolerancePercent: draft.weightTolerancePercent.trim(),
    holdForReview: draft.holdForReview,
  }
  const base: BusinessRecord = before ?? {
    id: `project-new-${now}`,
    name,
    context: "",
    status: "",
    owner: "",
    value: "",
    updated: "Now",
    description: "",
    facts: {},
    related: [],
    source: "Settings",
    freshness: "Now",
    recordKind: "Project",
  }
  return {
    ...base,
    name,
    context: `Project · ${kind.toLowerCase()}`,
    status: statusLabel(draft.status),
    projectIds: [base.id],
    recordKind: "Project",
    submittedValues,
  }
}
