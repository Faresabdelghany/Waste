// A Project's row on the wire and the two statements that write one, shared by
// the company's own `/projects` (projects.ts) and a Platform Operator's
// `/platform/companies/:id/projects` (platform.ts, ADR-0015): each runs in a
// transaction fenced to `companyId`, so a rule on a project is written once.
import type { Project, ProjectCreate, ProjectPatch } from "@waste/contracts/organisation"
import type { Tx } from "@waste/db/client"
import { changeProjectCalendars } from "@waste/db/commands/route-holds"
import { refuseDuplicate } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { project } from "@waste/db/schema/organisation"
import { stampsOf } from "@waste/db/shapes/times"
import { and, eq } from "drizzle-orm"

import { noSuchRow } from "../problem"
import { requireHolidayList } from "./holiday-lists"

export const projectColumns = {
  id: project.id,
  name: project.name,
  kind: project.kind,
  language: project.language,
  timezone: project.timezone,
  status: project.status,
  weekend: project.weekend,
  holidayList: project.holidayList,
  weightTolerancePercent: project.weightTolerancePercent,
  createdAt: project.createdAt,
  updatedAt: project.updatedAt,
}

export type ProjectRow = Pick<typeof project.$inferSelect, keyof typeof projectColumns>

/** The row on the wire. `status` is text with a CHECK in the database and this enum here; @waste/domain/access/vocabulary holds the two lists in lockstep. `weekend` is a `text[]` held to the seven by the same tuple the enum reads. */
export function projectOf(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    language: row.language,
    timezone: row.timezone,
    status: row.status,
    weekend: row.weekend,
    holidayList: row.holidayList,
    weightTolerancePercent: row.weightTolerancePercent,
    ...stampsOf(row),
  }
}

/** `unique (company_id, name)`: a name is one project's inside a company, and free in the next. */
const NAME_TAKEN = "project_name_key"
const nameTaken = (name: string) => `This company already has a project called ${JSON.stringify(name)}`

export const noSuchProject = (id: string) => noSuchRow("project", id, "in this company")

export async function insertProject(tx: Tx, companyId: string, values: ProjectCreate): Promise<ProjectRow> {
  await requireHolidayList(tx, companyId, values.holidayList)
  const [row] = await refuseDuplicate({ [NAME_TAKEN]: nameTaken(values.name) }, () =>
    tx
      .insert(project)
      // The body first, the server's own last: a member the strict schema
      // would have refused still could not take the id or the tenant from
      // the two that decide them.
      .values({ ...values, id: newId(), companyId })
      .returning(projectColumns),
  )
  return row
}

export async function updateProject(tx: Tx, companyId: string, id: string, patch: ProjectPatch): Promise<ProjectRow> {
  // A new weekend or holiday list re-decides the project's held routes (#226): the calendar is read before and after the patch.
  const changesCalendar = patch.weekend !== undefined || patch.holidayList !== undefined
  if (changesCalendar) {
    // The path's row first (404), then the 400 of a list the company does not hold.
    const [found] = await tx.select({ id: project.id }).from(project).where(and(eq(project.companyId, companyId), eq(project.id, id))).limit(1)
    if (found === undefined) throw noSuchProject(id)
    await requireHolidayList(tx, companyId, patch.holidayList)
  }
  const sentences: Record<string, string> = patch.name === undefined ? {} : { [NAME_TAKEN]: nameTaken(patch.name) }
  const update = () => refuseDuplicate(sentences, () => tx.update(project).set(patch).where(and(eq(project.companyId, companyId), eq(project.id, id))).returning(projectColumns))
  const [row] = changesCalendar ? await changeProjectCalendars(tx, [{ companyId, projectId: id }], update) : await update()
  if (row === undefined) throw noSuchProject(id)
  return row
}
