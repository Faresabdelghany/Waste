// What a container that changes place leaves on the routes, and the generation
// runs that put them right (#291, slice 10; #771). A container's place changes
// by two commands: the return or decommission that takes it out of service
// (routes/lifecycle.ts) and the issue that puts it into service at a Property
// (routes/containers.ts). Generation reads the Registry's placements on every
// service date it walks (apps/worker's stop-matching.ts), so a run over the
// days that moved puts its planned routes right: the stops of a container out
// of service go, and those of one in service come. A run never touches a stop
// on a dispatched or running route, nor the office's own (#111).
//
// The runs are asked as `release-hold` asks one (#245): best effort, only
// where the caller may ask a run of the scheme (Generate's grant), only of a
// validated scheme, from the window's first day — or the project's today, or
// the scheme's first day, whichever is latest — through the last planned
// route the run should read, capped at the walk's days, absorbed by a run of
// the scheme already queued, and never a refusal of the command: where no
// worker has made the queue yet nothing is asked, and the next run — the
// nightly plan-ahead's or the next Generate's — puts the routes right. Every
// day here is a service date, the day generation matches a container on, and
// every statement is the containers' project's.
import type { Tx } from "@waste/db/client"
import type { JobSender } from "@waste/db/jobs"
import { pickup, route } from "@waste/db/schema/execution"
import { WALK_CAP_DAYS } from "@waste/domain/planning/generation"
import { addDays } from "@waste/domain/days"
import { and, eq, gte, inArray, isNotNull, max, ne, notInArray } from "drizzle-orm"
import { projectToday } from "@waste/db/query/project-clock"

import type { Principal } from "../auth/principal"
import { allows } from "../auth/require"
import { askGenerationBestEffort } from "./generation"
import type { Scope } from "./references"
import { findScheme, MODULE as SCHEMES_MODULE } from "./scheme-groups"

/** The run to ask of each scheme, by id: from a day through its last service date to read, both inclusive. */
type RunWindows = ReadonlyMap<string, { from: string; to: string }>

/** How far back a container's stops say which schemes serve it, before the day: the window the office's routes are read over (`ROUTES_WINDOW_DAYS` in the web's records). */
const SERVED_DAYS = 35

const onOrAfter = (day: string) => gte(route.serviceDate, day)

/**
 * By scheme, the run over the planned routes from `day` whose generated stops
 * at these containers a run of the scheme will drop, through the last of them.
 * A removal or a swap of one of the containers is how it leaves service (O3b
 * of #290, D9), and is the office's stop in any case.
 */
async function runsOverStops(tx: Tx, scope: Scope, containerIds: readonly string[], day: string): Promise<RunWindows> {
  const rows = await tx
    .select({ routeSchemeId: route.routeSchemeId, until: max(route.serviceDate) })
    .from(pickup)
    .innerJoin(route, and(eq(route.companyId, pickup.companyId), eq(route.id, pickup.routeId)))
    .where(
      and(
        eq(pickup.companyId, scope.companyId),
        eq(pickup.projectId, scope.projectId),
        inArray(pickup.containerId, [...containerIds]),
        notInArray(pickup.service, ["remove", "swap"]),
        eq(pickup.status, "planned"),
        eq(pickup.origin, "generation"),
        eq(route.status, "planned"),
        isNotNull(route.routeSchemeId),
        onOrAfter(day),
      ),
    )
    .groupBy(route.routeSchemeId)
  return windowsOf(rows, day)
}

/** The rows' schemes with their last day, as runs from `day`. */
const windowsOf = (rows: readonly { routeSchemeId: string | null; until: string | null }[], day: string): RunWindows =>
  new Map(rows.flatMap(({ routeSchemeId, until }) => (routeSchemeId === null || until === null ? [] : [[routeSchemeId, { from: day, to: until }] as const])))

/**
 * The runs that bring these containers' stops back from `day`, whose routes
 * carry no stop of theirs to say which schemes serve them: the schemes whose
 * routes stopped at them in the `SERVED_DAYS` before the day, or stop at them
 * after it, each through its last planned route, where it has one; a scheme
 * with none plans those days when its horizon reaches them.
 */
async function runsBringingBack(tx: Tx, scope: Scope, containerIds: readonly string[], day: string): Promise<RunWindows> {
  const serving = await tx
    .selectDistinct({ routeSchemeId: route.routeSchemeId })
    .from(pickup)
    .innerJoin(route, and(eq(route.companyId, pickup.companyId), eq(route.id, pickup.routeId)))
    .where(
      and(
        eq(pickup.companyId, scope.companyId),
        eq(pickup.projectId, scope.projectId),
        inArray(pickup.containerId, [...containerIds]),
        ne(route.status, "cancelled"),
        isNotNull(route.routeSchemeId),
        onOrAfter(addDays(day, -SERVED_DAYS)),
      ),
    )
  const schemeIds = serving.flatMap((row) => (row.routeSchemeId === null ? [] : [row.routeSchemeId]))
  if (schemeIds.length === 0) return new Map()
  const last = await tx
    .select({ routeSchemeId: route.routeSchemeId, until: max(route.serviceDate) })
    .from(route)
    .where(and(eq(route.companyId, scope.companyId), eq(route.projectId, scope.projectId), inArray(route.routeSchemeId, schemeIds), eq(route.status, "planned"), onOrAfter(day)))
    .groupBy(route.routeSchemeId)
  return windowsOf(last, day)
}

/** The two reasons' runs as one per scheme: both start on the same day, and the later last day covers both, since a scheme takes one run at a time. */
function mergedRuns(...all: RunWindows[]): RunWindows {
  const merged = new Map<string, { from: string; to: string }>()
  for (const [schemeId, run] of all.flatMap((runs) => [...runs])) {
    const held = merged.get(schemeId)
    if (held === undefined || run.to > held.to) merged.set(schemeId, run)
  }
  return merged
}

async function askRuns(tx: Tx, principal: Principal, jobs: JobSender, scope: Scope, runs: RunWindows, now: () => Date): Promise<void> {
  if (runs.size === 0 || !allows(principal.grants, SCHEMES_MODULE, "edit")) return
  const today = await projectToday(tx, scope, now)()
  for (const [schemeId, run] of runs) {
    const scheme = await findScheme(tx, principal, schemeId)
    if (scheme === undefined || scheme.status !== "validated") continue
    const from = [run.from, today, scheme.validFrom].reduce((latest, day) => (day > latest ? day : latest))
    const capped = addDays(from, WALK_CAP_DAYS)
    const to = run.to > capped ? capped : run.to
    if (to < from) continue
    // No queue for one scheme is no queue for any: the rest are not asked.
    if ((await askGenerationBestEffort(tx, principal, jobs.send, scheme, { from, to })) === undefined) return
  }
}

/**
 * The planned routes from `day` at containers whose place changed on that
 * day, run again: those that stop at them, and those whose schemes served them
 * lately. The return or decommission of a container in service asks it from
 * its placement's end, and the issue from its first day, so the stops follow
 * the bin to its new place without a Generate by hand.
 */
export async function rerunFrom(tx: Tx, principal: Principal, jobs: JobSender, scope: Scope, containerIds: readonly string[], day: string, now: () => Date): Promise<void> {
  if (containerIds.length === 0) return
  const runs = mergedRuns(await runsOverStops(tx, scope, containerIds, day), await runsBringingBack(tx, scope, containerIds, day))
  await askRuns(tx, principal, jobs, scope, runs, now)
}
