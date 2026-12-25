// GET /me: who the caller is here, as the request path resolved it. The body
// is the Principal (auth/principal.ts) in the shape @waste/contracts/me
// spells, everything in it looked up to let the request through, and each
// project's calendar beside it (#777): its weekend and its holiday list with
// the days, read in one statement of its own and only here, not on every
// request's Principal. A role that views neither the organisation nor the
// holiday lists (an Operations Manager, a Route Planner) previews a scheme's
// dates on its project's calendar all the same, as generation decides them. The frontend reads it once after sign-in for the
// sidebar and the permission gates, and again whenever it wants to know
// whether a grant or a project changed under it. It asks no grant, and says
// more than the derived 401 and 403 (operation.ts): the 403 here is the
// account's refusal, on which a client ends its session.
import { Me } from "@waste/contracts/me"
import type { Tx } from "@waste/db/client"
import { holidayList, holidayListHoliday, project } from "@waste/db/schema/organisation"
import { NO_ACTIVE_ACCOUNT } from "@waste/domain/access/accounts"
import { and, eq, inArray, sql } from "drizzle-orm"
import { resolver } from "hono-openapi"

import type { Principal } from "../auth/principal"
import type { RouteDeps } from "../deps"
import { routes } from "../operation"
import { describeProblem } from "../problem"

type ProjectCalendar = Pick<Me["projects"][number], "weekend" | "holidayList">

/** The calendar of each of the principal's projects, by id: one statement, the list's days aggregated beside the project; none asked where the account works in no project. */
export async function projectCalendarsOf(tx: Tx, principal: Principal): Promise<Map<string, ProjectCalendar>> {
  const ids = principal.projects.map((own) => own.id)
  if (ids.length === 0) return new Map()
  const rows = await tx
    .select({
      id: project.id,
      weekend: project.weekend,
      holidayList: project.holidayList,
      // Spelled with aliases: a one-table select leaves drizzle's columns unqualified, and both tables have `company_id`, `id` and `name`.
      holidays: sql<unknown>`coalesce((select json_agg(json_build_object('day', "day_row"."day", 'name', "day_row"."name") order by "day_row"."day") from ${holidayListHoliday} "day_row" inner join ${holidayList} "list" on "list"."company_id" = "day_row"."company_id" and "list"."id" = "day_row"."holiday_list_id" where "list"."company_id" = ${principal.companyId} and "list"."name" = ${project}."holiday_list"), '[]'::json)`,
    })
    .from(project)
    .where(and(eq(project.companyId, principal.companyId), inArray(project.id, ids)))
  return new Map(
    rows.map((row) => {
      const holidays = (typeof row.holidays === "string" ? JSON.parse(row.holidays) : row.holidays) as { day: string; name: string | null }[]
      return [row.id, { weekend: [...row.weekend], holidayList: row.holidayList === null ? null : { name: row.holidayList, holidays } }] as const
    }),
  )
}

/** A project's calendar, which the statement read in the Principal's own transaction; never a default weekend standing in for one unread. */
function calendarOf(calendars: ReadonlyMap<string, ProjectCalendar>, projectId: string): ProjectCalendar {
  const calendar = calendars.get(projectId)
  if (calendar === undefined) throw new Error(`GET /me: no calendar read for project ${projectId}`)
  return calendar
}

export function meOf(principal: Principal, calendars: ReadonlyMap<string, ProjectCalendar>): Me {
  return {
    user: { ...principal.user, status: "active", platformOperator: principal.platformOperator },
    company: principal.company,
    role: {
      ...principal.role,
      grants: principal.grants.map((grant) => ({ moduleKey: grant.moduleKey, actions: [...grant.actions] })),
    },
    projects: principal.projects.map((own) => ({ ...own, ...calendarOf(calendars, own.id) })),
    serviceProvider: principal.serviceProvider,
    driver: principal.driver,
  }
}

export function meRoutes(deps: RouteDeps) {
  return routes(deps).get(
    "/me",
    {
      operationId: "getMe",
      summary: "Who am I here?",
      description:
        "The caller as this request resolved them: the account the token is bound to, its company, its role with the grants in force, the projects it works in — each with its clock, its currency and its calendar: the days it rests on and the holiday list it rests on with that list's days, whatever the role's grants, so a scheme's dates are previewed as generation decides them —, its Service Provider, if any, and the active driver profile bound to it, if any — a client lands a driver on the driver's app by that and nothing else. Nothing is cached: a changed grant shows on the next call.",
      responses: {
        200: {
          description: "The caller's account, company, role with grants, projects, Service Provider and driver profile.",
          content: { "application/json": { schema: resolver(Me) } },
        },
        401: describeProblem("No usable token: none sent, not one Bearer token, or a token this project did not issue (see WWW-Authenticate)."),
        403: describeProblem(
          `A valid token, but no active account in its company is bound to it, or it names no company at all: the problem's type is \`${NO_ACTIVE_ACCOUNT.type}\`, the refusal of the account rather than the request, on which a client ends its session.`,
        ),
      },
    },
    async (c) => c.json(meOf(c.get("principal"), await projectCalendarsOf(c.get("tx"), c.get("principal")))),
  )
}
