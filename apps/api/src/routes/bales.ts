// The Bales a sorting facility presses (M25 of #293, #413), under
// `resources.bales`: so many kilograms of one Grade pressed at a Transfer
// Station for a project, numbered `BL-<n>` in the company's series, standing
// where the yard says. A sorting facility is M17's Transfer Station, so a
// bale is pressed only where material is held (409 otherwise). Its kilograms
// leave the station's loose stock of the grade's fraction the moment it is
// pressed — M17's reading subtracts every bale not voided (`baledKg`,
// routes/outbound-loads.ts) — and join the station's Commodity Stock, read
// here: the bales standing there by project and grade, never stored. The
// material is counted once, loose or baled.
//
// A bale is re-weighed and moved by its patch while it stands, which the
// audit trail keeps; the station, the grade and when it was pressed are the
// bale's, and a wrong one is voided, saying why, and pressed again. A voided
// bale's kilograms are back in the loose stock. Neither the loose stock nor
// the commodity stock refuses a bale that leaves less than nothing loose:
// the weighings at either end are evidence, as M17 reads them.
import { Bale, BaleCreate, BaleListQuery, BalePatch, BaleVoid, CommodityStock, CommodityStockQuery, type CommodityStockRow } from "@waste/contracts/commodities"
import { Page } from "@waste/contracts/pagination"
import type { Tx } from "@waste/db/client"
import { lockRow, nextNumberOf } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { bale, commodityGrade } from "@waste/db/schema/commodities"
import { stampsOf } from "@waste/db/shapes/times"
import { BALE_VOIDED, baleVoid, notASortingFacility } from "@waste/domain/commodities/rules"
import type { BaleStatus } from "@waste/domain/commodities/vocabulary"
import { and, eq, inArray, sql } from "drizzle-orm"

import type { Principal } from "../auth/principal"
import { inProjects, requireProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { pageAt } from "../pagination"
import { describeProblem, problem } from "../problem"
import { scoped } from "../scoped"
import { requireActiveGrade, requireGrade } from "./commodity-grades"
import { refuseStationNotServing, requireUnloadingStation } from "./references"
import { BALE_STATION_RULE } from "@waste/domain/resources/places"
import { requireNotAhead } from "./shared"
import { findStation, getStation } from "./unloading-stations"

const MODULE = "resources.bales"

const BalePage = Page(Bale)

const columns = {
  id: bale.id,
  projectId: bale.projectId,
  number: bale.number,
  unloadingStationId: bale.unloadingStationId,
  gradeId: bale.gradeId,
  netKg: bale.netKg,
  baledAt: bale.baledAt,
  location: bale.location,
  note: bale.note,
  status: bale.status,
  voidedAt: bale.voidedAt,
  voidReason: bale.voidReason,
  createdAt: bale.createdAt,
  updatedAt: bale.updatedAt,
}

type Row = Pick<typeof bale.$inferSelect, keyof typeof columns>

const { find: findBale, get: getBale, list: listBales } = scoped(bale, { noun: "bale", reach: "projects", columns })

/** The fraction each grade of the rows is sorted from: one read for a page. */
async function fractionsOf(tx: Tx, companyId: string, gradeIds: readonly string[]): Promise<Map<string, string>> {
  if (gradeIds.length === 0) return new Map()
  const rows = await tx
    .select({ id: commodityGrade.id, wasteFractionId: commodityGrade.wasteFractionId })
    .from(commodityGrade)
    .where(and(eq(commodityGrade.companyId, companyId), inArray(commodityGrade.id, [...new Set(gradeIds)])))
  return new Map(rows.map((row) => [row.id, row.wasteFractionId]))
}

async function balesOf(tx: Tx, companyId: string, rows: readonly Row[]): Promise<Bale[]> {
  const fractions = await fractionsOf(tx, companyId, rows.map((row) => row.gradeId))
  return rows.map((row) => ({
    ...row,
    wasteFractionId: fractions.get(row.gradeId)!,
    baledAt: row.baledAt.toISOString(),
    status: row.status as BaleStatus,
    voidedAt: row.voidedAt === null ? null : row.voidedAt.toISOString(),
    ...stampsOf(row),
  }))
}

const kilograms = sql<number>`coalesce(sum(${bale.netKg}), 0)`.mapWith(Number)
const counted = sql<number>`count(*)`.mapWith(Number)

/** The bales standing at a station, by project and grade, in the caller's projects (one with `projectId`). */
async function commodityStockOf(tx: Tx, principal: Principal, stationId: string, projectId: string | undefined): Promise<CommodityStockRow[]> {
  const { companyId } = principal
  const rows = await tx
    .select({ projectId: bale.projectId, gradeId: bale.gradeId, wasteFractionId: commodityGrade.wasteFractionId, bales: counted, netKg: kilograms })
    .from(bale)
    .innerJoin(commodityGrade, and(eq(commodityGrade.companyId, bale.companyId), eq(commodityGrade.id, bale.gradeId)))
    .where(
      and(
        eq(bale.companyId, companyId),
        eq(bale.unloadingStationId, stationId),
        eq(bale.status, "in-stock"),
        inProjects(bale.projectId, principal),
        projectId === undefined ? undefined : eq(bale.projectId, projectId),
      ),
    )
    .groupBy(bale.projectId, bale.gradeId, commodityGrade.wasteFractionId)
  return rows.sort((a, b) => a.projectId.localeCompare(b.projectId) || a.gradeId.localeCompare(b.gradeId))
}

export function baleRoutes(deps: RouteDeps) {
  const { now } = deps
  return routes(deps)
    .get(
      "/bales",
      {
        operationId: "listBales",
        summary: "The bales",
        description:
          "One page of the bales pressed in the projects the caller works in, oldest first (ids are time-ordered), each with its grade's fraction. `projectId`, `status`, `unloadingStationId` and `gradeId` narrow the page. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: BaleListQuery,
        invalid: ["the project is not one the caller works in", "the status is not one of the two"],
        responses: {
          200: describeJson("One page of bales.", BalePage),
        },
      },
      async (c) => {
        const { limit, cursor, projectId, status, unloadingStationId, gradeId } = c.req.valid("query")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const page = await listBales(
          tx,
          principal,
          at,
          projectId === undefined ? undefined : eq(bale.projectId, projectId),
          status === undefined ? undefined : eq(bale.status, status),
          unloadingStationId === undefined ? undefined : eq(bale.unloadingStationId, unloadingStationId),
          gradeId === undefined ? undefined : eq(bale.gradeId, gradeId),
        )
        return c.json({ ...page, items: await balesOf(tx, principal.companyId, page.items) })
      },
    )
    .post(
      "/bales",
      {
        operationId: "createBale",
        summary: "Press a bale",
        description:
          "Records a bale pressed at a transfer station for a project: the grade, the net in whole kilograms, when it was pressed and, where given, where it stands and a note. Its kilograms leave the station's loose stock of the grade's fraction (`GET /unloading-stations/{id}/stock`, `baledKg`) and stand in its commodity stock. The server mints the id and the number, one past the company's highest.",
        module: MODULE,
        action: "create",
        body: BaleCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, names a member the server owns, names a project the caller does not work in or a station or grade that is not the company's, or was pressed after the request's clock"],
        responses: {
          201: describeCreated("The bale as it was written.", Bale),
          409: describeProblem("The station is not a transfer station or does not serve the project (#759), or the grade is retired."),
        },
      },
      async (c) => {
        const values = c.req.valid("json")
        const principal = c.get("principal")
        requireProject(principal, values.projectId)
        const tx = c.get("tx")
        const { companyId } = principal
        await requireUnloadingStation(tx, companyId, values.unloadingStationId)
        const grade = await requireGrade(tx, companyId, values.gradeId)
        const baledAt = new Date(values.baledAt)
        requireNotAhead(baledAt, now(), "baledAt")
        // Every 400 above, every 409 below.
        const station = (await findStation(tx, principal, values.unloadingStationId))!
        if (!station.transfer) throw problem(409, { detail: notASortingFacility(station.name) })
        await refuseStationNotServing(tx, companyId, values.unloadingStationId, values.projectId, BALE_STATION_RULE)
        requireActiveGrade(grade)
        const number = await nextNumberOf(tx, bale, companyId)
        const [row] = await tx
          .insert(bale)
          .values({ ...values, id: newId(), companyId, number, baledAt, status: "in-stock" })
          .returning(columns)
        const [answer] = await balesOf(tx, companyId, [row!])
        return created(c, "/bales", answer!)
      },
    )
    .get(
      "/bales/:id",
      {
        operationId: "getBale",
        summary: "One bale",
        description: "One bale of the projects the caller works in, with its grade's fraction.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The bale.", Bale),
          404: describeProblem("No bale with that id in the projects the caller works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const principal = c.get("principal")
        const tx = c.get("tx")
        const row = await getBale(tx, principal, id)
        return c.json((await balesOf(tx, principal.companyId, [row]))[0]!)
      },
    )
    .patch(
      "/bales/:id",
      {
        operationId: "patchBale",
        summary: "Re-weigh or move a bale",
        description:
          "Records a bale's net as weighed again, where it now stands or its note, while it stands; a null clears the location or the note. The station, the grade and when it was pressed are the bale's: a wrong one is voided and pressed again.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: BalePatch,
        invalid: ["the patch is empty or names a field the caller does not own"],
        responses: {
          200: describeJson("The bale as it now stands.", Bale),
          404: describeProblem("No bale with that id in the projects the caller works in."),
          409: describeProblem("The bale is voided."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const principal = c.get("principal")
        const tx = c.get("tx")
        await getBale(tx, principal, id)
        await lockRow(tx, bale, { companyId: principal.companyId, id })
        const found = (await findBale(tx, principal, id))!
        if (found.status === "voided") throw problem(409, { detail: BALE_VOIDED })
        const [row] = await tx
          .update(bale)
          .set(patch)
          .where(and(eq(bale.companyId, principal.companyId), eq(bale.id, id)))
          .returning(columns)
        return c.json((await balesOf(tx, principal.companyId, [row!]))[0]!)
      },
    )
    .post(
      "/bales/:id/void",
      {
        operationId: "voidBale",
        summary: "Void a bale",
        description:
          "Voids a bale that should never have been — pressed on the wrong grade, counted twice — saying why. Its kilograms are back in the station's loose stock and out of its commodity stock; the bale and its number stay. Voiding a voided bale answers it unchanged.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: BaleVoid,
        invalid: ["the body holds a value of the wrong shape or is missing the reason"],
        responses: {
          200: describeJson("The bale as it now stands; a bale voided already is answered unchanged.", Bale),
          404: describeProblem("No bale with that id in the projects the caller works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { reason } = c.req.valid("json")
        const principal = c.get("principal")
        const tx = c.get("tx")
        await getBale(tx, principal, id)
        await lockRow(tx, bale, { companyId: principal.companyId, id })
        const found = (await findBale(tx, principal, id))!
        const transition = baleVoid(found.status as BaleStatus)
        if (transition.kind !== "move") return c.json((await balesOf(tx, principal.companyId, [found]))[0]!)
        const [row] = await tx
          .update(bale)
          .set({ status: transition.to, voidedAt: now(), voidReason: reason })
          .where(and(eq(bale.companyId, principal.companyId), eq(bale.id, id)))
          .returning(columns)
        return c.json((await balesOf(tx, principal.companyId, [row!]))[0]!)
      },
    )
    .get(
      "/unloading-stations/:id/commodity-stock",
      {
        operationId: "getUnloadingStationCommodityStock",
        summary: "The bales a station holds",
        description:
          "The bales standing at the station by project and grade, in the projects the caller works in (one with `projectId`): how many, and their net in kilograms as last weighed. A voided bale is in no row. A reading, never stored; the loose material beside it is `GET /unloading-stations/{id}/stock`, which counts these bales out.",
        module: MODULE,
        action: "view",
        params: IdParam,
        query: CommodityStockQuery,
        invalid: ["the project is not one the caller works in"],
        responses: {
          200: describeJson("The station's commodity stock.", CommodityStock),
          404: describeProblem("No unloading station with that id that the caller reaches."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { projectId } = c.req.valid("query")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const tx = c.get("tx")
        await getStation(tx, principal, id)
        return c.json({ unloadingStationId: id, rows: await commodityStockOf(tx, principal, id, projectId) })
      },
    )
}
