"use client"

// A record's History in its details sheet, on the Pilot (#291): the API's
// audit log of the row and its sets, one entry per request — who, when on the
// project's clock, why where a reason was given, and what moved
// (`historyEntriesOf`). It is read when the sheet opens and again whenever
// the store's row is replaced — a write's answer, a module read again — so a
// change made from the sheet shows once the API has kept it. A kind whose
// table keeps no history shows no section at all.

import { CaretRight } from "@phosphor-icons/react/dist/ssr"
import type { AuditEvent } from "@waste/contracts/audit"
import { count } from "@waste/domain/text"

import { useApiSession } from "@/components/platform/api-session-store"
import { useServerModuleState, useServerResolver } from "@/components/platform/business-record-store"
import { useReport } from "@/components/platform/use-report"
import { PanelList } from "@/components/platform/record-panel"
import { problemSentence } from "@/lib/api/problem"
import { typed } from "@/lib/records/fields"
import { historyPage, historySubjectOf } from "@/lib/api/records/audit"
import { shownOn } from "@/lib/format/clock"
import { serverModuleOf } from "@/lib/api/records/modules"
import { historyEntriesOf, historyFieldsOf } from "@/lib/data/audit-history"
import { getBusinessFormSchema } from "@/lib/data/business-form-schemas"
import { cn } from "@/lib/utils"
import type { BusinessRecord, WorkspaceId } from "@/lib/data/business-modules"

/** Each row object the store hands out, numbered the first time it is seen: a replaced row is a new number, and its history is read again. */
const revisions = new WeakMap<BusinessRecord, number>()
let lastRevision = 0
function revisionOf(row: BusinessRecord): number {
  const known = revisions.get(row)
  if (known !== undefined) return known
  lastRevision += 1
  revisions.set(row, lastRevision)
  return lastRevision
}

export function RecordHistory({ workspaceId, moduleId, record }: { workspaceId: WorkspaceId; moduleId: string; record: BusinessRecord }) {
  const module = serverModuleOf(workspaceId, moduleId)
  const state = useServerModuleState(workspaceId, moduleId)
  const resolve = useServerResolver()
  const { me } = useApiSession()
  const row = state?.records.find((candidate) => candidate.id === record.id) ?? record
  const subject = module === undefined || state === null ? null : historySubjectOf(module, record, state.serverIds)
  // Asked only under a key, and a key only with a subject; mounted per record (the sheet's key), so what is shown greyed is this row's.
  const read = useReport(subject === null ? null : `${subject.table}:${subject.rowId}:${revisionOf(row)}`, (client) =>
    subject === null ? Promise.resolve({ items: [], nextCursor: null }) : historyPage(client, subject),
  )
  if (subject === null) return null

  // The project as the store resolves it, else as `/me` names it (#721).
  const timezoneOf = (event: AuditEvent) => {
    if (event.projectId === null) return undefined
    const project = resolve.byServerId(event.projectId)
    return (project === undefined ? undefined : typed(project, "timezone")) ?? me?.projects.find((own) => own.id === event.projectId)?.timezone
  }
  const entries =
    read.shown === null
      ? []
      : historyEntriesOf(read.shown.items, subject, {
          nameOf: (serverId) => resolve.byServerId(serverId)?.name,
          when: (recordedAt, event) => shownOn(recordedAt, timezoneOf(event)),
          fieldOf: historyFieldsOf(getBusinessFormSchema(workspaceId, moduleId)?.sections.flatMap((section) => section.fields) ?? []),
          // The record's own currency where its facts say it (a price row's list), else its project's.
          currencyOf: (event) => row.facts.Currency ?? me?.projects.find((own) => own.id === event.projectId)?.currency,
        })

  if (read.problem === null && read.shown !== null && entries.length === 0) return <PanelList title="History" empty="No change has been recorded." />
  if (entries.length === 0) {
    return (
      <PanelList title="History">
        <p className="text-sm text-muted-foreground">{read.problem !== null ? `The history could not be read: ${problemSentence(read.problem)}` : "Reading the history…"}</p>
      </PanelList>
    )
  }

  // Closed until asked for: its summary says how much there is and what happened last.
  const [latest] = entries
  const more = read.shown?.nextCursor != null
  return (
    <section aria-labelledby="record-history">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg [&::-webkit-details-marker]:hidden">
          <CaretRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
          <h3 id="record-history" className="text-sm font-semibold">
            History
          </h3>
          <span className="text-xs text-muted-foreground">
            {more ? `The last ${entries.length} changes` : count(entries.length, "change")} · latest {latest.when} by {latest.who}
          </span>
        </summary>
        <div className="space-y-3 pt-3">
          {read.problem !== null && <p className="text-sm text-muted-foreground">The history could not be read: {problemSentence(read.problem)}</p>}
          <ol className={cn("divide-y divide-border/60 border-y border-border/60", read.loading && "opacity-60")}>
            {entries.map((entry) => (
              <li key={entry.key} className="space-y-1.5 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{entry.who}</span>
                  <span>{entry.when}</span>
                </div>
                {entry.lines.map((line, index) => (
                  <div key={index} className="space-y-1">
                    <p className="text-sm">{line.what}</p>
                    {line.changes.length > 0 && (
                      <dl className="space-y-0.5 text-xs">
                        {line.changes.map((change) => (
                          <div key={change.label} className="flex flex-wrap gap-x-2">
                            <dt className="text-muted-foreground">{change.label}</dt>
                            <dd>
                              {change.before ?? "—"} → {change.after ?? "—"}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                ))}
                {entry.reason !== null && <p className="text-xs text-muted-foreground">Reason: {entry.reason}</p>}
              </li>
            ))}
          </ol>
          {more && <p className="text-xs text-muted-foreground">Older changes are not shown.</p>}
        </div>
      </details>
    </section>
  )
}
