"use client"

// Settings › Commercial › Exception charges (M5 of #293): one project's
// charge rules for Pickup Exceptions at a time — the outcome, reason and code
// a rule governs, how many in its window are free, and the products its
// ladder charges once they are spent — read from and written to the API's
// `/pickup-exception-rules` under the price rows' grants. The products a
// ladder names and the codes a rule narrows to are read beside them, each
// under its own grant; a role without one sees the id. A rule is never
// deleted: it ends on its last day in force, and another starts after it.
// The form and the bodies it becomes are lib/data/pickup-exception-rules.ts'.
// Offered on the Pilot alone.

import { rowOpens } from "@/components/platform/row-opens"
import type { FormEvent } from "react"
import { PencilSimple, Plus, Trash } from "@phosphor-icons/react/dist/ssr"

import type { Product } from "@waste/contracts/catalogue"
import type { ContaminantCode, PickupExceptionRule } from "@waste/contracts/pickup-exceptions"
import { AssetPanelShell, EmptyRow, RecordsSection } from "@/components/settings/settings-pane-kit"
import { ProjectPicker, useProjectSetting } from "@/components/settings/use-project-setting"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { create, listAll, patch } from "@/lib/api/client"
import { problemSentence } from "@/lib/api/problem"
import { dayIn } from "@/lib/format/clock"
import { notShownSentence, readSentence } from "@/lib/api/read-state"
import { useGrants } from "@/components/platform/use-grants"
import { PICKUP_EXCEPTION_LADDER_MAX } from "@waste/domain/execution/pickup-exceptions"
import { lastDayIn } from "@waste/domain/periods"
import {
  allowanceSentence,
  ANY,
  codeOffered,
  isRuleRefusal,
  ladderProductOptions,
  ladderSentence,
  newRuleForm,
  RULE_OUTCOME_OPTIONS,
  RULE_REASON_OPTIONS,
  ruleAccessOf,
  ruleCodeOptions,
  ruleCreateBodyOf,
  ruleFormOf,
  ruleMatchSentence,
  rulePatchBodyOf,
  rulesInOrder,
  withPick,
  type RuleForm,
  type RuleRefusal,
} from "@/lib/data/pickup-exception-rules"

type Read = { rules: PickupExceptionRule[]; products: Product[]; codes: ContaminantCode[] }

/** The dialog open on a new rule or on one of the project's, with the form as edited. */
type Editing = { rule: PickupExceptionRule | null; form: RuleForm }

export function PickupExceptionChargesSettings() {
  const access = ruleAccessOf(useGrants())
  const setting = useProjectSetting<Read, Editing, RuleRefusal>({
    name: "exception-charges",
    readable: access.view,
    read: async (asking, projectId) => {
      const [rules, products, codes] = await Promise.all([
        listAll<PickupExceptionRule>(asking, "/pickup-exception-rules", { projectId }),
        access.products ? listAll<Product>(asking, "/products", { projectId }) : Promise.resolve([]),
        access.codes ? listAll<ContaminantCode>(asking, "/contaminant-codes") : Promise.resolve([]),
      ])
      return { rules, products, codes }
    },
  })
  const { project, shown, draft: editing, refusal, saving } = setting
  const rules = shown === null ? [] : rulesInOrder(shown.rules)
  const productName = (id: string) => shown?.products.find((candidate) => candidate.id === id)?.name ?? id
  const codeName = (id: string) => shown?.codes.find((candidate) => candidate.id === id)?.name ?? id

  const open = (rule: PickupExceptionRule | null) => setting.edit({ rule, form: rule === null ? newRuleForm(dayIn(new Date(), undefined)) : ruleFormOf(rule) })
  const change = (values: Partial<RuleForm>) => editing !== null && setting.edit({ ...editing, form: withPick(editing.form, values) })
  const changeStep = (index: number, id: string) => editing !== null && change({ ladder: editing.form.ladder.map((step, at) => (at === index ? id : step)) })

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (project === null || editing === null) return
    const { rule, form } = editing
    const body = rule === null ? ruleCreateBodyOf(project.id, form) : rulePatchBodyOf(rule, form)
    if (body === null) return setting.discard()
    if (isRuleRefusal(body)) return setting.refuse(body)
    setting.save(
      (client) => (rule === null ? create<PickupExceptionRule>(client, "/pickup-exception-rules", body).then((answer) => answer.body) : patch<PickupExceptionRule>(client, `/pickup-exception-rules/${rule.id}`, body)),
      {
        saved: (written) => ({ title: rule === null ? "Rule added" : "Rule saved", description: `${ruleMatchSentence(written, codeName)}: ${ladderSentence(written.ladder, productName)}.` }),
        failed: rule === null ? "The rule was not added" : "The rule was not saved",
      },
    )
  }

  // A count only once the setting has answered: a zero before then is no answer (#655).
  const answered = access.view && !setting.problem && shown !== null
  const emptyMessage = !access.view
    ? notShownSentence("exception charges")
    : project === null
      ? "No project to charge exceptions in."
      : (readSentence({ problem: setting.problem && problemSentence(setting.problem), answered: shown !== null }, "rules") ?? `${project.name} charges no exceptions: a missed or tagged collection costs the customer nothing.`)

  return (
    <AssetPanelShell
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <ProjectPicker id="exception-charges-project" setting={setting} />
        </div>
      }
    >
      <RecordsSection
        shown={rules.length}
        total={rules.length}
        answered={answered}
        actions={
          <Button size="sm" disabled={!access.create || project === null || shown === null} onClick={() => open(null)}>
            <Plus className="h-4 w-4" weight="bold" />
            Add rule
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Matches</TableHead>
                <TableHead>Free</TableHead>
                <TableHead>Charges</TableHead>
                <TableHead>In force</TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.length === 0 ? (
                <EmptyRow colSpan={5} message={emptyMessage} hint={access.create && shown !== null ? "Add a rule for each exception your tariff charges." : ""} />
              ) : (
                rules.map((rule) => (
                  <TableRow key={rule.id} aria-label={ruleMatchSentence(rule, codeName)} {...rowOpens(access.edit ? () => open(rule) : undefined)}>
                    <TableCell className="font-medium">{ruleMatchSentence(rule, codeName)}</TableCell>
                    <TableCell className="text-muted-foreground">{allowanceSentence(rule)}</TableCell>
                    <TableCell>{ladderSentence(rule.ladder, productName)}</TableCell>
                    <TableCell className="text-muted-foreground">{rule.validTo === null ? `From ${rule.validFrom}` : `${rule.validFrom} to ${lastDayIn(rule.validTo)}`}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${ruleMatchSentence(rule, codeName)}`} disabled={!access.edit} onClick={() => open(rule)}>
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

      <Dialog open={editing !== null} onOpenChange={(next) => !next && !saving && setting.discard()}>
        {/* An edit says why what the rule matches and its start do not move; an add says nothing. */}
        <DialogContent className="sm:max-w-xl" {...(editing === null || editing.rule === null ? { "aria-describedby": undefined } : {})}>
          {editing !== null && shown !== null && project !== null && (
            <RuleDialogForm
              editing={editing}
              refusal={refusal}
              saving={saving}
              products={ladderProductOptions(shown.products, project.id, editing.rule?.ladder ?? [])}
              codes={ruleCodeOptions(shown.codes, editing.rule?.contaminantCodeId ?? null)}
              productName={productName}
              onChange={change}
              onStep={changeStep}
              onCancel={setting.discard}
              onSubmit={save}
            />
          )}
        </DialogContent>
      </Dialog>
    </AssetPanelShell>
  )
}

function RuleDialogForm({
  editing,
  refusal,
  saving,
  products,
  codes,
  productName,
  onChange,
  onStep,
  onCancel,
  onSubmit,
}: {
  editing: Editing
  refusal: RuleRefusal | null
  saving: boolean
  products: readonly Product[]
  codes: readonly ContaminantCode[]
  productName: (id: string) => string
  onChange: (values: Partial<RuleForm>) => void
  onStep: (index: number, id: string) => void
  onCancel: () => void
  onSubmit: (event: FormEvent) => void
}) {
  const { rule, form } = editing
  // The outcome, reason, code and start are the rule's key: an edit moves the rest.
  const keyed = rule !== null
  const message = (field: keyof RuleForm) => (refusal?.field === field ? <p className="text-xs text-destructive-foreground">{refusal.message}</p> : null)
  // A step whose product is not among the options (a role that reads no products) still shows by its id.
  const stepOptions = (id: string) => (id === "" || products.some((candidate) => candidate.id === id) ? products : [...products, { id, name: productName(id) } as Product])

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{keyed ? "Edit rule" : "Add rule"}</DialogTitle>
        {keyed && <DialogDescription>What the rule matches and its start are its own: end it and add another to change them.</DialogDescription>}
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rule-outcome">Outcome</Label>
          <Select value={form.outcome} onValueChange={(outcome) => onChange({ outcome })} disabled={keyed}>
            <SelectTrigger id="rule-outcome">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RULE_OUTCOME_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rule-reason">Reason</Label>
          <Select value={form.reason} onValueChange={(reason) => onChange({ reason })} disabled={keyed || form.outcome === "completed"}>
            <SelectTrigger id="rule-reason" aria-invalid={refusal?.field === "reason"}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RULE_REASON_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {message("reason")}
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="rule-code">Contaminant code</Label>
          <Select value={form.contaminantCodeId} onValueChange={(contaminantCodeId) => onChange({ contaminantCodeId })} disabled={keyed || !codeOffered(form)}>
            <SelectTrigger id="rule-code">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>{form.outcome === "completed" ? "Any code" : "Any code, or none"}</SelectItem>
              {codes.map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rule-free">Free in the window</Label>
          <Input id="rule-free" inputMode="numeric" value={form.freeCount} aria-invalid={refusal?.field === "freeCount"} onChange={(event) => onChange({ freeCount: event.target.value })} />
          {message("freeCount")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rule-window">Window (days)</Label>
          <Input id="rule-window" inputMode="numeric" value={form.windowDays} aria-invalid={refusal?.field === "windowDays"} onChange={(event) => onChange({ windowDays: event.target.value })} />
          {message("windowDays")}
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Charges, by occurrence after the free ones</legend>
        {form.ladder.map((step, index) => (
          <div key={index} className="flex items-center gap-2">
            <span className="w-28 shrink-0 text-sm text-muted-foreground">{index === form.ladder.length - 1 ? (index === 0 ? "Each" : "Then each") : `${index + 1}${["st", "nd", "rd"][index] ?? "th"}`}</span>
            <Select value={step} onValueChange={(id) => onStep(index, id)}>
              <SelectTrigger aria-label={`Step ${index + 1}`} aria-invalid={refusal?.field === "ladder" && (refusal.step === undefined || refusal.step === index)}>
                <SelectValue placeholder="Pick a product" />
              </SelectTrigger>
              <SelectContent>
                {stepOptions(step).map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Remove step ${index + 1}`} disabled={form.ladder.length === 1} onClick={() => onChange({ ladder: form.ladder.filter((_, at) => at !== index) })}>
              <Trash className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" disabled={form.ladder.length >= PICKUP_EXCEPTION_LADDER_MAX} onClick={() => onChange({ ladder: [...form.ladder, ""] })}>
          <Plus className="h-4 w-4" weight="bold" />
          Add step
        </Button>
        {products.length === 0 && <p className="text-xs text-muted-foreground">No product to charge: a step charges one of the project&apos;s active additional services sold per job.</p>}
        {message("ladder")}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rule-from">First day in force</Label>
          <Input id="rule-from" type="date" value={form.validFrom} disabled={keyed} aria-invalid={refusal?.field === "validFrom"} onChange={(event) => onChange({ validFrom: event.target.value })} />
          {message("validFrom")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rule-last-day">Last day in force</Label>
          <Input id="rule-last-day" type="date" value={form.lastDay} aria-invalid={refusal?.field === "lastDay"} onChange={(event) => onChange({ lastDay: event.target.value })} />
          {message("lastDay")}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {keyed ? "Save rule" : "Add rule"}
        </Button>
      </DialogFooter>
    </form>
  )
}
