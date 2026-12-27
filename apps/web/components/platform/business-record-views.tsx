"use client"

import { noWindowSentence, timelineHours, timeWindowOf, type TimeWindow } from "@/lib/data/time-window"
import type { TimelineFacts } from "@/lib/modules/spec"
import React, { useEffect, useMemo, useState } from "react"
import {
  CalendarBlank,
  CheckCircle,
  CircleDashed,
  CircleNotch,
  Clock,
  DotsThree,
  Folder,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Spinner,
  StackSimple,
  Trash,
  XCircle,
} from "@phosphor-icons/react/dist/ssr"

import type { BusinessRecord } from "@/lib/data/business-modules"
import { StatusBadge, statusToneClasses, type StatusTone } from "@/components/ui/status-badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ProgressCircle } from "@/components/progress-circle"
import { LoadingRows } from "@/components/platform/loading-rows"
import { emptyTableHint, LOADING_RECORDS } from "@/lib/table-copy"
import { cn } from "@/lib/utils"
import { Parts } from "@/components/ui/parts"
import { formatShortDay } from "@waste/domain/days"

export function recordStatusTone(status: string): StatusTone {
  const normalized = status.toLowerCase()

  // "deactive" must be checked before the "active" substring match below.
  if (
    normalized.includes("inactive") ||
    normalized.includes("deactive") ||
    normalized.includes("deactivated") ||
    normalized.includes("disabled") ||
    normalized.includes("unavailable")
  ) {
    return "neutral"
  }

  if (
    normalized.includes("active") ||
    normalized.includes("ready") ||
    normalized.includes("completed") ||
    normalized.includes("approved") ||
    normalized.includes("healthy") ||
    normalized.includes("certified") ||
    normalized.includes("published") ||
    normalized === "issued" ||
    normalized.includes("open")
  ) {
    return "success"
  }

  if (
    normalized.includes("critical") ||
    normalized.includes("failed") ||
    normalized.includes("blocked") ||
    normalized.includes("conflict") ||
    normalized.includes("out of stock") ||
    normalized.includes("expired") ||
    // A fault named an issue ("Validation issue", "Issues found"); the bare word is a stock movement's kind, an issue into service.
    /\bissues\b|\w \bissue\b/.test(normalized)
  ) {
    return "destructive"
  }

  if (
    normalized.includes("warning") ||
    normalized.includes("pending") ||
    normalized.includes("review") ||
    normalized.includes("delayed") ||
    normalized.includes("stale") ||
    normalized.includes("low") ||
    normalized.includes("expiring") ||
    normalized.includes("partial") ||
    normalized.includes("attention")
  ) {
    return "warning"
  }

  return "neutral"
}

/** How far along the record is, for its ring; none for one that was cancelled, which is going nowhere whatever its stops say. */
export function recordProgress(record: Pick<BusinessRecord, "status" | "value">): number | null {
  if (record.status.toLowerCase().includes("cancel")) return null
  const percentage = record.value.match(/(\d+)%/)
  if (percentage) return Math.min(100, Number(percentage[1]))
  const fraction = record.value.match(/(\d+)\s*\/\s*(\d+)/)
  if (fraction && Number(fraction[2]) > 0) {
    return Math.min(100, Math.round((Number(fraction[1]) / Number(fraction[2])) * 100))
  }
  if (record.status.toLowerCase().includes("completed")) return 100
  return null
}

function RecordStatusBadge({ status }: { status: string }) {
  return (
    <StatusBadge tone={recordStatusTone(status)} className="rounded-full px-2 py-0.5 text-xs font-medium">
      {status}
    </StatusBadge>
  )
}

/**
 * What a record view says in place of rows. `waiting` says the rows have not come from the API yet, or why
 * they could not (`awaitedRowsSentence`); `narrowed` says the module has rows its search or filters hide,
 * the one case another search is worth suggesting; with neither, it says there are no records yet, with the
 * module's `hint` beneath where it has one.
 */
export function NoRecordsShown({ narrowed, waiting = null, hint }: { narrowed: boolean; waiting?: string | null; hint?: string }) {
  if (waiting === LOADING_RECORDS) return <LoadingRows label={waiting} />
  const beneath = emptyTableHint({ narrowed, waiting, moduleHint: hint })
  return (
    <div className="flex h-52 flex-col items-center justify-center gap-2 text-center">
      <MagnifyingGlass className="h-6 w-6 text-muted-foreground" />
      <p className="text-sm font-medium">{waiting ?? (narrowed ? "No matching records" : "No records yet")}</p>
      {beneath === null ? null : <p className="max-w-md text-xs text-muted-foreground">{beneath}</p>}
    </div>
  )
}

export type RecordExtraAction = {
  label: string
  icon?: React.ReactNode
  onSelect: (record: BusinessRecord) => void
}

export function RecordActionsMenu({
  record,
  onEdit,
  onDelete,
  entityLabel,
  className,
  extraActions,
}: {
  record: BusinessRecord
  onEdit?: (record: BusinessRecord) => void
  onDelete?: (record: BusinessRecord) => void
  entityLabel: string
  className?: string
  extraActions?: RecordExtraAction[]
}) {
  const hasExtraActions = Boolean(extraActions?.length)
  if (!onEdit && !onDelete && !hasExtraActions) return null
  const normalizedEntity = entityLabel.toLowerCase()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={`Actions for ${record.name}`}
          className={cn("h-7 w-7 rounded-lg text-muted-foreground", className)}
          onClick={(event) => event.stopPropagation()}
        >
          <DotsThree className="h-4 w-4" weight="bold" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-44"
        onClick={(event) => event.stopPropagation()}
      >
        {extraActions?.map((action) => (
          <DropdownMenuItem
            key={action.label}
            onSelect={() => action.onSelect(record)}
          >
            {action.icon}
            {action.label}
          </DropdownMenuItem>
        ))}
        {hasExtraActions && (onEdit || onDelete) && <DropdownMenuSeparator />}
        {onEdit && (
          <DropdownMenuItem onSelect={() => onEdit(record)}>
            <PencilSimple className="h-4 w-4" />
            Edit {normalizedEntity}
          </DropdownMenuItem>
        )}
        {onEdit && onDelete && <DropdownMenuSeparator />}
        {onDelete && (
          <DropdownMenuItem
            className="text-destructive-foreground focus:text-destructive-foreground"
            onSelect={() => onDelete(record)}
          >
            <Trash className="h-4 w-4" />
            Delete {normalizedEntity}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type RecordCardProps = {
  record: BusinessRecord
  entityLabel: string
  onOpen: (record: BusinessRecord) => void
  onEdit?: (record: BusinessRecord) => void
  onDelete?: (record: BusinessRecord) => void
}

function RecordCard({ record, entityLabel, onOpen, onEdit, onDelete }: RecordCardProps) {
  const progress = recordProgress(record)

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Open ${record.name}`}
      onClick={() => onOpen(record)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          onOpen(record)
        }
      }}
      className="cursor-pointer rounded-2xl border border-border bg-background transition-shadow hover:shadow-lg/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="p-4">
        <div className="flex items-center justify-between">
          <Folder className="h-5 w-5 text-muted-foreground" />
          <div className="flex items-center gap-1">
            <RecordStatusBadge status={record.status} />
            <RecordActionsMenu
              record={record}
              entityLabel={entityLabel}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          </div>
        </div>

        <div className="mt-3">
          <p className="text-base font-semibold leading-6 text-foreground">{record.name}</p>
          <p className="mt-1 truncate text-sm text-muted-foreground"><Parts value={record.context} /></p>
        </div>

        <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <Clock className="h-4 w-4" />
          <span className="truncate">{record.updated}</span>
        </div>

        <div className="mt-4 border-t border-border/60" />

        <div className="mt-3 flex items-center gap-2">
          {progress !== null && (
            <ProgressCircle progress={progress} color="var(--chart-3)" size={20} />
          )}
          <span className="truncate text-sm text-foreground">{record.value}</span>
        </div>
      </div>
    </div>
  )
}

type BusinessRecordCardsViewProps = {
  records: BusinessRecord[]
  /** The module has rows the search or filters hide (`NoRecordsShown`). */
  narrowed: boolean
  /** The rows have not come from the API yet, or why they could not (`NoRecordsShown`). */
  waiting?: string | null
  entityLabel: string
  onOpenRecord: (record: BusinessRecord) => void
  onCreateRecord?: () => void
  onEditRecord?: (record: BusinessRecord) => void
  onDeleteRecord?: (record: BusinessRecord) => void
}

export function BusinessRecordCardsView({
  records,
  narrowed,
  waiting = null,
  entityLabel,
  onOpenRecord,
  onCreateRecord,
  onEditRecord,
  onDeleteRecord,
}: BusinessRecordCardsViewProps) {
  if (records.length === 0) return <NoRecordsShown narrowed={narrowed} waiting={waiting} />

  return (
    <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {records.map((record) => (
        <RecordCard
          key={record.id}
          record={record}
          entityLabel={entityLabel}
          onOpen={onOpenRecord}
          onEdit={onEditRecord}
          onDelete={onDeleteRecord}
        />
      ))}
      {onCreateRecord && (
        <Button variant="unstyled"
          type="button"
          className="flex min-h-[180px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 bg-background p-6 text-center text-sm text-muted-foreground transition-colors hover:border-solid hover:border-border/80 hover:text-foreground"
          onClick={onCreateRecord}
        >
          <Plus className="mb-2 h-5 w-5" />
          Create new {entityLabel.toLowerCase()}
        </Button>
      )}
    </div>
  )
}

function lifecycleIcon(status: string): React.JSX.Element {
  const normalized = status.toLowerCase()
  const className = "h-4 w-4 text-muted-foreground"
  if (normalized.includes("draft")) return <StackSimple className={className} />
  if (normalized.includes("plan") || normalized.includes("scheduled"))
    return <Spinner className={className} />
  if (normalized.includes("ready")) return <CircleDashed className={className} />
  if (normalized.includes("active") || normalized.includes("progress"))
    return <CircleNotch className={className} />
  if (
    normalized.includes("completed") ||
    normalized.includes("resolved") ||
    normalized.includes("approved") ||
    normalized.includes("closed")
  )
    return <CheckCircle className={className} />
  if (normalized.includes("cancel")) return <XCircle className={className} />
  return <StackSimple className={className} />
}

type BusinessRecordBoardViewProps = {
  records: BusinessRecord[]
  /** The module has rows the search or filters hide (`NoRecordsShown`). */
  narrowed: boolean
  /** The rows have not come from the API yet, or why they could not (`NoRecordsShown`). */
  waiting?: string | null
  lifecycle: readonly string[]
  entityLabel: string
  onOpenRecord: (record: BusinessRecord) => void
  onCreateRecord?: () => void
  onEditRecord?: (record: BusinessRecord) => void
  onDeleteRecord?: (record: BusinessRecord) => void
}

export function BusinessRecordBoardView({
  records,
  narrowed,
  waiting = null,
  lifecycle,
  entityLabel,
  onOpenRecord,
  onCreateRecord,
  onEditRecord,
  onDeleteRecord,
}: BusinessRecordBoardViewProps) {
  // Column moves are visual only (prototype): state resets when records change.
  const [items, setItems] = useState<BusinessRecord[]>(records)
  const [draggingId, setDraggingId] = useState<string | null>(null)

  useEffect(() => {
    setItems(records)
  }, [records])

  const columns = useMemo(() => {
    const known = new Set(lifecycle.map((status) => status.toLowerCase()))
    const extra = items
      .map((record) => record.status)
      .filter((status) => !known.has(status.toLowerCase()))
    return [...lifecycle, ...Array.from(new Set(extra))]
  }, [items, lifecycle])

  const groups = useMemo(() => {
    const map = new Map<string, BusinessRecord[]>()
    for (const status of columns) map.set(status.toLowerCase(), [])
    for (const record of items) {
      map.get(record.status.toLowerCase())?.push(record)
    }
    return map
  }, [columns, items])

  const onDropTo = (status: string) => (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    const id = event.dataTransfer.getData("text/id")
    if (!id) return
    setDraggingId(null)
    setItems((prev) =>
      prev.map((record) => (record.id === id ? { ...record, status } : record)),
    )
  }

  if (records.length === 0) return <NoRecordsShown narrowed={narrowed} waiting={waiting} />

  return (
    <div className="flex gap-4 overflow-x-auto p-4">
      {columns.map((status) => (
        <div
          key={status}
          className="w-72 shrink-0 rounded-xl bg-muted"
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDropTo(status)}
        >
          <div className="flex items-center justify-between px-3 py-3">
            <div className="flex items-center gap-2">
              {lifecycleIcon(status)}
              <span className="text-sm font-medium">{status}</span>
              <span className="text-xs text-muted-foreground">
                {groups.get(status.toLowerCase())?.length ?? 0}
              </span>
            </div>
            {onCreateRecord && (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-lg"
                type="button"
                onClick={onCreateRecord}
              >
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>
          <div className="min-h-[120px] space-y-3 px-3 pb-3">
            {(groups.get(status.toLowerCase()) ?? []).map((record) => {
              const progress = recordProgress(record)
              return (
                <div
                  key={record.id}
                  draggable
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${record.name}`}
                  className={cn(
                    "cursor-pointer rounded-2xl border border-border bg-background p-3 transition-all hover:shadow-lg/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    draggingId === record.id && "scale-[0.98] cursor-grabbing opacity-70",
                  )}
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/id", record.id)
                    setDraggingId(record.id)
                  }}
                  onDragEnd={() => setDraggingId(null)}
                  onClick={() => onOpenRecord(record)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault()
                      onOpenRecord(record)
                    }
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">{record.name}</p>
                    <RecordActionsMenu
                      record={record}
                      entityLabel={entityLabel}
                      onEdit={onEditRecord}
                      onDelete={onDeleteRecord}
                      className="-mr-1 -mt-1"
                    />
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    <Parts value={record.context} />
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    {progress !== null && (
                      <ProgressCircle progress={progress} color="var(--chart-3)" size={18} />
                    )}
                    <span className="truncate text-xs text-foreground">{record.value}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    {record.updated}
                  </div>
                </div>
              )
            })}
            {onCreateRecord && (
              <Button variant="ghost" size="sm" type="button" onClick={onCreateRecord}>
                <Plus className="mr-1 h-4 w-4" />
                Add {entityLabel.toLowerCase()}
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

function formatHour(hour: number) {
  return `${String(hour).padStart(2, "0")}:00`
}

type BusinessRecordDayTimelineProps = {
  records: BusinessRecord[]
  /** The facts the module's rows are placed by, where it names them (`timeWindowOf`). */
  facts?: TimelineFacts
  /** The day the rows are of, where the Timeline is read a day at a time, the nearest day that has rows and the way there. */
  onDay?: { day: string; nearest: string | null; goTo: (day: string) => void }
  /** The module has rows the search or filters hide (`NoRecordsShown`). */
  narrowed: boolean
  /** The rows have not come from the API yet, or why they could not (`NoRecordsShown`). */
  waiting?: string | null
  onOpenRecord: (record: BusinessRecord) => void
}

export function BusinessRecordDayTimeline({
  records,
  facts,
  onDay,
  narrowed,
  waiting = null,
  onOpenRecord,
}: BusinessRecordDayTimelineProps) {
  const { scheduled, unscheduled } = useMemo(() => {
    const scheduled: Array<{ record: BusinessRecord; window: TimeWindow }> = []
    const unscheduled: BusinessRecord[] = []
    for (const record of records) {
      const window = timeWindowOf(record, facts)
      if (window) scheduled.push({ record, window })
      else unscheduled.push(record)
    }
    scheduled.sort((a, b) => a.window.startMinutes - b.window.startMinutes)
    return { scheduled, unscheduled }
  }, [facts, records])

  if (records.length === 0) {
    const nearest = onDay?.nearest
    if (!onDay || !nearest) return <NoRecordsShown narrowed={narrowed} waiting={waiting} />
    return (
      <div className="flex h-52 flex-col items-center justify-center gap-2 text-center">
        <CalendarBlank className="h-6 w-6 text-muted-foreground" />
        <p className="text-sm font-medium">No records on {formatShortDay(onDay.day)}</p>
        <Button variant="outline" size="sm" type="button" className="mt-1" onClick={() => onDay.goTo(nearest)}>
          Go to {formatShortDay(nearest)}
        </Button>
      </div>
    )
  }

  const { startHour: axisStartHour, endHour: axisEndHour } = timelineHours(scheduled.map((row) => row.window))
  const axisStart = axisStartHour * 60
  const axisTotal = Math.max(60, axisEndHour * 60 - axisStart)
  const hours = Array.from(
    { length: axisEndHour - axisStartHour },
    (_, index) => axisStartHour + index,
  )

  return (
    <div className="p-4">
      {scheduled.length > 0 ? (
        <div className="flex">
          <div className="w-44 shrink-0 border-r border-border/60 pr-2">
            <div className="h-8" />
            {scheduled.map(({ record }) => (
              <Button
                variant="unstyled"
                key={record.id}
                type="button"
                className="flex h-10 w-full items-center rounded-md px-1 text-left hover:bg-muted/60"
                onClick={() => onOpenRecord(record)}
              >
                <span className="truncate text-sm text-foreground">{record.name}</span>
              </Button>
            ))}
          </div>
          <div className="relative flex-1 overflow-hidden">
            <div className="absolute inset-0 flex">
              {hours.map((hour) => (
                <div key={hour} className="flex-1 border-l border-border/40 first:border-l-0" />
              ))}
            </div>
            <div className="relative flex h-8 items-center">
              {hours.map((hour) => (
                <div
                  key={hour}
                  className="flex-1 pl-1 text-xs text-muted-foreground"
                >
                  {formatHour(hour)}
                </div>
              ))}
            </div>
            {scheduled.map(({ record, window }) => {
              const left = ((window.startMinutes - axisStart) / axisTotal) * 100
              // A moment, and a window too short for its label, is as wide as the label.
              const width = (((window.endMinutes ?? window.startMinutes) - window.startMinutes) / axisTotal) * 100
              return (
                <div key={record.id} className="relative h-10">
                  <Button variant="unstyled"
                    type="button"
                    aria-label={`Open ${record.name}, ${window.label}`}
                    className={cn(
                      "absolute top-1/2 h-6 min-w-max -translate-y-1/2 cursor-pointer rounded-full border px-2 text-left text-xs font-medium whitespace-nowrap",
                      statusToneClasses[recordStatusTone(record.status)],
                      "border-transparent",
                    )}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    onClick={() => onOpenRecord(record)}
                  >
                    {window.label}
                  </Button>
                </div>
              )
            })}
          </div>
        </div>
      ) : onDay ? null : (
        <div className="rounded-lg border border-dashed border-border/70 p-6 text-sm text-muted-foreground">
          {noWindowSentence(narrowed)}
        </div>
      )}

      {unscheduled.length > 0 && (
        <div className={cn(scheduled.length > 0 && "mt-4 border-t border-border/60 pt-4")}>
          <p className="text-xs font-medium text-muted-foreground">No time window</p>
          <div className="mt-2 space-y-1">
            {unscheduled.map((record) => (
              <Button
                variant="unstyled"
                key={record.id}
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left hover:bg-muted/60"
                onClick={() => onOpenRecord(record)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm text-foreground">{record.name}</span>
                  <RecordStatusBadge status={record.status} />
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{record.value}</span>
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
