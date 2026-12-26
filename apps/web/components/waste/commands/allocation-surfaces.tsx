"use client"
// Vehicle allocations on the Pilot (Issue #181, slice 5b of #81): the command
// surfaces of `fleet.vehicle-planning`. Allocate reserves a vehicle over a
// window; an allocation's details offer the change (with its reason, which
// goes on the history), confirm and release, and the history itself read
// from the API, on the project's clock. A released allocation changes no
// more, and the API's 409 says so. The forms are lib/data/allocations.ts's.
// Nothing is offered until the module reads the API's rows.
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Parts, partsOf } from "@/components/ui/parts"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useBusinessRecordStore, useModuleRecords } from "@/components/platform/business-record-store"
import type { PrimarySurfaceProps, RowSurfaceProps } from "@/components/platform/surface-props"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { useCommandRunner, useModuleReady, useRelationPickers, useRowHistory } from "@/components/platform/use-command-support"
import { PanelCommands, PanelRows } from "@/components/platform/record-panel"
import { allocationCommandsOffered, allocationEventWords, allocationEvents, CONFIRM_ALLOCATION, RELEASE_ALLOCATION, VEHICLE_PLANNING_MODULE } from "@/lib/api/records/allocations"
import { shownOn } from "@/lib/format/clock"
import { ALLOCATE_FORM, VEHICLES_MODULE, allocationChangeForm, allocationFormValues, changedAllocationRecord, createAllocationRecord, RELEASE_FORM } from "@/lib/data/allocations"
import type { BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import { waitingSentence } from "@/lib/api/read-state"
import { vehicleWarnings } from "@/lib/records/vehicle-warning"

const { workspaceId, moduleId } = VEHICLE_PLANNING_MODULE

/** The vehicle and the trailer an allocation names, warned about where in maintenance or unavailable: the domain plans with one (`refuseRetiredVehicle`), so the save still goes. */
const VEHICLE_FIELDS = ["vehicleId", "trailerId"] as const

function useVehicleNotices(): (values: BusinessFormValues) => Record<string, { text: string }> {
  const vehicles = useModuleRecords(VEHICLES_MODULE.workspaceId, VEHICLES_MODULE.moduleId).records
  return (values) => Object.fromEntries(Object.entries(vehicleWarnings(values, VEHICLE_FIELDS, vehicles)).map(([fieldId, text]) => [fieldId, { text }]))
}

export function AllocateSurface({ label }: PrimarySurfaceProps) {
  const vehicleNotices = useVehicleNotices()
  return (
    <CreateSurface
      fieldNotices={vehicleNotices}
      label={label}
      module={VEHICLE_PLANNING_MODULE}
      schema={ALLOCATE_FORM}
      make={(values, now) => createAllocationRecord(values, { now })}
      created={() => ({ title: "Vehicle allocated", description: "The reservation is on the vehicle's plan." })}
    />
  )
}

/** A dialog open on a snapshot of the row: the change's schema and values hold while the store's optimistic write and its rollback replace the row. */
type Open = { kind: "change"; schema: BusinessFormSchema; values: BusinessFormValues } | { kind: "release" }

export function AllocationCommandsSurface({ record }: RowSurfaceProps) {
  const { upsertRecord } = useBusinessRecordStore()
  const pickers = useRelationPickers()
  const vehicleNotices = useVehicleNotices()
  const moduleReady = useModuleReady(VEHICLE_PLANNING_MODULE)
  // The version is bumped after each write and command the API took: the history is appended to, whatever the row shows.
  const { busy, version, save, run: send } = useCommandRunner(VEHICLE_PLANNING_MODULE, record.id)
  const history = useRowHistory(workspaceId, moduleId, record, version, allocationEvents)
  const [open, setOpen] = useState<Open | null>(null)
  const projectId = typeof record.submittedValues?.projectId === "string" ? record.submittedValues.projectId : undefined
  const timezone = pickers.timezoneOf(projectId)
  const changeForm = allocationChangeForm(record)
  // Only what its status takes: nothing on a released allocation, no Confirm on a confirmed one.
  const offered = allocationCommandsOffered(typeof record.submittedValues?.allocationStatus === "string" ? record.submittedValues.allocationStatus : undefined)

  const change = (values: BusinessFormValues) => {
    if (busy) return
    const outcome = upsertRecord(workspaceId, moduleId, changedAllocationRecord(record, values))
    save(outcome, (saved) => {
      setOpen(null)
      if (saved?.kind === "updated") toast.success("Allocation changed", { description: `${record.name}: the change and its reason are on its history.` })
      // Nothing but the reason moved: no change was sent, and nothing went on the history.
      else if (saved?.kind === "unchanged") toast.info("Nothing to change", { description: `${record.name} already reserves what the form says; no change was recorded.` })
    })
  }

  const command = (name: string, input?: BusinessFormValues) =>
    send(name, input, (outcome) => {
      setOpen(null)
      toast.success(`Allocation ${outcome.record.status.toLowerCase()}`, { description: outcome.record.name })
    })

  return (
    <>
      <PanelCommands title="Allocation commands" testId="allocation-commands">
        {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("allocations", "their commands follow")}</p>}
        {offered.length === 0 ? (
          <p className="text-sm text-muted-foreground">A released allocation does not change; allocate anew.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {offered.includes("change") && (
              <Button variant="outline" size="sm" disabled={!moduleReady || busy || !pickers.readyFor(changeForm)} onClick={() => setOpen({ kind: "change", schema: changeForm, values: allocationFormValues(record) })}>
                Change
              </Button>
            )}
            {offered.includes(CONFIRM_ALLOCATION) && (
              <Button variant="outline" size="sm" disabled={!moduleReady || busy} onClick={() => command(CONFIRM_ALLOCATION)}>
                Confirm allocation
              </Button>
            )}
            {offered.includes(RELEASE_ALLOCATION) && (
              <Button variant="outline" size="sm" disabled={!moduleReady || busy} onClick={() => setOpen({ kind: "release" })}>
                Release
              </Button>
            )}
          </div>
        )}
      </PanelCommands>
      <PanelRows title="Allocation history" read={history} label="Reading the history…" empty="Nothing on the history yet." testId="allocation-history" line={(event) => <Parts items={[shownOn(event.recordedAt, timezone), ...partsOf(allocationEventWords(event))]} />} />
      {open?.kind === "change" && (
        <BusinessRecordFormDialog schema={open.schema} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={change} relationOptions={pickers.options} initialValueOverrides={open.values} fieldNotices={vehicleNotices} />
      )}
      {open?.kind === "release" && (
        <BusinessRecordFormDialog schema={RELEASE_FORM} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={(values) => command(RELEASE_ALLOCATION, values)} relationOptions={pickers.options} />
      )}
    </>
  )
}
