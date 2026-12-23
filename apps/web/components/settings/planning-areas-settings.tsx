"use client"

// Settings → Operations → Areas & Zones: the management surface for planning
// areas and notification zones (moved from the Plan workspace 2026-09-03,
// D37). The records stay business records under configure.areas so Route
// Schemes, containers, and Service Areas keep referencing them; the record
// shape written here is lib/data/planning-areas.ts's.

import { useMemo, useState } from "react"
import { ListBullets, PencilSimple, Plus } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import { AssetPanelShell, EmptyRow, RecordsSection } from "@/components/settings/settings-pane-kit"
import { useProjectNarrowing } from "@/components/platform/project-choice-store"
import type { SettingsPaneProps } from "@/lib/modules/settings-panes"
import { useLinkedRecord } from "@/components/settings/use-linked-record"
import { Badge } from "@/components/ui/badge"
import { StatusBadge } from "@/components/ui/status-badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  TablePagination,
  useTablePagination,
} from "@/components/ui/table-pagination"
import { PlanningAreaVersionsDialog } from "@/components/settings/planning-area-versions"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import {
  useBusinessRecordStore,
  useBusinessRecordsHydrated,
  useModuleRecords,
  whenSaved,
} from "@/components/platform/business-record-store"
import { recordStatusTone } from "@/components/platform/business-record-views"
import { useActorName } from "@/components/platform/shell-identity"
import { densityClass, detailsColumn, listView, RECENT_ORDERS, RecordToolbar, sortByView } from "@/components/platform/record-toolbar"
import { type BusinessViewOptions } from "@/components/platform/business-view-options-popover"
import { cn } from "@/lib/utils"
import { type BusinessFilters, emptyBusinessFilters, type FilterValueReaders, matchesBusinessFilters, singleFilterValue } from "@/lib/prototype/business-filters"
import type {
  BusinessFormField,
  BusinessFormOption,
  BusinessFormValues,
} from "@/lib/data/business-form-types"
import {
  getModuleDefinition,
  type BusinessRecord,
  type ModuleLocation,
} from "@/lib/data/business-modules"
import {
  PLANNING_AREAS_MODULE,
  createPlanningAreaRecord,
  planningAreaFormValues,
  planningAreaSchema,
  planningAreaTableRow,
  planningAreasModule,
  updatePlanningAreaRecord,
  type PlanningAreaLookups,
} from "@/lib/data/planning-areas"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"
import { moduleReadSentence } from "@/lib/api/read-state"
import { todayIso } from "@waste/domain/planning/recurrence"

const isAreasModule = (location: ModuleLocation) =>
  location.workspaceId === PLANNING_AREAS_MODULE.workspaceId && location.moduleId === PLANNING_AREAS_MODULE.moduleId

export function PlanningAreasSettings({ params }: SettingsPaneProps) {
  const { getRecords, upsertRecord } = useBusinessRecordStore()
  const actorName = useActorName()
  const hydrated = useBusinessRecordsHydrated()
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<BusinessFilters>(emptyBusinessFilters)
  const [view, setView] = useState<BusinessViewOptions>(() => listView("updated"))
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingArea, setEditingArea] = useState<BusinessRecord | null>(null)
  // On the Pilot an area's boundary versions, with the next one from a day (O21 of #290).
  const [versionsOf, setVersionsOf] = useState<BusinessRecord | null>(null)

  const schema = planningAreaSchema()
  const areasModule = planningAreasModule()

  const relationRecords = (location: ModuleLocation): BusinessRecord[] => {
    const module = getModuleDefinition(location)
    return module
      ? getRecords(location.workspaceId, module.id).filter(
          (record) => !isSoftDeleted(record),
        )
      : []
  }

  // The pane's own module and the projects it names: on the Pilot, the API's
  // rows once they are here and nothing before (Issue #175).
  const areas = useModuleRecords(PLANNING_AREAS_MODULE.workspaceId, PLANNING_AREAS_MODULE.moduleId)
  const narrowing = useProjectNarrowing()
  const areaRecords = areas.records.filter((record) => !isSoftDeleted(record))
  const organisation = useModuleRecords("configure", "organization")
  const projectRecords = organisation.records.filter(
    (record) => !isSoftDeleted(record) && record.id.startsWith("project-"),
  )

  const lookups: PlanningAreaLookups = {
    projectName: (projectId) =>
      projectRecords.find((record) => record.id === projectId)?.name,
    recordName: (relation, recordId) =>
      relationRecords(relation).find((record) => record.id === recordId)?.name,
  }

  const relationOptions = (field: BusinessFormField): readonly BusinessFormOption[] => {
    if (!field.relation) return field.options ?? []
    const records =
      field.id === "projectId"
        ? projectRecords
        : (isAreasModule(field.relation) ? areaRecords : relationRecords(field.relation)).filter(
            // A version cannot supersede itself.
            (record) => !(field.id === "previousVersionId" && record.id === editingArea?.id),
          )
    return records.map((record) => ({ value: record.id, label: record.name }))
  }

  // The drawing and its confirmation are the API's: an area registered
  // undrawn, or one whose version is not the one in force today, carries no
  // polygon on the form, and a rename must not have to paste one.
  const editSchema = useMemo(
    () => ({
      ...schema,
      title: "Edit planning area",
      submitLabel: "Save changes",
      description:
        "Update this planning area. Changes apply immediately to every scheme, container, and service area that references it.",
      sections: schema.sections.map((section) => ({
        ...section,
        fields: section.fields.map((field) =>
          field.id === "geometry" || field.id === "geometryConfirmed" ? { ...field, required: false } : field,
        ),
      })),
    }),
    [schema],
  )

  useLinkedRecord(params.record, areaRecords, hydrated && areas.ready, setEditingArea)

  // The areas listed: the sidebar switcher's project's and the company-wide ones once it has chosen one (insight-4); a linked area opens whatever its project.
  const listedAreas = narrowing.narrow(areaRecords)
  const rows = listedAreas.map((record) => ({
    record,
    row: planningAreaTableRow(record, lookups),
  }))
  const purposeOf = new Map(rows.map(({ record, row }) => [record.id, row.purpose]))
  const readers: FilterValueReaders = { statuses: (record) => singleFilterValue(record.status), purposes: (record) => singleFilterValue(purposeOf.get(record.id)) }
  const filtered = sortByView(
    rows
      .filter(({ record, row }) =>
        [record.name, record.context, row.code, row.purpose, row.project]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
      .filter(({ record }) => matchesBusinessFilters(record, filters, readers)),
    view,
    ({ record }) => record.name,
    // Records carry a fuzzy "updated" label, not a sortable timestamp — the
    // "Last updated" ordering keeps the store's order instead of inventing one.
    () => "",
  )
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(filtered)

  const handleCreate = (values: BusinessFormValues) => {
    const record = createPlanningAreaRecord(values, {
      now: Date.now(),
      actorName,
      lookups,
    })
    whenSaved(upsertRecord(PLANNING_AREAS_MODULE.workspaceId, PLANNING_AREAS_MODULE.moduleId, record), () => {
      setIsCreateOpen(false)
      toast.success("Planning area created", {
        description: `${record.name} is available to route schemes, containers, and service areas.`,
      })
    })
  }

  const handleEdit = (values: BusinessFormValues) => {
    if (!editingArea) return
    const record = updatePlanningAreaRecord(editingArea, values, lookups)
    whenSaved(upsertRecord(PLANNING_AREAS_MODULE.workspaceId, PLANNING_AREAS_MODULE.moduleId, record), () => {
      setEditingArea(null)
      toast.success("Planning area updated", { description: `${record.name} was updated.` })
    })
  }

  const narrowed = listedAreas.length > 0
  const unread = moduleReadSentence(areas, "planning areas")
  const emptyMessage = unread ?? (narrowed ? "No planning areas match this search." : "No planning areas yet.")
  // Nothing was read for a role that does not view the module: the store's sentence says why, beneath.
  const emptyHint = areas.notGranted ? areas.problem?.detail : undefined

  return (
    <AssetPanelShell
      toolbar={
        <RecordToolbar
          placeholder="Search planning areas"
          query={query}
          onQueryChange={setQuery}
          records={listedAreas}
          readers={readers}
          filters={filters}
          onFiltersChange={setFilters}
          view={{
            value: view,
            onChange: setView,
            orderingOptions: RECENT_ORDERS,
            defaults: listView("updated"),
            builtinColumnChips: detailsColumn("Details"),
          }}
        />
      }
    >
      <RecordsSection
        shown={filtered.length}
        total={listedAreas.length}
        answered={unread === null}
        scope={narrowing.label}
        actions={
          <Button size="sm" onClick={() => setIsCreateOpen(true)} disabled={!areas.ready || !organisation.ready}>
            <Plus className="h-4 w-4" weight="bold" />
            {areasModule.primaryAction}
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <Table className={cn("min-w-[1080px]", densityClass(view))}>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Name</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Purpose</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Effective</TableHead>
                <TableHead>Coverage</TableHead>
                <TableHead>Status</TableHead>
                {/* The row actions stay in view while the wide table scrolls sideways under a narrow window. */}
                <TableHead className="sticky right-0 w-24 bg-muted" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <EmptyRow colSpan={8} message={emptyMessage} hint={emptyHint} narrowed={narrowed} />
              ) : (
                pageRows.map(({ record, row }) => (
                  <TableRow key={record.id}>
                    <TableCell className="min-w-[220px]">
                      <p className="text-sm font-medium text-foreground">{record.name}</p>
                      {view.showDescription && (
                        <p className="text-xs text-muted-foreground">{record.context}</p>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.code}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="rounded-full px-2 py-0.5 text-[11px] font-normal">
                        {row.purpose}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.project}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.effective}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.coverage}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={recordStatusTone(row.status)} className="rounded-full px-2 py-0.5 text-[11px] font-medium">
                        {row.status}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="sticky right-0 whitespace-nowrap bg-background text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setVersionsOf(record)} aria-label={`Boundary versions of ${record.name}`}>
                        <ListBullets className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setEditingArea(record)}
                        aria-label={`Edit ${record.name}`}
                      >
                        <PencilSimple className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination
          page={page}
          pageCount={pageCount}
          totalCount={totalCount}
          answered={unread === null}
          onPageChange={setPage}
        />
      </RecordsSection>

      <BusinessRecordFormDialog
        schema={schema}
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        onSubmit={handleCreate}
        relationOptions={relationOptions}
        initialValueOverrides={narrowing.projectId === undefined ? undefined : { projectId: narrowing.projectId }}
      />
      {versionsOf && (
        <PlanningAreaVersionsDialog
          // The record as the store holds it now, so a version just added is listed.
          record={areaRecords.find((candidate) => candidate.id === versionsOf.id) ?? versionsOf}
          open
          onOpenChange={(open) => {
            if (!open) setVersionsOf(null)
          }}
        />
      )}
      {editingArea && (
        <BusinessRecordFormDialog
          schema={editSchema}
          open
          onOpenChange={(open) => {
            if (!open) setEditingArea(null)
          }}
          onSubmit={handleEdit}
          relationOptions={relationOptions}
          initialValueOverrides={planningAreaFormValues(editingArea, todayIso())}
        />
      )}
    </AssetPanelShell>
  )
}
