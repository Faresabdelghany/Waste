// Service Areas and their Assignments, the service providers, and weight
// review as the web keeps them on the Pilot (Issue #186, slice 11 of #81, for
// #148): each the module the API grants it under, read and written through
// lib/api/records/service-areas.ts and weights.ts. This file is what every
// side of them shares: where each module lives, the prefix and the kind a
// record of it carries, and which adapter owns a record (the id's prefix
// first, then the kind a form stamped: `ofKind`).
//
// The assignments are the second kind of `service-providers.service-areas`,
// the module the API grants `/service-area-assignments` under; which kind a
// record is, is `serviceAreaKindOf` — the rule the adapters own by and the
// pickers pointing at the module filter by. Its table lists the areas alone
// (the command surface's `shows`), and an area's details list its
// assignments.
import type { WeightReviewStatus } from "@waste/domain/finance/vocabulary"
import { periodOn, type PeriodStanding } from "@waste/domain/periods"

import { moduleAt } from "@/lib/modules/keys"
import { hasPrefix, ofKind } from "@/lib/records/fields"

import type { BusinessRecord } from "./business-modules"
import { SERVICE_AREAS_MODULE } from "./service-areas"

export { SERVICE_AREAS_MODULE }
export const WEIGHTS_MODULE = moduleAt("route-studio.weights")
/** A review status as the desk reads it: `captured` is the queue. */
export const REVIEW_LABELS: Readonly<Record<WeightReviewStatus, string>> = { captured: "Needs review", approved: "Approved", rejected: "Rejected", corrected: "Corrected" }
export const WEIGHT_REVIEW_COMMANDS = ["approve", "reject", "correct"] as const
export type WeightReviewCommand = (typeof WEIGHT_REVIEW_COMMANDS)[number]
export const SERVICE_PROVIDERS_MODULE = moduleAt("service-providers.service-providers")

/**
 * Whether a provider row is offered for new work (#739): every one but an
 * inactive provider, whose relationship with the company has ended — the API
 * refuses a route, a group, a vehicle, a driver or an award naming it afresh,
 * so a picker leaves it out. A value a form opens with stays offered, as any
 * existing reference does.
 */
export const providerTakesNewWork = (record: BusinessRecord): boolean => record.status.trim().toLowerCase() !== "inactive"

/** Whether a provider row is inactive: what its page and its list's rows offer Reactivate for, and Deactivate otherwise. */
export const isInactiveProvider = (record: BusinessRecord): boolean => !providerTakesNewWork(record)

export const SERVICE_AREA_PREFIX = "service-area"
export const ASSIGNMENT_PREFIX = "assignment"
export const UNLOAD_PREFIX = "unload"

export const SERVICE_AREA_RECORD_KIND = "Service area"
export const ASSIGNMENT_RECORD_KIND = "Service area assignment"
export const UNLOAD_RECORD_KIND = "Weight record"

export type ServiceAreaKind = "service-area" | "assignment"

/** Which kind a record of the service areas module is: its id's prefix, then the kind its form stamped; null for neither. */
export function serviceAreaKindOf(record: Pick<BusinessRecord, "id" | "recordKind">): ServiceAreaKind | null {
  if (hasPrefix(SERVICE_AREA_PREFIX)(record)) return "service-area"
  if (hasPrefix(ASSIGNMENT_PREFIX)(record)) return "assignment"
  if (record.recordKind === SERVICE_AREA_RECORD_KIND) return "service-area"
  if (record.recordKind === ASSIGNMENT_RECORD_KIND) return "assignment"
  return null
}

/** Which kind a field pointing at the module picks, by its id; null for a field that names none. */
export function serviceAreaKindForField(fieldId: string): ServiceAreaKind | null {
  return fieldId === "serviceAreaId" ? "service-area" : null
}

export const isServiceAreaRecord = (record: Pick<BusinessRecord, "id" | "recordKind">) => serviceAreaKindOf(record) === "service-area"
export const isAssignmentRecord = (record: Pick<BusinessRecord, "id" | "recordKind">) => serviceAreaKindOf(record) === "assignment"
export const isUnloadRecord = ofKind(UNLOAD_PREFIX, [UNLOAD_RECORD_KIND])

export function assignmentsOf(records: readonly BusinessRecord[], areaWebId: string): BusinessRecord[] {
  const startOf = (record: BusinessRecord) => String(record.submittedValues?.validFrom ?? "")
  return records.filter((record) => isAssignmentRecord(record) && record.submittedValues?.serviceAreaId === areaWebId).sort((a, b) => startOf(a).localeCompare(startOf(b)))
}

const PERIOD_READING: Record<PeriodStanding, "Upcoming" | "Active" | "Expired"> = { upcoming: "Upcoming", "in-force": "Active", ended: "Expired" }

export const periodReading = (validFrom: string, validTo: string | null, day: string) => PERIOD_READING[periodOn({ validFrom, validTo }, day)]
