"use client"

// Settings › Finance & invoicing's payment reminders on the Pilot (#291 C17):
// for the project picked, the reminders an overdue invoice is sent and the
// fee each charges within the legal cap, read from and saved whole to the
// API's `/projects/:id/dunning-policy`. No steps is off. The worker's sweep
// sends them each morning on the project's clock, through the log-only sender
// until a messaging provider is chosen, and charges a fee on the payer's next
// invoice. The rules are lib/data/payment-reminders.ts's.

import Link from "next/link"
import { FloppyDisk, Plus, Trash } from "@phosphor-icons/react/dist/ssr"

import type { Product } from "@waste/contracts/catalogue"
import type { DunningPolicy } from "@waste/contracts/dunning"
import type { MessageTemplate } from "@waste/contracts/messaging"
import { ProjectPicker, useProjectSetting } from "@/components/settings/use-project-setting"
import { useGrants } from "@/components/platform/use-grants"
import { useReport } from "@/components/platform/use-report"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { statusToneClasses } from "@/components/ui/status-badge"
import { cn } from "@/lib/utils"
import { get, listAll, put } from "@/lib/api/client"
import { problemSentence } from "@/lib/api/problem"
import { readSentence } from "@/lib/api/read-state"
import {
  feeCapSentence,
  feeProductOptions,
  isRemindersRefusal,
  mayAddRow,
  NO_FEE_PRODUCT,
  nextRow,
  paymentRemindersAccessOf,
  reminderTemplateOptions,
  remindersMissing,
  remindersBodyOf,
  remindersDraftOf,
  remindersLine,
  type ReminderRow,
  type RemindersDraft,
  type RemindersRefusal,
} from "@/lib/data/payment-reminders"

const REMINDERS_HINT = "What a customer is sent about an invoice still owing past its due day, from which billing template, and the fee each reminder adds to their next invoice. Nothing is sent until a reminder is added."

export function PaymentRemindersSection() {
  const access = paymentRemindersAccessOf(useGrants())
  const setting = useProjectSetting<DunningPolicy, RemindersDraft, RemindersRefusal>({
    name: "dunning-policy",
    readable: access.view,
    read: (asking, projectId) => get<DunningPolicy>(asking, `/projects/${projectId}/dunning-policy`),
  })
  const { project, base, draft, refusal, saving } = setting
  const projectId = project?.id ?? null
  const templates = useReport<MessageTemplate[]>(access.view && projectId !== null ? `reminder-templates:${projectId}` : null, (asking) => listAll<MessageTemplate>(asking, "/message-templates", { projectId: projectId ?? "" }))
  const products = useReport<Product[]>(access.view && projectId !== null ? `reminder-products:${projectId}` : null, (asking) => listAll<Product>(asking, "/products", { projectId: projectId ?? "" }))
  if (!access.view) return null

  const currency = project?.currency ?? "DKK"
  const shown: RemindersDraft | null = draft ?? (base === null ? null : remindersDraftOf(base, currency))
  const templateOptions = reminderTemplateOptions(templates.report ?? [])
  const productOptions = projectId === null ? [] : feeProductOptions(products.report ?? [], projectId)
  const editable = access.edit && base !== null && !saving
  // Said once both reads have answered: what the project lacks, and where it is added.
  const missing = templates.report === null || products.report === null ? [] : remindersMissing(project?.name ?? "The project", templateOptions.length, productOptions.length, base?.feeCap !== null)
  const noTemplate = missing.some((item) => item.key === "template")

  const change = (next: RemindersDraft) => setting.edit(next)
  const changeRow = (index: number, values: Partial<ReminderRow>) => shown !== null && change({ ...shown, rows: shown.rows.map((row, at) => (at === index ? { ...row, ...values } : row)) })
  const save = () => {
    if (shown === null) return
    const body = remindersBodyOf(shown, currency)
    if (isRemindersRefusal(body)) return setting.refuse(body)
    setting.save((client, id) => put<DunningPolicy>(client, `/projects/${id}/dunning-policy`, body), { saved: (policy) => ({ title: "Payment reminders saved", description: `${project?.name ?? "The project"}: ${remindersLine(policy, currency)}` }), failed: "The payment reminders were not saved" }, (policy) => policy)
  }

  return (
    <section className="rounded-xl border border-border/60" aria-labelledby="payment-reminders" data-testid="payment-reminders">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 id="payment-reminders" className="text-sm font-semibold text-foreground">
            Payment reminders
          </h2>
          <p className="text-xs text-muted-foreground">{REMINDERS_HINT}</p>
        </div>
        <div className="flex items-center gap-2">
          <ProjectPicker id="payment-reminders-project" setting={setting} disabled={draft !== null} />
        </div>
      </div>
      <div className="space-y-3 px-4 py-4">
        {(setting.problem !== null || shown === null) && <p className="text-sm text-muted-foreground">{readSentence({ problem: setting.problem && problemSentence(setting.problem), answered: shown !== null }, "payment reminders")}</p>}
        {shown !== null && base !== null && (
          <>
            <p className="text-sm text-foreground">{remindersLine(base, currency)}</p>
            <p className="text-xs text-muted-foreground">{feeCapSentence(base.feeCap, currency)}</p>
            {missing.length > 0 && (
              <ul className={cn("space-y-1.5 rounded-lg px-3 py-2 text-xs", statusToneClasses.warning)} data-testid="reminders-missing">
                {missing.map((item) => (
                  <li key={item.key}>
                    {item.sentence}{" "}
                    <Link href={item.href} className="font-medium underline underline-offset-2">
                      {item.where}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {shown.rows.map((row, index) => (
              <div key={index} className="grid gap-3 sm:grid-cols-[8rem_1fr_8rem_auto] sm:items-end" data-testid={`reminder-step-${index + 1}`}>
                <div className="grid gap-1.5">
                  <Label htmlFor={`reminder-days-${index}`}>Days past due</Label>
                  <Input id={`reminder-days-${index}`} inputMode="numeric" value={row.daysOverdue} disabled={!editable} aria-invalid={refusal?.[`steps.${index}.daysOverdue`] !== undefined} onChange={(event) => changeRow(index, { daysOverdue: event.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={`reminder-template-${index}`}>Template</Label>
                  <Select value={row.templateId} onValueChange={(templateId) => changeRow(index, { templateId })} disabled={!editable}>
                    <SelectTrigger id={`reminder-template-${index}`}>
                      <SelectValue placeholder="Pick a billing template" />
                    </SelectTrigger>
                    <SelectContent>
                      {templateOptions.map((template) => (
                        <SelectItem key={template.id} value={template.id}>
                          {template.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={`reminder-fee-${index}`}>Fee ({currency})</Label>
                  <Input id={`reminder-fee-${index}`} inputMode="decimal" value={row.fee} disabled={!editable} aria-invalid={refusal?.[`steps.${index}.feeMinor`] !== undefined} onChange={(event) => changeRow(index, { fee: event.target.value })} />
                </div>
                <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Remove reminder ${index + 1}`} disabled={!editable} onClick={() => change({ ...shown, rows: shown.rows.filter((_, at) => at !== index) })}>
                  <Trash className="h-4 w-4" />
                </Button>
                {["daysOverdue", "templateId", "feeMinor"].map((field) => {
                  const sentence = refusal?.[`steps.${index}.${field}`]
                  return sentence === undefined ? null : (
                    <p key={field} className="text-xs text-destructive-foreground sm:col-span-4">
                      {sentence}
                    </p>
                  )
                })}
              </div>
            ))}
            {refusal?.steps !== undefined && <p className="text-xs text-destructive-foreground">{refusal.steps}</p>}
            <div className="grid gap-1.5 sm:max-w-sm">
              <Label htmlFor="reminder-fee-product">Fee invoiced as</Label>
              <Select value={shown.feeProductId === NO_FEE_PRODUCT ? "none" : shown.feeProductId} onValueChange={(value) => change({ ...shown, feeProductId: value === "none" ? NO_FEE_PRODUCT : value })} disabled={!editable}>
                <SelectTrigger id="reminder-fee-product" aria-invalid={refusal?.feeProductId !== undefined}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No fee</SelectItem>
                  {productOptions.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {refusal?.feeProductId !== undefined ? <p className="text-xs text-destructive-foreground">{refusal.feeProductId}</p> : <p className="text-xs text-muted-foreground">An active product of the project at 0 % VAT: a reminder fee is not subject to VAT.</p>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="outline" size="sm" disabled={!editable || noTemplate || !mayAddRow(shown.rows)} onClick={() => change({ ...shown, rows: [...shown.rows, nextRow(shown.rows, templateOptions[0]?.id ?? "")] })}>
                <Plus className="h-4 w-4" />
                Add reminder
              </Button>
              <div className="flex items-center gap-2">
                {draft !== null && (
                  <Button variant="outline" size="sm" disabled={saving} onClick={setting.discard}>
                    Discard
                  </Button>
                )}
                <Button size="sm" disabled={!access.edit || draft === null || saving} onClick={save}>
                  <FloppyDisk className="h-4 w-4" />
                  Save reminders
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
