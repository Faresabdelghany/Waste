"use client"

// Scheme detail as a dedicated full page (issue #29): Details · Routes ·
// Stops · Holidays tabs, each in its own file beside this one, replacing the
// generic record side sheet for Route Schemes.
// Every displayed value is read from the canonical scheme record and the live
// related records at render time — never from stale display copies. Rule
// matches are a preview of containers; Stops exist only once routes are
// generated (D9).

import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  ArrowsClockwise,
  CalendarCheck,
  DotsThreeVertical,
  PencilSimple,
  Trash,
} from "@phosphor-icons/react/dist/ssr"

import { callsignOf } from "@/lib/api/records/routes"
import type {
  BusinessRecord,
  ModuleDefinition,
} from "@/lib/data/business-modules"
import { COLLECTION_CALENDARS_MODULE } from "@/lib/data/collection-calendars"
import { PLANNING_AREAS_MODULE } from "@/lib/data/planning-areas"
import { readableKey } from "@/lib/data/record-key"
import { planAheadToggledSentence, validationWhenUnplaced } from "@/lib/data/route-schemes"
import { dayIn } from "@/lib/format/clock"
import { schemeGroupPlans } from "@/lib/prototype/route-schemes/groups"
import { schemeHolidayPolicy, schemeProjectId } from "@/lib/prototype/route-schemes/holidays"
import {
  attentionWarnings,
  schemeCanGenerateRoutes,
  schemeLiveAssessment,
  type SchemeRelatedRecords,
} from "@/lib/prototype/route-schemes/lifecycle"
import { isPlanAheadEnabled, setPlanAhead } from "@/lib/prototype/route-schemes/plan-ahead"
import { resolveProjectCalendar } from "@/lib/prototype/route-schemes/project-calendar"
import { recurrenceFromValues, serviceDaysFromValues } from "@/lib/prototype/route-schemes/recurrence-values"
import { schemeWasteFractionLabel } from "@/lib/prototype/route-schemes/scheme-list"
import { schemeGeneratedRoutes, stringValueOf, type SchemeDayPlan } from "@/lib/prototype/route-schemes/scheme-tabs"
import { awaitedRowsSentence } from "@/lib/table-copy"
import { Button } from "@/components/ui/button"
import { Parts, partsOf } from "@/components/ui/parts"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { Breadcrumbs } from "@/components/ui/breadcrumbs"
import { PageActions, PageTopBar, PillTab, PillTabsList } from "@/components/page-layout"
import { useBusinessRecordStore, useServerModuleState, useModuleRecords, whenSaved } from "@/components/platform/business-record-store"
import { useTabParam } from "@/components/platform/use-tab-param"
import { useCalendarProjects, useProjectTimezone } from "@/components/platform/use-command-support"
import { SchemeDetailsTab } from "@/components/waste/scheme-details-tab"
import { SchemeGenerateDialog, useSchemeGenerationWatch } from "@/components/waste/scheme-generation"
import { SchemeHolidaysTab } from "@/components/waste/scheme-holidays-tab"
import { SchemeArchiveDialog, SchemePlanAheadWindowDialog } from "@/components/waste/scheme-lifecycle"
import { SchemeRoutesTab } from "@/components/waste/scheme-routes-tab"
import { SchemeStatusBadge } from "@/components/waste/scheme-status-badge"
import { SchemeStopsTab } from "@/components/waste/scheme-stops-tab"
import { useContainersPlaced } from "@/components/waste/use-containers-placed"
import { useSchemeOccurrences } from "@/components/waste/use-scheme-occurrences"

/** The scheme page's tabs, as the address names them. */
const SCHEME_TABS = ["details", "routes", "stops", "holidays"] as const

/** The date a generated route operates on (D17). */
function routeOperatingDate(route: BusinessRecord): string | undefined {
  return stringValueOf(route, "actualDate") ?? stringValueOf(route, "serviceDate")
}

export function SchemeDetailsPage({
  module,
  record,
  onBack,
  onEdit,
  onEditGroups,
  readOnly = false,
}: {
  module: ModuleDefinition
  /** The live scheme record with the derived lifecycle status applied. */
  record: BusinessRecord
  onBack: () => void
  /** Opens the existing prefilled edit flow; absent hides Edit. */
  onEdit?: () => void
  /** Opens the collection groups editor (D36); absent hides the action. */
  onEditGroups?: () => void
  /** Hides every mutation control, e.g. for view-only roles. */
  readOnly?: boolean
}) {
  const { upsertRecord } = useBusinessRecordStore()
  // The scheme's routes are the API's (#179): the Routes tab lists them once the routes module has read them, and nothing before.
  const routesState = useServerModuleState("route-studio", "routes")
  const routesWaiting = awaitedRowsSentence(routesState)
  // Held here because the Details tab leads on to the Routes tab, and kept in the address under `tab`.
  const [tab, setTab] = useTabParam(SCHEME_TABS, "details")
  const [generateOpen, setGenerateOpen] = useState(false)
  // The lifecycle's dialogs (O21 of #290): the Plan Ahead window, the archive.
  const [lifecycleDialog, setLifecycleDialog] = useState<"window" | "archive" | null>(null)
  const schemes = useModuleRecords("route-studio", "schemes").records
  const allRoutes = useModuleRecords("route-studio", "routes").records
  const allPickups = useModuleRecords("route-studio", "pickups").records
  const calendarRecords = useModuleRecords(
    COLLECTION_CALENDARS_MODULE.workspaceId,
    COLLECTION_CALENDARS_MODULE.moduleId,
  ).records
  // The organisation's projects, and for a role that views none `/me`'s, each carrying its weekend and its list's days (#777).
  const projects = useCalendarProjects()
  // Generate asks the API for a run and the page watches it (#178), on the project's clock (#255), which a role without the organisation reads off `/me` (#721).
  const schemeTimezone = useProjectTimezone(stringValueOf(record, "projectId"))
  const followGeneration = useSchemeGenerationWatch(record, schemeTimezone)
  const areas = useModuleRecords(PLANNING_AREAS_MODULE.workspaceId, PLANNING_AREAS_MODULE.moduleId).records
  const allocations = useModuleRecords("fleet", "vehicle-planning").records
  const containers = useModuleRecords("resources", "containers").records
  const vehicles = useModuleRecords("fleet", "vehicles").records
  const drivers = useModuleRecords("fleet", "drivers").records

  // The scheme's day is its project's (`dayIn`), never the browser's, which runs ahead of or behind it.
  const today = dayIn(new Date(), schemeTimezone)
  const occurrences = useSchemeOccurrences(record, today)
  const values = useMemo(() => record.submittedValues ?? {}, [record.submittedValues])
  const isDraft = record.status === "Draft"

  // Live assessment (D20/D26): blocking issues drive the Draft callout and
  // the disabled Generate routes action; warnings drive the Attention badge,
  // with the last run's container drift (issue #41) as its final sentence
  // and as the Routes tab's callout.
  const assessment = useMemo(() => {
    const related: SchemeRelatedRecords = {
      schemes,
      allocations,
      containers,
      vehicles,
    }
    return schemeLiveAssessment(record, related)
  }, [allocations, containers, record, schemes, vehicles])
  // With the API's containers not placed the preview's zero-match sentence is no evidence and blocks nothing (#207).
  const containersPlaced = useContainersPlaced()
  const validation = assessment === null ? null : validationWhenUnplaced(assessment.validation, containersPlaced)
  const containerDrift = assessment?.containerDrift ?? []
  // Blocking issues gate on LIVE validation (D26), not only the persisted
  // Draft status: a validated scheme whose environment drifted into blocking
  // issues must show them and lose Generate routes too. A Draft with no
  // structured recurrence has nothing to evaluate live — one fixed issue.
  const liveIssues = validation?.issues ?? []
  const blockingIssues =
    liveIssues.length > 0
      ? liveIssues
      : isDraft && !validation
        ? [
            "The scheme has no structured recurrence configuration — it cannot generate routes.",
          ]
        : []
  // A persisted Draft whose live validation is now clean still cannot
  // generate (D25: statuses are event-driven at save) — the Details tab
  // explains that a re-save via Edit validates it.
  const draftPendingResave = isDraft && Boolean(validation) && liveIssues.length === 0

  const canGenerate =
    schemeCanGenerateRoutes(record, today) && blockingIssues.length === 0
  const planAheadOn = isPlanAheadEnabled(record)
  const storedScheme = schemes.find((candidate) => candidate.id === record.id) ?? record

  // The scheme's generated routes, ordered by the date they operate on (D17).
  const schemeRoutes = useMemo(
    () =>
      schemeGeneratedRoutes(record.id, allRoutes)
        .slice()
        .sort((a, b) =>
          (routeOperatingDate(a) ?? "").localeCompare(routeOperatingDate(b) ?? ""),
        ),
    [allRoutes, record.id],
  )
  const routesById = useMemo(
    () => new Map(schemeRoutes.map((route) => [route.id, route])),
    [schemeRoutes],
  )
  const generatedDates = useMemo(() => new Set(schemeRoutes.map((route) => stringValueOf(route, "serviceDate") ?? "")), [schemeRoutes])

  // What each collection group plans per weekday, resolved against the live containers through the seam generation reads: a date without a route yet shows it.
  const dayPlans = useMemo((): SchemeDayPlan[] => {
    const { groups, resolution } = schemeGroupPlans(record, serviceDaysFromValues(values), containers)
    return resolution.plans.flatMap((plan) => {
      const group = groups.find((candidate) => candidate.id === plan.groupId)
      if (group === undefined) return []
      const vehicle = vehicles.find((candidate) => candidate.id === group.vehicleId)?.name ?? group.vehicleName
      const driver = drivers.find((candidate) => candidate.id === group.driverId)?.name ?? group.driverName
      const fractions = group.fractions.length > 0 ? group.fractions.join(" · ") : schemeWasteFractionLabel(record)
      return [
        {
          day: plan.day,
          groupId: plan.groupId,
          facts: {
            // Containers not placed yet match no rule, which is no count of stops (#207).
            ...(containersPlaced ? { Stops: String(plan.containerIds.length) } : {}),
            "Waste fractions": fractions,
            Vehicle: vehicle === undefined ? "Unassigned" : callsignOf(vehicle),
            Driver: driver ?? "Unassigned",
          },
        },
      ]
    })
  }, [containers, containersPlaced, drivers, record, values, vehicles])

  // Generated Stops (D9): the pickups written with the scheme's dated routes.
  // Empty before generation — rule matches are never presented as Stops.
  const schemePickups = useMemo(
    () => allPickups.filter((pickup) => stringValueOf(pickup, "schemeId") === record.id),
    [allPickups, record.id],
  )
  const schemeStops = useMemo(
    () =>
      schemePickups
        .map((pickup) => {
          const route = routesById.get(stringValueOf(pickup, "routeId") ?? "")
          return {
            pickup,
            route,
            date:
              (route ? routeOperatingDate(route) : undefined) ??
              stringValueOf(pickup, "serviceDate") ??
              "",
          }
        })
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            (a.pickup.facts.Route ?? "").localeCompare(b.pickup.facts.Route ?? "") ||
            Number(a.pickup.facts.Stop ?? 0) - Number(b.pickup.facts.Stop ?? 0),
        ),
    [routesById, schemePickups],
  )

  // The calendar follows the scheme's project (holiday model 2026-09-16,
  // round 3): its explicit holiday list, read from the per-year calendar
  // records scoped to it, and its weekend.
  const projectCalendar = resolveProjectCalendar(schemeProjectId(record), {
    projects,
    calendars: calendarRecords,
  })
  const holidayPolicy = schemeHolidayPolicy(values)
  const recurrence = useMemo(() => recurrenceFromValues(values), [values])

  const togglePlanAhead = () => {
    const enabled = !planAheadOn
    // Persist against the stored record, not the derived display record —
    // the status/context seams (issues #25/#30) are render-time and must
    // never be frozen into the store.
    const stored = schemes.find((candidate) => candidate.id === record.id) ?? record
    whenSaved(upsertRecord("route-studio", "schemes", setPlanAhead(stored, enabled)), () =>
      toast.success(enabled ? "Plan Ahead turned on" : "Plan Ahead turned off", { description: planAheadToggledSentence(stored, enabled) }),
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header>
        <PageTopBar>
          <div className="flex flex-wrap items-center gap-2">
            <Breadcrumbs
              items={[
                { label: module.label, onClick: onBack },
                { label: record.name },
              ]}
            />
            <SchemeStatusBadge status={record.status} warnings={attentionWarnings(assessment)} />
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            <Parts items={[...partsOf(record.context), readableKey(record.id)]} />
          </p>
        </PageTopBar>
      </header>

      {lifecycleDialog === "window" && <SchemePlanAheadWindowDialog record={record} stored={storedScheme} open onOpenChange={(open) => !open && setLifecycleDialog(null)} />}
      {lifecycleDialog === "archive" && <SchemeArchiveDialog record={record} today={today} open onOpenChange={(open) => !open && setLifecycleDialog(null)} onArchived={onBack} />}

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 px-4 py-3">
          <div className="min-w-0 overflow-x-auto">
            <PillTabsList>
              {(
                [
                  ["details", "Details", null],
                  ["routes", "Routes", routesWaiting === null ? schemeRoutes.length : null],
                  ["stops", "Stops", schemeStops.length],
                  ["holidays", "Holidays", null],
                ] as const
              ).map(([value, label, count]) => (
                <PillTab key={value} value={value}>
                  {label}
                  {count !== null && (
                    <span className="ml-1.5 text-xs text-muted-foreground">
                      {count}
                    </span>
                  )}
                </PillTab>
              ))}
            </PillTabsList>
          </div>
          <PageActions>
            {!readOnly && (
              <Button size="sm" onClick={() => setGenerateOpen(true)}>
                <ArrowsClockwise className="h-4 w-4" />
                Generate routes
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  Actions
                  <DotsThreeVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                {onEdit && (
                  <DropdownMenuItem onSelect={onEdit}>
                    <PencilSimple className="h-4 w-4" />
                    Edit scheme
                  </DropdownMenuItem>
                )}
                {onEditGroups && (
                  <DropdownMenuItem onSelect={onEditGroups}>
                    <PencilSimple className="h-4 w-4" />
                    Edit collection groups
                  </DropdownMenuItem>
                )}
                {!readOnly && (
                  <DropdownMenuItem onSelect={togglePlanAhead}>
                    <CalendarCheck className="h-4 w-4" />
                    {planAheadOn ? "Turn off Plan Ahead" : "Turn on Plan Ahead"}
                  </DropdownMenuItem>
                )}
                {!readOnly && (
                  <>
                    <DropdownMenuItem onSelect={() => setLifecycleDialog("window")}>
                      <CalendarCheck className="h-4 w-4" />
                      Plan Ahead window…
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive-foreground focus:text-destructive-foreground" onSelect={() => setLifecycleDialog("archive")}>
                      <Trash className="h-4 w-4" />
                      Archive scheme…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </PageActions>
        </div>

        <TabsContent value="details" className="mt-0 min-h-0 flex-1 overflow-y-auto">
          <SchemeDetailsTab
            record={record}
            values={values}
            areas={areas}
            containers={containers}
            vehicles={vehicles}
            drivers={drivers}
            projectCalendar={projectCalendar}
            holidayPolicy={holidayPolicy}
            planAheadOn={planAheadOn}
            storedRecord={schemes.find((candidate) => candidate.id === record.id) ?? record}
            occurrences={occurrences}
            generatedDates={generatedDates}
            blockingIssues={blockingIssues}
            draftPendingResave={draftPendingResave}
            onEdit={onEdit}
            onEditGroups={onEditGroups}
            onViewCollections={() => setTab("routes")}
          />
        </TabsContent>
        <TabsContent value="routes" className="mt-0 min-h-0 flex-1 overflow-y-auto">
          <SchemeRoutesTab
            routes={schemeRoutes}
            pickups={schemePickups}
            occurrences={occurrences}
            plans={dayPlans}
            today={today}
            generationBlocked={!canGenerate}
            containerDrift={containerDrift}
            waiting={routesWaiting}
          />
        </TabsContent>
        <TabsContent value="stops" className="mt-0 min-h-0 flex-1 overflow-y-auto">
          <SchemeStopsTab stops={schemeStops} generationBlocked={!canGenerate} />
        </TabsContent>
        <TabsContent value="holidays" className="mt-0 min-h-0 flex-1 overflow-y-auto">
          <SchemeHolidaysTab
            calendar={projectCalendar}
            policy={holidayPolicy}
            recurrence={recurrence}
            today={today}
          />
        </TabsContent>
      </Tabs>
      {generateOpen && (
        <SchemeGenerateDialog record={record} open onOpenChange={setGenerateOpen} onAnswered={followGeneration} timezone={schemeTimezone} />
      )}
    </div>
  )
}
