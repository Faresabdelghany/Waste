// Settings › Company & projects for a Platform Operator (ADR-0015): every
// Company, one added with its primary administrator, and the Projects of any
// one of them. Each route stands behind the operator's
// door (auth/operator.ts) and asks no grant: a role is a company's, and no
// company decides who runs the platform.
//
// The list reads through `wms.platform_companies()`, which answers an
// operator alone; everything else is a statement inside the named company's
// own fence, and a Project is written by the functions `/projects` writes
// with (project-writes.ts), so the rules are one set.
//
// A company's administrator is an Invitation: no e-mail is sent and no Login
// is made here (#390), and the Login made for the address is bound to it on
// first sign-in.
import { Id } from "@waste/contracts/ids"
import { Project, ProjectCreate, ProjectPatch } from "@waste/contracts/organisation"
import { Page, PageRequest } from "@waste/contracts/pagination"
import { PlatformCompany, PlatformCompanyCreate, PlatformCompanyPatch } from "@waste/contracts/platform"
import type { Tx } from "@waste/db/client"
import { companyRegistered, insertCompany, invitationOpen } from "@waste/db/commands/provision-company"
import { refuseDuplicate } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { company, project } from "@waste/db/schema/organisation"
import type { CompanyStatus } from "@waste/domain/access/vocabulary"
import { and, asc, eq, gt, sql, type SQL } from "drizzle-orm"
import * as z from "zod"

import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { fetchLimit, mapPage, pageAt, pageOf } from "../pagination"
import { describeProblem, problem } from "../problem"
import { insertProject, noSuchProject, projectColumns, projectOf, updateProject } from "./project-writes"

const CompanyPage = Page(PlatformCompany)
const ProjectPage = Page(Project)
const ProjectParams = z.object({ id: Id, projectId: Id })

type CompanyRow = {
  id: string
  created_at: string
  updated_at: string
  name: string
  legal_name: string
  registration_number: string
  country: string
  language: string | null
  status: CompanyStatus
  project_count: number
  administrator_name: string | null
  administrator_email: string | null
  administrator_signed_in: boolean | null
}

const companyOf = (row: CompanyRow): PlatformCompany => ({
  id: row.id,
  name: row.name,
  legalName: row.legal_name,
  registrationNumber: row.registration_number,
  country: row.country,
  language: row.language,
  status: row.status,
  projectCount: row.project_count,
  primaryAdministrator:
    row.administrator_name === null || row.administrator_email === null
      ? null
      : { fullName: row.administrator_name, email: row.administrator_email, status: row.administrator_signed_in === true ? "active" : "invited" },
  // The raw face hands an instant over as Postgres spells it.
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
})

const companies = async (tx: Tx, where: SQL, limit: number): Promise<CompanyRow[]> => [
  ...(await tx.execute<CompanyRow>(sql`select * from wms.platform_companies() c where ${where} order by c.id limit ${limit}`)),
]

const noSuchCompany = (id: string) => problem(404, { detail: `No company ${id}` })

async function oneCompany(tx: Tx, id: string): Promise<PlatformCompany> {
  const [row] = await companies(tx, sql`c.id = ${id}`, 1)
  if (row === undefined) throw noSuchCompany(id)
  return companyOf(row)
}

/** The path's company, or its 404, inside the transaction fenced to it. */
async function requireCompany(tx: Tx, id: string): Promise<void> {
  const [found] = await tx.select({ id: company.id }).from(company).where(eq(company.id, id)).limit(1)
  if (found === undefined) throw noSuchCompany(id)
}

const REGISTRATION_TAKEN = "company_country_registration_number_key"
const NO_COMPANY = describeProblem("No company with that id.")
const NO_PROJECT = describeProblem("No company with that id, or no project with that id in it.")

export function platformRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/platform/companies",
      {
        operationId: "listPlatformCompanies",
        summary: "Every company on the platform",
        description: "One page of every company, oldest first, each with its count of projects and its primary administrator, for a platform operator. Hand `nextCursor` back as `cursor` for the next page; it is null on the last one.",
        operator: true,
        query: PageRequest,
        responses: { 200: describeJson("One page of companies.", CompanyPage) },
      },
      async (c) => {
        const { after, limit } = pageAt(c.req.valid("query"))
        const rows = await c.get("transact")((tx) => companies(tx, after === undefined ? sql`true` : sql`c.id > ${after}`, fetchLimit(limit)))
        return c.json(mapPage(pageOf(rows, limit), companyOf))
      },
    )
    .post(
      "/platform/companies",
      {
        operationId: "createPlatformCompany",
        summary: "Add a company",
        description:
          "Makes a company, onboarding, with everything one starts with: the system roles and their grants, the default decommission reasons and ticket types, and its primary administrator as an invitation in every project. A first project is made beside it where the body names one; without one the company starts with none. No e-mail is sent and no login is made: the login made for the administrator's address is bound to the account on its first sign-in.",
        operator: true,
        body: PlatformCompanyCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, or names one the server owns"],
        responses: {
          201: describeCreated("The company as it was written.", PlatformCompany),
          409: describeProblem("A company is registered under that number in that country already, or the address has an open invitation already."),
        },
      },
      async (c) => {
        const { project: first, administrator, ...identity } = c.req.valid("json")
        const invited = await c.get("transact")(async (tx) => {
          const [answer] = await tx.execute<{ open: boolean | null }>(sql`select wms.platform_invitation_open(${administrator.email.trim()}) as open`)
          return answer?.open
        })
        if (invited !== false) throw problem(409, { detail: invitationOpen(administrator.email.trim().toLowerCase()) })
        const companyId = newId()
        await c.get("inCompany")(companyId, (tx) => insertCompany(tx, companyId, { company: identity, project: first, administrator }, newId))
        return created(c, "/platform/companies", await c.get("transact")((tx) => oneCompany(tx, companyId)))
      },
    )
    .get(
      "/platform/companies/:id",
      {
        operationId: "getPlatformCompany",
        summary: "One company",
        description: "One company, with its count of projects and its primary administrator, for a platform operator.",
        operator: true,
        params: IdParam,
        responses: { 200: describeJson("The company.", PlatformCompany), 404: NO_COMPANY },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        return c.json(await c.get("transact")((tx) => oneCompany(tx, id)))
      },
    )
    .patch(
      "/platform/companies/:id",
      {
        operationId: "patchPlatformCompany",
        summary: "Change a company's identity",
        description: "Changes a company's name, legal name, registration number or language; every field is optional and at least one must be given.",
        operator: true,
        params: IdParam,
        body: PlatformCompanyPatch,
        invalid: ["the patch is empty, names a field the caller does not own, or holds a value of the wrong shape"],
        responses: {
          200: describeJson("The company as it now stands.", PlatformCompany),
          404: NO_COMPANY,
          409: describeProblem("Another company is registered under that number in the same country."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        await c.get("inCompany")(id, async (tx) => {
          const [found] = await tx.select({ country: company.country }).from(company).where(eq(company.id, id)).limit(1)
          if (found === undefined) throw noSuchCompany(id)
          await refuseDuplicate(patch.registrationNumber === undefined ? {} : { [REGISTRATION_TAKEN]: companyRegistered(found.country, patch.registrationNumber) }, () =>
            tx.update(company).set(patch).where(eq(company.id, id)),
          )
        })
        return c.json(await c.get("transact")((tx) => oneCompany(tx, id)))
      },
    )
    .get(
      "/platform/companies/:id/projects",
      {
        operationId: "listPlatformCompanyProjects",
        summary: "A company's projects",
        description: "One page of a company's projects, oldest first, for a platform operator.",
        operator: true,
        params: IdParam,
        query: PageRequest,
        responses: { 200: describeJson("One page of projects.", ProjectPage), 404: NO_COMPANY },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { after, limit } = pageAt(c.req.valid("query"))
        const rows = await c.get("inCompany")(id, async (tx) => {
          await requireCompany(tx, id)
          return await tx
            .select(projectColumns)
            .from(project)
            .where(and(eq(project.companyId, id), after === undefined ? undefined : gt(project.id, after)))
            .orderBy(asc(project.id))
            .limit(fetchLimit(limit))
        })
        return c.json(mapPage(pageOf(rows, limit), projectOf))
      },
    )
    .post(
      "/platform/companies/:id/projects",
      {
        operationId: "createPlatformCompanyProject",
        summary: "Add a project to a company",
        description: "Creates a project in the company the path names, under the rules of `POST /projects`.",
        operator: true,
        params: IdParam,
        body: ProjectCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, or names one the server owns"],
        responses: {
          201: describeCreated("The project as it was written.", Project),
          404: NO_COMPANY,
          409: describeProblem("The company already has a project with that name, or a FI card's scheme is named while the company has no creditor number."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const values = c.req.valid("json")
        const row = await c.get("inCompany")(id, async (tx) => {
          await requireCompany(tx, id)
          return await insertProject(tx, id, values)
        })
        return created(c, `/platform/companies/${id}/projects`, projectOf(row))
      },
    )
    .get(
      "/platform/companies/:id/projects/:projectId",
      {
        operationId: "getPlatformCompanyProject",
        summary: "One project of a company",
        description: "One project of the company the path names, for a platform operator.",
        operator: true,
        params: ProjectParams,
        invalid: ["the path does not hold two ids"],
        responses: { 200: describeJson("The project.", Project), 404: NO_PROJECT },
      },
      async (c) => {
        const { id, projectId } = c.req.valid("param")
        const [row] = await c.get("inCompany")(id, (tx) =>
          tx
            .select(projectColumns)
            .from(project)
            .where(and(eq(project.companyId, id), eq(project.id, projectId)))
            .limit(1),
        )
        if (row === undefined) throw noSuchProject(projectId)
        return c.json(projectOf(row))
      },
    )
    .patch(
      "/platform/companies/:id/projects/:projectId",
      {
        operationId: "patchPlatformCompanyProject",
        summary: "Change a project of a company",
        description: "Changes one project of the company the path names, under the rules of `PATCH /projects/:id`.",
        operator: true,
        params: ProjectParams,
        body: ProjectPatch,
        invalid: ["the path does not hold two ids", "the patch is empty, names a field the caller does not own, or holds a value of the wrong shape"],
        responses: {
          200: describeJson("The project as it now stands.", Project),
          404: NO_PROJECT,
          409: describeProblem("The company already has another project with that name, another project already publishes itself under that slug, or a FI card's scheme is named while the company has no creditor number."),
        },
      },
      async (c) => {
        const { id, projectId } = c.req.valid("param")
        const patch = c.req.valid("json")
        return c.json(projectOf(await c.get("inCompany")(id, (tx) => updateProject(tx, id, projectId, patch))))
      },
    )
}
