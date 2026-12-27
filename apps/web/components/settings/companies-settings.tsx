"use client"

// Settings › Company & projects for a Platform Operator (ADR-0015): every
// Company in a table, "Add company" with its primary administrator, and each
// company opened as a page of its own, its information and its projects, where
// a project is added, the first one too, and edited in the same dialog the company's own pane uses. A company's administrator is
// e-mailed an invitation as the company is added (ADR-0017); until they have
// signed in, its information offers the invitation again and its link. Read and written through
// `/platform/companies` (lib/api/platform-companies.ts), never the record
// store, which holds the signed-in person's company alone; a write to that
// company has the store and `/me` read again, so its pickers follow.

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Copy, EnvelopeSimple, MagnifyingGlass, PencilSimple, Plus } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import { PillTab, PillTabsList, RecordPageHeader } from "@/components/page-layout"
import { useApiClient, useApiSession, useApiSessionIdentity } from "@/components/platform/api-session-store"
import { useBusinessRecordStore } from "@/components/platform/business-record-store"
import { ProjectDialog, ProjectsTable } from "@/components/settings/company-projects-settings"
import { AssetPanelShell, DialogSection, EmptyRow, Field, RecordsSection } from "@/components/settings/settings-pane-kit"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusBadge } from "@/components/ui/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TablePagination, useTablePagination } from "@/components/ui/table-pagination"
import { Tabs } from "@/components/ui/tabs"
import { invitationLinkOf } from "@/lib/api/landing"
import { addCompany, addCompanyProject, changeCompany, changeCompanyProject, listCompanies, listCompanyProjects, makeCompanyInvitationLink, sendCompanyInvitation } from "@/lib/api/platform-companies"
import { failureSentence, isUnanswered, problemOfError, problemSentence } from "@/lib/api/problem"
import { languageName, NOTHING_RESOLVED, recordFrom } from "@/lib/api/records/adapter"
import { projectAdapter } from "@/lib/api/records/organisation"
import type { BusinessRecord } from "@/lib/data/business-modules"
import {
  companyCreateOf,
  companyDraftRefusals,
  companyMatches,
  companyPatchOf,
  identityRefusals,
  newCompanyDraft,
  type CompanyDraft,
  type CompanyIdentityDraft,
} from "@/lib/data/company-settings"
import { ORGANISATION_MODULE } from "@/lib/data/containers"
import { COUNTRY_CODES, countryName } from "@/lib/data/countries"
import { choicesWith, languageChoices } from "@/lib/data/project-choices"
import { isLocalRefusal, statusLabel } from "@/lib/records/fields"
import type { PlatformCompany, PlatformCompanyCreated } from "@waste/contracts/platform"

/** A project's mapping reads nothing beside the project. */
const NO_CONTEXT = { resolve: NOTHING_RESOLVED }

type Read<Row> = { rows: Row[] | null; problem: string | null }

const CompanyStatusBadge = ({ status }: { status: PlatformCompany["status"] }) => <StatusBadge tone={status === "active" ? "success" : "info"}>{statusLabel(status)}</StatusBadge>

export function CompaniesSettings() {
  const client = useApiClient()
  const who = useApiSessionIdentity()?.who
  const [read, setRead] = useState<Read<PlatformCompany>>({ rows: null, problem: null })
  // The company opened, on its projects, or on its information where its invitation was not e-mailed and the link is the way in.
  const [opened, setOpened] = useState<{ id: string; tab: CompanyTab } | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<PlatformCompany | null>(null)
  const ownWrite = useOwnCompanyFollows()

  const load = useCallback(async () => {
    if (client === null) return
    try {
      const rows = await listCompanies(client)
      setRead({ rows: rows.sort((a, b) => a.name.localeCompare(b.name)), problem: null })
    } catch (error) {
      setRead((current) => ({ rows: current.rows, problem: failureSentence(problemOfError(error)) }))
    }
  }, [client])
  // Read once per person: a refreshed token is a new client and no new list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(), [who])

  const open = read.rows?.find((company) => company.id === opened?.id)
  const setOpenId = (id: string | null) => setOpened(id === null ? null : { id, tab: "projects" })

  return (
    <>
      {open === undefined ? (
        <CompaniesTable read={read} onOpen={setOpenId} onEdit={setEditing} onAdd={() => setAdding(true)} />
      ) : (
        <CompanyPage key={open.id} company={open} startOn={opened?.tab ?? "projects"} onBack={() => setOpenId(null)} onEdit={() => setEditing(open)} onProjectsChanged={load} />
      )}
      {adding && (
        <AddCompanyDialog
          onClose={() => setAdding(false)}
          onAdded={({ invitation, ...company }) => {
            setAdding(false)
            setRead((current) => ({ ...current, rows: [...(current.rows ?? []), company].sort((a, b) => a.name.localeCompare(b.name)) }))
            setOpened({ id: company.id, tab: invitation.sent ? "projects" : "information" })
          }}
        />
      )}
      {editing !== null && (
        <EditCompanyDialog
          key={editing.id}
          company={editing}
          onClose={() => setEditing(null)}
          onSaved={(company) => {
            setEditing(null)
            setRead((current) => ({ ...current, rows: (current.rows ?? []).map((row) => (row.id === company.id ? company : row)) }))
            ownWrite(company.id)
          }}
        />
      )}
    </>
  )
}

/** After a write to the signed-in person's own company, the store's organisation rows and `/me` are read again. */
function useOwnCompanyFollows(): (companyId: string) => void {
  const { me, loadMe } = useApiSession()
  const { refreshModule } = useBusinessRecordStore()
  return (companyId) => {
    if (companyId !== me?.company.id) return
    void refreshModule(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)
    void loadMe().catch(() => undefined)
  }
}

function CompaniesTable({ read, onOpen, onEdit, onAdd }: { read: Read<PlatformCompany>; onOpen: (id: string) => void; onEdit: (company: PlatformCompany) => void; onAdd: () => void }) {
  const [query, setQuery] = useState("")
  const all = read.rows ?? []
  const shown = all.filter((company) => companyMatches(company, query))
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(shown)
  return (
    <AssetPanelShell
      toolbar={
        <div className="relative max-w-md">
          <MagnifyingGlass className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search companies" aria-label="Search companies" className="h-8 pl-9 text-sm" />
        </div>
      }
    >
      <RecordsSection
        shown={shown.length}
        total={all.length}
        answered={read.rows !== null}
        actions={
          read.rows === null ? null : (
            <Button size="sm" onClick={onAdd}>
              <Plus className="h-4 w-4" />
              Add company
            </Button>
          )
        }
      >
        <div className="overflow-x-auto">
          <Table className="min-w-[880px]">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Company</TableHead>
                <TableHead>Registration</TableHead>
                <TableHead>Country</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Projects</TableHead>
                <TableHead>Primary administrator</TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.length === 0 ? (
                <EmptyRow colSpan={7} message={read.problem ?? (read.rows === null ? "Reading the companies…" : all.length > 0 ? "No matching companies" : "No companies yet")} narrowed={all.length > 0} />
              ) : (
                pageRows.map((company) => (
                  <TableRow key={company.id} className="cursor-pointer" onClick={() => onOpen(company.id)}>
                    <TableCell>
                      <Button variant="unstyled" className="text-left text-sm font-medium text-foreground hover:underline" onClick={() => onOpen(company.id)}>
                        {company.name}
                      </Button>
                      <p className="text-xs text-muted-foreground">{company.legalName}</p>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{company.registrationNumber}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{countryName(company.country)}</TableCell>
                    <TableCell>
                      <CompanyStatusBadge status={company.status} />
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{company.projectCount}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      <p>{company.primaryAdministrator?.fullName ?? "None"}</p>
                      <p className="text-xs">{company.primaryAdministrator?.email}</p>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={`Edit ${company.name}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          onEdit(company)
                        }}
                      >
                        <PencilSimple className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageCount={pageCount} totalCount={totalCount} onPageChange={setPage} />
      </RecordsSection>
    </AssetPanelShell>
  )
}

type CompanyTab = "projects" | "information"
type ProjectRow = { serverId: string; record: BusinessRecord }
type ProjectDialogState = { mode: "create" } | { mode: "edit"; row: ProjectRow }

function CompanyPage({ company, startOn, onBack, onEdit, onProjectsChanged }: { company: PlatformCompany; startOn: CompanyTab; onBack: () => void; onEdit: () => void; onProjectsChanged: () => Promise<void> }) {
  const client = useApiClient()
  const ownWrite = useOwnCompanyFollows()
  const [tab, setTab] = useState<string>(startOn)
  const [read, setRead] = useState<Read<ProjectRow>>({ rows: null, problem: null })
  const [dialog, setDialog] = useState<ProjectDialogState | null>(null)

  const load = async () => {
    if (client === null) return
    try {
      const projects = await listCompanyProjects(client, company.id)
      const rows = projects.map((project) => ({ serverId: project.id, record: recordFrom(projectAdapter, project, NO_CONTEXT) })).sort((a, b) => a.record.name.localeCompare(b.record.name))
      setRead({ rows, problem: null })
    } catch (error) {
      setRead((current) => ({ rows: current.rows, problem: failureSentence(problemOfError(error)) }))
    }
  }
  // The page is keyed by its company, so its projects are read once as it opens and again after a write.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(), [])

  const write = async (record: BusinessRecord): Promise<boolean> => {
    if (client === null || dialog === null) return false
    const body = dialog.mode === "create" ? projectAdapter.toCreateBody?.(record, NO_CONTEXT) : projectAdapter.toPatchBody?.(dialog.row.record, record, NO_CONTEXT)
    if (isLocalRefusal(body)) {
      toast.error(body.message)
      return false
    }
    try {
      // An edit that moved nothing sends nothing.
      if (dialog.mode === "create") await addCompanyProject(client, company.id, body)
      else if (body !== null && body !== undefined && Object.keys(body).length > 0) await changeCompanyProject(client, company.id, dialog.row.serverId, body)
    } catch (error) {
      toast.error(failureSentence(problemOfError(error)))
      return false
    }
    void load()
    void onProjectsChanged()
    ownWrite(company.id)
    return true
  }

  const records = read.rows?.map((row) => row.record) ?? []
  const information: [string, ReactNode][] = [
    ["Name", company.name],
    ["Legal name", company.legalName],
    ["Registration number", company.registrationNumber],
    ["Country", countryName(company.country)],
    ["Language", company.language === null ? "Not set" : languageName(company.language)],
    ["Projects", company.projectCount],
    ["Primary administrator", company.primaryAdministrator?.fullName ?? "None"],
    ["Administrator's e-mail", company.primaryAdministrator?.email ?? "None"],
    ["Administrator's account", company.primaryAdministrator === null ? "None" : statusLabel(company.primaryAdministrator.status)],
  ]

  return (
    <AssetPanelShell
      header={<RecordPageHeader backLabel="Back to companies" onBack={onBack} name={company.name} badge={<CompanyStatusBadge status={company.status} />} line={company.legalName} />}
      tabs={
        <Tabs value={tab} onValueChange={setTab}>
          <PillTabsList>
            <PillTab value="projects">Projects</PillTab>
            <PillTab value="information">Company information</PillTab>
          </PillTabsList>
        </Tabs>
      }
    >
      {tab === "information" ? (
        <section className="rounded-xl border border-border/60" aria-labelledby="company-information-heading">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 id="company-information-heading" className="text-sm font-semibold text-foreground">
              Company information
            </h2>
            <Button size="sm" variant="outline" onClick={onEdit}>
              <PencilSimple className="h-4 w-4" />
              Edit company
            </Button>
          </div>
          <dl className="grid gap-4 px-4 py-4 sm:grid-cols-2 lg:grid-cols-4">
            {information.map(([label, value]) => (
              <div key={label} className="grid gap-1">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words text-sm font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          {company.primaryAdministrator?.status === "invited" && <AdministratorInvitation companyId={company.id} administrator={company.primaryAdministrator} />}
        </section>
      ) : (
        <ProjectsTable
          projects={records}
          answered={read.rows !== null}
          emptyMessage={read.problem ?? (read.rows === null ? "Reading the projects…" : "No projects yet.")}
          onAdd={read.rows === null ? undefined : () => setDialog({ mode: "create" })}
          onEdit={(record) => {
            const row = read.rows?.find((candidate) => candidate.record.id === record.id)
            if (row !== undefined) setDialog({ mode: "edit", row })
          }}
        />
      )}
      {dialog !== null && (
        <ProjectDialog
          key={dialog.mode === "edit" ? dialog.row.serverId : "create"}
          editing={dialog.mode === "edit" ? dialog.row.record : null}
          // A company's holiday lists are its own to name; the one a project rests on still shows.
          holidayLists={[]}
          // Whether the company has a creditor number is the API's to say, as its refusal.
          hasCreditor
          write={(record, done, settled) =>
            void write(record).then((written) => {
              settled()
              if (written) done()
            })
          }
          onClose={() => setDialog(null)}
        />
      )}
    </AssetPanelShell>
  )
}

/**
 * Why an invitation was not sent or its link not made, in the API's own
 * sentence: its 502 and 503 here say what the identity provider answered, or
 * that the deployment holds no key, which "the server could not be reached"
 * would hide. A request the API never answered is still told that way.
 */
function invitationFailure(error: unknown): string {
  const problem = problemOfError(error)
  return isUnanswered(problem) || (problem.status !== 502 && problem.status !== 503) ? failureSentence(problem) : problemSentence(problem)
}

/**
 * What an operator does for an administrator who has not signed in yet
 * (ADR-0017): e-mail the invitation again, or make its link and hand it over
 * where mail is not set up or did not arrive. A refusal is the API's own
 * sentence, which says why the action is unavailable.
 */
function AdministratorInvitation({ companyId, administrator }: { companyId: string; administrator: NonNullable<PlatformCompany["primaryAdministrator"]> }) {
  const client = useApiClient()
  const [busy, setBusy] = useState<"send" | "link" | null>(null)
  const [link, setLink] = useState<string | null>(null)

  const send = async () => {
    if (client === null) return
    setBusy("send")
    try {
      await sendCompanyInvitation(client, companyId)
      // The mail just sent carries the only link that works now.
      setLink(null)
      toast.success(`Invitation sent to ${administrator.email}`)
    } catch (error) {
      toast.error(invitationFailure(error), { duration: 12_000 })
    } finally {
      setBusy(null)
    }
  }

  const copy = async () => {
    if (client === null) return
    setBusy("link")
    try {
      const made = invitationLinkOf(window.location.origin, (await makeCompanyInvitationLink(client, companyId)).tokenHash)
      setLink(made)
      // The link stays on screen below, so a browser that refuses the clipboard loses nothing.
      await navigator.clipboard.writeText(made).then(
        () => toast.success("Invitation link copied"),
        () => toast.message("Invitation link made", { description: "Copy it from the field below." }),
      )
    } catch (error) {
      toast.error(invitationFailure(error), { duration: 12_000 })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="grid gap-3 border-t border-border px-4 py-4" role="group" aria-label="Administrator's invitation">
      <p className="text-sm text-muted-foreground">
        {administrator.fullName} has not signed in yet. The invitation lets them choose a password; a link works once, and a newer invitation or link ends the one before it.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void send()}>
          <EnvelopeSimple className="h-4 w-4" />
          Send invitation again
        </Button>
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void copy()}>
          <Copy className="h-4 w-4" />
          Copy invitation link
        </Button>
      </div>
      {link !== null && <Input readOnly value={link} aria-label="Invitation link" className="h-8 font-mono text-xs" onFocus={(event) => event.target.select()} />}
    </div>
  )
}

function TextField({ label, value, refusal, onChange, ...input }: { label: string; value: string; refusal: string | undefined; onChange: (value: string) => void; placeholder?: string; type?: string; note?: string }) {
  const { note, ...rest } = input
  return (
    <Field label={label} required note={note}>
      <Input aria-label={label} value={value} aria-invalid={refusal !== undefined} onChange={(event) => onChange(event.target.value)} {...rest} />
      {refusal !== undefined && <p className="text-xs text-destructive-foreground">{refusal}</p>}
    </Field>
  )
}

/** The company's language: the languages a project's is chosen from, and the one it holds. */
function LanguageField({ value, held = "", refusal, required, onChange }: { value: string; held?: string; refusal?: string; required?: boolean; onChange: (language: string) => void }) {
  const [choices] = useState(() => choicesWith(languageChoices(), held, languageName))
  return (
    <Field label="Language" required={required}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Language" aria-invalid={refusal !== undefined}>
          <SelectValue placeholder="Choose a language" />
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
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

function AddCompanyDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (company: PlatformCompanyCreated) => void }) {
  const client = useApiClient()
  const [draft, setDraft] = useState<CompanyDraft>(newCompanyDraft)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const refusals = companyDraftRefusals(draft)
  const refused = Object.keys(refusals).length > 0
  const set = (change: Partial<CompanyDraft>) => setDraft({ ...draft, ...change })
  const said = (typed: string, refusal: string | undefined) => (tried || typed !== "" ? refusal : undefined)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (refused || client === null) return
    setSaving(true)
    try {
      const company = await addCompany(client, companyCreateOf(draft))
      // The company stands either way; where the mail did not go, its information opens with the link to hand over.
      if (company.invitation.sent) toast.success(`${company.name} added`, { description: `An invitation was e-mailed to ${company.primaryAdministrator?.email ?? draft.administratorEmail}.` })
      else toast.warning(`${company.name} added, and no invitation was e-mailed`, { description: company.invitation.reason ?? undefined, duration: 12_000 })
      onAdded(company)
    } catch (error) {
      toast.error(failureSentence(problemOfError(error)))
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Add company</DialogTitle>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)}>
          <DialogSection title="Company">
            <TextField label="Company name" placeholder="North City Waste" value={draft.name} refusal={said(draft.name, refusals.name)} onChange={(name) => set({ name })} />
            <TextField label="Legal name" placeholder="North City Waste A/S" value={draft.legalName} refusal={said(draft.legalName, refusals.legalName)} onChange={(legalName) => set({ legalName })} />
            <TextField label="Registration number" placeholder="CVR or local organisation number" value={draft.registrationNumber} refusal={said(draft.registrationNumber, refusals.registrationNumber)} onChange={(registrationNumber) => set({ registrationNumber })} />
            <Field label="Country" required>
              <Select value={draft.country} onValueChange={(country) => set({ country })}>
                <SelectTrigger aria-label="Country" aria-invalid={said(draft.country, refusals.country) !== undefined}>
                  <SelectValue placeholder="Choose a country" />
                </SelectTrigger>
                <SelectContent>
                  {[...COUNTRY_CODES]
                    .sort((a, b) => countryName(a).localeCompare(countryName(b)))
                    .map((code) => (
                      <SelectItem key={code} value={code}>
                        {countryName(code)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              {said(draft.country, refusals.country) !== undefined && <p className="text-xs text-destructive-foreground">{refusals.country}</p>}
            </Field>
            <LanguageField required value={draft.language} refusal={said(draft.language, refusals.language)} onChange={(language) => set({ language })} />
          </DialogSection>
          <DialogSection title="Primary administrator">
            <TextField label="Full name" value={draft.administratorName} refusal={said(draft.administratorName, refusals.administratorName)} onChange={(administratorName) => set({ administratorName })} />
            <TextField
              label="E-mail"
              type="email"
              note="An invitation to choose a password is e-mailed to this address."
              value={draft.administratorEmail}
              refusal={said(draft.administratorEmail, refusals.administratorEmail)}
              onChange={(administratorEmail) => set({ administratorEmail })}
            />
          </DialogSection>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || (tried && refused)}>
              Add company
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditCompanyDialog({ company, onClose, onSaved }: { company: PlatformCompany; onClose: () => void; onSaved: (company: PlatformCompany) => void }) {
  const client = useApiClient()
  const [draft, setDraft] = useState<CompanyIdentityDraft>({ name: company.name, legalName: company.legalName, registrationNumber: company.registrationNumber, language: company.language ?? "" })
  const [saving, setSaving] = useState(false)
  const refusals = identityRefusals(draft)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (client === null) return
    const patch = companyPatchOf(company, draft)
    if (patch === null) return onClose()
    setSaving(true)
    try {
      const saved = await changeCompany(client, company.id, patch)
      toast.success(`${saved.name} saved`)
      onSaved(saved)
    } catch (error) {
      toast.error(failureSentence(problemOfError(error)))
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit {company.name}</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <TextField label="Company name" value={draft.name} refusal={refusals.name} onChange={(name) => setDraft({ ...draft, name })} />
          <TextField label="Legal name" value={draft.legalName} refusal={refusals.legalName} onChange={(legalName) => setDraft({ ...draft, legalName })} />
          <TextField label="Registration number" value={draft.registrationNumber} refusal={refusals.registrationNumber} onChange={(registrationNumber) => setDraft({ ...draft, registrationNumber })} />
          <LanguageField required={company.language !== null} value={draft.language} held={company.language ?? ""} onChange={(language) => setDraft({ ...draft, language })} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || Object.keys(refusals).length > 0}>
              Save company
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
