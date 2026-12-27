"use client"

// Settings › Operations › Collection calendars: the per-year calendar records
// of each project (moved from the Plan workspace 2026-09-16, when Plan became
// Map Planning). A calendar carries no holidays (2026-11-05): a project's are
// the days of the company's Holiday List it names (Settings › Holiday lists).
// Every table cell derives from the record's typed values at render time
// (lib/prototype/route-schemes/calendar-list) — never from stored display
// copies. Create and edit go through the shared form
// dialog with the module's own schema; the record shape is owned by
// lib/data/collection-calendars.ts.

import { rowOpens } from "@/components/platform/row-opens"
import { useMemo, useState } from "react"
import { PencilSimple, Plus } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import { useProjectNarrowing } from "@/components/platform/project-choice-store"
import { AssetPanelShell, EmptyRow, RecordsSection } from "@/components/settings/settings-pane-kit"
import type { SettingsPaneProps } from "@/lib/modules/settings-panes"
import { useLinkedRecord } from "@/components/settings/use-linked-record"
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
import { TablePagination, useTablePagination } from "@/components/ui/table-pagination"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import {
  useBusinessRecordStore,
  useBusinessRecordsHydrated,
  useMeProjects,
  useModuleRecords,
  whenSaved,
} from "@/components/platform/business-record-store"
import { calendarProjectsOf } from "@/lib/api/records/me-projects"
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
  COLLECTION_CALENDARS_MODULE,
  collectionCalendarFormValues,
  collectionCalendarSchema,
  collectionCalendarsModule,
  createCollectionCalendarRecord,
  updateCollectionCalendarRecord,
  type CollectionCalendarLookups,
} from "@/lib/data/collection-calendars"
import { SERVICE_DAY_SHORT_LABELS, SERVICE_DAYS } from "@waste/domain/days"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"
import { isHolidayListRecord } from "@/lib/prototype/route-schemes/holiday-list-records"
import { calendarRowSummary } from "@/lib/prototype/route-schemes/calendar-list"
import { resolveProjectCalendar, UNKNOWN_CALENDAR_LABEL } from "@/lib/prototype/route-schemes/project-calendar"
import { moduleReadSentence } from "@/lib/api/read-state"

export function CollectionCalendarsSettings({ params }: SettingsPaneProps) {
  const { getRecords, upsertRecord } = useBusinessRecordStore()
  const actorName = useActorName()
  const hydrated = useBusinessRecordsHydrated()
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<BusinessFilters>(emptyBusinessFilters)
  const [view, setView] = useState<BusinessViewOptions>(() => listView("updated"))
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingCalendar, setEditingCalendar] = useState<BusinessRecord | null>(null)

  const schema = collectionCalendarSchema()
  const calendarsModule = collectionCalendarsModule()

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
  const calendars = useModuleRecords(COLLECTION_CALENDARS_MODULE.workspaceId, COLLECTION_CALENDARS_MODULE.moduleId)
  const narrowing = useProjectNarrowing()
  // The module holds the company's Holiday Lists too (holiday-lists-settings.tsx); this pane lists the per-year calendars alone.
  const calendarRecords = calendars.records.filter((record) => !isSoftDeleted(record) && !isHolidayListRecord(record))
  const organisation = useModuleRecords("configure", "organization")
  const projectRecords = organisation.records.filter(
    (record) => !isSoftDeleted(record) && record.id.startsWith("project-"),
  )
  // A role that views the calendars and not the organisation reads its projects' weekends off `/me` (#777), never a default.
  const meProjects = useMeProjects()
  const calendarProjects = calendarProjectsOf(projectRecords, meProjects)

  const lookups: CollectionCalendarLookups = {
    projectName: (projectId) =>
      calendarProjects.find((record) => record.id === projectId)?.name,
    recordName: (relation, recordId) =>
      relationRecords(relation).find((record) => record.id === recordId)?.name,
  }

  const relationOptions = (field: BusinessFormField): readonly BusinessFormOption[] => {
    if (!field.relation) return field.options ?? []
    const records = field.id === "projectId" ? calendarProjects : relationRecords(field.relation)
    return records.map((record) => ({ value: record.id, label: record.name }))
  }

  const editSchema = useMemo(
    () => ({
      ...schema,
      title: "Edit collection calendar",
      submitLabel: "Save collection calendar",
      description:
        "Update this calendar. Holiday and validity changes apply to the next route generation of every scheme on the project.",
    }),
    [schema],
  )

  useLinkedRecord(params.record, calendarRecords, hydrated && calendars.ready, setEditingCalendar)

  const projectLabel = (record: BusinessRecord): string => {
    const ids = record.projectIds ?? []
    if (ids.length === 1) return lookups.projectName(ids[0]) ?? ids[0]
    if (ids.length > 1) return "All projects"
    return "—"
  }

  // The calendars listed: the sidebar switcher's project's and the company-wide ones once it has chosen one (insight-4); a linked calendar opens whatever its project.
  const listedCalendars = narrowing.narrow(calendarRecords)
  const rows = listedCalendars.map((record) => {
    const projectId = record.projectIds?.length === 1 ? record.projectIds[0] : undefined
    const workingWeek = resolveProjectCalendar(projectId, {
      projects: calendarProjects,
      calendars: calendarRecords,
    })
    return {
      record,
      project: projectLabel(record),
      workingDays: projectId === undefined ? "—" : !workingWeek.known ? UNKNOWN_CALENDAR_LABEL : workingWeek.weekend.length > 0 ? workingDaysLabel(workingWeek.weekend) : "All days",
      ...calendarRowSummary(record),
    }
  })
  const projectOf = new Map(rows.map((row) => [row.record.id, row.project]))
  const readers: FilterValueReaders = { statuses: (record) => singleFilterValue(record.status), projects: (record) => singleFilterValue(projectOf.get(record.id)) }
  const filtered = sortByView(
    rows
      .filter(({ record, project }) =>
        [record.name, record.context, project]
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
    const record = createCollectionCalendarRecord(values, {
      now: Date.now(),
      actorName,
      lookups,
    })
    whenSaved(upsertRecord(COLLECTION_CALENDARS_MODULE.workspaceId, COLLECTION_CALENDARS_MODULE.moduleId, record), () => {
      setIsCreateOpen(false)
      toast.success("Collection calendar created", {
        description: `${record.name} is read by route generation on its project.`,
      })
    })
  }

  const handleEdit = (values: BusinessFormValues) => {
    if (!editingCalendar) return
    const record = updateCollectionCalendarRecord(editingCalendar, values, lookups)
    whenSaved(upsertRecord(COLLECTION_CALENDARS_MODULE.workspaceId, COLLECTION_CALENDARS_MODULE.moduleId, record), () => {
      setEditingCalendar(null)
      toast.success("Collection calendar updated", { description: `${record.name} was updated.` })
    })
  }

  const narrowed = listedCalendars.length > 0
  const unread = moduleReadSentence(calendars, "collection calendars")
  const emptyMessage = unread ?? (narrowed ? "No collection calendars match this search." : "No collection calendars yet.")
  // Nothing was read for a role that does not view the module: the store's sentence says why, beneath.
  const emptyHint = calendars.notGranted ? calendars.problem?.detail : undefined

  return (
    <AssetPanelShell
      toolbar={
        <RecordToolbar
          placeholder="Search collection calendars"
          query={query}
          onQueryChange={setQuery}
          records={listedCalendars}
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
        total={listedCalendars.length}
        answered={unread === null}
        scope={narrowing.label}
        actions={
          <Button size="sm" onClick={() => setIsCreateOpen(true)} disabled={!calendars.ready || !organisation.ready}>
            <Plus className="h-4 w-4" weight="bold" />
            {calendarsModule.primaryAction}
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <Table className={cn("min-w-[880px]", densityClass(view))}>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Name</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Working days</TableHead>
                <TableHead>Validity</TableHead>
                <TableHead>Status</TableHead>
                {/* The row actions stay in view while the wide table scrolls sideways under a narrow window. */}
                <TableHead className="sticky right-0 w-16 bg-muted" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <EmptyRow colSpan={6} message={emptyMessage} hint={emptyHint} narrowed={narrowed} />
              ) : (
                pageRows.map((row) => (
                  <TableRow key={row.record.id} {...rowOpens(() => setEditingCalendar(row.record))}>
                    <TableCell className="min-w-[220px]">
                      <p className="text-sm font-medium text-foreground">{row.record.name}</p>
                      {view.showDescription && (
                        <p className="text-xs text-muted-foreground">{row.record.context}</p>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.project}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.workingDays}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.validity}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={recordStatusTone(row.record.status)} className="rounded-full px-2 py-0.5 text-xs font-medium">
                        {row.record.status}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="sticky right-0 whitespace-nowrap bg-background text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setEditingCalendar(row.record)}
                        aria-label={`Edit ${row.record.name}`}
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
      {editingCalendar && (
        <BusinessRecordFormDialog
          schema={editSchema}
          open
          onOpenChange={(open) => {
            if (!open) setEditingCalendar(null)
          }}
          onSubmit={handleEdit}
          relationOptions={relationOptions}
          initialValueOverrides={collectionCalendarFormValues(editingCalendar)}
        />
      )}
    </AssetPanelShell>
  )
}

/** "Mon–Fri" for a Saturday–Sunday weekend. */
function workingDaysLabel(weekend: readonly string[]): string {
  const working = SERVICE_DAYS.filter((day) => !weekend.includes(day))
  const short = SERVICE_DAY_SHORT_LABELS
  if (working.length === 0) return "—"
  const first = working[0]
  const last = working[working.length - 1]
  const contiguous = SERVICE_DAYS.indexOf(last) - SERVICE_DAYS.indexOf(first) === working.length - 1
  return contiguous && working.length > 2
    ? `${short[first]}–${short[last]}`
    : working.map((day) => short[day]).join(", ")
}
