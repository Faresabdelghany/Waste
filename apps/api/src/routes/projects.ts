// The company's Projects: the operating scopes (a municipality, a contract, a
// region) everything else is planned inside. `GET /projects` lists them a
// page at a time, `POST /projects` adds one, `GET /projects/:id` reads one
// and `PATCH /projects/:id` changes one. There is no delete: a project that
// has run has routes and pickups behind it, and retiring one is a status, not
// a row disappearing (the statuses grow when the product needs them to).
//
// This is the first route that writes, so it is the first that mints an id
// (@waste/db/ids, ADR-0004): the server owns identity, the body may not carry an
// `id`, and the id is on the row before the insert. And it is the first that
// pages: ordered by id, which for a version 7 id is the order the projects
// were made in, with the cursor of pagination.ts.
//
// Every statement carries `company_id = the caller's` beside the fence, as
// the principal lookup does (auth/principal.ts): the API is the authority and
// RLS the backstop (ADR-0001). A row of another company is therefore a row
// that does not exist here — 404, not 403, which would tell the caller it is
// out there somewhere.
//
// The grant is `configure.organization`, the same as the company's: Settings
// → Company & Projects is one surface. A project's branding on its public
// pages (M22 of #293) is read with the project and written whole through its
// own route, `PUT /projects/:id/branding`, under `configure.portals`:
// Settings › Portals & branding is that module's surface.
import { Project, ProjectBranding, ProjectBrandingReplace, ProjectCreate, ProjectPatch } from "@waste/contracts/organisation"
import { Page, PageRequest } from "@waste/contracts/pagination"
import { project } from "@waste/db/schema/organisation"
import { and, eq } from "drizzle-orm"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem } from "../problem"
import { forbiddenOrFinance, orFinance, PROJECT_FINANCE_FIELDS, requireFinanceFields, underFinance } from "../auth/finance"
import { inProjects, requireOwnProject } from "../auth/projects"
import { scoped } from "../scoped"
import { brandingOf, insertProject, noSuchProject, projectColumns, projectOf, updateProject } from "./project-writes"

const MODULE = "configure.organization"
const ProjectPage = Page(Project)

/** The module whose `edit` writes a project's branding (M22 of #293). */
const PORTALS_MODULE = "configure.portals"

const { get: getProject, list: listProjects } = scoped(project, { noun: "project", reach: "company", columns: projectColumns })

export function projectRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/projects",
      {
        operationId: "listProjects",
        summary: "The company's projects",
        description:
          "One page of the company's projects, oldest first (ids are time-ordered) — or, under `configure.finance` for a role without `configure.organization`, of the projects the caller works in. Hand `nextCursor` back as `cursor` for the next page; `nextCursor` is null on the last one.",
        module: orFinance(MODULE, "view"),
        action: "view",
        query: PageRequest,
        responses: {
          200: describeJson("One page of projects.", ProjectPage),
          403: describeProblem(`${forbiddenOrFinance(MODULE, "view")}.`),
        },
      },
      async (c) => {
        const { limit, cursor } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const principal = c.get("principal")
        const page = await listProjects(c.get("tx"), principal, at, underFinance(principal, MODULE, "view") ? inProjects(project.id, principal) : undefined)
        return c.json(mapPage(page, projectOf))
      },
    )
    .post(
      "/projects",
      {
        operationId: "createProject",
        summary: "Add a project",
        description:
          "Creates a project in the caller's company. The server mints the id; a body that carries one is refused. `weekend` is the days the project rests on, each named once — Saturday and Sunday unless the body says otherwise, Friday and Saturday for a project in Cairo — and `holidayList` the name of the company's holiday list it rests on (`Danish public holidays`, `GET /holiday-lists`; 400 for a name the company holds no list under); null or absent is no list, and a project without one rests on its weekend only, whatever collection calendars it has. `paymentTermsDays` is the days after issue its invoices are due, 0 to 365, 30 unless the body says otherwise, a customer's own terms standing in for theirs, and `paymentReferenceScheme` how they are referenced for payment, `none` unless said: a FI card's (`fik-71`, `fik-75`) needs the company's creditor number (409, `Set the company's FIK creditor number first: a FI card names it`) (#291 C4).",
        module: MODULE,
        action: "create",
        body: ProjectCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, or names one the server owns"],
        responses: {
          201: describeCreated("The project as it was written.", Project),
          409: describeProblem("The company already has a project with that name, or a FI card's scheme is named while the company has no creditor number."),
        },
      },
      async (c) => {
        const values = c.req.valid("json")
        const row = await insertProject(c.get("tx"), c.get("principal").companyId, values)
        return created(c, "/projects", projectOf(row))
      },
    )
    .get(
      "/projects/:id",
      {
        operationId: "getProject",
        summary: "One project",
        description: "One project of the caller's company — under `configure.finance`, for a role without `configure.organization`, one the caller works in. Another company's project is a project that does not exist here.",
        module: orFinance(MODULE, "view"),
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The project.", Project),
          403: describeProblem(`${forbiddenOrFinance(MODULE, "view")}.`),
          404: describeProblem("No project with that id in this company."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const principal = c.get("principal")
        if (underFinance(principal, MODULE, "view")) requireOwnProject(principal, id)
        const row = await getProject(c.get("tx"), principal, id)
        return c.json(projectOf(row))
      },
    )
    .patch(
      "/projects/:id",
      {
        operationId: "patchProject",
        summary: "Change a project",
        description:
          "Changes one project of the caller's company; every field is optional and at least one must be given. `weekend` replaces the days the project rests on with the list given, each of the seven named at most once; `holidayList` puts it on another of the company's holiday lists (400 for a name the company holds none under), or as null takes it away, and a project without one rests on its weekend only, whatever collection calendars it has. A change of `weekend` or of `holidayList` releases in the same transaction the hold on each route the office moved by hand (`heldAt`) that the change re-decides — one standing where its scheme put the collection, when the change moves or skips that collection, and one the office moved to a day the change makes a holiday its scheme moves collections off — so the next generation run plans them with their neighbours (#226). `publicSlug` publishes the project on the public door under that name (`GET /public/<slug>`, ADR-0010), unique across every company; null unpublishes it: its public pages answer 404 from the next request, and an answer someone cached before (they may keep one for a minute) runs out within that minute. `paymentTermsDays` and `paymentReferenceScheme` (#291 C4) date and reference the invoices its next run issues — an issued invoice keeps its own — and a FI card's scheme needs the company's creditor number (409, `Set the company's FIK creditor number first: a FI card names it`), under the company's row lock; `weightTolerancePercent` is how far a weighbridge's net may differ from what the stops weighed on board before an unload reads as above tolerance, in whole percent from 1 to 100 (5 when a project is made without one). A role with `configure.finance` and not `configure.organization` changes the payment terms, the reference scheme and `holdForReview` of a project it works in, and nothing else (403).",
        module: orFinance(MODULE, "edit"),
        action: "edit",
        params: IdParam,
        body: ProjectPatch,
        invalid: ["the patch is empty, names a field the caller does not own, holds a value of the wrong shape, or names a weekend day outside the seven or twice"],
        responses: {
          200: describeJson("The project as it now stands.", Project),
          404: describeProblem("No project with that id in this company."),
          403: describeProblem(`${forbiddenOrFinance(MODULE, "edit")}, or the patch names a field other than the payment terms under \`configure.finance\`.`),
          409: describeProblem("The company already has another project with that name, another project already publishes itself under that slug, or a FI card's scheme is named while the company has no creditor number."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const companyId = principal.companyId
        requireFinanceFields(principal, MODULE, patch, PROJECT_FINANCE_FIELDS)
        if (underFinance(principal, MODULE, "edit")) requireOwnProject(principal, id)
        return c.json(projectOf(await updateProject(tx, companyId, id, patch)))
      },
    )
    .put(
      "/projects/:id/branding",
      {
        operationId: "replaceProjectBranding",
        summary: "Set a project's branding",
        description:
          "Replaces one project's branding on its public pages whole (M22 of #293): `brandColor`, a colour as `#RRGGBB` drawn behind white text, refused unless white text on it meets WCAG 2.1 AA's contrast for normal text (4.5 to 1); `logoUrl`, an image the project serves itself; and `accessibilityStatementUrl`, the statement it publishes (in Denmark, through Digitaliseringsstyrelsen's WAS tool) — each address https. A null is none: the public pages look as they do unbranded, and name no statement. Read back as the project's `branding`; every change is in the project's audit history.",
        module: PORTALS_MODULE,
        action: "edit",
        params: IdParam,
        body: ProjectBrandingReplace,
        invalid: ["the body is missing a field, names one the server does not take, holds a colour that is not `#RRGGBB` or that white text cannot be read on at WCAG 2.1 AA, or an address that is not https"],
        responses: {
          200: describeJson("The branding as it now stands.", ProjectBranding),
          404: describeProblem("No project with that id in this company."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const branding = c.req.valid("json")
        const companyId = c.get("principal").companyId
        const [row] = await c
          .get("tx")
          .update(project)
          .set(branding)
          .where(and(eq(project.companyId, companyId), eq(project.id, id)))
          .returning(projectColumns)
        if (row === undefined) throw noSuchProject(id)
        return c.json(brandingOf(row))
      },
    )
}
