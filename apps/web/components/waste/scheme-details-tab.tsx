"use client"

// The Details tab of a Route Scheme's page. Two columns, the way the design
// reads it: what the scheme collects on the left (its collection groups and
// its next dates), the facts it is set up with on the right. Every value is
// read from the canonical record and the live related records at render time,
// never from stale display copies.

import Link from "next/link"
import { Fragment } from "react"
import { PencilSimple, Warning } from "@phosphor-icons/react/dist/ssr"

import { DRIVERS_MODULE, VEHICLES_MODULE } from "@/lib/data/allocations"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { schemeOwnerOf } from "@/lib/data/route-schemes"
import { workspaceHref } from "@/lib/data/workspace-href"
import type { ModuleLocation } from "@/lib/modules/manifest"
import { SCHEME_EDIT_POLICY_LABELS } from "@/lib/prototype/route-schemes/creation"
import { schemeEditPolicy } from "@/lib/prototype/route-schemes/edit"
import { schemeGroupPlans } from "@/lib/prototype/route-schemes/groups"
import { schemeFuturePlanningStopped } from "@/lib/prototype/route-schemes/lifecycle"
import { stopRuleSummary } from "@/lib/prototype/route-schemes/matching"
import {
  holidayListLabel,
  UNKNOWN_CALENDAR_LABEL,
  weekendLabel,
  type ProjectCalendar,
} from "@/lib/prototype/route-schemes/project-calendar"
import { recurrenceFromValues, serviceDaysFromValues } from "@/lib/prototype/route-schemes/recurrence-values"
import { schemeAreaName } from "@/lib/prototype/route-schemes/scheme-list"
import { schemePlannedStartTime } from "@/lib/prototype/route-schemes/scheme-tabs"
import { stringValue } from "@/lib/prototype/route-schemes/validation"
import { cn } from "@/lib/utils"
import { formatShortDay, SERVICE_DAY_SHORT_LABELS } from "@waste/domain/days"
import { HOLIDAY_POLICY_LABELS, type HolidayPolicy } from "@waste/domain/planning/occurrences"
import { recurrenceSentence, serviceDaysRangeLabel } from "@waste/domain/planning/recurrence"
import { useModuleRecords } from "@/components/platform/business-record-store"
import { Button } from "@/components/ui/button"
import { Parts } from "@/components/ui/parts"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { SchemeNextCollections } from "@/components/waste/scheme-next-collections"
import { SchemeSeasonsFact } from "@/components/waste/scheme-seasons"
import type { SchemeOccurrences } from "@/components/waste/use-scheme-occurrences"

/** "1 Jun 2026 → ongoing" — canonical effective period, open-ended aware (D23). */
function effectivePeriodLabel(effectiveFrom: string, effectiveTo: string | undefined): string {
  const from = formatShortDay(effectiveFrom)
  return effectiveTo ? `${from} → ${formatShortDay(effectiveTo)}` : `${from} → ongoing`
}

function FactGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-6 py-5 last:border-b-0">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <dl className="mt-3 space-y-3">{children}</dl>
    </section>
  )
}

function Fact({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-4 text-sm">
      <dt className="w-34 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 break-words font-medium">
        {children}
        {note && <div className="text-xs font-normal text-muted-foreground">{note}</div>}
      </dd>
    </div>
  )
}

/** What stops the scheme from planning, or what a save would set right, and the way to the form that does it. */
function SchemeNotice({
  tone,
  title,
  onEdit,
  editLabel,
  children,
}: {
  tone: "blocking" | "warning"
  title: string
  onEdit?: () => void
  editLabel: string
  children: React.ReactNode
}) {
  return (
    <section
      className={cn(
        "flex flex-wrap items-center gap-x-2.5 gap-y-3 rounded-xl border px-3 py-2.5",
        tone === "blocking"
          ? "border-destructive/25 bg-destructive/6 [--notice:var(--destructive-foreground)]"
          : "border-warning/25 bg-warning/6 [--notice:var(--warning-foreground)]",
      )}
    >
      <Warning className="h-4 w-4 shrink-0 self-start text-(--notice) mt-0.5" />
      <div className="min-w-60 flex-1">
        <p className="text-sm font-semibold text-(--notice)">{title}</p>
        <div className="space-y-1 text-xs">{children}</div>
      </div>
      {onEdit && (
        <Button size="sm" variant="outline" onClick={onEdit}>
          <PencilSimple className="h-4 w-4" />
          {editLabel}
        </Button>
      )}
    </section>
  )
}

/** A vehicle, a driver or a provider: its name over a quieter line, leading to its record where this role reads one. */
function Assigned({ name, note, module, record }: { name: string; note?: React.ReactNode; module?: ModuleLocation; record?: BusinessRecord }) {
  return (
    <>
      <div className="font-medium">
        {module && record ? (
          <Link href={workspaceHref(module, record.id)} className="text-primary-text underline-offset-4 hover:underline">
            {name}
          </Link>
        ) : (
          name
        )}
      </div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </>
  )
}

/** A vehicle's name is its callsign and its plate: the callsign leads, the plate stands under it. */
function vehicleLines(name: string): { name: string; note?: React.ReactNode } {
  const [callsign, ...rest] = name.split(" · ")
  return rest.length > 0 ? { name: callsign, note: <Parts items={rest} /> } : { name }
}

export function SchemeDetailsTab({
  record,
  values,
  areas,
  containers,
  vehicles,
  drivers,
  projectCalendar,
  holidayPolicy,
  planAheadOn,
  storedRecord,
  occurrences,
  generatedDates,
  blockingIssues,
  draftPendingResave,
  onEdit,
  onEditGroups,
  onViewCollections,
}: {
  record: BusinessRecord
  values: NonNullable<BusinessRecord["submittedValues"]>
  areas: readonly BusinessRecord[]
  containers: readonly BusinessRecord[]
  vehicles: readonly BusinessRecord[]
  drivers: readonly BusinessRecord[]
  projectCalendar: ProjectCalendar
  holidayPolicy: HolidayPolicy
  planAheadOn: boolean
  /** The record as the store holds it, which a write starts from: the display record carries render-time readings. */
  storedRecord: BusinessRecord
  occurrences: SchemeOccurrences
  /** The service dates the scheme has a route for. */
  generatedDates: ReadonlySet<string>
  blockingIssues: readonly string[]
  draftPendingResave: boolean
  onEdit?: () => void
  onEditGroups?: () => void
  /** Leads to the Routes tab, which lists every date the scheme plans. */
  onViewCollections: () => void
}) {
  const serviceProviders = useModuleRecords("service-providers", "service-providers").records
  const facts = record.facts ?? {}
  const recurrence = recurrenceFromValues(values)
  const serviceDays = serviceDaysFromValues(values)

  // Canonical reads with legacy-fact fallbacks (D28i): structured
  // submittedValues and live related records first; the stored display fact
  // only where a legacy record has no structured value at all. Area
  // resolution is the shared list/detail policy (issue #30).
  const areaName = schemeAreaName(record, areas)
  const effectiveFrom = stringValue(values, "effectiveFrom")
  // D16: display "—" for legacy schemes without a planned start time —
  // never invent a default. Resolved through the same helper generation
  // uses (issue #32) so the page and the engine cannot disagree.
  const plannedStartTime = schemePlannedStartTime(record) ?? "—"
  const owner = schemeOwnerOf(record)

  // Collection groups (D33): the record's groups — implicit for the legacy
  // single-assignment shape, explicit when stored — resolved per day against
  // the live containers through the same seam generation reads.
  const { groups, resolution } = schemeGroupPlans(record, serviceDays, containers)

  // Edit-save reconciliation aftermath (issue #33, SPEC G): a Draft with
  // generation evidence had its future refreshable routes cancelled by the
  // invalidating save — explain why future planning stopped and that a valid
  // save re-creates them.
  const futurePlanningStopped = schemeFuturePlanningStopped(record) && (
    <p>
      Future planning stopped when this scheme became invalid: its future planned routes were cancelled but kept as
      records, and a valid save re-creates them automatically.
    </p>
  )

  return (
    <div className="grid min-h-full xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-7 px-6 py-5">
        {blockingIssues.length > 0 && (
          <SchemeNotice tone="blocking" title="Routes cannot be generated until this is fixed" onEdit={onEdit} editLabel="Edit scheme to fix">
            {blockingIssues.length === 1 ? (
              <p>{blockingIssues[0]}</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4">
                {blockingIssues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
            {futurePlanningStopped}
          </SchemeNotice>
        )}

        {draftPendingResave && (
          <SchemeNotice tone="warning" title="Draft: the configuration now passes validation" onEdit={onEdit} editLabel="Edit scheme">
            <p>
              Save the scheme to validate it. A valid save brings its future routes up to date by itself; no routes are
              generated until then.
            </p>
            {futurePlanningStopped}
          </SchemeNotice>
        )}

        <section aria-labelledby="scheme-collection-groups">
          <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h2 id="scheme-collection-groups" className="text-sm font-semibold">
                Collection groups
              </h2>
              <span className="text-xs text-muted-foreground">
                {groups.length} {groups.length === 1 ? "group" : "groups"}
              </span>
            </div>
            {onEditGroups && (
              <Button type="button" variant="outline" size="sm" onClick={onEditGroups}>
                <PencilSimple className="h-4 w-4" />
                Edit collection groups
              </Button>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow className="bg-card/60 text-xs hover:bg-card/60">
                  <TableHead className="h-10 w-1/5">Service days</TableHead>
                  <TableHead className="h-10 w-[26%]">Vehicle</TableHead>
                  <TableHead className="h-10 w-[26%]">Driver</TableHead>
                  <TableHead className="h-10">Stops</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((group) => {
                  const vehicle = vehicles.find((candidate) => candidate.id === group.vehicleId)
                  const driver = drivers.find((candidate) => candidate.id === group.driverId)
                  // A vehicle of a module not read from the API yet shows as its id chip.
                  const vehicleName = vehicle?.name ?? group.vehicleName ?? group.vehicleId ?? "Not assigned"
                  const driverName = driver?.name ?? group.driverName ?? group.driverId ?? "Not assigned"
                  const providerName =
                    serviceProviders.find((provider) => provider.id === group.serviceProviderId)?.name ??
                    group.serviceProviderName ??
                    facts.Hauler ??
                    facts["Service provider"] ??
                    "In-house"
                  const plans = resolution.plans.filter((plan) => plan.groupId === group.id)
                  const claimed = plans.reduce((sum, plan) => sum + plan.claimedByOthers.length, 0)
                  const picked = group.containerIds.map((id) => containers.find((candidate) => candidate.id === id)?.name ?? id)
                  const named = !(group.implicit && groups.length === 1)
                  return (
                    <Fragment key={group.id}>
                      <TableRow className={cn("hover:bg-transparent", plans.length > 0 && "border-b-0")}>
                        <TableCell className="py-2.5">
                          <div className="whitespace-nowrap font-medium">{group.days.length > 0 ? serviceDaysRangeLabel(group.days) : "No days"}</div>
                          {named && <div className="text-xs text-muted-foreground">{group.name}</div>}
                        </TableCell>
                        <TableCell className="py-2.5">
                          <Assigned {...vehicleLines(vehicleName)} module={VEHICLES_MODULE} record={vehicle} />
                        </TableCell>
                        <TableCell className="py-2.5">
                          <Assigned name={driverName} note={providerName} module={DRIVERS_MODULE} record={driver} />
                        </TableCell>
                        <TableCell className="py-2.5">
                          {group.stopSource === "rule" ? (
                            <Assigned
                              name={stopRuleSummary({
                                fractions: group.fractions,
                                ...(group.ruleVehicleType ? { vehicleType: group.ruleVehicleType } : {}),
                              })}
                              note={`Matched by rule${claimed > 0 ? `, ${claimed} left to other groups on shared days` : ""}`}
                            />
                          ) : (
                            <Assigned
                              name={`${picked.length} picked ${picked.length === 1 ? "container" : "containers"}`}
                              note={`${picked.slice(0, 4).join(", ")}${picked.length > 4 ? ` and ${picked.length - 4} more` : ""}`}
                            />
                          )}
                        </TableCell>
                      </TableRow>
                      {plans.length > 0 && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={4} className="p-0">
                            <ul className="flex divide-x divide-border border-t border-border" aria-label="Stops on each service day">
                              {plans.map((plan) => (
                                <li key={plan.day} className="flex-1 whitespace-nowrap px-4 py-2.5">
                                  <div className="text-xs text-muted-foreground">{SERVICE_DAY_SHORT_LABELS[plan.day]}</div>
                                  <div className="font-medium">
                                    {plan.containerIds.length} {plan.containerIds.length === 1 ? "stop" : "stops"}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </section>

        <SchemeNextCollections occurrences={occurrences} generatedDates={generatedDates} onViewAll={onViewCollections} />
      </div>

      <aside aria-label="Scheme facts" className="min-w-0 border-t border-border xl:border-l xl:border-t-0">
        <FactGroup title="Schedule">
          <Fact label="Recurrence">{recurrence ? recurrenceSentence(recurrence) : facts.Recurrence ?? "—"}</Fact>
          {/* The sentence names the days, but for a daily scheme and a legacy one. */}
          {(!recurrence || recurrence.frequency === "daily") && (
            <Fact label="Service days">{serviceDays.length > 0 ? serviceDaysRangeLabel(serviceDays) : "—"}</Fact>
          )}
          {recurrence?.frequency === "every-2-weeks" && (
            <Fact label="Week rotation">
              {recurrence.weekRotation ? `${recurrence.weekRotation === "odd" ? "Odd" : "Even"} ISO weeks` : "—"}
            </Fact>
          )}
          <Fact label="Planned start">{plannedStartTime}</Fact>
          <Fact label="Effective period">
            {effectiveFrom ? effectivePeriodLabel(effectiveFrom, stringValue(values, "effectiveTo")) : facts.Effective ?? "—"}
          </Fact>
          <Fact label="Plan Ahead">
            {planAheadOn ? (facts["Plan ahead window"] ? `On, ${facts["Plan ahead window"]} ahead` : "On") : "Off"}
          </Fact>
          {/* The cadence for part of every year (O17 of #290). */}
          <Fact label="Seasons">
            <SchemeSeasonsFact record={storedRecord} frequency={recurrence?.frequency ?? stringValue(values, "frequency")} canEdit={onEdit !== undefined} />
          </Fact>
        </FactGroup>

        <FactGroup title="Scope">
          {facts.Project && <Fact label="Project">{facts.Project}</Fact>}
          <Fact label="Planning area">{areaName ?? "—"}</Fact>
          {facts["Departure depot"] && <Fact label="Departure depot">{facts["Departure depot"]}</Fact>}
          {facts["Unloading station"] && <Fact label="Unloading station">{facts["Unloading station"]}</Fact>}
        </FactGroup>

        <FactGroup title="Holidays">
          <Fact label="Holiday list" note={projectCalendar.known && projectCalendar.list ? `${projectCalendar.list.dates.size} dates` : undefined}>
            {holidayListLabel(projectCalendar)}
          </Fact>
          <Fact label="Policy">{HOLIDAY_POLICY_LABELS[holidayPolicy]}</Fact>
          <Fact label="Weekend">{projectCalendar.known ? weekendLabel(projectCalendar.weekend) : UNKNOWN_CALENDAR_LABEL}</Fact>
        </FactGroup>

        <FactGroup title="Scheme">
          {owner !== null && <Fact label="Owner">{owner}</Fact>}
          {/* How an edit of the running scheme applies (issue #38), read the way the edit-save planner reads it. */}
          <Fact label="Running changes">{SCHEME_EDIT_POLICY_LABELS[schemeEditPolicy(values)]}</Fact>
        </FactGroup>
      </aside>
    </div>
  )
}
