"use client"

// Settings › Operations › Counting rules (#547 of #544): the company's rules
// counting the completed emptyings at each property over a month, a quarter
// or a year, and opening one ticket of a chosen type, waiting with a chosen
// team, on a property whose count reaches the limit — read from and written
// to `/counting-rules` under `configure.templates`, as the Ticket SLA's pane
// reads its set. A rule is made inactive and may be simulated over past
// emptyings before it is switched on (`POST /counting-rules/simulation`): the
// properties that would have received a ticket, and when. The pickers offer
// the API's own lists by server id — the active ticket types and teams, the
// fractions and container types — and a retired type or team a rule names
// still reads by its name; the rows and bodies are
// lib/data/counting-rules.ts's. Offered on the Pilot alone.

import { rowOpens } from "@/components/platform/row-opens"
import { useState, type ReactNode } from "react"
import { Calculator, FloppyDisk, PencilSimple, Plus, Trash } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import type { CountingRule, CountingSimulation } from "@waste/contracts/counting-rules"
import type { ContainerType, WasteFraction } from "@waste/contracts/catalogue"
import type { Team } from "@waste/contracts/ticket-teams"
import { todayIso } from "@waste/domain/planning/recurrence"
import { useReport } from "@/components/platform/use-report"
import { useTicketTypeChoices } from "@/components/settings/use-ticket-type-choices"
import { AssetPanelShell, EmptyRow, RecordsSection } from "@/components/settings/settings-pane-kit"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Parts } from "@/components/ui/parts"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusBadge } from "@/components/ui/status-badge"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApiClient, useApiSession } from "@/components/platform/api-session-store"
import { create, listAll, patch, post, remove } from "@/lib/api/client"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { accessUnknownSentence } from "@/lib/api/session"
import { unknownTypeName, type TypeChoice } from "@/lib/data/ticket-scope"
import { readSentence } from "@/lib/api/read-state"
import { useGrants } from "@/components/platform/use-grants"
import {
  COUNTING_PERIOD_OPTIONS,
  countingRuleBodyOf,
  countingRuleDraftOf,
  countingRulePatchOf,
  countingRuleSentence,
  countingRulesAccessOf,
  EVERY,
  isCountingRuleRefusal,
  NO_TEAM_YET,
  simulatedPeriod,
  SIMULATION_WINDOWS,
  simulationBodyOf,
  simulationSentence,
  simulationWindowOf,
  type CountingRuleDraft,
  type CountingRuleRefusal,
} from "@/lib/data/counting-rules"
import type { CountingPeriod } from "@waste/domain/resolution/vocabulary"

/** What the pickers offer and the table names a rule's references by: each by server id. The types are the Tickets tabs' own read (`useTicketTypeChoices`). */
/** `teamsRead` says the teams were answered, none among them or not, rather than refused or lost on the way. */
type Choices = { types: readonly TypeChoice[]; teams: readonly Team[]; teamsRead: boolean; fractions: readonly WasteFraction[]; containerTypes: readonly ContainerType[] }

const NO_CHOICES: Omit<Choices, "types"> = { teams: [], teamsRead: false, fractions: [], containerTypes: [] }

/** The name of a reference among the choices, or its id where no list the role reads holds it. */
const nameIn = (rows: readonly { id: string; name: string }[], id: string | null): string | null => (id === null ? null : (rows.find((row) => row.id === id)?.name ?? id))

/** The lists a rule picks from, each read under its own grant: a list the role may not read offers nothing, and a rule's reference reads as its id. */
async function choicesOf(client: Parameters<typeof listAll>[0]): Promise<Omit<Choices, "types">> {
  const settle = async <T,>(read: Promise<T[]>): Promise<T[]> => read.catch(() => [])
  const [teams, fractions, containerTypes] = await Promise.all([
    listAll<Team>(client, "/teams").then(
      (rows) => ({ rows, read: true }),
      () => ({ rows: [] as Team[], read: false }),
    ),
    settle(listAll<WasteFraction>(client, "/waste-fractions")),
    settle(listAll<ContainerType>(client, "/container-types")),
  ])
  return { teams: teams.rows, teamsRead: teams.read, fractions, containerTypes }
}

/** The pane, a tab of Settings › Tickets (#548 of #544): `tabs` is the page's tab strip, drawn in this pane's header; `onOpenTeams` opens Settings › Users & roles at its Teams tab, where a rule's team is added. */
export function CountingRulesSettings({ tabs, onOpenTeams }: { tabs?: ReactNode; onOpenTeams?: () => void } = {}) {
  const client = useApiClient()
  const session = useApiSession()
  const access = countingRulesAccessOf(useGrants())
  // Read again after every write: the key carries how many there have been.
  const [writes, setWrites] = useState(0)
  const rules = useReport<CountingRule[]>(access.view ? `counting-rules:${writes}` : null, (asking) => listAll<CountingRule>(asking, "/counting-rules"))
  const read = useReport<Omit<Choices, "types">>(access.view ? "counting-rule-choices" : null, choicesOf)
  const types = useTicketTypeChoices(access.view)
  const choices: Choices = { ...(read.report ?? NO_CHOICES), types: types === null || types === "failed" ? [] : types }
  // A rule's type the list does not hold reads as the other Tickets tabs say it: being read, not shown to the role, or not read.
  const typeNameOf = (id: string | null) => (id === null ? null : (choices.types.find((type) => type.id === id)?.name ?? unknownTypeName(types)))
  // Told once the teams are answered with no active one, never while they are read or where the read failed: a rule's tickets wait with a team, and the company has none to pick.
  const noTeam = read.report !== null && read.report.teamsRead && offered(read.report.teams).length === 0
  const [editing, setEditing] = useState<CountingRule | "new" | null>(null)
  const rows = rules.report ?? []

  // Until `/me` answers, the grants are unknown: never said to be the role's.
  // A count only once the setting has answered: a zero before then is no answer (#655).
  const answered = accessUnknownSentence(session) === null && access.view && !rules.problem && rules.report !== null
  const emptyMessage = accessUnknownSentence(session) ?? readSentence({ viewed: access.view, problem: rules.problem && problemSentence(rules.problem), answered: rules.report !== null }, "counting rules") ?? "No counting rule yet."

  return (
    <AssetPanelShell
      tabs={tabs}
      title="Counting rules"
      description="Count the emptyings at each property over a month, a quarter or a year, and open a ticket when a limit is reached."
      toolbar={
        <span className="text-sm text-muted-foreground">
          {rows.length === 0 ? "No rule counts yet." : `${rows.filter((rule) => rule.status === "active").length} of ${rows.length} ${rows.length === 1 ? "rule is" : "rules are"} counting.`}
        </span>
      }
    >
      <RecordsSection
        shown={rows.length}
        total={rows.length}
        answered={answered}
        actions={
          <Button size="sm" disabled={!access.create || client === null} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" weight="bold" />
            Add rule
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Rule</TableHead>
                <TableHead>Counts</TableHead>
                <TableHead>Opens</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <EmptyRow colSpan={5} message={emptyMessage} hint={!access.create || rules.report === null ? "" : noTeam ? "Add a team on the Teams tab of Users & roles first: a rule's tickets wait with one. Then add a rule, simulate it, and switch it on." : "Add a rule, simulate it, then switch it on."} />
              ) : (
                rows.map((rule) => (
                  <TableRow key={rule.id} aria-label={rule.name} {...rowOpens(() => setEditing(rule))}>
                    <TableCell className="font-medium">{rule.name}</TableCell>
                    <TableCell>{countingRuleSentence(rule, { wasteFraction: nameIn(choices.fractions, rule.wasteFractionId), containerType: nameIn(choices.containerTypes, rule.containerTypeId) })}</TableCell>
                    <TableCell>
                      <Parts items={[typeNameOf(rule.ticketTypeId), nameIn(choices.teams, rule.teamId)]} />
                      {rule.notifiesTeam && (
                        <>
                          {" "}
                          <span className="ms-2 text-muted-foreground">team told</span>
                        </>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={rule.status === "active" ? "success" : "neutral"}>{rule.status === "active" ? "Active" : "Inactive"}</StatusBadge>
                    </TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${rule.name}`} onClick={() => setEditing(rule)}>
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
      {editing !== null && client !== null && (
        <CountingRuleDialog
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? undefined : editing}
          choices={choices}
          typeNameOf={typeNameOf}
          noTeam={noTeam}
          onOpenTeams={onOpenTeams}
          access={access}
          client={client}
          onClose={() => setEditing(null)}
          onWritten={() => setWrites((count) => count + 1)}
        />
      )}
    </AssetPanelShell>
  )
}

/** The rows a picker offers a new reference: the active ones, where a list has a status (a status gates a new reference). */
const offered = <Row extends { id: string; name: string; status?: string }>(rows: readonly Row[]): readonly Row[] => rows.filter((row) => row.status === undefined || row.status === "active")

/** A select over a list by id, with an "every one" choice where the list may be left open. */
function PickRow({ id, label, value, rows, every, invalid, disabled, onChange, nameOf = (held) => nameIn(rows, held) ?? held }: { id: string; label: string; value: string | null; rows: readonly { id: string; name: string; status?: string }[]; every?: string; invalid?: boolean; disabled?: boolean; onChange: (value: string | null) => void; nameOf?: (held: string) => string }) {
  // The reference the rule holds still reads, retired or not: as the table names it (`nameOf`), its name where the list has it.
  const choices = offered(rows)
  const held = value !== null && !choices.some((row) => row.id === value) ? [...choices, { id: value, name: nameOf(value) }] : choices
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value ?? (every === undefined ? "" : EVERY)} onValueChange={(picked) => onChange(picked === EVERY ? null : picked)} disabled={disabled}>
        <SelectTrigger id={id} aria-label={label} aria-invalid={invalid}>
          <SelectValue placeholder={choices.length === 0 ? "None to pick" : "Pick one"} />
        </SelectTrigger>
        <SelectContent>
          {every !== undefined && <SelectItem value={EVERY}>{every}</SelectItem>}
          {held.map((row) => (
            <SelectItem key={row.id} value={row.id}>
              {row.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function CountingRuleDialog({
  rule,
  choices,
  typeNameOf,
  noTeam,
  onOpenTeams,
  access,
  client,
  onClose,
  onWritten,
}: {
  rule: CountingRule | undefined
  choices: Choices
  typeNameOf: (id: string | null) => string | null
  noTeam: boolean
  onOpenTeams?: () => void
  access: ReturnType<typeof countingRulesAccessOf>
  client: NonNullable<ReturnType<typeof useApiClient>>
  onClose: () => void
  onWritten: () => void
}) {
  const [draft, setDraft] = useState<CountingRuleDraft>(() => countingRuleDraftOf(rule))
  const [refusal, setRefusal] = useState<CountingRuleRefusal | null>(null)
  const [busy, setBusy] = useState(false)
  const [windowMonths, setWindowMonths] = useState<string>(SIMULATION_WINDOWS[0].value)
  const [simulation, setSimulation] = useState<{ period: CountingPeriod; answer: CountingSimulation } | null>(null)
  const may = rule === undefined ? access.create : access.edit
  const change = (values: Partial<CountingRuleDraft>) => {
    setDraft((current) => ({ ...current, ...values }))
    setRefusal(null)
  }
  const failed = (said: string) => (error: unknown) => toast.error(said, { description: problemSentence(problemOfError(error)) })

  const save = () => {
    const body = rule === undefined ? countingRuleBodyOf(draft) : countingRulePatchOf(rule, draft)
    if (body === null) return onClose()
    if (isCountingRuleRefusal(body)) return setRefusal(body)
    setBusy(true)
    const write = rule === undefined ? create<CountingRule>(client, "/counting-rules", body).then((made) => made.body) : patch<CountingRule>(client, `/counting-rules/${rule.id}`, body)
    write
      .then(
        (written) => {
          onWritten()
          onClose()
          toast.success(rule === undefined ? "Counting rule added" : "Counting rule saved", { description: `${written.name} is ${written.status === "active" ? "counting" : "switched off"}.` })
        },
        failed("The counting rule was not saved"),
      )
      .finally(() => setBusy(false))
  }

  const removeRule = () => {
    if (rule === undefined) return
    setBusy(true)
    remove(client, `/counting-rules/${rule.id}`)
      .then(
        () => {
          onWritten()
          onClose()
          toast.success("Counting rule removed", { description: rule.name })
        },
        failed("The counting rule was not removed"),
      )
      .finally(() => setBusy(false))
  }

  const simulate = () => {
    const body = simulationBodyOf(draft, simulationWindowOf(todayIso(), Number(windowMonths)))
    if (isCountingRuleRefusal(body)) return setRefusal(body)
    setBusy(true)
    post<CountingSimulation>(client, "/counting-rules/simulation", body)
      .then((answered) => setSimulation({ period: body.period, answer: answered.body }), failed("The simulation did not run"))
      .finally(() => setBusy(false))
  }

  const refused = (field: keyof CountingRuleDraft) => (refusal?.field === field ? refusal.message : null)
  const said = (field: keyof CountingRuleDraft) => {
    const message = refused(field)
    return message === null ? null : <p className="text-xs text-destructive-foreground">{message}</p>
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl" aria-describedby={undefined}>
        <DialogHeader className="border-b px-6 py-5 pr-12">
          <DialogTitle>{rule === undefined ? "New counting rule" : rule.name}</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="counting-rule-name">Name</Label>
              <Input id="counting-rule-name" value={draft.name} disabled={!may} aria-invalid={refused("name") !== null} onChange={(event) => change({ name: event.target.value })} placeholder="Emptied more than the agreement allows" />
              {said("name")}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="counting-rule-period">Counted over a calendar</Label>
              <Select value={draft.period} onValueChange={(period) => change({ period: period as CountingPeriod })} disabled={!may}>
                <SelectTrigger id="counting-rule-period" aria-label="Counted over a calendar">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COUNTING_PERIOD_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="counting-rule-limit">Limit: emptyings that open a ticket</Label>
              <Input id="counting-rule-limit" inputMode="numeric" value={draft.limit} disabled={!may} aria-invalid={refused("limit") !== null} onChange={(event) => change({ limit: event.target.value })} placeholder="12" />
              {said("limit")}
            </div>
            <PickRow id="counting-rule-fraction" label="Waste fraction" value={draft.wasteFractionId} rows={choices.fractions} every="Every fraction" disabled={!may} onChange={(wasteFractionId) => change({ wasteFractionId })} />
            <PickRow id="counting-rule-container-type" label="Container type" value={draft.containerTypeId} rows={choices.containerTypes} every="Every container type" disabled={!may} onChange={(containerTypeId) => change({ containerTypeId })} />
            <div className="grid gap-1">
              <PickRow id="counting-rule-type" label="Ticket type" value={draft.ticketTypeId} rows={choices.types} nameOf={(held) => typeNameOf(held) ?? held} invalid={refused("ticketTypeId") !== null} disabled={!may} onChange={(ticketTypeId) => change({ ticketTypeId })} />
              {said("ticketTypeId")}
            </div>
            <div className="grid gap-1">
              <PickRow id="counting-rule-team" label="Waits with team" value={draft.teamId} rows={choices.teams} invalid={refused("teamId") !== null} disabled={!may} onChange={(teamId) => change({ teamId })} />
              {said("teamId")}
            </div>
            {/* For a person who may save the rule: a team must come first, and leaving for one closes the rule unsaved, as the button says. */}
            {noTeam && may && draft.teamId === null && (
              <div role="note" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm sm:col-span-2">
                <span className="text-muted-foreground">{NO_TEAM_YET}</span>
                {onOpenTeams !== undefined && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose()
                      onOpenTeams()
                    }}
                  >
                    Close and open Teams
                  </Button>
                )}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={draft.notifiesTeam} disabled={!may} onCheckedChange={(checked) => change({ notifiesTeam: checked === true })} />
              E-mail each member of the team when a ticket opens
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch checked={draft.active} disabled={!may} onCheckedChange={(active) => change({ active })} aria-label="Counting" />
              {draft.active ? "Counting: each emptying from now on is counted" : "Switched off: nothing is counted"}
            </label>
          </div>

          <section className="rounded-md border" aria-label="Simulation">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
              <h3 className="text-sm font-medium">Simulate over past emptyings</h3>
              <div className="flex items-center gap-2">
                <Select value={windowMonths} onValueChange={setWindowMonths}>
                  <SelectTrigger className="h-8 w-48" aria-label="Simulate over">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SIMULATION_WINDOWS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="button" variant="outline" size="sm" disabled={!access.simulate || busy} onClick={simulate}>
                  <Calculator className="h-4 w-4" />
                  Simulate
                </Button>
              </div>
            </header>
            {!access.simulate ? (
              <p className="px-3 py-3 text-xs text-muted-foreground">A simulation reads the stops, which your role does not.</p>
            ) : simulation === null ? null : (
              <div className="space-y-2 px-3 py-3">
                <p className="text-sm">{simulationSentence(simulation.answer)}</p>
                {simulation.answer.shown.length > 0 && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Property</TableHead>
                        <TableHead>Period</TableHead>
                        <TableHead>Reached on</TableHead>
                        <TableHead>Emptyings in the period</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {simulation.answer.shown.map((ticket) => (
                        <TableRow key={`${ticket.propertyId}-${ticket.periodFrom}`}>
                          <TableCell>{ticket.propertyName}</TableCell>
                          <TableCell>{simulatedPeriod(ticket.periodFrom, simulation.period)}</TableCell>
                          <TableCell>{ticket.reachedOn}</TableCell>
                          <TableCell>{ticket.count}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            )}
          </section>
        </div>
        <DialogFooter className="border-t px-6 py-4">
          {rule !== undefined && (
            <Button type="button" variant="ghost" className="mr-auto text-destructive-foreground" disabled={!access.delete || busy} onClick={removeRule}>
              <Trash className="h-4 w-4" />
              Remove rule
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!may || busy} onClick={save}>
            <FloppyDisk className="h-4 w-4" />
            Save rule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
