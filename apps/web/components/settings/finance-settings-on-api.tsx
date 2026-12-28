"use client"

// Settings › Administration › Finance & invoicing on the Pilot (#291 C4): the
// company's invoice identity — the VAT number, the bank account and the FIK
// creditor number an invoice document prints, and its postal address (#291
// C5), the seller's address a Danish invoice must print — and each project's payment
// terms and reference scheme, and whether its hires and jobs are held for
// review before a run invoices them (M14 of #293), with its weighbridge
// tolerance (O9 of #290) for a role that edits the organisation, the one the
// API takes it from, and since #291 C17 each
// project's payment reminders (payment-reminders-section.tsx), read and saved
// through the client at `/projects/:id/dunning-policy`. The first two are rows of `configure.organization`
// (lib/api/records/organisation.ts), written through the store; what is typed
// is judged by the domain's shapes (lib/data/finance-settings.ts) before the
// API is asked. A customer's own terms are its form's, under Customers.

import { rowOpens } from "@/components/platform/row-opens"
import { useState } from "react"
import { useProjectNarrowing } from "@/components/platform/project-choice-store"
import { PencilSimple } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import { PaymentRemindersSection } from "@/components/settings/payment-reminders-section"
import { AssetPanelShell, EmptyRow, RecordsSection } from "@/components/settings/settings-pane-kit"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useBusinessRecordStore, useModuleRecords, whenSaved } from "@/components/platform/business-record-store"
import { useGrants } from "@/components/platform/use-grants"
import { isCompanyRecord } from "@/lib/api/records/organisation"
import type { BusinessRecord } from "@/lib/data/business-modules"
import {
  COMPANY_IDENTITY_FIELDS,
  identityRefusalOf,
  identityValueOf,
  paymentReferenceSchemeLabel,
  paymentTermsRefusalOf,
  weightToleranceRefusalOf,
  type CompanyIdentityKey,
} from "@/lib/data/finance-settings"
import { PAYMENT_REFERENCE_SCHEMES, type PaymentReferenceScheme } from "@waste/domain/finance/vocabulary"
import { writesOn } from "@/lib/modules/grants"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"
import { moduleAnswered, moduleReadSentence } from "@/lib/api/read-state"

const typedOf = (record: BusinessRecord, key: string): string => {
  const value = record.submittedValues?.[key]
  return typeof value === "string" ? value : ""
}

export function FinanceSettingsOnApi() {
  const organisation = useModuleRecords("configure", "organization")
  const company = organisation.records.find(isCompanyRecord) ?? null
  // One row of terms per project, the sidebar switcher's alone once it has chosen one (insight-4); the company's own details stay.
  const narrowing = useProjectNarrowing()
  const projects = narrowing.narrow(organisation.records.filter((record) => !isSoftDeleted(record) && record.id.startsWith("project-")).sort((a, b) => a.name.localeCompare(b.name)))
  const [editing, setEditing] = useState<BusinessRecord | null>(null)

  const emptyMessage = moduleReadSentence(organisation, "projects") ?? "No projects yet."
  const hasCreditor = company !== null && typedOf(company, "fikCreditorNumber") !== ""

  return (
    <AssetPanelShell
      toolbar={null}
    >
      {/* Keyed by what was read: a re-read the store answers starts the form from it. */}
      {company !== null && organisation.ready && <CompanyIdentity key={[...COMPANY_IDENTITY_FIELDS.map((field) => typedOf(company, field.key)), typedOf(company, "postalAddress")].join("|")} company={company} />}
      <RecordsSection shown={projects.length} total={projects.length} answered={moduleAnswered(organisation)} scope={narrowing.label}>
        <div className="overflow-x-auto">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Project</TableHead>
                <TableHead>Payment terms</TableHead>
                <TableHead>Payment reference</TableHead>
                <TableHead>Hires and jobs</TableHead>
                <TableHead>Weight tolerance</TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {!organisation.ready || projects.length === 0 ? (
                <EmptyRow colSpan={6} message={emptyMessage} hint={organisation.notGranted ? organisation.problem?.detail : ""} />
              ) : (
                projects.map((project) => (
                  <TableRow key={project.id} {...rowOpens(() => setEditing(project))}>
                    <TableCell className="text-sm font-medium text-foreground">{project.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{project.facts["Payment terms"]}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{project.facts["Payment reference"]}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{project.facts["Hires and jobs"]}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{project.facts["Weight tolerance"]}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${project.name}'s terms`} onClick={() => setEditing(project)}>
                        <PencilSimple className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </RecordsSection>
      <PaymentRemindersSection />
      {editing !== null && <ProjectTermsDialog project={editing} hasCreditor={hasCreditor} onClose={() => setEditing(null)} />}
    </AssetPanelShell>
  )
}

/** The company's invoice identity, saved whole; a field left blank is none. */
function CompanyIdentity({ company }: { company: BusinessRecord }) {
  const { upsertRecord } = useBusinessRecordStore()
  const [values, setValues] = useState<Record<CompanyIdentityKey, string>>(() => Object.fromEntries(COMPANY_IDENTITY_FIELDS.map((field) => [field.key, typedOf(company, field.key)])) as Record<CompanyIdentityKey, string>)
  const [postalAddress, setPostalAddress] = useState(() => typedOf(company, "postalAddress"))
  const [saving, setSaving] = useState(false)
  const refusals = Object.fromEntries(COMPANY_IDENTITY_FIELDS.map((field) => [field.key, identityRefusalOf(field.key, values[field.key])]))
  const refused = Object.values(refusals).some((refusal) => refusal !== null)

  const save = () => {
    const submittedValues = { ...company.submittedValues }
    for (const field of COMPANY_IDENTITY_FIELDS) {
      const value = identityValueOf(values[field.key])
      if (value === null) delete submittedValues[field.key]
      else submittedValues[field.key] = value
    }
    const address = postalAddress
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .join("\n")
    if (address === "") delete submittedValues.postalAddress
    else submittedValues.postalAddress = address
    setSaving(true)
    whenSaved(
      upsertRecord("configure", "organization", { ...company, submittedValues }),
      () => toast.success("Invoice identity saved", { description: `${company.name}'s invoices print it from their next document.` }),
      () => setSaving(false),
    )
  }

  return (
    <section className="rounded-xl border border-border/60">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">Invoice identity</h2>
      </div>
      <form
        className="grid gap-4 px-4 py-4 md:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!refused) save()
        }}
      >
        {COMPANY_IDENTITY_FIELDS.map((field) => (
          <div key={field.key} className="grid gap-1.5">
            <Label htmlFor={`finance-${field.key}`}>{field.label}</Label>
            <Input
              id={`finance-${field.key}`}
              value={values[field.key]}
              placeholder={field.example}
              aria-invalid={refusals[field.key] !== null}
              onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
            />
            {refusals[field.key] !== null && <p className="text-xs text-destructive-foreground">{refusals[field.key]}</p>}
          </div>
        ))}
        <div className="grid gap-1.5 md:col-span-2">
          <Label htmlFor="finance-postalAddress">Postal address</Label>
          <Textarea id="finance-postalAddress" rows={3} value={postalAddress} placeholder={"Havnegade 4\n2100 København Ø"} onChange={(event) => setPostalAddress(event.target.value)} />
        </div>
        <div className="md:col-span-2 flex justify-end">
          <Button type="submit" size="sm" disabled={saving || refused}>
            Save identity
          </Button>
        </div>
      </form>
    </section>
  )
}

/**
 * One project's terms, reference scheme and hold for review; a FIK scheme
 * waits for the company's creditor number. Its weighbridge tolerance is asked
 * of a role that edits the organisation: the API refuses it from one with
 * `configure.finance` alone.
 */
function ProjectTermsDialog({ project, hasCreditor, onClose }: { project: BusinessRecord; hasCreditor: boolean; onClose: () => void }) {
  const { upsertRecord } = useBusinessRecordStore()
  const [terms, setTerms] = useState(() => typedOf(project, "paymentTermsDays"))
  const [scheme, setScheme] = useState<PaymentReferenceScheme>(() => PAYMENT_REFERENCE_SCHEMES.find((candidate) => candidate === typedOf(project, "paymentReferenceScheme")) ?? "none")
  const [held, setHeld] = useState(() => project.submittedValues?.holdForReview === true)
  const [tolerance, setTolerance] = useState(() => typedOf(project, "weightTolerancePercent"))
  const [saving, setSaving] = useState(false)
  const setsTolerance = writesOn(useGrants(), "configure.organization").edit
  const refusal = paymentTermsRefusalOf(terms)
  const toleranceRefusal = setsTolerance ? weightToleranceRefusalOf(tolerance) : null
  const refused = refusal !== null || toleranceRefusal !== null

  const save = () => {
    setSaving(true)
    whenSaved(
      upsertRecord("configure", "organization", { ...project, submittedValues: { ...project.submittedValues, paymentTermsDays: terms.trim(), paymentReferenceScheme: scheme, holdForReview: held, ...(setsTolerance ? { weightTolerancePercent: tolerance.trim() } : {}) } }),
      () => {
        onClose()
        toast.success("Terms saved", { description: `${project.name}'s next invoices follow them.` })
      },
      () => setSaving(false),
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{project.name}&apos;s terms</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!refused) save()
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="finance-project-terms">Payment terms (days)</Label>
            <Input id="finance-project-terms" inputMode="numeric" value={terms} aria-invalid={refusal !== null} onChange={(event) => setTerms(event.target.value)} />
            {refusal !== null && <p className="text-xs text-destructive-foreground">{refusal}</p>}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="finance-project-scheme">Payment reference</Label>
            <Select value={scheme} onValueChange={(value) => setScheme(value as PaymentReferenceScheme)}>
              <SelectTrigger id="finance-project-scheme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_REFERENCE_SCHEMES.map((candidate) => (
                  <SelectItem key={candidate} value={candidate} disabled={candidate !== "none" && !hasCreditor}>
                    {paymentReferenceSchemeLabel(candidate)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!hasCreditor && <p className="text-xs text-muted-foreground">Set the company&apos;s FIK creditor number above to use a FIK scheme.</p>}
          </div>
          <div className="flex items-start justify-between gap-4">
            <div className="grid gap-1">
              <Label htmlFor="finance-project-hold">Hold hires and jobs for review</Label>
            </div>
            <Switch id="finance-project-hold" checked={held} onCheckedChange={setHeld} />
          </div>
          {setsTolerance && (
            <div className="grid gap-1.5">
              <Label htmlFor="finance-project-tolerance">Weight tolerance (%)</Label>
              <Input id="finance-project-tolerance" inputMode="numeric" value={tolerance} aria-invalid={toleranceRefusal !== null} onChange={(event) => setTolerance(event.target.value)} />
              {toleranceRefusal !== null ? (
                <p className="text-xs text-destructive-foreground">{toleranceRefusal}</p>
              ) : (
                <p className="text-xs text-muted-foreground">How far a weighbridge&apos;s net may differ from what the stops weighed on board.</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || refused}>
              Save terms
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
