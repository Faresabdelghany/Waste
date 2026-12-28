"use client"
// Weight review on the Pilot (Issue #186, slice 11 of #81, for #148): the
// command surface of `route-studio.weights`. Record unload is the office's
// capture of a weighbridge ticket on a route that ran (O9 of #290), its routes
// the active and completed ones; an unload's details offer the reviews the
// machine moves it by (`weightReviewsOffered`); a corrected one names the row
// to review instead. The forms are lib/data/weight-forms.ts', and nothing is
// offered until the module reads the API's rows.
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { useApiClient } from "@/components/platform/api-session-store"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useModuleRecords, useServerModuleState } from "@/components/platform/business-record-store"
import type { RowSurfaceProps } from "@/components/platform/surface-props"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { useCommandRunner, useModuleReady, useRelationPickers, type RelationPickers } from "@/components/platform/use-command-support"
import { PanelCommands, PanelList } from "@/components/platform/record-panel"
import { typed } from "@/lib/records/fields"
import { transferNoteWithheld, unloadTransferNote, weightReviewsOffered } from "@/lib/api/records/weights"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { waitingSentence } from "@/lib/api/read-state"
import { downloadBlob } from "@/lib/data/csv"
import type { BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { blankNone } from "@/lib/data/form-values"
import { WEIGHTS_MODULE } from "@/lib/data/provider-records"
import { ROUTES_MODULE } from "@/lib/data/routes"
import { createUnloadRecord, UNLOAD_FORM, WEIGHT_REVIEW_FORMS } from "@/lib/data/weight-forms"

export function ranRoutes(routes: readonly BusinessRecord[]): BusinessRecord[] {
  return routes.filter((route) => ["active", "completed"].includes(typed(route, "status") ?? "")).toSorted((a, b) => (typed(b, "operatingDate") ?? "").localeCompare(typed(a, "operatingDate") ?? ""))
}

export function RecordUnloadSurface() {
  const base = useRelationPickers()
  const routes = useModuleRecords(ROUTES_MODULE.workspaceId, ROUTES_MODULE.moduleId)
  const pickers: RelationPickers = {
    ...base,
    readyFor: (schema) => base.readyFor(schema) && (routes.ready || routes.notGranted),
    options: (field, values, projectId, opened) => (field.id === "routeId" ? ranRoutes(routes.records).map((route) => ({ value: route.id, label: `${route.name} (${route.status})` })) : base.options(field, values, projectId, opened)),
  }
  return (
    <CreateSurface
      label={UNLOAD_FORM.submitLabel}
      module={WEIGHTS_MODULE}
      schema={UNLOAD_FORM}
      pickers={pickers}
      make={(values, now) => createUnloadRecord(values, now)}
      created={() => ({ title: "Unload recorded", description: "It waits in the desk's queue for its review, with its load on board where the stops were weighed." })}
    />
  )
}

export function WeightReviewSurface({ record }: RowSurfaceProps) {
  const moduleReady = useModuleReady(WEIGHTS_MODULE)
  const { busy, run } = useCommandRunner(WEIGHTS_MODULE, record.id)
  const [open, setOpen] = useState<keyof typeof WEIGHT_REVIEW_FORMS | null>(null)
  const offered = weightReviewsOffered(record)
  const correction = record.facts["Corrected by"]
  const duplicate = record.facts["Possible duplicate of"]

  const send = (name: keyof typeof WEIGHT_REVIEW_FORMS, values: BusinessFormValues) =>
    run(name, blankNone(values), (outcome) => {
      setOpen(null)
      toast.success(WEIGHT_REVIEW_FORMS[name].execution?.completionMessage ?? "Recorded", { description: `${outcome.record.name} is now ${outcome.record.status.toLowerCase()}.` })
    })

  return (
    <>
      <PanelCommands title="Weight review" testId="weight-review-commands">
        {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("weights", "their reviews follow")}</p>}
        {correction !== undefined && <p className="text-sm text-muted-foreground">Corrected by {correction}: review that one.</p>}
        {duplicate !== undefined && (
          <p className="text-sm font-medium text-warning-foreground" data-testid="possible-duplicate">
            Possible duplicate of {duplicate}: the weighbridge and the driver recorded the same route and fraction. Reject one before you approve.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {offered.map((name) => (
            <Button key={name} variant="outline" size="sm" disabled={!moduleReady || busy} onClick={() => setOpen(name)}>
              {WEIGHT_REVIEW_FORMS[name].submitLabel}
            </Button>
          ))}
        </div>
        {open !== null && <BusinessRecordFormDialog schema={WEIGHT_REVIEW_FORMS[open]} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={(values) => send(open, values)} relationOptions={(field) => field.options ?? []} />}
      </PanelCommands>
      <TransferNote record={record} />
    </>
  )
}

/** An unload's waste transfer note (O18 of #290): read in a new tab or saved, as the API renders it; where it has none, the details say why. */
function TransferNote({ record }: { record: BusinessRecord }) {
  const client = useApiClient()
  const weights = useServerModuleState(WEIGHTS_MODULE.workspaceId, WEIGHTS_MODULE.moduleId)
  const serverId = weights?.serverIds.get(record.id)
  const withheld = transferNoteWithheld(record)
  const [busy, setBusy] = useState(false)

  /** The note's file, or null where it could not be read, which is toasted. */
  const fetchNote = async (): Promise<{ blob: Blob; fileName: string } | null> => {
    if (client === null || serverId === undefined) return null
    setBusy(true)
    try {
      const file = await unloadTransferNote(client, serverId)
      return { blob: new Blob([file.bytes], { type: file.contentType ?? "application/pdf" }), fileName: file.fileName ?? `transfer-note-${serverId}.pdf` }
    } catch (error) {
      toast.error("The transfer note could not be read", { description: problemSentence(problemOfError(error)) })
      return null
    } finally {
      setBusy(false)
    }
  }
  const read = async () => {
    // The tab is opened inside the click, before the read, so no popup blocker holds it back; it is pointed at the note once it is read.
    const tab = window.open("about:blank", "_blank")
    const note = await fetchNote()
    if (tab === null) {
      if (note !== null) downloadBlob(note.fileName, note.blob)
      return
    }
    if (note === null) {
      tab.close()
      return
    }
    tab.opener = null
    const url = URL.createObjectURL(note.blob)
    tab.location.href = url
    // The tab has the bytes once it loads them; the URL is let go after it has had time to.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  const download = async () => {
    const note = await fetchNote()
    if (note !== null) downloadBlob(note.fileName, note.blob)
  }

  return (
    <PanelList title="Transfer note" testId="transfer-note" empty={withheld}>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={serverId === undefined || client === null || busy} onClick={() => void read()}>
          Read transfer note
        </Button>
        <Button variant="outline" size="sm" disabled={serverId === undefined || client === null || busy} onClick={() => void download()}>
          Download PDF
        </Button>
      </div>
    </PanelList>
  )
}
