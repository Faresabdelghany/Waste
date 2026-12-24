// A Project's row on the wire and the two statements that write one, shared by
// the company's own `/projects` (projects.ts) and a Platform Operator's
// `/platform/companies/:id/projects` (platform.ts, ADR-0015): each runs in a
// transaction fenced to `companyId`, so a rule on a project is written once.
import type { PaymentReferenceScheme } from "@waste/contracts/finance"
import type { Project, ProjectBranding, ProjectCreate, ProjectPatch } from "@waste/contracts/organisation"
import type { Tx } from "@waste/db/client"
import { changeProjectCalendars } from "@waste/db/commands/route-holds"
import { lockRow, refuseDuplicate } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { company, project } from "@waste/db/schema/organisation"
import { stampsOf } from "@waste/db/shapes/times"
import { and, eq } from "drizzle-orm"

import { noSuchRow, problem } from "../problem"
import { requireHolidayList } from "./holiday-lists"

export const projectColumns = {
  id: project.id,
  name: project.name,
  kind: project.kind,
  language: project.language,
  currency: project.currency,
  timezone: project.timezone,
  status: project.status,
  weekend: project.weekend,
  holidayList: project.holidayList,
  publicSlug: project.publicSlug,
  paymentTermsDays: project.paymentTermsDays,
  paymentReferenceScheme: project.paymentReferenceScheme,
  weightTolerancePercent: project.weightTolerancePercent,
  holdForReview: project.holdForReview,
  brandColor: project.brandColor,
  logoUrl: project.logoUrl,
  accessibilityStatementUrl: project.accessibilityStatementUrl,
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
    currency: row.currency,
    timezone: row.timezone,
    status: row.status,
    weekend: row.weekend,
    holidayList: row.holidayList,
    publicSlug: row.publicSlug,
    paymentTermsDays: row.paymentTermsDays,
    paymentReferenceScheme: row.paymentReferenceScheme,
    weightTolerancePercent: row.weightTolerancePercent,
    holdForReview: row.holdForReview,
    branding: brandingOf(row),
    ...stampsOf(row),
  }
}

/** The branding's three columns on the wire; null each is none. */
export const brandingOf = (row: Pick<ProjectRow, "brandColor" | "logoUrl" | "accessibilityStatementUrl">): ProjectBranding => ({
  brandColor: row.brandColor,
  logoUrl: row.logoUrl,
  accessibilityStatementUrl: row.accessibilityStatementUrl,
})

/** What a project moved to a FI card's scheme is told while its company has no creditor number (#291 C4). */
export const NO_FIK_CREDITOR = "Set the company's FIK creditor number first: a FI card names it"

/** A FI card's scheme names the company's creditor number (#291 C4): asked under the company's row lock, which clearing the number takes too, so the two take turns. */
async function requireFikCreditor(tx: Tx, companyId: string, scheme: PaymentReferenceScheme | undefined): Promise<void> {
  if (scheme === undefined || scheme === "none") return
  await lockRow(tx, company, { companyId, id: companyId })
  const [found] = await tx.select({ creditor: company.fikCreditorNumber }).from(company).where(eq(company.id, companyId)).limit(1)
  if (found === undefined || found.creditor === null) throw problem(409, { detail: NO_FIK_CREDITOR })
}

/** `unique (company_id, name)`: a name is one project's inside a company, and free in the next. */
const NAME_TAKEN = "project_name_key"
const nameTaken = (name: string) => `This company already has a project called ${JSON.stringify(name)}`

/** `unique (public_slug)`, across every company (ADR-0010): one public address names one project. The sentence names no other company, since the slug is the one thing about that project anyone may know. */
const SLUG_TAKEN = "project_public_slug_key"
const slugTaken = (slug: string) => `Another project already publishes itself as ${JSON.stringify(slug)}; choose another slug`

export const noSuchProject = (id: string) => noSuchRow("project", id, "in this company")

export async function insertProject(tx: Tx, companyId: string, values: ProjectCreate): Promise<ProjectRow> {
  await requireFikCreditor(tx, companyId, values.paymentReferenceScheme)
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
  if (changesCalendar || (patch.paymentReferenceScheme !== undefined && patch.paymentReferenceScheme !== "none")) {
    // The path's row first (404), then the 400 of a list the company does not hold, then the 409 the body's scheme needs.
    const [found] = await tx.select({ id: project.id }).from(project).where(and(eq(project.companyId, companyId), eq(project.id, id))).limit(1)
    if (found === undefined) throw noSuchProject(id)
    await requireHolidayList(tx, companyId, patch.holidayList)
    if (patch.paymentReferenceScheme !== undefined) await requireFikCreditor(tx, companyId, patch.paymentReferenceScheme)
  }
  const sentences: Record<string, string> = {
    ...(patch.name === undefined ? {} : { [NAME_TAKEN]: nameTaken(patch.name) }),
    ...(patch.publicSlug == null ? {} : { [SLUG_TAKEN]: slugTaken(patch.publicSlug) }),
  }
  const update = () => refuseDuplicate(sentences, () => tx.update(project).set(patch).where(and(eq(project.companyId, companyId), eq(project.id, id))).returning(projectColumns))
  const [row] = changesCalendar ? await changeProjectCalendars(tx, [{ companyId, projectId: id }], update) : await update()
  if (row === undefined) throw noSuchProject(id)
  return row
}
