"use client"

// Settings › Message templates' Customer notices tab on the Pilot (O16 of
// #290, part b; C18 of #291): for the project picked above, which notice a
// customer is sent and from which template — a bulky collection booked,
// cancelled, collected, not collected; the collection reminder; a ticket's
// reply and completion; a route cancelled or running late; an invoice or a
// credit note issued. Each is a row, changed in a dialog of its own; the API
// keeps the set whole (`/projects/:id/notification-rules`), so a save sends
// every notice as it stands with the one changed. A notice with no template is
// not sent. A broadcast names the project's notification areas it reaches,
// read from `/planning-areas`; none is the whole project. The rules are
// lib/data/notification-rules.ts's.

import { useState } from "react"
import { PencilSimple } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import type { MessageTemplate } from "@waste/contracts/messaging"
import type { CustomerNoticeEvent, NotificationRules } from "@waste/contracts/notifications"
import type { PlanningArea } from "@waste/contracts/planning-areas"
import { TableCard } from "@/components/page-layout"
import { useApiClient } from "@/components/platform/api-session-store"
import { rowOpens } from "@/components/platform/row-opens"
import { useReport } from "@/components/platform/use-report"
import { EmptyRow } from "@/components/settings/settings-pane-kit"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { get, listAll, put } from "@/lib/api/client"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { readSentence } from "@/lib/api/read-state"
import { CUSTOMER_NOTICES, isBroadcast, NOT_SENT, noticePicksOf, noticeRulesBody, noticeTemplateOptions, type NoticePick } from "@/lib/data/notification-rules"

type Notice = (typeof CUSTOMER_NOTICES)[number]
type Areas = { report: PlanningArea[] | null; problem: string | null }

const WHOLE_PROJECT = "No area ticked sends it across the whole project."

export function CustomerNoticesSection({ project, templates, access }: { project: { id: string; name: string }; templates: readonly MessageTemplate[]; access: { view: boolean; edit: boolean } }) {
  const client = useApiClient()
  const read = useReport<NotificationRules>(access.view ? `notification-rules:${project.id}` : null, (asking) => get<NotificationRules>(asking, `/projects/${project.id}/notification-rules`))
  // The set the last save answered stands for the read; the section is keyed by its project.
  const [answered, setAnswered] = useState<NotificationRules | null>(null)
  const base = answered ?? read.report
  const picks = base === null ? null : noticePicksOf(base)
  const [editing, setEditing] = useState<Notice | null>(null)
  const areasRead = useReport<PlanningArea[]>(access.view ? `notification-areas:${project.id}` : null, (asking) => listAll<PlanningArea>(asking, "/planning-areas", { projectId: project.id, purpose: "notification" }))
  const areas: Areas = { report: areasRead.report, problem: areasRead.problem && problemSentence(areasRead.problem) }

  const save = async (event: CustomerNoticeEvent, pick: NoticePick): Promise<boolean> => {
    if (client === null || picks === null) return false
    try {
      setAnswered(await put<NotificationRules>(client, `/projects/${project.id}/notification-rules`, noticeRulesBody({ ...picks, [event]: pick })))
      return true
    } catch (error) {
      toast.error("The customer notice was not saved", { description: problemSentence(problemOfError(error)) })
      return false
    }
  }

  const templateName = (id: string) => (id === NOT_SENT ? "Not sent" : (templates.find((template) => template.id === id)?.name ?? "A template no longer listed"))
  const reach = (pick: NoticePick) => (pick.planningAreaIds.length === 0 ? "Whole project" : pick.planningAreaIds.map((id) => areas.report?.find((area) => area.id === id)?.name ?? "An area").join(", "))
  const sent = picks === null ? 0 : CUSTOMER_NOTICES.filter(({ event }) => picks[event].templateId !== NOT_SENT).length

  return (
    <TableCard testId="customer-notices" summary={picks === null ? null : `${sent} of ${CUSTOMER_NOTICES.length} notices have a template`}>
      <div className="overflow-x-auto">
        <Table className="min-w-[640px]">
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead>Notice</TableHead>
              <TableHead className="w-64">Template</TableHead>
              <TableHead className="w-16" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {picks === null ? (
              <EmptyRow colSpan={3} message={readSentence({ problem: read.problem && problemSentence(read.problem), answered: false }, "customer notices") ?? ""} hint="" />
            ) : (
              CUSTOMER_NOTICES.map((notice) => {
                const pick = picks[notice.event]
                const open = access.edit ? () => setEditing(notice) : undefined
                return (
                  <TableRow key={notice.event} {...rowOpens(open)}>
                    <TableCell className="whitespace-normal">
                      <p className="font-medium text-foreground">{notice.label}</p>
                      <p className="text-xs text-muted-foreground">{notice.hint}</p>
                    </TableCell>
                    <TableCell className={pick.templateId === NOT_SENT ? "text-muted-foreground" : undefined}>
                      <p>{templateName(pick.templateId)}</p>
                      {isBroadcast(notice.event) && pick.templateId !== NOT_SENT && <p className="text-xs text-muted-foreground">{reach(pick)}</p>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${notice.label}`} disabled={open === undefined} onClick={open}>
                        <PencilSimple className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      {editing !== null && picks !== null && (
        <NoticeDialog key={editing.event} notice={editing} kept={picks[editing.event]} templates={templates} areas={areas} nameOf={templateName} write={(pick) => save(editing.event, pick)} onClose={() => setEditing(null)} />
      )}
    </TableCard>
  )
}

/** One notice: the template it is sent from and, for a broadcast, the areas it reaches. */
function NoticeDialog({
  notice,
  kept,
  templates,
  areas,
  nameOf,
  write,
  onClose,
}: {
  notice: Notice
  kept: NoticePick
  templates: readonly MessageTemplate[]
  areas: Areas
  nameOf: (templateId: string) => string
  write: (pick: NoticePick) => Promise<boolean>
  onClose: () => void
}) {
  const [pick, setPick] = useState(kept)
  const [saving, setSaving] = useState(false)
  const offered = noticeTemplateOptions(templates, notice.event).map(({ id, name }) => ({ id, name }))
  // The template it is sent from now stays on offer where it no longer would be: retired since, say.
  const options = kept.templateId === NOT_SENT || offered.some(({ id }) => id === kept.templateId) ? offered : [{ id: kept.templateId, name: nameOf(kept.templateId) }, ...offered]
  const toggleArea = (id: string, on: boolean) => setPick({ ...pick, planningAreaIds: on ? [...pick.planningAreaIds, id] : pick.planningAreaIds.filter((held) => held !== id) })

  const save = async () => {
    setSaving(true)
    if (await write(pick)) {
      toast.success(`${notice.label} saved`, { description: pick.templateId === NOT_SENT ? "It is not sent." : `Sent from ${nameOf(pick.templateId)}.` })
      onClose()
    } else setSaving(false)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{notice.label}</DialogTitle>
          <DialogDescription>{notice.hint}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="notice-template">Template</Label>
            <Select value={pick.templateId} onValueChange={(templateId) => setPick({ ...pick, templateId })}>
              <SelectTrigger id="notice-template">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NOT_SENT}>Not sent</SelectItem>
                {options.map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {template.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {isBroadcast(notice.event) && pick.templateId !== NOT_SENT && (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">Notification areas</legend>
              {areas.problem !== null && <p className="text-xs text-muted-foreground">The notification areas could not be read: {areas.problem}</p>}
              {(areas.report ?? []).map((area) => (
                <label key={area.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={pick.planningAreaIds.includes(area.id)} onCheckedChange={(checked) => toggleArea(area.id, checked === true)} />
                  {area.name}
                </label>
              ))}
              {areas.report !== null && <p className="text-xs text-muted-foreground">{areas.report.length === 0 ? "The project has no notification areas; it is sent across the whole project." : WHOLE_PROJECT}</p>}
            </fieldset>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
