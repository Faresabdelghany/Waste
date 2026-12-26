// Everything the guided setup derives from its draft and the records, in one
// pure function: the recurrence and next dates, the resolved collection
// groups with their estimates, the step-3 issues (product rules plus the
// engine's remaining blocking issues), the gates, and the rail summaries.
// Steps render this; nothing here touches React or the store.

import type { BusinessRecord } from "@/lib/data/business-modules"
import { licenceDayOf, routesPerWeekLabel, timezoneOfProject, validationWhenUnplaced } from "@/lib/data/route-schemes"
import {
  resolveProjectCalendar,
  schemeCalendarOf,
  type ProjectCalendar,
} from "@/lib/prototype/route-schemes/project-calendar"
import {
  draftGroups,
  draftOccurrenceInput,
  draftRecurrence,
  draftRoutesPerWeek,
  resolvedDraftGroups,
  validateGuidedScheme,
} from "@/lib/prototype/route-schemes/draft"
import {
  routeEstimateAdapter,
  type RouteEstimate,
} from "@/lib/prototype/route-schemes/estimates"
import { groupDriverIssueOf, type DriverProfile, type VehicleProfile } from "@/lib/prototype/route-schemes/fleet-profiles"
import {
  checkCollectionGroups,
  withoutDuplicatedEngineIssues,
  type GroupCheckKind,
} from "@/lib/prototype/route-schemes/group-checks"
import {
  issuesByGroup,
  type CollectionGroup,
  type CollectionGroupDayPlan,
} from "@/lib/prototype/route-schemes/groups"
import {
  containerMatchProfile,
  resolveStopMatches,
  type ContainerMatchProfile,
} from "@/lib/prototype/route-schemes/matching"
import {
  formatClockTime,
  occurrencePreview,
  type OccurrencePreview,
  type OccurrencePreviewInput,
  type SchemeCalendar,
} from "@waste/domain/planning/occurrences"
import type { GuidedSchemeData } from "@/lib/prototype/route-schemes/quick-create"
import { recurrenceCadenceLabel, serviceDaysRangeLabel, sortServiceDays, type SchemeRecurrence } from "@waste/domain/planning/recurrence"
import type { ServiceDay } from "@waste/domain/days"

import type { WizardRecords } from "./use-wizard-records"

export type WizardGroupSummary = {
  group: CollectionGroup
  color: string
  vehicle: VehicleProfile | null
  driver: DriverProfile | null
  /** Every container the group's rule matches, before same-day tie-breaks. */
  matched: ContainerMatchProfile[]
  /** Stops on the group's fullest day after tie-breaks. */
  stops: number
  loadT: number
  /** True when any of the group's container weights comes from the fallback table. */
  fallbackWeight: boolean
  estimate: RouteEstimate
}

export type WizardIssue = {
  kind: GroupCheckKind | "engine"
  text: string
  groupIds: string[]
  resourceId?: string
}

export type WizardModel = {
  /** The project's calendar — holiday list (null when it has none) and weekend — the next dates are judged against. */
  calendar: ProjectCalendar
  /** The same calendar as generateOccurrences takes it. */
  schemeCalendar: SchemeCalendar
  recurrence: SchemeRecurrence | null
  /** What the draft hands generateOccurrences; null while it has no recurrence. */
  occurrenceInput: OccurrencePreviewInput | null
  occurrences: OccurrencePreview
  groups: WizardGroupSummary[]
  issues: WizardIssue[]
  /** What stands in for the zero-match sentence where the API's containers are not placed (lib/data/route-schemes.ts `validationWhenUnplaced`); null otherwise. */
  notice: string | null
  totalContainers: number
  /** The routes a week the draft generates, averaged over its rotation (`draftRoutesPerWeek`), as the steps say it: "1 route", "1.5 routes". */
  routesPerWeek: string
  serviceDays: ServiceDay[]
  step1Ok: boolean
  step2Ok: boolean
  step3Ok: boolean
  summaries: Record<1 | 2 | 3, readonly string[]>
  nameOf: (records: readonly BusinessRecord[], id: string | undefined) => string | undefined
  vehicleById: (id: string | undefined) => VehicleProfile | null
  driverById: (id: string | undefined) => DriverProfile | null
}

/**
 * Stable per-collection-group colors (D33): two groups on one day would
 * otherwise share a color and be indistinguishable.
 */
const SCHEME_GROUP_COLORS = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#db2777",
  "#7c3aed",
  "#0891b2",
  "#dc2626",
  "#65a30d",
] as const

export function groupColor(index: number): string {
  return SCHEME_GROUP_COLORS[index % SCHEME_GROUP_COLORS.length]
}

export function buildWizardModel(data: GuidedSchemeData, records: WizardRecords): WizardModel {
  const nameOf = (list: readonly BusinessRecord[], id: string | undefined) =>
    id ? list.find((record) => record.id === id)?.name : undefined
  // The calendar follows the project (holiday model 2026-09-16, round 3):
  // its explicit holiday list, read from the per-year calendar records scoped
  // to it, and its weekend — one input. No list = every date is a working
  // day outside the weekend.
  const calendar = resolveProjectCalendar(data.projectId, {
    projects: records.projects,
    calendars: records.calendars,
  })
  const recurrence = draftRecurrence(data)
  const serviceDays = sortServiceDays(data.serviceDays)
  const schemeCalendar = schemeCalendarOf(calendar)
  const occurrenceInput = draftOccurrenceInput(data, schemeCalendar)
  const occurrences = occurrenceInput
    ? occurrencePreview(occurrenceInput)
    : { rows: [], ongoing: !data.effectiveTo, horizon: null, count: 0 }

  const vehicles = new Map(records.vehicleProfiles.map((profile) => [profile.id, profile]))
  const drivers = new Map(records.driverProfiles.map((profile) => [profile.id, profile]))
  const vehicleById = (id: string | undefined) => (id ? vehicles.get(id) ?? null : null)
  const driverById = (id: string | undefined) => (id ? drivers.get(id) ?? null : null)

  const profiles = new Map(
    records.containers.map((record) => [record.id, containerMatchProfile(record, data.effectiveFrom)]),
  )
  const containerProfile = (id: string) => profiles.get(id)
  const profilesOf = (ids: readonly string[]) =>
    ids.map(containerProfile).filter((profile): profile is ContainerMatchProfile => Boolean(profile))

  const resolution = resolvedDraftGroups(data, records.containers)
  const projectIds = data.projectId ? [data.projectId] : undefined

  // Groups inherit the scheme's waste fraction (step 1) — one source of truth.
  const groups: WizardGroupSummary[] = draftGroups(data).map((group, index) => {
    const vehicle = vehicleById(group.vehicleId)
    const matched =
      group.stopSource === "rule"
        ? resolveStopMatches({
            rule: {
              fractions: [...group.fractions],
              ...(group.ruleVehicleType ? { vehicleType: group.ruleVehicleType } : {}),
              ...(group.containerTypes && group.containerTypes.length > 0
                ? { containerTypes: [...group.containerTypes] }
                : {}),
            },
            areaId: data.planningAreaId,
            projectIds,
            from: data.effectiveFrom,
            days: group.days,
            containers: records.containers,
          }).matched
        : profilesOf(group.containerIds)
    const plans = resolution.plans.filter((plan) => plan.groupId === group.id)
    const fullest = plans.reduce<CollectionGroupDayPlan | null>(
      (best, plan) => (!best || plan.containerIds.length > best.containerIds.length ? plan : best),
      null,
    )
    const stopProfiles = fullest ? profilesOf(fullest.containerIds) : matched
    const { loadT, fallbackWeight } = routeEstimateAdapter.load(stopProfiles, records.weightKg)
    const stops = fullest ? fullest.containerIds.length : matched.length
    return {
      group,
      color: groupColor(index),
      vehicle,
      driver: driverById(group.driverId),
      matched,
      stops,
      loadT,
      fallbackWeight,
      estimate: routeEstimateAdapter.route({ stops, loadT, capacityT: vehicle?.capacityT }),
    }
  })
  const licenceDay = records.onApi ? licenceDayOf(data.effectiveFrom, timezoneOfProject(records.projects, data.projectId)) : null
  // With the API's containers not placed the zero-match sentence is no evidence and does not block (#207).
  const { notice, ...validation } = validationWhenUnplaced(
    validateGuidedScheme(data, records.schemes, records.allocations, records.containers, records.vehicles),
    records.containersPlaced,
  )
  const engineIssues = withoutDuplicatedEngineIssues(validation.issues)
  const attributed = issuesByGroup(data.groups, engineIssues)
  const issues: WizardIssue[] = [
    ...checkCollectionGroups({
      groups: data.groups,
      serviceDays,
      serviceType: data.serviceType,
      vehicleLabelOf: (id) => vehicleById(id)?.callsign,
      driverNameOf: (id) => driverById(id)?.name,
    }).map((issue) => ({
      kind: issue.kind,
      text: issue.text,
      groupIds: issue.groupIds,
      ...(issue.resourceId ? { resourceId: issue.resourceId } : {}),
    })),
    ...engineIssues.map((text) => ({
      kind: "engine" as const,
      text,
      groupIds: [...attributed.entries()].filter(([, texts]) => texts.includes(text)).map(([id]) => id),
    })),
    // On the Pilot a group's driver is held to their licence on the day the API holds it to (the picker's day, group-editor.tsx),
    // so a first day moved on step 2 after the crew was picked blocks here, in the API's sentence, rather than at the create.
    ...(licenceDay === null
      ? []
      : data.groups.flatMap((group) => {
          const vehicle = vehicleById(group.vehicleId)
          const driver = driverById(group.driverId)
          const text = vehicle && driver ? groupDriverIssueOf(driver, vehicle, licenceDay) : undefined
          return text === undefined ? [] : [{ kind: "driver" as const, text, groupIds: [group.id] }]
        })),
  ]

  const totalContainers = groups.reduce((sum, summary) => sum + summary.stops, 0)
  const routesPerWeek = routesPerWeekLabel(draftRoutesPerWeek(data))

  const step1Ok = Boolean(
    data.schemeName.trim() &&
      data.projectId &&
      data.planningAreaId &&
      data.wasteFraction &&
      data.serviceType,
  )
  const step2Ok = serviceDays.length > 0 && occurrences.rows.length > 0
  const step3Ok = issues.length === 0

  const summaries: WizardModel["summaries"] = {
    1: [nameOf(records.areas, data.planningAreaId), data.wasteFraction].filter((part): part is string => Boolean(part)),
    2:
      recurrence && serviceDays.length > 0
        ? [
            recurrenceCadenceLabel(recurrence),
            serviceDaysRangeLabel(serviceDays),
            formatClockTime(data.plannedStartTime),
          ].filter(Boolean)
        : [],
    3:
      groups.length > 0
        ? [
            `${groups.length} group${groups.length === 1 ? "" : "s"}`,
            `${totalContainers.toLocaleString("en-GB")} container${totalContainers === 1 ? "" : "s"}`,
          ]
        : [],
  }

  return {
    calendar,
    schemeCalendar,
    recurrence,
    occurrenceInput,
    occurrences,
    groups,
    issues,
    notice,
    totalContainers,
    routesPerWeek,
    serviceDays,
    step1Ok,
    step2Ok,
    step3Ok,
    summaries,
    nameOf,
    vehicleById,
    driverById,
  }
}
