// Settings › Company & projects on the Pilot (#744): a Project — the
// operating scope a municipality, a contract or a region is run in — made and
// changed through `POST /projects` and `PATCH /projects/:id`, as rows of
// `configure.organization` (lib/api/records/organisation.ts) written through
// the store. A draft is what the pane asks, and the rest stays as it was
// read. Its language is never asked: a new project speaks its company's
// (`companyLanguageOf`), and one edited keeps its own. What is typed is
// judged by the domain's own shapes, the ones the contracts and the database
// read, so a value refused here is one the API would refuse; the rest — a
// name taken, a holiday list the company does not hold — is the API's to say.
import { A_WORKING_DAY, WEEKEND_MAX } from "@waste/domain/access/projects"
import { PROJECT_STATUSES, type ProjectStatus } from "@waste/domain/access/vocabulary"
import { TIMEZONE_PATTERN, TIMEZONE_SHAPE, TIMEZONE_UNKNOWN, isKnownTimezone } from "@waste/domain/codes"
import { SERVICE_DAYS, type ServiceDay } from "@waste/domain/days"
import { DEFAULT_WEIGHT_TOLERANCE_PERCENT, WEIGHT_TOLERANCE_PERCENT } from "@waste/domain/execution/unloads"
import { DEFAULT_WEEKEND } from "@waste/domain/planning/vocabulary"
import { LABEL_MAX } from "@waste/domain/text"

import type { BusinessRecord } from "@/lib/data/business-modules"
import { statusLabel, statusToken } from "@/lib/records/fields"

export type ProjectDraft = {
  name: string
  kind: string
  /** Its company's for a new project, its own as read for one edited; the pane never asks it. */
  language: string
  timezone: string
  status: ProjectStatus
  weekend: ServiceDay[]
  /** The name of the company's holiday list it rests on; null is none. */
  holidayList: string | null
  /** How far a weighbridge's net may differ from what the stops weighed on board, in whole percent, as typed. */
  weightTolerancePercent: string
}

export const WEIGHT_TOLERANCE_REFUSAL = `Weight tolerance is a whole percent from ${WEIGHT_TOLERANCE_PERCENT.min} to ${WEIGHT_TOLERANCE_PERCENT.max}`

/** Why a weight tolerance will not be taken, as typed, or null where it will. */
export function weightToleranceRefusalOf(text: string): string | null {
  const trimmed = text.trim()
  const percent = Number(trimmed)
  return /^\d+$/.test(trimmed) && percent >= WEIGHT_TOLERANCE_PERCENT.min && percent <= WEIGHT_TOLERANCE_PERCENT.max ? null : WEIGHT_TOLERANCE_REFUSAL
}

export type ProjectDraftField = Exclude<keyof ProjectDraft, "language" | "status" | "holidayList">

/** A new project's draft, in its company's `language`: the API's own defaults where it has one, the rest left for the person to say. */
export function newProjectDraft(language = ""): ProjectDraft {
  return {
    name: "",
    kind: "",
    language,
    timezone: "",
    status: "onboarding",
    weekend: [...DEFAULT_WEEKEND],
    holidayList: null,
    weightTolerancePercent: String(DEFAULT_WEIGHT_TOLERANCE_PERCENT),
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
    timezone: valueOf(record, "timezone"),
    status: PROJECT_STATUSES.find((status) => status === statusToken(record.status)) ?? "onboarding",
    weekend: SERVICE_DAYS.filter((day) => weekend.includes(day)),
    holidayList: holidayList === "" ? null : holidayList,
    weightTolerancePercent: valueOf(record, "weightTolerancePercent"),
  }
}

/**
 * The language a company's new project is made in: the company's own, and
 * where it has none yet — one made before a company had a language, whose
 * projects did not share one — its first project's. `projects` are the
 * company's as the API lists them, oldest first.
 */
export const companyLanguageOf = (company: string | null, projects: readonly BusinessRecord[]): string =>
  company || (projects.map((project) => valueOf(project, "language")).find((language) => language !== "") ?? "")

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

/** What the API would refuse of a draft, field by field; a field it would take has none. */
export function projectDraftRefusals(draft: ProjectDraft): Partial<Record<ProjectDraftField, string>> {
  const refusals: Partial<Record<ProjectDraftField, string | null>> = {
    name: labelRefusal(draft.name, "name"),
    kind: labelRefusal(draft.kind, "kind"),
    // A name of the shape is held to a zone Intl knows too, as the contract's KnownTimezone holds it.
    timezone: shapeRefusal(draft.timezone, "timezone", TIMEZONE_PATTERN, TIMEZONE_SHAPE) ?? (isKnownTimezone(draft.timezone.trim()) ? null : `A timezone is ${TIMEZONE_UNKNOWN}`),
    weekend: draft.weekend.length > WEEKEND_MAX ? A_WORKING_DAY : null,
    weightTolerancePercent: weightToleranceRefusalOf(draft.weightTolerancePercent),
  }
  return Object.fromEntries(Object.entries(refusals).filter((entry): entry is [ProjectDraftField, string] => entry[1] !== null))
}

/**
 * The record the store writes for a draft: `before`'s, the project read, with
 * the draft's values in the keys the organisation adapter reads — a new
 * project's id minted under the `project-` prefix the workspace scopes by
 * (lib/data/project-scope.ts) — so a create is `ProjectCreate` and an edit
 * the patch of what moved. What the pane does not ask stays as `before` read
 * it, and a new project says none of it.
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
    timezone: draft.timezone.trim(),
    // The days as the wire names them, in the week's order; none is a project that works every day.
    weekend: SERVICE_DAYS.filter((day) => draft.weekend.includes(day)).join(", "),
    weightTolerancePercent: draft.weightTolerancePercent.trim(),
    ...(draft.holidayList === null ? {} : { holidayList: draft.holidayList }),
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
