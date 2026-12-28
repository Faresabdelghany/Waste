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
// → Company & Projects is one surface.
import { Project, ProjectCreate, ProjectPatch } from "@waste/contracts/organisation"
import { Page, PageRequest } from "@waste/contracts/pagination"
import { project } from "@waste/db/schema/organisation"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem } from "../problem"
import { scoped } from "../scoped"
import { insertProject, projectColumns, projectOf, updateProject } from "./project-writes"

const MODULE = "configure.organization"
const ProjectPage = Page(Project)

const { get: getProject, list: listProjects } = scoped(project, { noun: "project", reach: "company", columns: projectColumns })

export function projectRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/projects",
      {
        operationId: "listProjects",
        summary: "The company's projects",
        description:
          "One page of the company's projects, oldest first (ids are time-ordered). Hand `nextCursor` back as `cursor` for the next page; `nextCursor` is null on the last one.",
        module: MODULE,
        action: "view",
        query: PageRequest,
        responses: {
          200: describeJson("One page of projects.", ProjectPage),
        },
      },
      async (c) => {
        const { limit, cursor } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const page = await listProjects(c.get("tx"), c.get("principal"), at)
        return c.json(mapPage(page, projectOf))
      },
    )
    .post(
      "/projects",
      {
        operationId: "createProject",
        summary: "Add a project",
        description:
          "Creates a project in the caller's company. The server mints the id; a body that carries one is refused. `weekend` is the days the project rests on, each named once — Saturday and Sunday unless the body says otherwise, Friday and Saturday for a project in Cairo — and `holidayList` the name of the company's holiday list it rests on (`Danish public holidays`, `GET /holiday-lists`; 400 for a name the company holds no list under); null or absent is no list, and a project without one rests on its weekend only, whatever collection calendars it has.",
        module: MODULE,
        action: "create",
        body: ProjectCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, or names one the server owns"],
        responses: {
          201: describeCreated("The project as it was written.", Project),
          409: describeProblem("The company already has a project with that name."),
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
        description: "One project of the caller's company. Another company's project is a project that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The project.", Project),
          404: describeProblem("No project with that id in this company."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const row = await getProject(c.get("tx"), c.get("principal"), id)
        return c.json(projectOf(row))
      },
    )
    .patch(
      "/projects/:id",
      {
        operationId: "patchProject",
        summary: "Change a project",
        description:
          "Changes one project of the caller's company; every field is optional and at least one must be given. `weekend` replaces the days the project rests on with the list given, each of the seven named at most once; `holidayList` puts it on another of the company's holiday lists (400 for a name the company holds none under), or as null takes it away, and a project without one rests on its weekend only, whatever collection calendars it has. A change of `weekend` or of `holidayList` releases in the same transaction the hold on each route the office moved by hand (`heldAt`) that the change re-decides — one standing where its scheme put the collection, when the change moves or skips that collection, and one the office moved to a day the change makes a holiday its scheme moves collections off — so the next generation run plans them with their neighbours (#226). `weightTolerancePercent` is how far a weighbridge's net may differ from what the stops weighed on board before an unload reads as above tolerance, in whole percent from 1 to 100 (5 when a project is made without one).",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: ProjectPatch,
        invalid: ["the patch is empty, names a field the caller does not own, holds a value of the wrong shape, or names a weekend day outside the seven or twice"],
        responses: {
          200: describeJson("The project as it now stands.", Project),
          404: describeProblem("No project with that id in this company."),
          409: describeProblem("The company already has another project with that name."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        return c.json(projectOf(await updateProject(c.get("tx"), c.get("principal").companyId, id, patch)))
      },
    )
}
