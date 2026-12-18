"use client"
// A ticket's details on the Pilot (Issue #182, slice 8 of #81; #147): the
// case as `GET /tickets/:id` gives it — its fields, its history in recording
// order, the alerts naming it — re-read after every command, patch and
// comment, and the row itself the store's live one, so the list and the
// dialog agree. Each inline row is one door of the API's: priority, kind and
// due are the case's patch while the ticket is open; the status moves by the
// command buttons, each offered where the domain's machine would move the
// ticket (`offersTicketCommand`); the assignee by `assign`; the team (O30 of
// #290) by the patch, among the active teams and None; the links, the words
// and the point by Edit case's patch (#767); the source and the project are
// read-only. A row the person cannot change is plain text, never a button. A
// patch is a line in the history, naming what it moved from what to what. A
// link is the linked row's name with its way there where its module has
// loaded the row, its id chip otherwise.
// The composer writes a comment, an internal note unless said to be the
// customer's. No attachment and no SMS: the pilot has neither (#126).
//
// A ticket lists its sub-tickets (7.10 of #290), the loaded tickets naming
// it as their parent, and an open one offers New sub-ticket: New ticket on
// its project, naming it.
//
// A ticket about a stop shows what the stop recorded (M6 of #293): the
// outcome, when, where, its proofs with their photos and signatures, and the
// reply that quotes them, which Reply with the record writes on the
// customer's thread — the note after it, and the case completed `answered`
// where asked.
import { useState, type ReactNode } from "react"
import { ArrowLeft, ArrowSquareOut, ChatCircleText, CheckCircle, ClockCounterClockwise, LockKey, PaperPlaneTilt, PencilSimple, Truck, X } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useBusinessRecordStore, useModuleRecords, useServerModuleState, useServerResolver, whenSaved } from "@/components/platform/business-record-store"
import { ProofObject } from "@/components/platform/proof-object"
import { useCommandRunner, useRelationPickers, useRowHistory, useServerNames } from "@/components/platform/use-command-support"
import { useProofObjectLinks } from "@/components/platform/use-proof-object-links"
import { useApiSession } from "@/components/platform/api-session-store"
import { useCommandOffered, useIsProviderAccount } from "@/components/platform/provider-account"
import { PATCH_RECORD } from "@/lib/api/provider-commands"
import type { ApiClient } from "@/lib/api/client"
import { mayOn } from "@/lib/modules/grants"
import { moduleKeyOf } from "@/lib/modules/keys"
import { statusLabel, webIdOf } from "@/lib/records/fields"
import { ALERT_PREFIX, ALERTS_MODULE } from "@/lib/api/records/alerts"
import { shownOn } from "@/lib/format/clock"
import { CONTAINERS_MODULE } from "@/lib/data/containers"
import { PICKUPS_MODULE, ROUTES_MODULE } from "@/lib/data/routes"
import { ADD_STOP } from "@/lib/api/records/routes"
import { ASSIGN_TICKET, commentOnTicket, editedLines, ticketPersonName, evidenceOutcome, evidencePlace, evidenceProofLine, offersTicketCommand, REPLY_WITH_EVIDENCE, stopPhotos, ticketDetail, ticketEvidence, TICKET_FIELD_VALUES_KEY, ticketFieldValuesOf, TICKET_LINKS, TICKET_MACHINE_COMMANDS, ticketOpened, type TicketCommandName } from "@/lib/api/records/tickets"
import { ACCESS_MODULE, createTicketRecord, DUE_BEFORE_OCCURRED, dueBeforeOccurred, isOpenTicketStatus, offersSubTicket, replyWithEvidenceForm, subTicketsOf, subTicketValues, TICKET_COMMAND_FORMS, TICKET_EDIT_FORM, TICKET_FORM, TICKET_LINK_KEYS, TICKET_NUMBER_FACT, TICKET_SLA_FACT, type TicketCommandWithForm, ticketKindLabel, TICKETS_MODULE, updateTicketRecord } from "@/lib/data/tickets"
import { isTicketTeamRecord } from "@/lib/api/records/ticket-teams"
import { isTicketTypeRecord, typeLetsRole } from "@/lib/api/records/ticket-types"
import { AGREEMENTS_MODULE } from "@/lib/data/agreements"
import { DRIVERS_MODULE } from "@/lib/data/allocations"
import { workspaceHref } from "@/lib/data/workspace-href"
import type { BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord, ModuleLocation } from "@/lib/data/business-modules"
import { CONTACTS_MODULE, NO_ONE, PROPERTIES_MODULE, SHARED_POINTS_MODULE } from "@/lib/data/properties"
import { TICKET_TEAMS_MODULE } from "@/lib/data/ticket-teams"
import { editFieldsForm, fieldValuesAfterEdit, formValuesOfFields, shownFieldValue, typeFieldsOf } from "@/lib/data/ticket-types"
import { bookableRoutes, bookAStopWaits, bookStopForm, bookStopInput, bookStopValues, offersBookAStop } from "@/lib/data/ticket-stops"
import { A_POINT, mapsHref, POINT_PLACEHOLDER, pointFromText, TICKET_LOCATION_FIELD } from "@/lib/data/ticket-location"
import { cn } from "@/lib/utils"
import { waitingSentence } from "@/lib/api/read-state"
import type { StopEvidence, TicketDetail, TicketEvent } from "@waste/contracts/tickets"
import type { StopTicketKind } from "@waste/domain/resolution/ticket-stops"
import { isAutomationLine } from "@waste/domain/resolution/automation"
import { TICKET_KINDS, TICKET_PRIORITIES, type TicketStatus } from "@waste/domain/resolution/vocabulary"

import { useResolutionPickers, useTicketForm } from "./resolution-pickers"
import { ResolutionCreateDialog } from "./resolution-surfaces"
import { useGrants } from "@/components/platform/use-grants"

const { workspaceId, moduleId } = TICKETS_MODULE

/** The ticket's own read, as a one-row history the dialog reads again after each change. */
const readTicket = (client: ApiClient, serverId: string) => ticketDetail(client, serverId).then((detail): TicketDetail[] => [detail])

/** The ticket's evidence read as one row, null for a ticket whose stop this account does not reach. */
const readEvidence = (client: ApiClient, serverId: string) => ticketEvidence(client, serverId).then((stop): Array<StopEvidence | null> => [stop])
const NO_EVIDENCE = async (): Promise<Array<StopEvidence | null>> => []

const LINK_MODULES: Readonly<Record<string, ModuleLocation>> = {
  routeId: ROUTES_MODULE,
  pickupId: PICKUPS_MODULE,
  containerId: CONTAINERS_MODULE,
  propertyId: PROPERTIES_MODULE,
  sharedCollectionPointId: SHARED_POINTS_MODULE,
  customerId: CONTACTS_MODULE,
  agreementId: AGREEMENTS_MODULE,
  driverId: DRIVERS_MODULE,
  parentTicketId: TICKETS_MODULE,
}

const COMMAND_LABELS: Readonly<Record<TicketCommandName, string>> = {
  assign: "Assign",
  start: "Start",
  wait: "Waiting for customer",
  hold: "Put on hold",
  complete: "Complete",
  reject: "Reject",
  reopen: "Reopen",
}

const COMMAND_DONE: Readonly<Record<TicketCommandName, string>> = {
  assign: "Ticket assigned",
  start: "Ticket started",
  wait: "Ticket waiting for the customer",
  hold: "Ticket on hold",
  complete: "Ticket completed",
  reject: "Ticket rejected",
  reopen: "Ticket reopened",
}

const COMPOSER = {
  internal: { label: "Internal note", hint: "Only the office reads it", placeholder: "Write an internal note…", action: "Add note", done: "Internal note added" },
  customer: { label: "Customer-visible comment", hint: "The customer reads it too", placeholder: "Write a comment the customer reads…", action: "Add comment", done: "Comment added" },
  // A Service Provider's account writes and reads the ticket's service-provider thread alone (#291 slice 23b, C24).
  "service-provider": { label: "Comment to the office", hint: "The office and your team read it", placeholder: "Write a comment to the office…", action: "Add comment", done: "Comment added" },
} as const
type Visibility = keyof typeof COMPOSER
const OFFICE_THREADS: readonly Visibility[] = ["internal", "customer"]
const PROVIDER_THREADS: readonly Visibility[] = ["service-provider"]

function ticketStatusTone(status: string): StatusTone {
  if (/completed/i.test(status)) return "success"
  if (/progress|open/i.test(status)) return "info"
  return "neutral"
}

function ticketPriorityTone(priority: string): StatusTone {
  if (/critical|high/i.test(priority)) return "destructive"
  if (/medium/i.test(priority)) return "warning"
  return "neutral"
}

type Open = { kind: "command"; name: TicketCommandWithForm; values: BusinessFormValues } | { kind: "edit" } | { kind: "fields" } | { kind: "reply" } | { kind: "book" } | { kind: "sub-ticket" }

export function LiveTicketDetailsDialog({ record, onClose }: { record: BusinessRecord; onClose: () => void }) {
  const state = useServerModuleState(workspaceId, moduleId)
  // The row as the store now holds it: a command, a patch or a re-read replaces it, and the dialog shows what the API answered.
  const live = state?.records.find((candidate) => candidate.id === record.id) ?? record
  const ready = state?.status === "ready"
  const { upsertRecord, sendAction, sendCommand, refreshRecord } = useBusinessRecordStore()
  const pickers = useResolutionPickers()
  // Book a stop (O3c of #290): Add stop's pickers, and the routes a stop may still be added to.
  const stopPickers = useRelationPickers()
  const routesState = useServerModuleState(ROUTES_MODULE.workspaceId, ROUTES_MODULE.moduleId)
  const { busy, version, run: send } = useCommandRunner(TICKETS_MODULE, live.id)
  // The comment and the patch answer no command: their own count makes the history read again.
  const [changes, setChanges] = useState(0)
  const reads = useRowHistory(workspaceId, moduleId, live, version + changes, readTicket)
  const userName = useServerNames(ACCESS_MODULE)
  // A person in the history: by the name the API answered the ticket with, which a role that reads no users is told too (QA of the Pilot's demo); else as the users module holds them.
  const personIn = (detail: TicketDetail, serverId: string) => ticketPersonName(detail, serverId) ?? userName(serverId)
  // The teams and the ticket types (#545 of #544) are one module's records, told apart by kind.
  const teams = useModuleRecords(TICKET_TEAMS_MODULE.workspaceId, TICKET_TEAMS_MODULE.moduleId)
  const ticketForm = useTicketForm()
  const aboutAStop = typeof live.submittedValues?.pickupId === "string" && live.submittedValues.pickupId !== ""
  const evidenceRead = useRowHistory(workspaceId, moduleId, live, `${version + changes}:${aboutAStop}`, aboutAStop ? readEvidence : NO_EVIDENCE)
  const evidence = evidenceRead.rows === null ? undefined : evidenceRead.rows[0]
  // The photos and signatures, where a proof names one: signed under the stops' grant, which a role reading tickets may lack.
  const objects = useProofObjectLinks(evidence != null && evidence.proofs.some((proof) => proof.objectKey !== null) ? evidence.pickupId : null, version + changes)
  const alertsState = useServerModuleState(ALERTS_MODULE.workspaceId, ALERTS_MODULE.moduleId)
  const alertWebId = (serverId: string) => [...(alertsState?.serverIds ?? [])].find(([, id]) => id === serverId)?.[0] ?? webIdOf(ALERT_PREFIX, serverId)
  const [open, setOpen] = useState<Open | null>(null)
  const [message, setMessage] = useState("")
  // A provider's account raises and comments on its own thread, and moves no ticket: the office's commands, edits, booking and replies are not offered it (#291 C24).
  const threads = useIsProviderAccount() ? PROVIDER_THREADS : OFFICE_THREADS
  const offeredCommand = useCommandOffered(TICKETS_MODULE)
  const offeredStop = useCommandOffered(ROUTES_MODULE)
  const patches = offeredCommand(PATCH_RECORD)
  const [chosen, setVisibility] = useState<Visibility>("internal")
  const visibility = threads.includes(chosen) ? chosen : threads[0]
  const [sending, setSending] = useState(false)
  const [saving, setSaving] = useState(false)
  // A sub-ticket is a create in this module: the create grant, and the office's alone.
  const { me } = useApiSession()
  const grants = useGrants()
  const resolve = useServerResolver()
  const opensTickets = threads === OFFICE_THREADS && mayOn(grants, moduleKeyOf(workspaceId, moduleId), "create")

  const value = (key: string) => (typeof live.submittedValues?.[key] === "string" ? (live.submittedValues[key] as string) : "")
  const projectId = value("projectId") || live.projectIds?.[0]
  const timezone = pickers.timezoneOf(projectId)
  const status = (value("status") || "open") as TicketStatus
  const label = live.facts[TICKET_NUMBER_FACT] ?? live.name
  const detail = reads.rows?.[0]
  // The ticket's type and its fields' values (#545 of #544): the type as the teams' module holds it, once read.
  const type = teams.records.find((candidate) => candidate.id === value("ticketTypeId") && isTicketTypeRecord(candidate))
  const typeFields = type === undefined ? [] : typeFieldsOf(type)
  const fieldValues = ticketFieldValuesOf(live)
  const formerValues = Object.entries(fieldValues).filter(([key]) => !typeFields.some((field) => field.key === key))
  const offered = ready && !busy && !saving
  // A closed ticket's own fields are refused by the API until it is reopened: its edits are offered while it is open.
  const editable = offered && patches && isOpenTicketStatus(status)
  // A row the person cannot change here is plain text, never a button that does nothing (#767): a closed ticket's, or a role's the patch is not offered to.
  const changeable = patches && isOpenTicketStatus(status)

  const run = (name: TicketCommandName, input?: BusinessFormValues) =>
    send(name, input, (outcome) => {
      setOpen(null)
      toast.success(COMMAND_DONE[name], { description: `${label} is ${outcome.record.status.toLowerCase()}.` })
    })

  /** The reply with the stop's record: a command, since it may complete the case, so the row and its history are read again. */
  const reply = (input: BusinessFormValues) =>
    send(REPLY_WITH_EVIDENCE, input, () => {
      setOpen(null)
      const completed = input.complete === true
      toast.success(completed ? "Reply recorded and ticket completed" : "Reply recorded", { description: completed ? `${label} is answered with the stop's record.` : `The record is on ${label}'s customer thread.` })
    })

  const command = (name: TicketCommandName) => {
    if (name === "start") return run("start")
    const values: BusinessFormValues = name === ASSIGN_TICKET ? { assigneeUserAccountId: value("assigneeUserAccountId") || NO_ONE } : {}
    setOpen({ kind: "command", name, values })
  }

  const save = (values: BusinessFormValues, said: string) => {
    if (saving) return
    setSaving(true)
    whenSaved(
      upsertRecord(workspaceId, moduleId, updateTicketRecord(live, values)),
      () => {
        setOpen(null)
        setChanges((count) => count + 1)
        toast.success(said)
      },
      () => setSaving(false),
    )
  }

  /** Book a stop: the route's Add stop, naming this ticket; the ticket is read back, since it now names the stop. */
  const book = (values: BusinessFormValues) => {
    const { routeId, input } = bookStopInput(values, live.id)
    if (routeId === undefined || saving) return
    setSaving(true)
    void sendCommand(ROUTES_MODULE.workspaceId, ROUTES_MODULE.moduleId, routeId, ADD_STOP, input).then((outcome) => {
      setSaving(false)
      if (outcome.kind !== "done") return
      setOpen(null)
      setChanges((count) => count + 1)
      void refreshRecord(workspaceId, moduleId, live.id)
      toast.success("Stop booked", { description: `${label} is answered by a stop on ${outcome.record.name}; its completion services the ticket.` })
    })
  }

  const comment = () => {
    const body = message.trim()
    if (body === "" || sending) return
    setSending(true)
    void commentOnTicket(sendAction, live.id, { body, visibility }).then((outcome) => {
      setSending(false)
      if (outcome.kind !== "done") return
      setMessage("")
      setVisibility(threads[0])
      setChanges((count) => count + 1)
      toast.success(COMPOSER[visibility].done)
    })
  }

  // A move the type keeps for other roles is not offered: the API would refuse it (#545 of #544).
  const machine = TICKET_MACHINE_COMMANDS.filter((name) => offeredCommand(name) && offersTicketCommand(status, name, label) && typeLetsRole(type, name, me?.role.id, resolve))
  // Book a stop (O3c of #290): on an open ticket a stop answers, once the routes are read.
  const bookable = offeredStop(ADD_STOP) && offersBookAStop(value("kind"), status)
  const bookingWaits = bookAStopWaits(routesState)
  const subTickets = subTicketsOf(state?.records ?? [], live.id)
  const subTicketOffered = opensTickets && offersSubTicket(status)
  const links = TICKET_LINKS.flatMap(([key, , fact]) => {
    const webId = value(key)
    if (webId === "") return []
    const name = live.facts[fact] ?? webId
    // A name the store resolved is a loaded row of a switched module: the way there. An id chip has none yet.
    const module = LINK_MODULES[key]
    return [{ key, fact, name, href: name !== webId && module !== undefined ? workspaceHref(module, webId) : undefined }]
  })

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="h-[calc(100dvh-1rem)] max-h-[980px] w-[calc(100vw-1rem)] max-w-none gap-0 overflow-hidden rounded-2xl p-0 sm:h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:max-w-[1500px]"
      >
        <div className="flex h-full min-h-0 flex-col lg:flex-row">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <header className="flex min-h-[76px] items-center justify-between gap-4 border-b border-border/60 px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label="Back to tickets">
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <DialogTitle className="truncate text-lg font-semibold">{live.name}</DialogTitle>
                    <StatusBadge outlined tone={ticketStatusTone(live.status)} className="rounded-full text-[11px]">
                      {live.status}
                    </StatusBadge>
                  </div>
                  <DialogDescription className="mt-0.5 truncate text-xs sm:text-sm">
                    {label} · {live.facts.Project} · Updated {live.updated.toLowerCase()}
                  </DialogDescription>
                </div>
              </div>
              {patches && (
                <Button type="button" variant="outline" size="sm" disabled={!editable} onClick={() => setOpen({ kind: "edit" })}>
                  <PencilSimple className="h-4 w-4" />
                  <span className="hidden sm:inline">Edit case</span>
                </Button>
              )}
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7 sm:py-7">
              <div className="mx-auto max-w-4xl space-y-6">
                {!ready && <p className="text-sm text-muted-foreground">{waitingSentence("tickets", "the ticket's commands follow")}</p>}
                <article className="rounded-xl border border-border/70 bg-card px-4 py-3.5 shadow-sm">
                  <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">{live.description}</p>
                  {/* The driver's photos from the stop (#781), beside the words that say a photo is attached: signed under the stops' grant, the Evidence below saying why where they cannot be. */}
                  {evidence != null && stopPhotos(evidence).length > 0 && (
                    <ul aria-label="Photos from the stop" className="mt-3 flex flex-wrap gap-3">
                      {stopPhotos(evidence).map((proof) => (
                        <li key={proof.id}>
                          <ProofObject proof={proof} links={objects} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge variant="outline" className="rounded-full font-normal">
                      {live.facts.Kind}
                    </Badge>
                    {/* A ticket with no priority shows no priority chip. */}
                    {(live.facts.Priority ?? "None") === "None" ? null : (
                      <StatusBadge outlined tone={ticketPriorityTone(live.facts.Priority ?? "")} className="rounded-full font-normal">
                        {live.facts.Priority} priority
                      </StatusBadge>
                    )}
                    <Badge variant="outline" className="rounded-full font-normal">
                      Opened via {live.facts["Opened via"]}
                    </Badge>
                  </div>
                </article>

                <section className="space-y-3" aria-label="History">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">History</h3>
                  {reads.problem !== null ? (
                    <p className="text-sm text-destructive">{reads.problem}</p>
                  ) : detail === undefined ? (
                    <p className="text-sm text-muted-foreground">Reading the ticket&apos;s history…</p>
                  ) : (
                    <ol className="space-y-1" data-testid="ticket-history">
                      {detail.events.map((event) => (
                        <HistoryRow
                          key={event.id}
                          event={event}
                          who={event.recordedBy === null ? (isAutomationLine(event.body) ? "Automation" : (live.facts["Opened via"] ?? "The system")) : personIn(detail, event.recordedBy)}
                          assignee={event.assigneeUserAccountId === null ? undefined : personIn(detail, event.assigneeUserAccountId)}
                          at={shownOn(event.recordedAt, timezone)}
                          edits={event.kind === "edited" ? editedLines(event.changes, { nameOf: (id) => detail.names[id] ?? resolve.byServerId(id)?.name, at: (iso) => shownOn(iso, timezone), fieldLabel: (key) => typeFields.find((field) => field.key === key)?.label }) : []}
                        />
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            </div>

            <footer className="border-t border-border/60 bg-background px-4 py-3 sm:px-7 sm:py-4">
              <div className="mx-auto max-w-4xl overflow-hidden rounded-xl border border-border bg-background shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/15">
                <div className={cn("flex items-center gap-2 border-b px-3 py-2", visibility === "internal" ? "border-warning/20 bg-warning/5" : "border-info/20 bg-info/5")}>
                  {visibility === "internal" ? <LockKey className="h-4 w-4 shrink-0 text-warning-foreground" /> : <ChatCircleText className="h-4 w-4 shrink-0 text-info" />}
                  <div className="flex gap-1" role="radiogroup" aria-label="Who reads it">
                    {threads.map((mode) => (
                      <Button key={mode} type="button" role="radio" aria-checked={visibility === mode} size="sm" variant={visibility === mode ? "secondary" : "ghost"} className="h-7 text-xs" onClick={() => setVisibility(mode)}>
                        {COMPOSER[mode].label}
                      </Button>
                    ))}
                  </div>
                  <span className="ml-auto hidden text-[11px] text-muted-foreground sm:inline">{COMPOSER[visibility].hint}</span>
                </div>
                <Textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                      event.preventDefault()
                      comment()
                    }
                  }}
                  placeholder={COMPOSER[visibility].placeholder}
                  aria-label={COMPOSER[visibility].label}
                  className="min-h-20 resize-none rounded-none border-0 px-4 py-3 shadow-none focus-visible:ring-0"
                />
                <div className="flex justify-end border-t border-border/60 px-2 py-2">
                  <Button type="button" size="sm" disabled={!ready || sending || message.trim() === ""} onClick={comment}>
                    <PaperPlaneTilt className="h-4 w-4" weight="fill" />
                    {COMPOSER[visibility].action}
                  </Button>
                </div>
              </div>
            </footer>
          </section>

          <aside className="flex h-[45%] min-h-0 w-full shrink-0 flex-col border-t border-border/60 bg-muted/20 lg:h-auto lg:w-[34%] lg:min-w-[420px] lg:border-l lg:border-t-0">
            <div className="flex min-h-[76px] items-center justify-between border-b border-border/60 px-4 sm:px-5">
              <h2 className="text-sm font-semibold">Details</h2>
              <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close ticket details">
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
              <section className="space-y-3" data-testid="ticket-commands">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Status</h3>
                <div className="flex flex-wrap gap-2">
                  {machine.map((name) => (
                    <Button key={name} type="button" variant="outline" size="sm" disabled={!offered} onClick={() => command(name)}>
                      {COMMAND_LABELS[name]}
                    </Button>
                  ))}
                </div>
              </section>

              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ticket</h3>
                <div className="mt-3 divide-y divide-border/60 border-y border-border/60">
                  <Row label="Number" value={label} />
                  <PickRow label="Priority" value={value("priority")} tokens={TICKET_PRIORITIES} readOnly={!changeable} disabled={!editable} onPick={(token) => save({ priority: token }, "Priority changed")} />
                  <PickRow label="Kind" value={value("kind")} tokens={TICKET_KINDS} labelOf={ticketKindLabel} readOnly={!changeable} disabled={!editable} onPick={(token) => save({ kind: token }, "Kind changed")} />
                  {/* Its type (#545 of #544): moving it moves the kind; a kind picked above moves it to that kind's default. */}
                  <OptionRow label="Type" value={value("ticketTypeId")} shown={live.facts.Type ?? "—"} options={typeOptions(teams.records, value("ticketTypeId"))} readOnly={!changeable || teams.notGranted} disabled={!editable || !teams.ready} onPick={(ticketTypeId) => save({ ticketTypeId }, "Type changed")} />
                  <DueRow value={value("dueAt")} occurredAt={value("occurredAt")} shown={live.facts.Due ?? "None"} readOnly={!changeable} disabled={!editable} onSave={(dueAt) => save({ dueAt }, dueAt === "" ? "Due cleared" : "Due changed")} />
                  {/* What the due date reads as when the ticket was read (O4 of #290): overdue, on track, met or breached. */}
                  {live.facts[TICKET_SLA_FACT] !== undefined && <Row label="SLA" value={live.facts[TICKET_SLA_FACT]} />}
                  <Row label="Occurred" value={live.facts.Occurred ?? ""} />
                  {live.facts.Resolution !== undefined && <Row label="Resolution" value={live.facts.Resolution} />}
                  {live.facts["Charged at"] !== undefined && <Row label="Charged at" value={live.facts["Charged at"]} />}
                  {live.facts["Re-collection route"] !== undefined && <Row label="Re-collection route" value={live.facts["Re-collection route"]} />}
                  {live.facts["Re-collection stop"] !== undefined && <Row label="Re-collection stop" value={live.facts["Re-collection stop"]} />}
                  {live.facts.Closed !== undefined && <Row label="Closed" value={live.facts.Closed} />}
                </div>
              </section>

              {(typeFields.length > 0 || formerValues.length > 0) && (
                <section data-testid="ticket-fields">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Fields</h3>
                    {typeFields.length > 0 && (
                      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={!editable} onClick={() => setOpen({ kind: "fields" })}>
                        Edit fields
                      </Button>
                    )}
                  </div>
                  <div className="mt-3 divide-y divide-border/60 border-y border-border/60">
                    {typeFields.map((field) => (
                      <Row key={field.key} label={field.label} value={shownFieldValue(fieldValues[field.key])} />
                    ))}
                    {/* A value of a field the type no longer has, or of the type it was before: read, never edited here. */}
                    {formerValues.map(([key, held]) => (
                      <Row key={key} label={key} value={`${shownFieldValue(held)} · not a field of the type`} />
                    ))}
                  </div>
                </section>
              )}

              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Assignment</h3>
                <div className="mt-3 divide-y divide-border/60 border-y border-border/60">
                  <Row label="Assignee" value={live.owner}>
                    <span className="flex items-center justify-end gap-2">
                      <span className="truncate">{live.owner}</span>
                      {offeredCommand(ASSIGN_TICKET) && offersTicketCommand(status, ASSIGN_TICKET, label) && (
                        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" aria-label="Change Assignee" disabled={!offered || !pickers.readyFor(TICKET_COMMAND_FORMS.assign)} onClick={() => command(ASSIGN_TICKET)}>
                          Change
                        </Button>
                      )}
                    </span>
                  </Row>
                  <OptionRow
                    label="Team"
                    value={value("teamId") || NO_ONE}
                    shown={live.facts.Team ?? "No team"}
                    options={teamOptions(teams.records.filter(isTicketTeamRecord), value("teamId"))}
                    readOnly={!changeable || teams.notGranted}
                    disabled={!editable || !teams.ready}
                    onPick={(teamId) => save({ teamId }, teamId === NO_ONE ? "Team cleared" : "Ticket handed to the team")}
                  />
                  <Row label="Opened via" value={live.facts["Opened via"] ?? ""} />
                  <Row label="Project" value={live.facts.Project ?? ""} />
                </div>
              </section>

              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">What it is about</h3>
                {/* Where the case is (M12 of #293): fly-tipping's point, which a clearance booked for the ticket drives to. */}
                <div className="mt-3 border-y border-border/60" data-testid="ticket-location">
                  <LocationRow value={value(TICKET_LOCATION_FIELD)} readOnly={!changeable} disabled={!editable} onSave={(location) => save({ [TICKET_LOCATION_FIELD]: location }, location === "" ? "Location cleared" : "Location set")} />
                </div>
                {links.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">Nothing: a case about itself.</p>
                ) : (
                  <div className="mt-3 divide-y divide-border/60 border-y border-border/60" data-testid="ticket-links">
                    {links.map((link) => (
                      <Row key={link.key} label={link.fact} value={link.name}>
                        {link.href === undefined ? (
                          <span className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-xs text-muted-foreground">{link.name}</span>
                        ) : (
                          <Link href={link.href} className="inline-flex items-center gap-1 underline-offset-4 hover:underline">
                            {link.name}
                            <ArrowSquareOut className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </Row>
                    ))}
                  </div>
                )}
              </section>

              {(subTicketOffered || subTickets.length > 0) && (
                <section data-testid="ticket-sub-tickets">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sub-tickets</h3>
                    {subTicketOffered && (
                      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={!offered || !pickers.readyFor(TICKET_FORM)} onClick={() => setOpen({ kind: "sub-ticket" })}>
                        New sub-ticket
                      </Button>
                    )}
                  </div>
                  {subTickets.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">None yet.</p>
                  ) : (
                    <div className="mt-3 divide-y divide-border/60 border-y border-border/60">
                      {subTickets.map((child) => (
                        <Row key={child.id} label={child.facts[TICKET_NUMBER_FACT] ?? "New"} value={child.name}>
                          <Link href={workspaceHref({ workspaceId, moduleId }, child.id)} className="inline-flex min-w-0 items-center gap-1 underline-offset-4 hover:underline">
                            <span className="truncate">{child.name}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">· {child.status}</span>
                          </Link>
                        </Row>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {(bookable || live.facts["Booked stop"] !== undefined) && (
                <section data-testid="ticket-booking">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stop</h3>
                    {bookable && (
                      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={!offered || bookingWaits !== undefined || !stopPickers.readyFor(bookStopForm(value("kind") as StopTicketKind, []))} onClick={() => setOpen({ kind: "book" })}>
                        {value("kind") === "fly-tipping" ? "Book a clearance" : "Book a stop"}
                      </Button>
                    )}
                  </div>
                  {bookable && bookingWaits !== undefined && <p className="mt-2 text-xs text-muted-foreground">{bookingWaits}</p>}
                  {live.facts["Booked stop"] === undefined ? (
                    <p className="mt-3 text-sm text-muted-foreground">No stop is booked to answer it yet.</p>
                  ) : (
                    <div className="mt-3 divide-y divide-border/60 border-y border-border/60">
                      <Row label="Booked route" value={live.facts["Booked route"] ?? ""} />
                      <Row label="Booked stop" value={live.facts["Booked stop"]} />
                    </div>
                  )}
                </section>
              )}

              {aboutAStop && (
                <section data-testid="ticket-evidence">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Evidence</h3>
                    {offeredCommand(REPLY_WITH_EVIDENCE) && (
                      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={!offered || evidence == null} onClick={() => setOpen({ kind: "reply" })}>
                        <ChatCircleText className="h-3.5 w-3.5" />
                        Reply with the record
                      </Button>
                    )}
                  </div>
                  {evidenceRead.problem !== null ? (
                    <p className="mt-3 text-sm text-destructive">{evidenceRead.problem}</p>
                  ) : evidence === undefined ? (
                    <p className="mt-3 text-sm text-muted-foreground">Reading what the stop recorded…</p>
                  ) : evidence === null ? (
                    <p className="mt-3 text-sm text-muted-foreground">The stop is not one this account reaches.</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      <div className="divide-y divide-border/60 border-y border-border/60">
                        <Row label="Outcome" value={evidenceOutcome(evidence)} />
                        <Row label="Recorded" value={evidence.at === null ? "Not yet" : shownOn(evidence.at, timezone)} />
                        <Row label="Where" value={evidencePlace(evidence.location)} />
                      </div>
                      {evidence.answeredByRecord && <p className="text-xs text-muted-foreground">The record answers a missed collection: the driver recorded that the bin was not put out.</p>}
                      {evidence.proofs.length > 0 && (
                        <ul className="space-y-2 text-xs text-muted-foreground" aria-label="Proofs at the stop">
                          {evidence.proofs.map((proof) => (
                            <li key={proof.id}>
                              {evidenceProofLine(proof, timezone)}
                              <ProofObject proof={proof} links={objects} />
                            </li>
                          ))}
                        </ul>
                      )}
                      {objects.problem !== null && <p className="text-xs text-muted-foreground">The photos are not shown: {objects.problem}</p>}
                      <figure className="rounded-lg border border-info/20 bg-info/5 px-3 py-2">
                        <figcaption className="text-[11px] font-medium text-info-foreground">The reply quoting the record</figcaption>
                        <blockquote className="mt-1 text-sm leading-6" data-testid="ticket-evidence-reply">
                          {evidence.reply}
                        </blockquote>
                      </figure>
                    </div>
                  )}
                </section>
              )}

              {detail !== undefined && detail.alerts.length > 0 && (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Alerts</h3>
                  <ul className="mt-3 divide-y divide-border/60 border-y border-border/60 text-sm" data-testid="ticket-alerts">
                    {detail.alerts.map((alert) => (
                      <li key={alert.id} className="flex items-center justify-between gap-2 py-2">
                        <Link href={workspaceHref(ALERTS_MODULE, alertWebId(alert.id))} className="truncate underline-offset-4 hover:underline">
                          {alert.title}
                        </Link>
                        <Badge variant="outline" className="shrink-0 rounded-full text-[11px]">
                          {statusLabel(alert.severity)} · {statusLabel(alert.status)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </aside>
        </div>
      </DialogContent>
      {open?.kind === "command" && (
        <BusinessRecordFormDialog
          schema={TICKET_COMMAND_FORMS[open.name]}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={(values) => run(open.name, values)}
          relationOptions={(field, values) => pickers.options(field, values, projectId, open.values)}
          initialValueOverrides={open.values}
        />
      )}
      {open?.kind === "book" && (
        <BusinessRecordFormDialog
          schema={bookStopForm(value("kind") as StopTicketKind, bookableRoutes(routesState?.records ?? [], projectId))}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={book}
          relationOptions={(field, values) => stopPickers.options(field, values, projectId)}
          initialValueOverrides={bookStopValues(live)}
        />
      )}
      {open?.kind === "sub-ticket" && (
        <ResolutionCreateDialog
          module={TICKETS_MODULE}
          schema={ticketForm}
          pickers={pickers}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          initial={subTicketValues(live)}
          make={(values, now) => createTicketRecord(values, { now })}
          created={ticketOpened}
        />
      )}
      {open?.kind === "fields" && type !== undefined && (
        <BusinessRecordFormDialog
          schema={editFieldsForm(type)}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={(values) => save({ [TICKET_FIELD_VALUES_KEY]: JSON.stringify(fieldValuesAfterEdit(type, fieldValues, values)) }, "Fields saved")}
          relationOptions={(field) => field.options ?? []}
          initialValueOverrides={formValuesOfFields(type.id, fieldValues)}
        />
      )}
      {open?.kind === "reply" && (
        <BusinessRecordFormDialog schema={replyWithEvidenceForm(isOpenTicketStatus(status))} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={reply} relationOptions={() => []} />
      )}
      {open?.kind === "edit" && (
        <BusinessRecordFormDialog
          schema={TICKET_EDIT_FORM}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={(values) => save(values, "Ticket saved")}
          relationOptions={(field, values) => pickers.options(field, values, projectId)}
          initialValueOverrides={{ subject: value("subject") || live.name, description: value("description") || live.description, [TICKET_LOCATION_FIELD]: value(TICKET_LOCATION_FIELD), ...Object.fromEntries(TICKET_LINK_KEYS.map((key) => [key, value(key) || NO_ONE])) }}
        />
      )}
    </Dialog>
  )
}

/** How the history shows a comment of each thread: the office's internal note, the customer's, and the one the office and the route's provider share (#291 C24). */
const COMMENT_THREADS = {
  internal: { title: "Internal note", badge: "Internal", Icon: LockKey, iconClass: "text-warning-foreground", badgeClass: "border-warning/30 bg-warning/10 text-warning-foreground" },
  customer: { title: "Customer-visible comment", badge: "Customer", Icon: ChatCircleText, iconClass: "text-info", badgeClass: "border-info/30 bg-info/10 text-info-foreground" },
  "service-provider": { title: "Service provider thread", badge: "Service provider", Icon: Truck, iconClass: "text-highlight", badgeClass: "border-highlight/30 bg-highlight/10 text-highlight-foreground" },
} as const

/** A comment's thread by its visibility; one the history does not know reads as the office's own, as it did before the provider's. */
const threadOf = (visibility: string | null): keyof typeof COMMENT_THREADS => (visibility === "customer" || visibility === "service-provider" ? visibility : "internal")

function HistoryRow({ event, who, assignee, at, edits }: { event: TicketEvent; who: string; assignee: string | undefined; at: string; edits: readonly string[] }) {
  const title =
    event.kind === "created"
      ? "Opened"
      : event.kind === "edited"
        ? "Edited"
        : event.kind === "assigned"
          ? assignee === undefined
            ? "Unassigned"
            : `Assigned to ${assignee}`
          : event.kind === "status-changed"
            ? `${statusLabel(event.status)}${event.resolution === null ? "" : ` · ${statusLabel(event.resolution)}`}`
            : COMMENT_THREADS[threadOf(event.visibility)].title
  const isComment = event.kind === "comment"
  const thread = COMMENT_THREADS[threadOf(event.visibility)]
  return (
    <li className="relative flex gap-3 pb-4" data-kind={event.kind}>
      <span className={cn("relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-background", event.kind === "status-changed" && "border-success/30 bg-success/10 text-success")}>
        {isComment ? (
          <thread.Icon className={cn("h-4 w-4", thread.iconClass)} />
        ) : event.kind === "status-changed" ? (
          <CheckCircle className="h-4 w-4" weight="fill" />
        ) : event.kind === "edited" ? (
          <PencilSimple className="h-4 w-4" />
        ) : (
          <ClockCounterClockwise className="h-4 w-4" />
        )}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        {/* A div, not a p: the badge is a div, which a paragraph may not hold. */}
        <div className="text-sm font-medium">
          {title}
          {isComment && (
            <Badge variant="outline" className={cn("ml-2 rounded-full px-2 py-0 text-[10px] font-medium", thread.badgeClass)}>
              {thread.badge}
            </Badge>
          )}
        </div>
        {event.body !== null && (
          <p className={cn("mt-1 whitespace-pre-wrap text-sm leading-6", isComment ? "rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-foreground" : "text-muted-foreground")}>{event.body}</p>
        )}
        {edits.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-sm leading-6 text-muted-foreground" aria-label="What changed">
            {edits.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-[11px] text-muted-foreground">
          {who} · {at}
        </p>
      </div>
    </li>
  )
}

function Row({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3 py-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0 text-right font-medium text-foreground">{children ?? value}</div>
    </div>
  )
}

/** The types a ticket may be moved to (#545 of #544): the active ones, and the one it is of whatever its status, each with its kind. */
function typeOptions(records: readonly BusinessRecord[], current: string): { value: string; label: string }[] {
  return records.filter((record) => isTicketTypeRecord(record) && (record.status === "Active" || record.id === current)).map((record) => ({ value: record.id, label: `${record.name} · ${record.facts.Kind ?? ""}` }))
}

/** The teams a ticket may be handed to: None, the active ones, and the one it waits with whatever its status. */
function teamOptions(records: readonly BusinessRecord[], current: string): { value: string; label: string }[] {
  const offered = records.filter((record) => record.status === "Active" || record.id === current)
  return [{ value: NO_ONE, label: "No team" }, ...offered.map((record) => ({ value: record.id, label: record.name }))]
}

function OptionRow({ label, value, shown, options, readOnly, disabled, onPick }: { label: string; value: string; shown: string; options: readonly { value: string; label: string }[]; readOnly: boolean; disabled: boolean; onPick: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  if (readOnly) return <Row label={label} value={shown} />
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" disabled={disabled} aria-label={`Change ${label}`} variant="unstyled" className="min-h-8 rounded-md px-2 py-1.5 text-right font-medium hover:bg-accent disabled:opacity-60">
            {shown}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="!z-[100] w-56 p-1">
          <div role="listbox" aria-label={label}>
            {options.map((option) => (
              <Button
                key={option.value}
                type="button"
                variant="unstyled"
                role="option"
                aria-selected={option.value === value}
                className={cn("flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent", option.value === value && "font-semibold")}
                onClick={() => {
                  setOpen(false)
                  if (option.value !== value) onPick(option.value)
                }}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

function PickRow({ label, value, tokens, readOnly, disabled, onPick, labelOf = statusLabel }: { label: string; value: string; tokens: readonly string[]; readOnly: boolean; disabled: boolean; onPick: (token: string) => void; labelOf?: (token: string) => string }) {
  const [open, setOpen] = useState(false)
  if (readOnly) return <Row label={label} value={labelOf(value)} />
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" disabled={disabled} aria-label={`Change ${label}`} variant="unstyled" className="min-h-8 rounded-md px-2 py-1.5 text-right font-medium hover:bg-accent disabled:opacity-60">
            {labelOf(value)}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="!z-[100] w-56 p-1">
          <div role="listbox" aria-label={label}>
            {tokens.map((token) => (
              <Button
                key={token}
                type="button"
                variant="unstyled"
                role="option"
                aria-selected={token === value}
                className={cn("flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent", token === value && "font-semibold")}
                onClick={() => {
                  setOpen(false)
                  if (token !== value) onPick(token)
                }}
              >
                {labelOf(token)}
              </Button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

/** The due, changed in place on the project's clock, or cleared. */
function DueRow({ value, occurredAt, shown, readOnly, disabled, onSave }: { value: string; occurredAt: string; shown: string; readOnly: boolean; disabled: boolean; onSave: (dueAt: string) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  // A due before the case occurred is refused at the field, never sent (#728).
  const early = dueBeforeOccurred(draft, occurredAt)
  if (readOnly) return <Row label="Due" value={shown} />
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground">Due</span>
      <Popover
        open={open}
        onOpenChange={(isOpen) => {
          setOpen(isOpen)
          if (isOpen) setDraft(value)
        }}
      >
        <PopoverTrigger asChild>
          <Button type="button" disabled={disabled} aria-label="Change Due" variant="unstyled" className="min-h-8 rounded-md px-2 py-1.5 text-right font-medium hover:bg-accent disabled:opacity-60">
            {shown}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="!z-[100] w-72 space-y-2 p-3">
          <Input type="datetime-local" aria-label="Due" aria-invalid={early || undefined} aria-describedby={early ? "ticket-due-error" : undefined} value={draft} onChange={(event) => setDraft(event.target.value)} />
          {early && (
            <p id="ticket-due-error" className="text-xs text-destructive">
              {DUE_BEFORE_OCCURRED}
            </p>
          )}
          <div className="flex justify-end gap-2">
            {value !== "" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  onSave("")
                }}
              >
                Clear
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={draft === "" || draft === value || early}
              onClick={() => {
                setOpen(false)
                onSave(draft)
              }}
            >
              Save
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

/** The ticket's point (M12 of #293), opened in a maps app and set in place: typed as a map gives it, latitude then longitude, refused before it is sent where it is no point. */
function LocationRow({ value, readOnly, disabled, onSave }: { value: string; readOnly: boolean; disabled: boolean; onSave: (location: string) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const point = pointFromText(value)
  const unreadable = draft.trim() !== "" && pointFromText(draft) === undefined
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground">Location</span>
      <span className="flex items-center justify-end gap-2">
        {point != null && (
          <a href={mapsHref(point)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline-offset-4 hover:underline">
            Open in Maps
            <ArrowSquareOut className="h-3.5 w-3.5" />
          </a>
        )}
        {readOnly ? (
          <span className="px-2 py-1.5 font-medium tabular-nums">{value === "" ? "None" : value}</span>
        ) : (
          <Popover
            open={open}
            onOpenChange={(isOpen) => {
              setOpen(isOpen)
              if (isOpen) setDraft(value)
            }}
          >
            <PopoverTrigger asChild>
              <Button type="button" disabled={disabled} aria-label="Change Location" variant="unstyled" className="min-h-8 rounded-md px-2 py-1.5 text-right font-medium tabular-nums hover:bg-accent disabled:opacity-60">
                {value === "" ? "None" : value}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="!z-[100] w-80 space-y-2 p-3">
              <Input aria-label="Location" placeholder={POINT_PLACEHOLDER} value={draft} onChange={(event) => setDraft(event.target.value)} />
              <p className={cn("text-xs", unreadable ? "text-destructive" : "text-muted-foreground")}>{unreadable ? A_POINT : "Latitude, longitude, as a map gives it."}</p>
              <div className="flex justify-end gap-2">
                {value !== "" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setOpen(false)
                      onSave("")
                    }}
                  >
                    Clear
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={draft.trim() === "" || draft === value || unreadable}
                  onClick={() => {
                    setOpen(false)
                    onSave(draft.trim())
                  }}
                >
                  Save
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        )}
      </span>
    </div>
  )
}
