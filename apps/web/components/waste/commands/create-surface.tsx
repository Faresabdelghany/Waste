"use client"
// A command surface's primary action that creates a row (Issue #181): the
// button, a form of the module's own, the write through the record store —
// the dialog open until the API has answered, the API's refusal the store's
// toast over the form still holding what was typed — and the row made opened
// in the workspace's details, as the generic create path opens what it made.
// Offered only while the module reads the API's rows and every module the
// form picks from has answered.
import { useState } from "react"
import { Plus } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { BusinessRecordFormDialog, type FieldNotice } from "@/components/platform/business-record-form-dialog"
import { useBusinessRecordStore, whenSaved } from "@/components/platform/business-record-store"
import { useModuleReady, useOpenRecord, useRelationPickers, type RelationPickers } from "@/components/platform/use-command-support"
import type { BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord, ModuleLocation } from "@/lib/data/business-modules"

export function CreateSurface({
  label,
  module,
  schema,
  make,
  created,
  pickers: given,
  onCreated,
  fills,
  fieldNotices,
}: {
  label: string
  module: ModuleLocation
  schema: BusinessFormSchema
  /** The row the form's values make, minted for the session. */
  make: (values: BusinessFormValues, now: number) => BusinessRecord
  /** What the person is told once the API has taken it. */
  created: (record: BusinessRecord) => { title: string; description: string }
  /** What else follows once the API has taken it, with the server's id for it: a module whose rows the new one changes, read again (the Products table's default price, #185; an award's first assignment, #186). */
  onCreated?: (record: BusinessRecord, serverId: string) => void
  /** The pickers its relation fields read, where a form names rows the command surfaces' own pickers do not offer (the Price Engine's, #185). */
  pickers?: RelationPickers
  /** What a field's new value fills in elsewhere in the form. */
  fills?: (fieldId: string, values: BusinessFormValues) => BusinessFormValues
  /** What a field's value is worth a word about without refusing it (a vehicle in maintenance). */
  fieldNotices?: (values: BusinessFormValues) => Readonly<Record<string, FieldNotice>>
}) {
  const { upsertRecord } = useBusinessRecordStore()
  const relationPickers = useRelationPickers()
  const pickers = given ?? relationPickers
  const moduleReady = useModuleReady(module)
  const openRecord = useOpenRecord(module.moduleId)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const submit = (values: BusinessFormValues) => {
    if (saving) return
    const record = make(values, Date.now())
    setSaving(true)
    const outcome = upsertRecord(module.workspaceId, module.moduleId, record)
    whenSaved(
      outcome,
      (saved) => {
        setOpen(false)
        openRecord(record.id)
        const said = created(record)
        toast.success(said.title, { description: said.description })
        // A create the API took whose answer could not be shown has landed as well (#243), once it names its row.
        const serverId = saved?.kind === "created" || saved?.kind === "landed" ? saved.serverId : undefined
        if (serverId !== undefined) onCreated?.(record, serverId)
      },
      () => setSaving(false),
    )
  }

  return (
    <>
      <Button size="sm" disabled={!moduleReady || !pickers.readyFor(schema) || saving} onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" weight="bold" />
        <span className="hidden sm:inline">{label}</span>
        <span className="sm:hidden">Action</span>
      </Button>
      {/* A create opens with nothing to keep: a pick no longer offered — made before the project changed — is flagged, not kept. */}
      <BusinessRecordFormDialog schema={schema} open={open} onOpenChange={setOpen} onSubmit={submit} submitting={saving} fills={fills} fieldNotices={fieldNotices} relationOptions={(field, values) => pickers.options(field, values, undefined, {})} />
    </>
  )
}
