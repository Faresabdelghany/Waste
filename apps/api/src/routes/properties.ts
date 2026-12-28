// Where the company serves (Issue #78): the service address and the point it
// stands on. `GET /properties` lists them, `POST /properties` registers one,
// `GET /properties/:id` reads one and `PATCH /properties/:id` changes one. No
// delete: a property that has been served is behind containers and
// collections, and `status: "inactive"` is what "remove a property" means
// here.
//
// A Property is project-scoped, so every statement carries the tenant and
// `inProjects` (auth/projects.ts): a caller reads the properties of the
// projects it works in, a create names one of those in the body (400 on
// `projectId`), and the project is not patchable — a record does not move
// between projects.
//
// `location` is the first point this system stores rather than derives. It
// goes in and comes back as GeoJSON (@waste/db/schema/geometry), and it is
// nullable because a property is registered before it is geocoded. A point
// off the globe is refused by the contracts, naming the ordinate, before the
// database is asked and long before its `st_xmin` check would answer 23514.
//
// The grant is `customers.properties`, the surface's own. The writes are
// property-writes.ts's, which the CSV import runs too.
import type { FlatPoint } from "@waste/contracts/geojson"
import { Page } from "@waste/contracts/pagination"
import { PlanningAreasAt, PlanningAreasAtQuery } from "@waste/contracts/planning-areas"
import { Property, PropertyCreate, PropertyListQuery, PropertyPatch } from "@waste/contracts/properties"
import { planningAreasAt } from "@waste/db/query/zones"
import { property } from "@waste/db/schema/properties"
import { eq } from "drizzle-orm"
import { projectToday } from "@waste/db/query/project-clock"
import { requireProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem } from "../problem"
import { addressLookup, foundAddress } from "./addresses"
import { areaOf } from "./planning-areas"
import { createProperty, getProperty, listProperties, patchProperty, propertyOf } from "./property-writes"

const MODULE = "customers.properties"
const PropertyPage = Page(Property)

export function propertyRoutes(deps: RouteDeps) {
  const { now } = deps
  /** A body's `addressId` read from the address register before the guard opens the request's transaction (routes/addresses.ts, #291 C13). */
  const lookup = addressLookup(deps)
  return routes(deps)
    .get(
      "/properties",
      {
        operationId: "listProperties",
        summary: "The properties the caller's projects serve",
        description:
          "One page of properties, oldest first (ids are time-ordered), from the projects the caller works in — an account that works in none, such as a service provider's, reads an empty page. `projectId` narrows it to one of those projects; naming another is refused. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: PropertyListQuery,
        invalid: ["`projectId` is not a project this account works in"],
        responses: {
          200: describeJson("One page of properties.", PropertyPage),
        },
      },
      async (c) => {
        const { limit, cursor, projectId } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const page = await listProperties(c.get("tx"), principal, at, projectId === undefined ? undefined : eq(property.projectId, projectId))
        return c.json(mapPage(page, propertyOf))
      },
    )
    .post(
      "/properties",
      {
        operationId: "createProperty",
        summary: "Register a property",
        description:
          "Registers a service address in one project, which must be a project the caller works in. The name is unique inside the project and the registry identifier, where given, inside the company. The status defaults to `active` and the location is null until the address is geocoded; a location outside the WGS 84 range is refused before the database sees it. The address is typed (`address`), or found in the address register (`addressId`, from `GET /addresses`): then the register's designation is the address, its parts are stored beside it, and its BFE number and access point are the registry identifier and the location wherever the body sets neither, so the property is geocoded as it is created. The server mints the id.",
        module: MODULE,
        action: "create",
        before: [lookup],
        body: PropertyCreate,
        invalid: ["the body is missing a field, names a member the server owns, names a project this account does not work in, holds a point outside the WGS 84 range, gives both `address` and `addressId`, or names an `addressId` the register does not hold"],
        responses: {
          201: describeCreated("The property as it was written.", Property),
          409: describeProblem("The project already has a property with that name, or the company one with that registry identifier."),
          502: describeProblem("The body names an `addressId` and the address register did not answer: try again, or type the address and place the point by hand."),
          503: describeProblem("The body names an `addressId` on a deployment with no address register: type the address."),
        },
      },
      async (c) => created(c, "/properties", await createProperty(c.get("tx"), c.get("principal"), c.req.valid("json"), foundAddress(c))),
    )
    .get(
      "/properties/:id",
      {
        operationId: "getProperty",
        summary: "One property",
        description:
          "One property of a project the caller works in. A property of another company, or of a project this account does not work in, is a property that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The property.", Property),
          404: describeProblem("No property with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        return c.json(propertyOf(await getProperty(c.get("tx"), c.get("principal"), id)))
      },
    )
    .get(
      "/properties/:id/zones",
      {
        operationId: "listPropertyZones",
        summary: "The zones a property lies in",
        description:
          "The address → zone read (O29 of #290): the planning areas of the property's project whose boundary in force on `on` contains the property's point, in code order. Two areas may overlap, so a property can lie in several; an area with no boundary in force on the day holds nothing. `on` defaults to today on the project's clock and `purpose` to `notification`; another purpose asks the same of route-planning or service-operations areas. A property with no point yet lies in none.",
        module: MODULE,
        action: "view",
        params: IdParam,
        query: PlanningAreasAtQuery,
        invalid: ["`on` is not a day", "`purpose` is not one of the three"],
        responses: {
          200: describeJson("The areas the property lies in on the day, in code order; none when it has no point or no area holds it.", PlanningAreasAt),
          404: describeProblem("No property with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { on, purpose } = c.req.valid("query")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getProperty(tx, principal, id)
        const scope = { companyId: principal.companyId, projectId: row.projectId }
        const day = on ?? (await projectToday(tx, scope, now)())
        const location = row.location as FlatPoint | null
        const rows = location === null ? [] : await planningAreasAt(tx, scope, location.coordinates, day, purpose)
        return c.json({ on: day, purpose, items: rows.map(areaOf) } satisfies PlanningAreasAt)
      },
    )
    .patch(
      "/properties/:id",
      {
        operationId: "patchProperty",
        summary: "Change a property",
        description:
          "Changes one property of a project the caller works in; every field is optional and at least one must be given. A null clears the registry identifier, the notes, the driver's instructions or the geocode. An `addressId` found in the address register replaces the address with the register's, its parts, and its BFE number and access point wherever the patch sets neither; a typed `address`, or `addressId: null`, lets the register's id and parts go. The project is not patchable, since a record does not move between projects.",
        module: MODULE,
        action: "edit",
        before: [lookup],
        params: IdParam,
        body: PropertyPatch,
        invalid: ["the patch is empty, names a field the caller does not own (the project included), holds a point outside the WGS 84 range, gives both `address` and `addressId`, or names an `addressId` the register does not hold"],
        responses: {
          200: describeJson("The property as it now stands.", Property),
          404: describeProblem("No property with that id in the projects this account works in."),
          409: describeProblem("The project already has another property with that name, or the company one with that registry identifier."),
          502: describeProblem("The patch names an `addressId` and the address register did not answer: try again, or type the address and place the point by hand."),
          503: describeProblem("The patch names an `addressId` on a deployment with no address register: type the address."),
        },
      },
      async (c) => c.json(await patchProperty(c.get("tx"), c.get("principal"), c.req.valid("param").id, c.req.valid("json"), foundAddress(c))),
    )
}
