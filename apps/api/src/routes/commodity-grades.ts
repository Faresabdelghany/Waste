// A company's Grades (M25 of #293, #413): the names it sells its sorted
// material under — "OCC 11", "PET clear" — each sorted from one waste
// fraction, under `configure.master` beside its contaminant codes. The code
// and the fraction are set once: the code is the slug a report quotes, and the
// fraction is what every bale of the grade was counted out of in the station's
// loose stock (routes/bales.ts), so a grade that needs another one is another
// grade. Retired by its status, never deleted: a bale and a contract keep the
// grade they name, and the status gates a new one (@waste/domain/status-gates).
import { CommodityGrade, CommodityGradeCreate, CommodityGradeListQuery, CommodityGradePatch } from "@waste/contracts/commodities"
import { Page } from "@waste/contracts/pagination"
import type { Tx } from "@waste/db/client"
import { refuseDuplicate } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { commodityGrade } from "@waste/db/schema/commodities"
import { stampsOf } from "@waste/db/shapes/times"
import { gradeRetired } from "@waste/domain/commodities/rules"
import type { CommodityGradeStatus } from "@waste/domain/commodities/vocabulary"
import { refuseUnless } from "@waste/domain/status-gates"
import { and, eq } from "drizzle-orm"

import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { pageAt } from "../pagination"
import { describeProblem, invalidRequest } from "../problem"
import { scoped } from "../scoped"
import { requireWasteFraction } from "./references"

const MODULE = "configure.master"

const GradePage = Page(CommodityGrade)

const columns = {
  id: commodityGrade.id,
  code: commodityGrade.code,
  name: commodityGrade.name,
  wasteFractionId: commodityGrade.wasteFractionId,
  status: commodityGrade.status,
  createdAt: commodityGrade.createdAt,
  updatedAt: commodityGrade.updatedAt,
}

type Row = Pick<typeof commodityGrade.$inferSelect, keyof typeof columns>

const gradeOf = (row: Row): CommodityGrade => ({ ...row, status: row.status as CommodityGradeStatus, ...stampsOf(row) })

/** `unique (company_id, code)` and `unique (company_id, name)`: each is one grade's inside a company. */
const CODE_TAKEN = "commodity_grade_code_key"
const NAME_TAKEN = "commodity_grade_name_key"
const codeTaken = (code: string) => `This company already has a grade ${JSON.stringify(code)}`
const nameTaken = (name: string) => `This company already has a grade called ${JSON.stringify(name)}`

export const NOT_A_GRADE = "Not a grade of this company"

const { noSuch: noSuchGrade, get: getGrade, list: listGrades } = scoped(commodityGrade, { noun: "grade", reach: "company", columns })

/** What a bale or a contract reads of the grade it names. */
export type GradeRef = { id: string; name: string; wasteFractionId: string; status: CommodityGradeStatus }

/**
 * The grade a body names, afresh: this company's (a 400 at `path` otherwise),
 * answered with its fraction. Its status is gated by `requireActiveGrade`,
 * after the body's other 400s.
 */
export async function requireGrade(tx: Tx, companyId: string, id: string, path = "gradeId"): Promise<GradeRef> {
  const [found] = await tx
    .select({ id: commodityGrade.id, name: commodityGrade.name, wasteFractionId: commodityGrade.wasteFractionId, status: commodityGrade.status })
    .from(commodityGrade)
    .where(and(eq(commodityGrade.companyId, companyId), eq(commodityGrade.id, id)))
    .limit(1)
  if (found === undefined) throw invalidRequest("body", [{ path, message: NOT_A_GRADE }])
  return { ...found, status: found.status as CommodityGradeStatus }
}

/** A new reference to a grade takes an active one: the 409 in the grade's words otherwise. */
export function requireActiveGrade(grade: GradeRef): void {
  refuseUnless(grade.status, ["active"] as const, gradeRetired(grade.name))
}

export function commodityGradeRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/commodity-grades",
      {
        operationId: "listCommodityGrades",
        summary: "The company's grades",
        description:
          "One page of the grades the company sells its sorted material under, oldest first (ids are time-ordered), each with the fraction it is sorted from. `status` narrows the page to the active or the retired, `wasteFractionId` to one fraction's. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: CommodityGradeListQuery,
        invalid: ["the status is not one of the two"],
        responses: {
          200: describeJson("One page of grades.", GradePage),
        },
      },
      async (c) => {
        const { limit, cursor, status, wasteFractionId } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const page = await listGrades(
          c.get("tx"),
          c.get("principal"),
          at,
          status === undefined ? undefined : eq(commodityGrade.status, status),
          wasteFractionId === undefined ? undefined : eq(commodityGrade.wasteFractionId, wasteFractionId),
        )
        return c.json({ ...page, items: page.items.map(gradeOf) })
      },
    )
    .post(
      "/commodity-grades",
      {
        operationId: "createCommodityGrade",
        summary: "Add a grade",
        description:
          "Adds a grade to the company's list. `code` is the stable slug reports quote, set once and lowercase; `name` is what a person and a buyer read; both are unique inside the company. `wasteFractionId` is the waste fraction of this company it is sorted from, set once: a bale of the grade leaves the station's loose stock of that fraction. `status` is `active` unless said. The server mints the id.",
        module: MODULE,
        action: "create",
        body: CommodityGradeCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, names a member the server owns, or names a waste fraction that is not this company's"],
        responses: {
          201: describeCreated("The grade as it was written.", CommodityGrade),
          409: describeProblem("The company already has a grade with that code, or with that name."),
        },
      },
      async (c) => {
        const values = c.req.valid("json")
        const tx = c.get("tx")
        const { companyId } = c.get("principal")
        await requireWasteFraction(tx, companyId, values.wasteFractionId)
        const [row] = await refuseDuplicate({ [CODE_TAKEN]: codeTaken(values.code), [NAME_TAKEN]: nameTaken(values.name) }, () =>
          tx
            .insert(commodityGrade)
            .values({ ...values, id: newId(), companyId })
            .returning(columns),
        )
        return created(c, "/commodity-grades", gradeOf(row!))
      },
    )
    .get(
      "/commodity-grades/:id",
      {
        operationId: "getCommodityGrade",
        summary: "One grade",
        description: "One grade of the caller's company, with the fraction it is sorted from. Another company's grade is a grade that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The grade.", CommodityGrade),
          404: describeProblem("No grade with that id in this company."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        return c.json(gradeOf(await getGrade(c.get("tx"), c.get("principal"), id)))
      },
    )
    .patch(
      "/commodity-grades/:id",
      {
        operationId: "patchCommodityGrade",
        summary: "Rename or retire a grade",
        description:
          "Changes the name, or the status: `inactive` retires the grade from new bales and contracts while every bale and contract that names it keeps it. The code and the fraction are not patchable: the code is the slug reports quote, and the fraction is what every bale of the grade was counted out of.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: CommodityGradePatch,
        invalid: ["the patch is empty or names a field the caller does not own, the code and the fraction included"],
        responses: {
          200: describeJson("The grade as it now stands.", CommodityGrade),
          404: describeProblem("No grade with that id in this company."),
          409: describeProblem("The company already has another grade with that name."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const tx = c.get("tx")
        const { companyId } = c.get("principal")
        const sentences: Record<string, string> = patch.name === undefined ? {} : { [NAME_TAKEN]: nameTaken(patch.name) }
        const [row] = await refuseDuplicate(sentences, () =>
          tx
            .update(commodityGrade)
            .set(patch)
            .where(and(eq(commodityGrade.companyId, companyId), eq(commodityGrade.id, id)))
            .returning(columns),
        )
        if (row === undefined) throw noSuchGrade(id)
        return c.json(gradeOf(row))
      },
    )
}
