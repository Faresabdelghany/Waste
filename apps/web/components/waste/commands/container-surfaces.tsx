"use client"
// Containers on the Pilot (Issue #181, slice 5b of #81): the command
// surfaces of `resources.containers`. Add container registers the identity
// the wire carries; a container's details offer its edit, the ledger's five
// commands, the door into service and the move to another subscription where
// it stands (#771), and its own ledger read from the API.
// Every command is offered whatever the container's state, and the API's 409
// says why one does not apply (the rules on #81). The forms are
// lib/data/containers.ts's, their values the adapter's input. Nothing is
// offered until the module reads the API's rows: before that, and after its
// load failed, the store refuses a write (`writeRouteOf`).
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useBusinessRecordStore, useModuleRecords } from "@/components/platform/business-record-store"
import type { PrimarySurfaceProps, RowSurfaceProps } from "@/components/platform/surface-props"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { ReadRows } from "@/components/waste/commands/read-rows"
import { useCommandRunner, useModuleReady, useRelationPickers, useRowHistory, useServerNames } from "@/components/platform/use-command-support"
import { shownOn } from "@/lib/format/clock"
import { containerMovements } from "@/lib/api/records/containers"
import { CONTAINERS_MODULE } from "@/lib/data/containers"
import { AGREEMENTS_MODULE } from "@/lib/data/agreements"
import { PRODUCTS_MODULE } from "@/lib/data/commercial"
import { containerSource, moveTargetOptions } from "@/lib/data/subscription-moves"
import type { BusinessFormField, BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { waitingSentence } from "@/lib/api/read-state"
import {
  CONTAINER_COMMAND_FORMS,
  containerCommandsTaken,
  CONTAINER_FORM,
  containerEditForm,
  containerFormValues,
  createContainerRecord,
  updateContainerRecord,
  WAREHOUSES_MODULE,
  type OfferedContainerCommand,
} from "@/lib/data/containers"
import type { StockMovement } from "@waste/contracts/stock"

const { workspaceId, moduleId } = CONTAINERS_MODULE

export function AddContainerSurface({ label }: PrimarySurfaceProps) {
  return (
    <CreateSurface
      label={label}
      module={CONTAINERS_MODULE}
      schema={CONTAINER_FORM}
      make={(values, now) => createContainerRecord(values, { now })}
      created={(record) => ({ title: "Container added", description: `${record.name} is registered with no stock record: receive it into a warehouse next.` })}
    />
  )
}

function movementLine(movement: StockMovement, warehouseName: (serverId: string) => string, timezone: string | undefined): string {
  const place = (kind: string, warehouseId: string | null) => (warehouseId === null ? kind : kind === "warehouse" ? warehouseName(warehouseId) : `${kind} at ${warehouseName(warehouseId)}`)
  return `${shownOn(movement.occurredAt, timezone)} · ${movement.kind} · ${place(movement.fromKind, movement.fromWarehouseId)} → ${place(movement.toKind, movement.toWarehouseId)}${movement.reason ? ` · ${movement.reason}` : ""}`
}

/** A dialog open on a snapshot of the row: the schema and values it opened with hold while the store's optimistic write and its rollback replace the row. */
type Open = { kind: "edit"; schema: BusinessFormSchema; values: BusinessFormValues } | { kind: "command"; name: OfferedContainerCommand }

export function ContainerCommandsSurface({ record }: RowSurfaceProps) {
  const { upsertRecord } = useBusinessRecordStore()
  const pickers = useRelationPickers()
  const moduleReady = useModuleReady(CONTAINERS_MODULE)
  // The version is bumped after each write and command the API took: a movement need not change what the row shows.
  const { busy, version, save, run: send } = useCommandRunner(CONTAINERS_MODULE, record.id)
  const ledger = useRowHistory(workspaceId, moduleId, record, version, containerMovements)
  const warehouseName = useServerNames(WAREHOUSES_MODULE)
  const [open, setOpen] = useState<Open | null>(null)
  const projectId = typeof record.submittedValues?.projectId === "string" ? record.submittedValues.projectId : undefined
  const timezone = pickers.timezoneOf(projectId)
  const agreements = useModuleRecords(AGREEMENTS_MODULE.workspaceId, AGREEMENTS_MODULE.moduleId)
  const products = useModuleRecords(PRODUCTS_MODULE.workspaceId, PRODUCTS_MODULE.moduleId)
  const containers = useModuleRecords(workspaceId, moduleId)
  // A move to another subscription (#771) offers the project's at the place the container serves, in force from the day picked, whose product takes its type and fraction, a full one disabled (#779).
  const moveSource = containerSource(record, agreements.records)
  const moveFit = { container: record, products: products.records, containers: containers.records }
  const options = (field: BusinessFormField, values: BusinessFormValues) =>
    field.id === "toSubscriptionId" ? moveTargetOptions(agreements.records, moveSource === undefined ? [] : [moveSource], typeof values.from === "string" ? values.from : undefined, moveFit) : pickers.options(field, values, projectId)
  // Issue into service offers the subscriptions this container's type and their quantity take (#754).
  const issueOptions = (field: BusinessFormField, values: BusinessFormValues) => pickers.options(field, values, projectId, undefined, record)
  const offered = (schema: BusinessFormSchema) => moduleReady && !busy && pickers.readyFor(schema)

  const openEdit = (row: BusinessRecord) => setOpen({ kind: "edit", schema: containerEditForm(row), values: containerFormValues(row) })

  const saveEdit = (values: BusinessFormValues) => {
    if (busy) return
    const edited = updateContainerRecord(record, values)
    const outcome = upsertRecord(workspaceId, moduleId, edited)
    save(outcome, (saved) => {
      setOpen(null)
      if (saved?.kind === "updated") toast.success("Container updated", { description: `${edited.name} was updated.` })
      else if (saved?.kind === "unchanged") toast.info("Nothing to change", { description: `${edited.name} is as the API holds it.` })
    })
  }

  const run = (name: OfferedContainerCommand, values: BusinessFormValues) =>
    send(name, values, (outcome) => {
      setOpen(null)
      toast.success(CONTAINER_COMMAND_FORMS[name].execution?.completionMessage ?? "Recorded", { description: `${outcome.record.name} is now ${outcome.record.status.toLowerCase()}.` })
    })

  const editForm = containerEditForm(record)

  return (
    <section className="space-y-4" data-testid="container-commands">
      <h3 className="text-sm font-semibold">Container commands</h3>
      {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("containers", "their commands follow")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!offered(editForm)} onClick={() => openEdit(record)}>
          Edit
        </Button>
        {containerCommandsTaken(record.status).map((name) => (
          <Button key={name} variant="outline" size="sm" disabled={!offered(CONTAINER_COMMAND_FORMS[name])} onClick={() => setOpen({ kind: "command", name })}>
            {CONTAINER_COMMAND_FORMS[name].submitLabel}
          </Button>
        ))}
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-medium text-muted-foreground">Stock movements</h4>
        <ReadRows read={ledger} label="Reading the ledger…" empty="No stock movement yet." testId="container-ledger" line={(movement) => movementLine(movement, warehouseName, timezone)} />
      </div>
      {open?.kind === "edit" && (
        <BusinessRecordFormDialog schema={open.schema} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={saveEdit} relationOptions={options} initialValueOverrides={open.values} />
      )}
      {open?.kind === "command" && (
        <BusinessRecordFormDialog schema={CONTAINER_COMMAND_FORMS[open.name]} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={(values) => run(open.name, values)} relationOptions={open.name === "issue" ? issueOptions : options} />
      )}
    </section>
  )
}
