"use client"
// Properties on the Pilot (Issue #184, slice 9b of #81): the command surface
// of `customers.properties`. The module's primary action is its own create
// form, and a row's details offer its Edit, which saves the fields that moved
// (lib/api/records/properties.ts). The status moves by the details' own
// lifecycle actions, which the adapter's `statuses` spell. The forms are
// lib/data/properties.ts's. Nothing is offered until the module reads the
// API's rows and every module its form picks from has answered: before that, a
// write would reach the browser's bucket and never the API.
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useBusinessRecordStore, whenSaved } from "@/components/platform/business-record-store"
import type { PrimarySurfaceProps, RowSurfaceProps } from "@/components/platform/surface-props"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { PickupExceptionsSection } from "@/components/waste/commands/pickup-exceptions-section"
import { PlaceServicesSection } from "@/components/waste/commands/place-services-section"
import { PropertyZonesSection } from "@/components/waste/commands/property-zones-section"
import { TanksSection } from "@/components/waste/commands/tank-section"
import { useModuleReady, useRelationPickers } from "@/components/platform/use-command-support"
import { PanelCommands } from "@/components/platform/record-panel"
import type { BusinessFormField, BusinessFormValues } from "@/lib/data/business-form-types"
import { waitingSentence } from "@/lib/api/read-state"
import {
  createPropertyRecord,
  formValuesOf,
  PROPERTIES_MODULE,
  PROPERTY_EDIT_FORM,
  PROPERTY_FORM,
  updatedRecord,
} from "@/lib/data/properties"

/** Create property: the address, and its point where known. */
export function AddPropertySurface({ label }: PrimarySurfaceProps) {
  return (
    <CreateSurface
      label={label}
      module={PROPERTIES_MODULE}
      schema={PROPERTY_FORM}
      make={(values, now) => createPropertyRecord(values, { now })}
      created={(record) => ({ title: "Property registered", description: `${record.name} is registered. Put a container into service there next.` })}
    />
  )
}

/**
 * A property's Edit: its edit form opened on the row's values as they
 * stand when it opens — the store's optimistic write and its rollback may
 * replace the row while the dialog is open — and the write through the store,
 * the dialog open until the API has answered and on its refusal.
 */
function EditSurface({ record }: RowSurfaceProps) {
  const { upsertRecord } = useBusinessRecordStore()
  const pickers = useRelationPickers()
  const moduleReady = useModuleReady(PROPERTIES_MODULE)
  const [opened, setOpened] = useState<BusinessFormValues | null>(null)
  const [busy, setBusy] = useState(false)
  const projectId = typeof record.submittedValues?.projectId === "string" ? record.submittedValues.projectId : undefined
  const options = (field: BusinessFormField, values: BusinessFormValues) => pickers.options(field, values, projectId, opened ?? {})

  const save = (values: BusinessFormValues) => {
    if (busy) return
    const edited = updatedRecord(record, values, "displayName")
    const outcome = upsertRecord(PROPERTIES_MODULE.workspaceId, PROPERTIES_MODULE.moduleId, edited)
    setBusy(true)
    whenSaved(
      outcome,
      (saved) => {
        setOpened(null)
        if (saved?.kind === "updated") toast.success("Property updated", { description: `${edited.name} was updated.` })
        else if (saved?.kind === "unchanged") toast.info("Nothing to change", { description: `${edited.name} is already saved like this.` })
      },
      () => setBusy(false),
    )
  }

  return (
    <PanelCommands title="Details" testId="place-commands">
      {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("rows", "the edit follows")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!moduleReady || busy || !pickers.readyFor(PROPERTY_EDIT_FORM)} onClick={() => setOpened(formValuesOf(PROPERTY_EDIT_FORM, record))}>
          Edit property
        </Button>
      </div>
      {opened !== null && (
        <BusinessRecordFormDialog schema={PROPERTY_EDIT_FORM} open onOpenChange={(isOpen) => !isOpen && setOpened(null)} onSubmit={save} relationOptions={options} initialValueOverrides={opened} />
      )}
    </PanelCommands>
  )
}

/** A property's details: its Edit, its containers (#753), its zones (O29 of #290), its tanks (M11 of #293) and its Pickup Exceptions (M5 of #293). */
export function PropertyCommandsSurface({ record }: RowSurfaceProps) {
  return (
    <>
      <EditSurface record={record} />
      <PlaceServicesSection record={record} />
      <PropertyZonesSection record={record} module={PROPERTIES_MODULE} />
      <TanksSection record={record} module={PROPERTIES_MODULE} />
      <PickupExceptionsSection record={record} module={PROPERTIES_MODULE} />
    </>
  )
}
