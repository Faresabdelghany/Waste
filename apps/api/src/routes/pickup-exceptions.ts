// A property's Pickup Exceptions (Issue #293, M5a;
// @waste/domain/execution/pickup-exceptions), read under two grants, the
// properties' module and the stops': each stop missed for a reason caused at
// the property, or collected but tagged with a contaminant code, newest
// service date first from `from` on (the 365 days before the project's today
// when absent), at most `PICKUP_EXCEPTION_HISTORY_MAX`, with the latest proof
// recording its outcome as its evidence. The check a tag goes through is here
// too (`requireTag`), which the audited correction of a stop asks.
import { type PickupException, PickupExceptionHistory, PickupExceptionHistoryQuery } from "@waste/contracts/pickup-exceptions"
import type { ContaminantCodeStatus } from "@waste/contracts/pickup-exceptions"
import type { Tx } from "@waste/db/client"
import { latestOutcomeProofs, pickupExceptionRows } from "@waste/db/commands/pickup-exceptions"
import { projectToday } from "@waste/db/query/project-clock"
import { property } from "@waste/db/schema/properties"
import { pickup, route } from "@waste/db/schema/execution"
import { contaminantCode, contaminantCodeFraction } from "@waste/db/schema/pickup-exceptions"
import { PICKUP_EXCEPTION_HISTORY_MAX, retiredCode } from "@waste/domain/execution/pickup-exceptions"
import { addDays } from "@waste/domain/days"
import { ACTIVE_CONTAMINANT_CODE_STATUSES } from "@waste/domain/execution/vocabulary"
import { refuseUnless } from "@waste/domain/status-gates"
import { and, desc, eq, gte } from "drizzle-orm"
import type { RouteDeps } from "../deps"
import { describeJson, IdParam, routes } from "../operation"
import { describeProblem, invalidRequest } from "../problem"
import { noSuchProperty, propertyScope } from "./property-writes"

/** What a tag naming a code that is not the company's is told. */
export const NOT_A_CODE = "Not a contaminant code of this company"

/** The code a body names, as its slug and status: one of the company's, or the 400 at `contaminantCodeId`. */
async function codeNamed(tx: Tx, companyId: string, id: string): Promise<{ code: string; status: ContaminantCodeStatus }> {
  const [found] = await tx
    .select({ code: contaminantCode.code, status: contaminantCode.status })
    .from(contaminantCode)
    .where(and(eq(contaminantCode.companyId, companyId), eq(contaminantCode.id, id)))
    .limit(1)
  if (found === undefined) throw invalidRequest("body", [{ path: "contaminantCodeId", message: NOT_A_CODE }])
  return { code: found.code, status: found.status }
}

/** One property's history: its exceptions from `from` on, newest first. */
async function historyAt(tx: Tx, companyId: string, projectId: string, propertyId: string, from: string): Promise<PickupExceptionHistory> {
  const read = await tx
    .select({
      id: pickup.id,
      routeId: pickup.routeId,
      projectId: pickup.projectId,
      serviceDate: route.serviceDate,
      status: pickup.status,
      reason: pickup.reason,
      contaminantCodeId: pickup.contaminantCodeId,
      origin: pickup.origin,
      service: pickup.service,
      propertyId: pickup.propertyId,
    })
    .from(pickup)
    .innerJoin(route, and(eq(route.companyId, pickup.companyId), eq(route.id, pickup.routeId)))
    .where(and(eq(pickup.companyId, companyId), eq(pickup.projectId, projectId), eq(pickup.propertyId, propertyId), gte(route.serviceDate, from), pickupExceptionRows()))
    .orderBy(desc(route.serviceDate), desc(pickup.id))
    .limit(PICKUP_EXCEPTION_HISTORY_MAX + 1)
  const page = read.slice(0, PICKUP_EXCEPTION_HISTORY_MAX)
  const evidence = await latestOutcomeProofs(
    tx,
    companyId,
    page.map((row) => row.id),
  )
  return {
    items: page.map(({ id, ...row }): PickupException => ({ pickupId: id, ...row, evidenceProofId: evidence.get(id) ?? null })),
    truncated: read.length > page.length,
  }
}

async function defaultFrom(tx: Tx, companyId: string, projectId: string, now: () => Date): Promise<string> {
  return addDays(await projectToday(tx, { companyId, projectId }, now)(), -365)
}

export function pickupExceptionRoutes(deps: RouteDeps) {
  const { now } = deps
  return routes(deps)
    .get(
      "/properties/:id/pickup-exceptions",
      {
        operationId: "listPropertyPickupExceptions",
        summary: "A property's Pickup Exceptions",
        description:
          `The property's Pickup Exceptions: each stop there missed for a reason caused at the property — contamination, a bin not presented, a bin not reached, or the driver's other — or collected but tagged with a contaminant code, newest service date first from \`from\` on (the 365 days before the project's today when absent), at most ${PICKUP_EXCEPTION_HISTORY_MAX} with \`truncated\` saying whether more were left out. Each names the proof that recorded its outcome: the driver's, or the office's correction.`,
        module: "customers.properties",
        action: "view",
        also: ["route-studio.pickups", "view"],
        params: IdParam,
        query: PickupExceptionHistoryQuery,
        invalid: ["`from` is not a calendar day"],
        responses: {
          200: describeJson("The property's exception history.", PickupExceptionHistory),
          404: describeProblem("No property with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { from } = c.req.valid("query")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const [found] = await tx
          .select({ projectId: property.projectId })
          .from(property)
          .where(and(propertyScope(principal), eq(property.id, id)))
          .limit(1)
        if (found === undefined) throw noSuchProperty(id)
        const day = from ?? (await defaultFrom(tx, principal.companyId, found.projectId, now))
        return c.json(await historyAt(tx, principal.companyId, found.projectId, id, day))
      },
    )
}

/** What a tag naming a code that does not apply to the stop's fraction is told. */
export const CODE_NOT_FOR_FRACTION = "The contaminant code does not apply to this stop's waste fraction"

/**
 * Holds the code a correction tags a stop with (M5a): one of the company's
 * (400) and, where it is new to the stop, applying to the stop's fraction
 * where the code names fractions (400) and active (409). A stop keeps the
 * code it was tagged with, retired or narrowed since or not.
 */
export async function requireTag(tx: Tx, companyId: string, stop: { contaminantCodeId: string | null; wasteFractionId: string }, id: string | null | undefined): Promise<void> {
  if (id == null) return
  const found = await codeNamed(tx, companyId, id)
  if (stop.contaminantCodeId === id) return
  const fractions = await tx
    .select({ wasteFractionId: contaminantCodeFraction.wasteFractionId })
    .from(contaminantCodeFraction)
    .where(and(eq(contaminantCodeFraction.companyId, companyId), eq(contaminantCodeFraction.contaminantCodeId, id)))
  if (fractions.length > 0 && !fractions.some((row) => row.wasteFractionId === stop.wasteFractionId)) {
    throw invalidRequest("body", [{ path: "contaminantCodeId", message: CODE_NOT_FOR_FRACTION }])
  }
  refuseUnless(found.status, ACTIVE_CONTAMINANT_CODE_STATUSES, retiredCode(found.code))
}
