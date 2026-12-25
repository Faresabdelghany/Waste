"use client"
// Properties, property groups and shared collection points on the Pilot
// (Issue #184, slice 9b of #81): the command surfaces of
// `customers.properties`, `customers.groups` and `customers.shared`. Each
// module's primary action is its own create form, and a row's details offer
// its Edit, which saves the fields that moved and the set — the parties, the
// members — whole through its `PUT` (lib/api/records/properties.ts). The
// status moves by the details' own lifecycle actions, which the adapters'
// `statuses` spell. The forms are lib/data/properties.ts's. Nothing is
// offered until the module reads the API's rows and every module its form
// picks from has answered: before that, a write would reach the browser's
// bucket and never the API.
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useBusinessRecordStore, whenSaved } from "@/components/platform/business-record-store"
import type { PrimarySurfaceProps, RowSurfaceProps } from "@/components/platform/surface-props"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { PickupExceptionsSection } from "@/components/waste/commands/pickup-exceptions-section"
import { PlaceServicesSection } from "@/components/waste/commands/place-services-section"
import { MovePropertySection } from "@/components/waste/commands/move-surface"
import { PropertyZonesSection } from "@/components/waste/commands/property-zones-section"
import { TanksSection } from "@/components/waste/commands/tank-section"
import { useModuleReady, useRelationPickers } from "@/components/platform/use-command-support"
import { PanelCommands } from "@/components/platform/record-panel"
import type { BusinessFormField, BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { ModuleLocation } from "@/lib/data/business-modules"
import { waitingSentence } from "@/lib/api/read-state"
import {
  createPropertyGroupRecord,
  createPropertyRecord,
  createSharedPointRecord,
  formValuesOf,
  PROPERTIES_MODULE,
  PROPERTY_EDIT_FORM,
  PROPERTY_FORM,
  PROPERTY_GROUP_EDIT_FORM,
  PROPERTY_GROUP_FORM,
  PROPERTY_GROUPS_MODULE,
  propertyRegisteredSentence,
  SHARED_POINT_EDIT_FORM,
  SHARED_POINT_FORM,
  SHARED_POINTS_MODULE,
  updatedRecord,
} from "@/lib/data/properties"

/** Create property: the address, its point where known, and its parties in one request. */
export function AddPropertySurface({ label }: PrimarySurfaceProps) {
  return (
    <CreateSurface
      label={label}
      module={PROPERTIES_MODULE}
      schema={PROPERTY_FORM}
      make={(values, now) => createPropertyRecord(values, { now })}
      created={(record) => ({ title: "Property registered", description: propertyRegisteredSentence(record) })}
    />
  )
}

/** Create property group: the group and its members in one request. */
export function AddPropertyGroupSurface({ label }: PrimarySurfaceProps) {
  return (
    <CreateSurface
      label={label}
      module={PROPERTY_GROUPS_MODULE}
      schema={PROPERTY_GROUP_FORM}
      make={(values, now) => createPropertyGroupRecord(values, { now })}
      created={(record) => ({ title: "Property group created", description: `${record.name} is ${record.status.toLowerCase()}.` })}
    />
  )
}

/** Create shared point: the place, its access and billing, and its members in one request. */
export function AddSharedPointSurface({ label }: PrimarySurfaceProps) {
  return (
    <CreateSurface
      label={label}
      module={SHARED_POINTS_MODULE}
      schema={SHARED_POINT_FORM}
      make={(values, now) => createSharedPointRecord(values, { now })}
      created={(record) => ({ title: "Shared collection point created", description: `${record.name} is ${record.status.toLowerCase()}.` })}
    />
  )
}

/**
 * A row's Edit: the module's edit form opened on the row's values as they
 * stand when it opens — the store's optimistic write and its rollback may
 * replace the row while the dialog is open — and the write through the store,
 * the dialog open until the API has answered and on its refusal.
 */
function EditSurface({ record, module, schema, noun }: RowSurfaceProps & { module: ModuleLocation; schema: BusinessFormSchema; noun: string }) {
  const { upsertRecord } = useBusinessRecordStore()
  const pickers = useRelationPickers()
  const moduleReady = useModuleReady(module)
  const [opened, setOpened] = useState<BusinessFormValues | null>(null)
  const [busy, setBusy] = useState(false)
  const projectId = typeof record.submittedValues?.projectId === "string" ? record.submittedValues.projectId : undefined
  const options = (field: BusinessFormField, values: BusinessFormValues) => pickers.options(field, values, projectId, opened ?? {})

  const save = (values: BusinessFormValues) => {
    if (busy) return
    const edited = updatedRecord(record, values, schema.nameField ?? "name")
    const outcome = upsertRecord(module.workspaceId, module.moduleId, edited)
    setBusy(true)
    whenSaved(
      outcome,
      (saved) => {
        setOpened(null)
        if (saved?.kind === "updated") toast.success(`${noun} updated`, { description: `${edited.name} was updated.` })
        else if (saved?.kind === "unchanged") toast.info("Nothing to change", { description: `${edited.name} is already saved like this.` })
      },
      () => setBusy(false),
    )
  }

  return (
    <PanelCommands title="Details" testId="place-commands">
      {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("rows", "the edit follows")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!moduleReady || busy || !pickers.readyFor(schema)} onClick={() => setOpened(formValuesOf(schema, record))}>
          Edit {noun.toLowerCase()}
        </Button>
      </div>
      {opened !== null && (
        <BusinessRecordFormDialog schema={schema} open onOpenChange={(isOpen) => !isOpen && setOpened(null)} onSubmit={save} relationOptions={options} initialValueOverrides={opened} />
      )}
    </PanelCommands>
  )
}

/** A property's details: its Edit, its parties replaced whole, its subscriptions and containers (#753), its zones (O29 of #290), its move (#374), its tanks (M11 of #293) and its Pickup Exceptions (M5 of #293). */
export function PropertyCommandsSurface({ record }: RowSurfaceProps) {
  return (
    <>
      <EditSurface record={record} module={PROPERTIES_MODULE} schema={PROPERTY_EDIT_FORM} noun="Property" />
      <PlaceServicesSection record={record} noun="property" />
      <PropertyZonesSection record={record} module={PROPERTIES_MODULE} />
      <MovePropertySection record={record} />
      <TanksSection record={record} module={PROPERTIES_MODULE} />
      <PickupExceptionsSection record={record} module={PROPERTIES_MODULE} place="property" />
    </>
  )
}

/** A property group's details: its Edit, its members replaced whole. */
export function PropertyGroupCommandsSurface({ record }: RowSurfaceProps) {
  return <EditSurface record={record} module={PROPERTY_GROUPS_MODULE} schema={PROPERTY_GROUP_EDIT_FORM} noun="Property group" />
}

/** A shared point's details: its Edit, its members replaced whole, its subscriptions and containers (#753), and its Pickup Exceptions (M5 of #293). */
export function SharedPointCommandsSurface({ record }: RowSurfaceProps) {
  return (
    <>
      <EditSurface record={record} module={SHARED_POINTS_MODULE} schema={SHARED_POINT_EDIT_FORM} noun="Shared point" />
      <PlaceServicesSection record={record} noun="shared collection point" />
      <PickupExceptionsSection record={record} module={SHARED_POINTS_MODULE} place="shared-point" />
    </>
  )
}
