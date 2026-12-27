"use client"

// Generation on the Pilot's scheme page (#178, slice 4 of #81): the Generate
// dialog, which asks the API for a run over a window, and the watch on the
// scheme's open runs. The run is the API's to make and the worker's to finish
// (#128): the dialog closes on the run the API answers — the one it started,
// or the scheme's run already queued, two clicks being one run — and the page
// reads an open run again every few seconds until it has finished
// (lib/api/records/generation.ts has the rule and the watch), says how it
// ended, then reads the scheme back, since the scheme's last-run and drift
// readings are the runs', and a succeeded run's routes and stops, which the
// page counts and lists (#247). A run whose worker has not reported for
// fifteen minutes is left unwatched and says so: its row cannot say whether
// the worker is still at it. The page keeps no list of the runs (2026-12-26).
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import type { GenerationRun } from "@waste/contracts/generation"
import { formatShortDay } from "@waste/domain/days"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { problemSentence } from "@/lib/api/problem"
import { timeOn } from "@/lib/format/clock"
import { generationRunOf, modulesAfterRun, runCounts, runReading, schemeGenerationRuns, watchGenerationRun } from "@/lib/api/records/generation"
import { defaultGenerationWindow, generateScheme, type GenerationAnswer } from "@/lib/api/records/route-schemes"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { ROUTE_SCHEMES_MODULE } from "@/lib/data/route-schemes"

import { useApiClient, useApiSessionIdentity } from "@/components/platform/api-session-store"
import { useBusinessRecordStore, useServerModuleState } from "@/components/platform/business-record-store"

const TRIGGER_LABELS: Record<GenerationRun["trigger"], string> = { "on-demand": "Generate routes", cron: "Nightly plan-ahead" }
const isFinished = (run: GenerationRun) => run.status === "succeeded" || run.status === "failed"

/** How long a failure or a warning stands: there is a sentence to read, and nowhere else on the page says it. */
const PROBLEM_TOAST_MS = 15_000

/** Says how a run ended: a succeeded one's counts, with what it warned of, or why it failed. */
function sayFinished(run: GenerationRun, schemeName: string) {
  if (run.status === "failed") toast.error(`Generation failed — ${schemeName}`, { description: run.error ?? "The worker gave no reason", duration: PROBLEM_TOAST_MS })
  else if (run.warnings.length > 0) toast.warning(`Routes generated with warnings — ${schemeName}`, { description: [runCounts(run), ...run.warnings].join("\n"), descriptionClassName: "whitespace-pre-line", duration: PROBLEM_TOAST_MS })
  else toast.success(`Routes generated — ${schemeName}`, { description: runCounts(run) })
}

/**
 * Watches the scheme's open runs on the Pilot while its page is open — those
 * it finds there, and the run a Generate answers, which the callback it
 * returns is handed — one watch per run, all stopped when the page goes. Idle
 * in fixture mode (no client) and for a scheme the API does not hold yet.
 */
export function useSchemeGenerationWatch(record: BusinessRecord, timezone?: string): (answer: GenerationAnswer) => void {
  const recordId = record.id
  const client = useApiClient()
  const identity = useApiSessionIdentity()
  const serverId = useServerModuleState(ROUTE_SCHEMES_MODULE.workspaceId, ROUTE_SCHEMES_MODULE.moduleId)?.serverIds.get(recordId)
  const { refreshModule, refreshRecord } = useBusinessRecordStore()
  // What a watch reads as it stands when an answer comes in: it outlives the hourly token refresh.
  const latest = useRef({ client, name: record.name, timezone })
  const watches = useRef(new Map<string, () => void>())

  useEffect(() => {
    latest.current = { client, name: record.name, timezone }
  }, [client, record.name, timezone])

  const watch = useCallback(
    (run: GenerationRun) => {
      if (watches.current.has(run.id)) return
      const stop = watchGenerationRun(run, {
        read: (runId, signal) => {
          const current = latest.current.client
          if (current === null) return Promise.reject(new Error("The session ended"))
          return generationRunOf({ ...current, signal }, runId)
        },
        onRun: (next) => {
          if (!isFinished(next)) return
          watches.current.delete(next.id)
          // The scheme's last run and its drift are the runs': read them back, and what a succeeded run wrote (#247).
          void refreshRecord(ROUTE_SCHEMES_MODULE.workspaceId, ROUTE_SCHEMES_MODULE.moduleId, recordId)
          void (async () => {
            for (const written of modulesAfterRun(next)) await refreshModule(written.workspaceId, written.moduleId)
          })()
          sayFinished(next, latest.current.name)
        },
        onProblem: (problem, ended) => {
          // A read the API did not answer is tried again by itself; a refusal ended the watch, which a Generate that answers this run starts afresh.
          if (!ended) return
          watches.current.delete(run.id)
          toast.error(`The generation of ${latest.current.name} could not be followed`, { description: problemSentence(problem) })
        },
        onUnreported: (open) => {
          watches.current.delete(open.id)
          toast.warning(`No word on the generation of ${latest.current.name}`, { description: `It has been open since ${timeOn(open.updatedAt, latest.current.timezone)} and the worker has not reported.` })
        },
      })
      // A run the watch declined at once (finished, or already unreported) left no timer to stop.
      if (runReading(run, Date.now()) === "watched") watches.current.set(run.id, stop)
    },
    [recordId, refreshModule, refreshRecord],
  )

  useEffect(() => {
    const current = latest.current.client
    if (identity === null || current === null || serverId === undefined) return
    const controller = new AbortController()
    const running = watches.current
    schemeGenerationRuns({ ...current, signal: controller.signal }, serverId).then(
      (listed) => {
        if (controller.signal.aborted) return
        // A run open past its fifteen minutes when the page opens is old news, not something to say on every visit.
        for (const run of listed) if (runReading(run, Date.now()) === "watched") watch(run)
      },
      // The list is only where the open runs are found: without it a Generate asked here is still followed.
      () => {},
    )
    return () => {
      controller.abort()
      for (const stop of running.values()) stop()
      running.clear()
    }
  }, [identity, serverId, watch])

  return useCallback((answer: GenerationAnswer) => watch(answer.run), [watch])
}

export function SchemeGenerateDialog({
  record,
  open,
  onOpenChange,
  onAnswered,
  timezone,
}: {
  record: BusinessRecord
  open: boolean
  onOpenChange: (open: boolean) => void
  onAnswered: (answer: GenerationAnswer) => void
  /** The scheme's project's timezone, whose day the window starts from. */
  timezone: string | undefined
}) {
  // The next seven days from tomorrow on the project's clock, today's routes being under way.
  const [from, setFrom] = useState(() => defaultGenerationWindow(new Date(), timezone).from)
  const [to, setTo] = useState(() => defaultGenerationWindow(new Date(), timezone).to)
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const { sendAction } = useBusinessRecordStore()

  const submit = () => {
    setPending(true)
    setRefusal(null)
    void generateScheme(sendAction, record.id, { from, to }, { report: false }).then((outcome) => {
      setPending(false)
      if (outcome.kind === "refused") {
        setRefusal(`${outcome.what}: ${problemSentence(outcome.problem)}`)
        return
      }
      const { run, started } = outcome.answer
      onAnswered(outcome.answer)
      onOpenChange(false)
      const window = `${formatShortDay(run.windowFrom)} → ${formatShortDay(run.windowTo)}`
      if (started) toast.success(`Generation queued — ${record.name}`, { description: `${window}. The routes appear here once it has finished.` })
      else toast.info(`A generation of ${record.name} is already queued`, { description: `${TRIGGER_LABELS[run.trigger]}, ${window}. Ask again once it has finished.` })
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Generate routes</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="generate-from">From</Label>
            <Input id="generate-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="generate-to">To</Label>
            <Input id="generate-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </div>
        </div>
        {refusal !== null && (
          <p role="alert" className="text-sm text-destructive-foreground">
            {refusal}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={pending || from === "" || to === ""} onClick={submit}>
            {pending ? "Generating…" : "Generate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
