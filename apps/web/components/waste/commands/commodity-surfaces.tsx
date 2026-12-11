"use client"
// Commodity sales on the Pilot (M25 of #293, #413): what a Bale's and a Sales
// Contract's details offer, each only the commands the domain's machine moves
// its status by (lib/data/commodities.ts). A bale in stock is voided saying
// why; an open contract changes its price from a day, or is cancelled saying
// why. A transfer station's bales standing by grade are read in its details
// beside the loose stock (`StationBalesSection`, haul-out-surfaces.tsx), for a
// role that reads the bales.
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import type { RowSurfaceProps } from "@/components/platform/surface-props"
import { useGrants } from "@/components/platform/use-grants"
import { useCommandRunner, useModuleReady, useRowHistory, useServerNames } from "@/components/platform/use-command-support"
import { ReadRows } from "@/components/waste/commands/read-rows"
import { commodityStockLine, stationCommodityStock } from "@/lib/api/records/bales"
import type { BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord } from "@/lib/data/business-modules"
import {
  BALES_MODULE,
  baleCommandsOffered,
  CANCEL_CONTRACT,
  CANCEL_CONTRACT_FORM,
  CHANGE_PRICE,
  CHANGE_PRICE_FORM,
  contractCommandsOffered,
  SALES_CONTRACTS_MODULE,
  VOID_BALE,
  VOID_BALE_FORM,
} from "@/lib/data/commodities"
import { ORGANISATION_MODULE } from "@/lib/data/containers"
import { MASTER_DATA_MODULE } from "@/lib/data/master-data"
import { STATIONS_MODULE } from "@/lib/data/haul-out"
import { waitingSentence } from "@/lib/api/read-state"
import { mayTake } from "@/lib/modules/grants"
import type { BaleStatus, SalesContractStatus } from "@waste/domain/commodities/vocabulary"
import type { ModuleLocation } from "@/lib/modules/keys"

type Forms = Readonly<Record<string, BusinessFormSchema>>

/** One row's commands as buttons, each opening its form; the row is read again once a command lands. */
function CommandButtons({ record, location, offered, forms, noun, heading, testId }: { record: BusinessRecord; location: ModuleLocation; offered: string[]; forms: Forms; noun: string; heading: string; testId: string }) {
  const moduleReady = useModuleReady(location)
  const { busy, run } = useCommandRunner(location, record.id)
  const [open, setOpen] = useState<string | null>(null)
  const send = (name: string, values: BusinessFormValues) =>
    run(name, values, (outcome) => {
      setOpen(null)
      toast.success(forms[name]?.execution?.completionMessage ?? "Recorded", { description: `${outcome.record.name} is now ${outcome.record.status.toLowerCase()}.` })
    })
  const form = open === null ? undefined : forms[open]
  return (
    <section className="space-y-3" data-testid={testId}>
      <h3 className="text-sm font-semibold">{heading}</h3>
      {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence(noun, "their commands follow")}</p>}
      {offered.length === 0 && moduleReady && <p className="text-sm text-muted-foreground">{record.description}</p>}
      <div className="flex flex-wrap gap-2">
        {offered.map((name) => (
          <Button key={name} variant="outline" size="sm" disabled={!moduleReady || busy} onClick={() => setOpen(name)}>
            {forms[name]?.submitLabel}
          </Button>
        ))}
      </div>
      {open !== null && form !== undefined && (
        <BusinessRecordFormDialog schema={form} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={(values) => send(open, values)} relationOptions={(field) => field.options ?? []} />
      )}
    </section>
  )
}

const statusOf = <Status extends string>(record: BusinessRecord): Status => record.submittedValues?.status as Status

export function BaleSurface({ record }: RowSurfaceProps) {
  return (
    <CommandButtons
      record={record}
      location={BALES_MODULE}
      offered={baleCommandsOffered(statusOf<BaleStatus>(record))}
      forms={{ [VOID_BALE]: VOID_BALE_FORM }}
      noun="bales"
      heading="Bale"
      testId="bale-commands"
    />
  )
}

export function SalesContractSurface({ record }: RowSurfaceProps) {
  // The price is typed in the contract's currency, which the form says.
  const currency = typeof record.submittedValues?.currency === "string" ? record.submittedValues.currency : ""
  const priced: BusinessFormSchema = {
    ...CHANGE_PRICE_FORM,
    sections: CHANGE_PRICE_FORM.sections.map((section) => ({ ...section, fields: section.fields.map((field) => (field.id === "price" ? { ...field, description: `In ${currency}.` } : field)) })),
  }
  return (
    <div className="space-y-4">
      <CommandButtons
        record={record}
        location={SALES_CONTRACTS_MODULE}
        offered={contractCommandsOffered(statusOf<SalesContractStatus>(record))}
        forms={{ [CHANGE_PRICE]: priced, [CANCEL_CONTRACT]: CANCEL_CONTRACT_FORM }}
        noun="sales contracts"
        heading="Sales contract"
        testId="sales-contract-commands"
      />
      <section className="space-y-2" data-testid="sales-contract-prices">
        <h3 className="text-sm font-semibold">Prices</h3>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {(record.facts.Prices ?? "")
            .split("; ")
            .filter(Boolean)
            .map((line) => (
              <li key={line}>{line}</li>
            ))}
        </ul>
      </section>
    </div>
  )
}

const nothing = async () => []

/** A transfer station's bales standing by project and grade, for a role that reads the bales; the loose stock beside it counts them out. */
export function StationBalesSection({ record, version }: { record: BusinessRecord; version: number }) {
  const grants = useGrants()
  const reads = mayTake(grants, { module: BALES_MODULE, action: "view" })
  const bales = useRowHistory(STATIONS_MODULE.workspaceId, STATIONS_MODULE.moduleId, record, version, reads ? stationCommodityStock : nothing)
  const gradeName = useServerNames(MASTER_DATA_MODULE, "commodity-grade")
  const projectName = useServerNames(ORGANISATION_MODULE, "project")
  if (!reads) return null
  return (
    <>
      <h3 className="text-sm font-semibold">Bales</h3>
      <ReadRows
        read={bales}
        label="Reading the bales standing here…"
        empty="No bale stands here."
        testId="transfer-station-bales"
        line={(row) => (
          <div className="flex items-center justify-between gap-3">
            <span className="font-medium">
              {gradeName(row.gradeId)} · {projectName(row.projectId)}
            </span>
            <span className="text-muted-foreground">{commodityStockLine(row)}</span>
          </div>
        )}
      />
    </>
  )
}
