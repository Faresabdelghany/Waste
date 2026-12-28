"use client"
// Service areas on the Pilot (Issue #186, slice 11 of #81, for #148): the
// command surface of `service-providers.service-areas`.
//
// Create service area is the award by its own form — the planning areas it
// covers, never a drawn polygon (#127) — and an award's details offer its edit
// (its code and project held) and its assignments, the first holder first: Add
// assignment, and each one's end. An assignment added or ended moves the
// award's holder, so the award is read again. The forms are
// lib/data/service-area-forms.ts', and the primary button says what its form
// does (its submit label), not the fixture's action; nothing is offered until
// the module reads the API's rows.
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Parts, partsOf } from "@/components/ui/parts"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { savedRow, useBusinessRecordStore, useModuleRecords, useServerModuleState, whenSaved } from "@/components/platform/business-record-store"
import type { RowSurfaceProps } from "@/components/platform/surface-props"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { useModuleReady, useRelationPickers, type RelationPickers } from "@/components/platform/use-command-support"
import { PanelCommands, PanelRows } from "@/components/platform/record-panel"
import type { BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord, ModuleLocation } from "@/lib/data/business-modules"
import { editedRecord, formValuesOf, NO_ONE } from "@/lib/data/form-values"
import { MASTER_DATA_MODULE } from "@/lib/data/master-data"
import { keptOptions, keptValue, rowOptions } from "@/lib/data/place-pickers"
import { PLANNING_AREAS_MODULE } from "@/lib/data/planning-areas"
import { assignmentsOf, isAssignmentRecord, SERVICE_AREAS_MODULE, SERVICE_PROVIDERS_MODULE } from "@/lib/data/provider-records"
import { ASSIGNMENT_FORM, assignmentEndForm, createAssignmentRecord, createServiceAreaRecord, SERVICE_AREA_FORM, serviceAreaEditForm, serviceAreaRowsFor, updateServiceAreaRecord } from "@/lib/data/service-area-forms"
import { waitingSentence } from "@/lib/api/read-state"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"

const keyOf = (location: ModuleLocation) => `${location.workspaceId}.${location.moduleId}`
const live = (records: readonly BusinessRecord[]) => records.filter((record) => !isSoftDeleted(record))

/** The command surfaces' own pickers with the rows an award names besides: its planning areas, its fractions, its provider and the service area itself. */
function useServiceAreaPickers(): RelationPickers {
  const base = useRelationPickers()
  const areas = useModuleRecords(PLANNING_AREAS_MODULE.workspaceId, PLANNING_AREAS_MODULE.moduleId)
  const providers = useModuleRecords(SERVICE_PROVIDERS_MODULE.workspaceId, SERVICE_PROVIDERS_MODULE.moduleId)
  const master = useModuleRecords(MASTER_DATA_MODULE.workspaceId, MASTER_DATA_MODULE.moduleId)
  const serviceAreas = useModuleRecords(SERVICE_AREAS_MODULE.workspaceId, SERVICE_AREAS_MODULE.moduleId)
  const byKey = new Map([
    [keyOf(PLANNING_AREAS_MODULE), areas],
    [keyOf(SERVICE_PROVIDERS_MODULE), providers],
    [keyOf(SERVICE_AREAS_MODULE), serviceAreas],
  ])
  const held = { areas: live(areas.records), providers: live(providers.records), master: live(master.records), serviceAreas: live(serviceAreas.records) }
  return {
    ...base,
    options: (field, values, projectId, opened) => {
      const rows = serviceAreaRowsFor(field.id, values, held, projectId)
      const offered = rows === undefined ? base.options(field, values, projectId, opened) : keptOptions(field, rowOptions(rows), keptValue(field.id, values, opened))
      // An optional pick can be taken back only by picking None.
      return field.type === "select" && !field.required && !offered.some((option) => option.value === NO_ONE) ? [{ value: NO_ONE, label: "None" }, ...offered] : offered
    },
    // A module the role does not view is nothing to wait for, as the command surfaces' own pickers have it.
    readyFor: (schema) =>
      base.readyFor(schema) &&
      schema.sections.every((section) =>
        section.fields.every((field) => {
          const state = field.relation === undefined ? undefined : byKey.get(keyOf(field.relation))
          return state === undefined || state.ready || state.notGranted
        }),
      ),
  }
}

/**
 * Mounted beside the service areas' table: the awards and their assignments
 * read again, for an award the map or the provider page made — its first
 * assignment is the server's, which no create here hands the store.
 */
export function ServiceAreasRead() {
  const { refreshModule } = useBusinessRecordStore()
  useEffect(() => {
    void refreshModule(SERVICE_AREAS_MODULE.workspaceId, SERVICE_AREAS_MODULE.moduleId)
  }, [refreshModule])
  return null
}

/** One write from a row's details, waited on through `whenSaved` (#263): the dialog open until the API has answered, the store's toast over it on a refusal; `done` told the row the write left (`savedRow`). */
function useRowWrite() {
  const { upsertRecord } = useBusinessRecordStore()
  const [busy, setBusy] = useState(false)
  const write = (record: BusinessRecord, done: (saved: BusinessRecord, changed: boolean) => void) => {
    if (busy) return
    setBusy(true)
    whenSaved(
      upsertRecord(SERVICE_AREAS_MODULE.workspaceId, SERVICE_AREAS_MODULE.moduleId, record),
      (saved) => {
        const changed = saved?.kind !== "unchanged"
        if (!changed) toast.info("Nothing to change", { description: "The row is already saved like this." })
        done(savedRow(saved, record), changed)
      },
      () => setBusy(false),
    )
  }
  return { busy, write }
}

export function CreateServiceAreaSurface() {
  const pickers = useServiceAreaPickers()
  const { refreshModule } = useBusinessRecordStore()
  return (
    <CreateSurface
      label={SERVICE_AREA_FORM.submitLabel}
      module={SERVICE_AREAS_MODULE}
      schema={SERVICE_AREA_FORM}
      pickers={pickers}
      make={(values, now) => createServiceAreaRecord(values, now)}
      created={(record) => ({ title: "Service area created", description: `${record.name} covers its planning areas over its period.` })}
      // The award's first assignment is the server's: the module is read again, and the award keeps the id it was made under (#240).
      onCreated={() => void refreshModule(SERVICE_AREAS_MODULE.workspaceId, SERVICE_AREAS_MODULE.moduleId)}
    />
  )
}

type AreaDialog = { kind: "edit"; values: BusinessFormValues } | { kind: "assign" } | { kind: "end"; assignment: BusinessRecord; values: BusinessFormValues }

export function ServiceAreaCommandsSurface({ record }: RowSurfaceProps) {
  const pickers = useServiceAreaPickers()
  const moduleReady = useModuleReady(SERVICE_AREAS_MODULE)
  const state = useServerModuleState(SERVICE_AREAS_MODULE.workspaceId, SERVICE_AREAS_MODULE.moduleId)
  const { refreshRecord } = useBusinessRecordStore()
  const { busy, write } = useRowWrite()
  const [dialog, setDialog] = useState<AreaDialog | null>(null)
  const isAssignment = isAssignmentRecord(record)
  const assignments = isAssignment ? [] : assignmentsOf(state?.records ?? [], record.id)
  const project = record.projectIds?.[0]

  const save = (edited: BusinessRecord, said: string) =>
    write(edited, (saved, changed) => {
      setDialog(null)
      // An assignment moves the award's holder: the award is read back.
      const award = isAssignmentRecord(edited) ? edited.submittedValues?.serviceAreaId : undefined
      if (typeof award === "string" && changed) void refreshRecord(SERVICE_AREAS_MODULE.workspaceId, SERVICE_AREAS_MODULE.moduleId, award)
      if (changed) toast.success(said, { description: `${saved.name}.` })
    })

  const end = (assignment: BusinessRecord) => setDialog({ kind: "end", assignment, values: formValuesOf(assignmentEndForm(assignment), assignment) })
  const schema = dialog === null ? null : dialog.kind === "edit" ? serviceAreaEditForm(record) : dialog.kind === "assign" ? ASSIGNMENT_FORM : assignmentEndForm(dialog.assignment)
  const opened = dialog === null ? {} : dialog.kind === "assign" ? { serviceAreaId: record.id } : dialog.values
  const submit = (values: BusinessFormValues) => {
    if (dialog === null) return
    if (dialog.kind === "edit") save(updateServiceAreaRecord(record, values), "Service area updated")
    else if (dialog.kind === "assign") save({ ...createAssignmentRecord({ ...values, serviceAreaId: record.id }, Date.now()), projectIds: record.projectIds }, "Assignment added")
    else save(editedRecord(dialog.assignment, values), "Assignment updated")
  }

  return (
    <>
      <PanelCommands title={isAssignment ? "Assignment" : "Service area"} testId="service-area-commands">
        {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("service areas", "their actions follow")}</p>}
        {isAssignment ? (
          <Button variant="outline" size="sm" disabled={!moduleReady || busy} onClick={() => end(record)}>
            End or note
          </Button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={!moduleReady || busy || !pickers.readyFor(serviceAreaEditForm(record))} onClick={() => setDialog({ kind: "edit", values: formValuesOf(serviceAreaEditForm(record), record) })}>
              Edit service area
            </Button>
            <Button variant="outline" size="sm" disabled={!moduleReady || busy || !pickers.readyFor(ASSIGNMENT_FORM)} onClick={() => setDialog({ kind: "assign" })}>
              Add assignment
            </Button>
          </div>
        )}
      </PanelCommands>
      {!isAssignment && (
        <PanelRows
          title="Assignments"
          read={{ rows: state === null ? null : assignments, problem: null }}
          label="Reading the assignments…"
          empty="Not awarded yet: add an assignment."
          testId="service-area-assignments"
          line={(assignment) => (
            <div className="flex items-center justify-between gap-3">
              <Parts items={[...partsOf(assignment.facts["Service provider"] ?? assignment.name), assignment.value, assignment.status]} />
              <Button variant="ghost" size="sm" disabled={!moduleReady || busy} onClick={() => end(assignment)}>
                End or note
              </Button>
            </div>
          )}
        />
      )}
      {dialog !== null && schema !== null && (
        <BusinessRecordFormDialog schema={schema} open onOpenChange={(isOpen) => !isOpen && setDialog(null)} onSubmit={submit} relationOptions={(field, values) => pickers.options(field, values, project, opened)} initialValueOverrides={opened} />
      )}
    </>
  )
}
