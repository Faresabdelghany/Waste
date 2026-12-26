"use client"

// The dates a scheme plans over the coming eight weeks, as `GET
// /route-schemes/:id/occurrences` answers them, holidays applied by its
// policy (slice 3 of #81). The read runs the one `generateOccurrences` the
// generation job runs, so a date here and a route the job writes for it agree
// by construction. The scheme's page reads them once, for its Details and its
// Routes tab; the wizard's preview, before a scheme exists, stays the domain's
// own call.
import { useEffect, useState } from "react"

import type { Occurrence } from "@waste/contracts/route-schemes"
import { addDays } from "@waste/domain/days"

import { useApiClient } from "@/components/platform/api-session-store"
import { useServerModuleState } from "@/components/platform/business-record-store"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { schemeOccurrences } from "@/lib/api/records/route-schemes"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { ROUTE_SCHEMES_MODULE } from "@/lib/data/route-schemes"
import { SCHEME_SEASONS_KEY } from "@/lib/prototype/route-schemes/recurrence-values"

/** How far ahead the page looks: eight weeks, the fortnightly scheme's four collections. */
const WINDOW_DAYS = 56

/** What an occurrence depends on in a scheme's values: a change of any reads the dates again. */
const OCCURRENCE_KEYS = ["frequency", "weekRotation", "serviceDays", "effectiveFrom", "effectiveTo", "holidayPolicy", "projectId", SCHEME_SEASONS_KEY] as const

type Loaded = { key: string; rows: Occurrence[] } | { key: string; problem: string }

export type SchemeOccurrences = {
  from: string
  to: string
  /** The dates once read; null while they are read, when they could not be, and for a scheme the API does not hold. */
  rows: Occurrence[] | null
  problem: string | null
  /** False for a scheme the API does not hold: there is nothing to wait for. */
  onApi: boolean
}

/** `today` is the scheme's project's day, which the window starts on. */
export function useSchemeOccurrences(record: BusinessRecord, today: string): SchemeOccurrences {
  const client = useApiClient()
  const serverId = useServerModuleState(ROUTE_SCHEMES_MODULE.workspaceId, ROUTE_SCHEMES_MODULE.moduleId)?.serverIds.get(record.id)
  const to = addDays(today, WINDOW_DAYS - 1)
  const values = record.submittedValues ?? {}
  const key = JSON.stringify([serverId ?? "", today, ...OCCURRENCE_KEYS.map((name) => values[name] ?? "")])
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    if (client === null || serverId === undefined) return
    const controller = new AbortController()
    schemeOccurrences({ ...client, signal: controller.signal }, serverId, { from: today, to }).then(
      (rows) => setLoaded({ key, rows }),
      (error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ key, problem: problemSentence(problemOfError(error)) })
      },
    )
    return () => controller.abort()
  }, [client, key, serverId, to, today])

  const current = loaded?.key === key ? loaded : null
  return {
    from: today,
    to,
    rows: current !== null && "rows" in current ? current.rows : null,
    problem: current !== null && "problem" in current ? current.problem : null,
    onApi: serverId !== undefined,
  }
}
