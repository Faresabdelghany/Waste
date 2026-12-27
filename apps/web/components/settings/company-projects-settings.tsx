"use client"

// Settings › Organization › Company & projects on the Pilot (#744): the
// Company, read-only — a Company is made outside the app
// (`pnpm db:provision-company`), and its invoice identity is Settings ›
// Finance & invoicing's — and its Projects, each an operating scope (a
// municipality, a contract, a region), made through `POST /projects` and
// changed through `PATCH /projects/:id`. Both are rows of
// `configure.organization` (lib/api/records/organisation.ts) written through
// the store, the draft judged first by lib/data/project-settings.ts; a
// refusal is the API's sentence, toasted by the store over the dialog still
// open. Once a project is saved, `/me` is read again, so the project
// pickers that read the person's projects — and the scope the workspace is
// pinned to — have it at once. A Platform Operator (ADR-0015) is shown every
// Company instead (companies-settings.tsx), over the table and the dialog
// this file draws a company's projects with.

import { rowOpens } from "@/components/platform/row-opens"
import { useState } from "react"
import dynamic from "next/dynamic"
import { PencilSimple, Plus } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import { AssetPanelShell, DialogSection, EmptyRow, Field, RecordsSection } from "@/components/settings/settings-pane-kit"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusBadge } from "@/components/ui/status-badge"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApiSession } from "@/components/platform/api-session-store"
import { useBusinessRecordStore, useModuleRecords, whenSaved } from "@/components/platform/business-record-store"
import { useGrants } from "@/components/platform/use-grants"
import { moduleAnswered, moduleReadSentence } from "@/lib/api/read-state"
import { countryName, languageName } from "@/lib/api/records/adapter"
import { isCompanyRecord } from "@/lib/api/records/organisation"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { HOLIDAY_LISTS_MODULE } from "@/lib/data/holiday-lists"
import { ORGANISATION_MODULE } from "@/lib/data/containers"
import { paymentReferenceSchemeLabel } from "@/lib/data/finance-settings"
import { choicesWith, currencyChoices, kindChoices, languageChoices, timezoneChoices, type Choice } from "@/lib/data/project-choices"
import { projectRecordsOf } from "@/lib/data/project-scope"
import {
  newProjectDraft,
  projectDraftOf,
  projectDraftRefusals,
  projectRecordOf,
  type ProjectDraft,
  type ProjectDraftField,
} from "@/lib/data/project-settings"
import { writesOn } from "@/lib/modules/grants"
import { holidayListName, isHolidayListRecord } from "@/lib/prototype/route-schemes/holiday-list-records"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"
import { PROJECT_STATUSES } from "@waste/domain/access/vocabulary"
import { SERVICE_DAY_LABELS, SERVICE_DAYS } from "@waste/domain/days"
import { PAYMENT_REFERENCE_SCHEMES, type PaymentReferenceScheme } from "@waste/domain/finance/vocabulary"
import { statusLabel } from "@/lib/records/fields"

/** What the Select says for a project resting on its weekend alone. */
const NO_LIST = "__none__"

const valueOf = (record: BusinessRecord, key: string): string => {
  const value = record.submittedValues?.[key]
  return typeof value === "string" ? value : ""
}

const CHOSEN_LABELS = { kind: "Kind", timezone: "Timezone", currency: "Currency", language: "Language" } as const

type DialogState = { mode: "create" } | { mode: "edit"; record: BusinessRecord }

const CompaniesSettings = dynamic(() => import("./companies-settings").then((module) => module.CompaniesSettings))

export function CompanyProjectsSettings() {
  const { me } = useApiSession()
  return me?.user.platformOperator === true ? <CompaniesSettings /> : <OwnCompanySettings />
}

function OwnCompanySettings() {
  const { upsertRecord } = useBusinessRecordStore()
  const { loadMe } = useApiSession()
  const organisation = useModuleRecords(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)
  const calendars = useModuleRecords(HOLIDAY_LISTS_MODULE.workspaceId, HOLIDAY_LISTS_MODULE.moduleId)
  const writes = writesOn(useGrants(), "configure.organization")
  const [dialog, setDialog] = useState<DialogState | null>(null)

  const records = organisation.records.filter((record) => !isSoftDeleted(record))
  const company = records.find(isCompanyRecord) ?? null
  const projects = projectRecordsOf(records).sort((a, b) => a.name.localeCompare(b.name))
  const holidayLists = calendars.records
    .filter((record) => isHolidayListRecord(record) && !isSoftDeleted(record))
    .map(holidayListName)
    .sort((a, b) => a.localeCompare(b))
  const emptyMessage = moduleReadSentence(organisation, "projects") ?? "No projects yet."

  return (
    <AssetPanelShell toolbar={null}>
      {company !== null && organisation.ready && <CompanyDetails company={company} />}
      <ProjectsTable
        projects={organisation.ready ? projects : []}
        answered={moduleAnswered(organisation)}
        emptyMessage={emptyMessage}
        emptyHint={organisation.notGranted ? organisation.problem?.detail : ""}
        onAdd={writes.create && organisation.ready ? () => setDialog({ mode: "create" }) : undefined}
        onEdit={writes.edit ? (record) => setDialog({ mode: "edit", record }) : undefined}
      />
      {dialog !== null && (
        <ProjectDialog
          key={dialog.mode === "edit" ? dialog.record.id : "create"}
          editing={dialog.mode === "edit" ? dialog.record : null}
          holidayLists={holidayLists}
          addedHint="It can be picked as a project from now on."
          write={(record, done, settled) =>
            whenSaved(
              upsertRecord(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId, record),
              () => {
                done()
                // The person's projects, which the pickers and the pinned scope read, as they now stand.
                void loadMe().catch(() => undefined)
              },
              settled,
            )
          }
          hasCreditor={company !== null && valueOf(company, "fikCreditorNumber") !== ""}
          onClose={() => setDialog(null)}
        />
      )}
    </AssetPanelShell>
  )
}

/** A company's projects, "New project" and each row's Edit offered where the caller may. */
export function ProjectsTable({
  projects,
  answered,
  emptyMessage,
  emptyHint = "",
  onAdd,
  onEdit,
}: {
  projects: readonly BusinessRecord[]
  answered: boolean
  emptyMessage: string
  emptyHint?: string
  onAdd?: () => void
  onEdit?: (project: BusinessRecord) => void
}) {
  return (
    <RecordsSection
      shown={projects.length}
      total={projects.length}
      answered={answered}
      actions={
        onAdd !== undefined ? (
          <Button size="sm" onClick={onAdd}>
            <Plus className="h-4 w-4" />
            New project
          </Button>
        ) : null
      }
    >
      <div className="overflow-x-auto">
        <Table className="min-w-[880px]">
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead>Project</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Timezone</TableHead>
              <TableHead>Currency</TableHead>
              <TableHead>Language</TableHead>
              <TableHead>Weekend</TableHead>
              <TableHead>Holiday list</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-16" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.length === 0 ? (
              <EmptyRow colSpan={9} message={emptyMessage} hint={emptyHint} />
            ) : (
              projects.map((project) => (
                <TableRow key={project.id} {...rowOpens(onEdit === undefined ? undefined : () => onEdit(project))}>
                  <TableCell className="text-sm font-medium text-foreground">{project.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{valueOf(project, "kind")}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{valueOf(project, "timezone")}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{valueOf(project, "currency")}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{languageName(valueOf(project, "language"))}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{project.facts.Weekend || "None"}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{project.facts["Holiday list"] ?? "None"}</TableCell>
                  <TableCell>
                    <StatusBadge tone={project.status === "Active" ? "success" : "info"}>{project.status}</StatusBadge>
                  </TableCell>
                  <TableCell className="text-right">
                    {onEdit !== undefined && (
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${project.name}`} onClick={() => onEdit(project)}>
                        <PencilSimple className="h-4 w-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </RecordsSection>
  )
}

/** The Company as the API holds it: read here, never written. */
function CompanyDetails({ company }: { company: BusinessRecord }) {
  const details: [string, string][] = [
    ["Name", valueOf(company, "name")],
    ["Legal name", valueOf(company, "legalName") || company.name],
    ["Registration number", valueOf(company, "registrationNumber")],
    ["Country", countryName(valueOf(company, "country"))],
    ["Language", valueOf(company, "language") === "" ? "Not set" : languageName(valueOf(company, "language"))],
    ["Status", company.status],
  ]
  return (
    <section className="rounded-xl border border-border/60" aria-labelledby="company-details-heading">
      <div className="border-b border-border px-4 py-3">
        <h2 id="company-details-heading" className="text-sm font-semibold text-foreground">
          Company
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">The company is set up by the operator. Its invoice identity is set in Finance & invoicing.</p>
      </div>
      <dl className="grid gap-4 px-4 py-4 sm:grid-cols-2 lg:grid-cols-6">
        {details.map(([label, value]) => (
          <div key={label} className="grid gap-1">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm font-medium text-foreground">{value || "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function ProjectDialog({
  editing,
  holidayLists,
  hasCreditor,
  addedHint,
  write,
  onClose,
}: {
  editing: BusinessRecord | null
  holidayLists: readonly string[]
  hasCreditor: boolean
  /** Said under "added", for a project the person can now work in. */
  addedHint?: string
  /** Sends the record as `whenSaved` does: `done` once it is saved, `settled` either way; a refusal is the sender's to say. */
  write: (record: BusinessRecord, done: () => void, settled: () => void) => void
  onClose: () => void
}) {
  // As the dialog opened: what the project holds stays on offer, whatever is picked meanwhile.
  const [kept] = useState<ProjectDraft>(() => (editing === null ? newProjectDraft() : projectDraftOf(editing)))
  const [choices] = useState(() => ({ kinds: kindChoices(), timezones: timezoneChoices(), currencies: currencyChoices(), languages: languageChoices() }))
  const [draft, setDraft] = useState<ProjectDraft>(kept)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const refusals = projectDraftRefusals(draft)
  const refused = Object.keys(refusals).length > 0
  // A list the project rests on that the company's lists, as read, do not name still shows.
  const lists = draft.holidayList !== null && !holidayLists.includes(draft.holidayList) ? [draft.holidayList, ...holidayLists] : holidayLists
  const set = <Key extends keyof ProjectDraft>(key: Key, value: ProjectDraft[Key]) => setDraft({ ...draft, [key]: value })
  const shownRefusal = (field: ProjectDraftField): string | undefined => (tried || draft[field] !== newProjectDraft()[field] ? refusals[field] : undefined)

  const save = () => {
    setTried(true)
    if (refused) return
    const record = projectRecordOf(draft, editing)
    const name = record.name
    setSaving(true)
    write(
      record,
      () => {
        onClose()
        toast.success(editing === null ? `${name} added` : `${name} saved`, { description: editing === null ? addedHint : undefined })
      },
      () => setSaving(false),
    )
  }

  const chosenField = (field: "kind" | "timezone" | "currency" | "language", choices: readonly Choice[], options: { note?: string; labelOf?: (value: string) => string } = {}) => {
    const label = CHOSEN_LABELS[field]
    const refusal = shownRefusal(field)
    return (
      <Field label={label} required note={options.note}>
        <Select value={draft[field]} onValueChange={(value) => set(field, value)}>
          <SelectTrigger aria-label={label} aria-invalid={refusal !== undefined}>
            <SelectValue placeholder={`Choose a ${label.toLowerCase()}`} />
          </SelectTrigger>
          <SelectContent>
            {choicesWith(choices, kept[field], options.labelOf).map((choice) => (
              <SelectItem key={choice.value} value={choice.value}>
                {choice.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {refusal !== undefined && <p className="text-xs text-destructive-foreground">{refusal}</p>}
      </Field>
    )
  }

  const nameRefusal = shownRefusal("name")
  const termsRefusal = shownRefusal("paymentTermsDays")
  const toleranceRefusal = shownRefusal("weightTolerancePercent")

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{editing === null ? "New project" : `Edit ${editing.name}`}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <DialogSection title="Project">
            <Field label="Name" required>
              <Input aria-label="Name" value={draft.name} placeholder="Copenhagen Central" aria-invalid={nameRefusal !== undefined} onChange={(event) => set("name", event.target.value)} />
              {nameRefusal !== undefined && <p className="text-xs text-destructive-foreground">{nameRefusal}</p>}
            </Field>
            {chosenField("kind", choices.kinds)}
            <Field label="Status">
              <Select value={draft.status} onValueChange={(value) => set("status", PROJECT_STATUSES.find((status) => status === value) ?? draft.status)}>
                <SelectTrigger aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECT_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {statusLabel(status)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </DialogSection>
          <DialogSection title="Local context">
            {chosenField("timezone", choices.timezones, { note: "The clock the project's times are shown on." })}
            {chosenField("currency", choices.currencies, { note: "Its prices and invoices are in it." })}
            {chosenField("language", choices.languages, { note: "The language its customers are written to in.", labelOf: languageName })}
          </DialogSection>
          <DialogSection title="Working week">
            <fieldset className="grid gap-2 sm:col-span-2">
              <legend className="mb-2 text-sm font-medium">Weekend</legend>
              <div className="flex flex-wrap gap-4">
                {SERVICE_DAYS.map((day) => (
                  <div key={day} className="flex items-center gap-2">
                    <Checkbox
                      id={`project-weekend-${day}`}
                      checked={draft.weekend.includes(day)}
                      onCheckedChange={(checked) => set("weekend", checked === true ? [...draft.weekend, day] : draft.weekend.filter((rest) => rest !== day))}
                    />
                    <Label htmlFor={`project-weekend-${day}`} className="font-normal">
                      {SERVICE_DAY_LABELS[day]}
                    </Label>
                  </div>
                ))}
              </div>
              {refusals.weekend !== undefined && <p className="text-xs text-destructive-foreground">{refusals.weekend}</p>}
            </fieldset>
            <Field label="Holiday list" note="Without one, the project rests on its weekend only." wide>
              <Select value={draft.holidayList ?? NO_LIST} onValueChange={(value) => set("holidayList", value === NO_LIST ? null : value)}>
                <SelectTrigger aria-label="Holiday list">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_LIST}>No holiday list</SelectItem>
                  {lists.map((list) => (
                    <SelectItem key={list} value={list}>
                      {list}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </DialogSection>
          <DialogSection title="Invoicing and weighing">
            <Field label="Payment terms (days)">
              <Input aria-label="Payment terms (days)" inputMode="numeric" value={draft.paymentTermsDays} aria-invalid={termsRefusal !== undefined} onChange={(event) => set("paymentTermsDays", event.target.value)} />
              {termsRefusal !== undefined && <p className="text-xs text-destructive-foreground">{termsRefusal}</p>}
            </Field>
            <Field label="Payment reference" held={hasCreditor ? undefined : "A FIK scheme needs the company's FIK creditor number, set in Finance & invoicing."}>
              <Select value={draft.paymentReferenceScheme} onValueChange={(value) => set("paymentReferenceScheme", value as PaymentReferenceScheme)}>
                <SelectTrigger aria-label="Payment reference">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_REFERENCE_SCHEMES.map((scheme) => (
                    <SelectItem key={scheme} value={scheme} disabled={scheme !== "none" && !hasCreditor && scheme !== draft.paymentReferenceScheme}>
                      {paymentReferenceSchemeLabel(scheme)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Weight tolerance (%)" note="How far a weighbridge's net may differ from what the stops weighed on board.">
              <Input aria-label="Weight tolerance (%)" inputMode="numeric" value={draft.weightTolerancePercent} aria-invalid={toleranceRefusal !== undefined} onChange={(event) => set("weightTolerancePercent", event.target.value)} />
              {toleranceRefusal !== undefined && <p className="text-xs text-destructive-foreground">{toleranceRefusal}</p>}
            </Field>
            <div className="flex items-start justify-between gap-4">
              <Label htmlFor="project-hold">Hold hires and jobs for review</Label>
              <Switch id="project-hold" checked={draft.holdForReview} onCheckedChange={(checked) => set("holdForReview", checked)} />
            </div>
          </DialogSection>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || (tried && refused)}>
              {editing === null ? "Add project" : "Save project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
