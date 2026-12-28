"use client"
// Operate › Scale house on the Pilot (M16a of #293): the window's two
// creates and each row's commands. Weigh in opens a ticket at its gross, at
// one of our own stations with a weighbridge; Register tare adds a vehicle's
// weight empty to the register. An open ticket's details offer Weigh out — the
// tare from a second pass or the register, and the load split into up to three
// lines — and Void; a completed one Void, unless it is one of our own
// vehicles' and its route's unload; a tare Re-weigh and Retire, or Take back
// once retired. The API holds the rules and answers each at its field.
import { useState } from "react"
import { toast } from "sonner"

import { moduleAt } from "@/lib/modules/keys"
import { Button } from "@/components/ui/button"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useModuleRecords, useServerModuleState } from "@/components/platform/business-record-store"
import type { PrimarySurfaceProps, RowSurfaceProps } from "@/components/platform/surface-props"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { useCommandRunner, useModuleReady, useRelationPickers, type RelationPickers } from "@/components/platform/use-command-support"
import { PanelCommands } from "@/components/platform/record-panel"
import { unloadingStationAdapter } from "@/lib/api/records/places"
import {
  COMPLETE_TICKET,
  REACTIVATE_TARE,
  RETIRE_TARE,
  REWEIGH_TARE,
  tareCommandsOffered,
  ticketCommandsOffered,
  VOID_TICKET,
  vehicleTareAdapter,
} from "@/lib/api/records/scale-house"
import { DEPOTS_MODULE } from "@/lib/data/allocations"
import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { mintedRecord } from "@/lib/data/containers"
import { masterDataKindOf } from "@/lib/data/master-data-kinds"
import { REWEIGH_FORM, SCALE_HOUSE_MODULE, SCALE_TICKET_RECORD_KIND, TARE_FORM, VEHICLE_TARE_RECORD_KIND, VOID_TICKET_FORM, WEIGH_IN_FORM, WEIGH_OUT_FORM } from "@/lib/data/scale-house"
import { waitingSentence } from "@/lib/api/read-state"

const MASTER_MODULE = moduleAt("configure.master")

const optionOf = (record: BusinessRecord): BusinessFormOption => ({ value: record.id, label: record.name })

function useWindowPickers(): RelationPickers {
  const pickers = useRelationPickers()
  const places = useModuleRecords(DEPOTS_MODULE.workspaceId, DEPOTS_MODULE.moduleId)
  const options = (field: BusinessFormField, values: BusinessFormValues, projectId?: string, opened?: BusinessFormValues): readonly BusinessFormOption[] => {
    if (field.id === "unloadingStationId") {
      return places.records.filter((record) => unloadingStationAdapter.owns(record) && record.submittedValues?.ownership === "company" && record.submittedValues?.weighbridgeAvailable === true).map(optionOf)
    }
    return pickers.options(field, values, projectId, opened)
  }
  return { ...pickers, options }
}

export function ScaleHousePrimarySurface({ label }: PrimarySurfaceProps) {
  const pickers = useWindowPickers()
  return (
    <div className="flex flex-wrap gap-2">
      <CreateSurface
        label={label}
        module={SCALE_HOUSE_MODULE}
        schema={WEIGH_IN_FORM}
        pickers={pickers}
        make={(values, now) => mintedRecord({ id: `scale-house-scale-ticket-${now}`, name: String(values.vehiclePlate ?? ""), status: "Weighed in", recordKind: SCALE_TICKET_RECORD_KIND, values })}
        created={(record) => ({ title: "Weighed in", description: `${record.name} is on the scale's open tickets.` })}
      />
      <CreateSurface
        label="Register tare"
        module={SCALE_HOUSE_MODULE}
        schema={TARE_FORM}
        pickers={pickers}
        make={(values, now) => mintedRecord({ id: `scale-house-vehicle-tare-${now}`, name: String(values.plate ?? ""), status: "Active", recordKind: VEHICLE_TARE_RECORD_KIND, values })}
        created={(record) => ({ title: "Tare registered", description: `${record.name} is found at the window by its plate.` })}
      />
    </div>
  )
}

type FormName = typeof COMPLETE_TICKET | typeof VOID_TICKET | typeof REWEIGH_TARE | typeof RETIRE_TARE | typeof REACTIVATE_TARE

const LABELS: Readonly<Record<FormName, string>> = {
  [COMPLETE_TICKET]: "Weigh out",
  [VOID_TICKET]: "Void",
  [REWEIGH_TARE]: "Re-weigh",
  [RETIRE_TARE]: "Retire",
  [REACTIVATE_TARE]: "Take back",
}

const DONE: Readonly<Record<FormName, string>> = {
  [COMPLETE_TICKET]: "Ticket completed",
  [VOID_TICKET]: "Ticket voided",
  [REWEIGH_TARE]: "Tare re-weighed",
  [RETIRE_TARE]: "Tare retired",
  [REACTIVATE_TARE]: "Tare taken back",
}

export function ScaleHouseRowSurface({ record }: RowSurfaceProps) {
  const moduleReady = useModuleReady(SCALE_HOUSE_MODULE)
  const { busy, run } = useCommandRunner(SCALE_HOUSE_MODULE, record.id)
  const [open, setOpen] = useState<FormName | null>(null)
  const master = useServerModuleState(MASTER_MODULE.workspaceId, MASTER_MODULE.moduleId)
  const tare = vehicleTareAdapter.owns(record)
  const offered = (tare ? tareCommandsOffered(record) : ticketCommandsOffered(record)) as FormName[]
  const fractionOptions: BusinessFormOption[] = (master?.records ?? []).filter((row) => masterDataKindOf(row) === "waste-fraction").map(optionOf)
  const forms: Partial<Record<FormName, BusinessFormSchema>> = {
    [COMPLETE_TICKET]: {
      ...WEIGH_OUT_FORM,
      sections: WEIGH_OUT_FORM.sections.map((section) => ({
        ...section,
        fields: section.fields.map((field) => (field.id.startsWith("fraction") ? { ...field, options: fractionOptions } : field)),
      })),
    },
    [VOID_TICKET]: VOID_TICKET_FORM,
    [REWEIGH_TARE]: REWEIGH_FORM,
  }

  const send = (name: FormName, values: BusinessFormValues | undefined) =>
    run(name, values, (outcome) => {
      setOpen(null)
      toast.success(DONE[name], { description: `${outcome.record.name} is now ${outcome.record.status.toLowerCase()}.` })
    })

  return (
    <PanelCommands title={tare ? "Registered tare" : "Scale ticket"} testId="scale-house-commands">
      {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("window", "its commands follow", { is: true })}</p>}
      <div className="flex flex-wrap gap-2">
        {offered.map((name) => (
          <Button key={name} variant="outline" size="sm" disabled={!moduleReady || busy} onClick={() => (forms[name] === undefined ? send(name, undefined) : setOpen(name))}>
            {LABELS[name]}
          </Button>
        ))}
      </div>
      {open !== null && forms[open] !== undefined && (
        <BusinessRecordFormDialog
          schema={forms[open]!}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={(values) => send(open, values)}
          relationOptions={(field) => field.options ?? []}
        />
      )}
    </PanelCommands>
  )
}
