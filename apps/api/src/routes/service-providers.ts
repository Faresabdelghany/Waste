// The Service Providers a company works with: the external organisation
// itself — legal name, registration, country, and the person to call — not
// what it is assigned to. Which Service Areas a provider serves, on what
// terms and for what price, is Finance & Contracting's (Issue 11); the record
// lives here because a Service Provider Access grants for it (Issue #70).
//
// `GET /service-providers`, `POST`, `GET /:id`, `PATCH /:id`, the same shape
// as projects.ts: paged by id, the server minting the id, another company's
// provider a 404. The grant is the provider surface's own,
// `service-providers.service-providers`, which is why a Service Provider
// Manager can read and change a provider (their charter grants view and
// edit) but cannot add one, while Settings' own role cannot see the surface
// at all.
//
// No delete, as with projects: a provider that has hauled is behind routes,
// pickups and settlements. A provider the company no longer works with is
// deactivated instead (#739): `POST /service-providers/:id/deactivate` and
// `/reactivate` move its `status`, which no write body carries. A
// deactivation is refused while the provider holds live work — an open route
// planned for it, a running collection group of a route scheme in force
// today, a live allocation of one of its vehicles or drivers, or a Service
// Area awarded to it today or later — counted in one sentence
// (@waste/domain/service-providers/lifecycle), as a vehicle is not retired
// and a driver not taken out of service under a live allocation
// (routes/vehicles.ts, drivers.ts). The counts run under the provider's row
// lock. The other half is the doors that name a provider afresh, which refuse
// an inactive one (`refuseInactiveServiceProvider`, routes/references.ts);
// every reference already made stands. Both commands are the office's: a
// Service Provider's account, whose role may edit its company details, does
// not end or resume its own relationship with the company (403).
import { ServiceProvider, ServiceProviderCreate, ServiceProviderListQuery, ServiceProviderPatch } from "@waste/contracts/organisation"
import { Page } from "@waste/contracts/pagination"
import type { Tx } from "@waste/db/client"
import { vehicleAllocation } from "@waste/db/schema/allocations"
import { route } from "@waste/db/schema/execution"
import { serviceAreaAssignment } from "@waste/db/schema/finance"
import { driver, vehicle } from "@waste/db/schema/fleet"
import { project, serviceProvider } from "@waste/db/schema/organisation"
import { collectionGroup } from "@waste/db/schema/route-schemes"
import { todayOnClock } from "@waste/db/query/project-clock"
import { OPEN_ROUTE_STATUSES } from "@waste/domain/execution/vocabulary"
import { holdsNoWork, providerHoldsWork, type ProviderWork } from "@waste/domain/service-providers/lifecycle"
import { and, count, eq, exists, gt, inArray, isNull, or, type SQL } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"
import { newId } from "@waste/db/ids"
import { refuseDuplicate } from "@waste/db/commands/shared"
import { stampsOf } from "@waste/db/shapes/times"
import type { Principal } from "../auth/principal"
import { providerIdOf } from "../auth/provider"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem, problem } from "../problem"
import { scoped } from "../scoped"
import { groupsInForceNaming } from "./scheme-groups"
import { liveAllocationsNaming } from "./vehicle-allocations"

const MODULE = "service-providers.service-providers"
const ServiceProviderPage = Page(ServiceProvider)

const columns = {
  id: serviceProvider.id,
  legalName: serviceProvider.legalName,
  registrationNumber: serviceProvider.registrationNumber,
  country: serviceProvider.country,
  contactName: serviceProvider.contactName,
  contactEmail: serviceProvider.contactEmail,
  status: serviceProvider.status,
  createdAt: serviceProvider.createdAt,
  updatedAt: serviceProvider.updatedAt,
}

type Row = Pick<typeof serviceProvider.$inferSelect, keyof typeof columns>

function serviceProviderOf(row: Row): ServiceProvider {
  return {
    id: row.id,
    legalName: row.legalName,
    registrationNumber: row.registrationNumber,
    country: row.country,
    contactName: row.contactName,
    contactEmail: row.contactEmail,
    status: row.status,
    ...stampsOf(row),
  }
}

/** `unique (company_id, country, registration_number)`: two companies may work with the same hauler, and each registers it once. */
const REGISTRATION_TAKEN = "service_provider_country_registration_number_key"
const registrationTaken = (registrationNumber: string | undefined, country: string | undefined) =>
  registrationNumber === undefined
    ? "This company already has a service provider with that registration number in that country"
    : `This company already has a service provider with the registration number ${registrationNumber}${country === undefined ? "" : ` in ${country}`}`

const { noSuch: noSuchProvider, get: getProvider, locked: lockedProvider, list: listProviders } = scoped(serviceProvider, { noun: "service provider", reach: "company", columns })

/** What a Service Provider's account is told by either command: its relationship with the company is the office's to end or resume. */
export const OFFICE_MOVES_PROVIDER_STATUS = "A service provider's account does not deactivate or reactivate a service provider; the office does"

/** The rows of `table` that `where` counts. */
async function counted(tx: Tx, table: PgTable, where: SQL | undefined): Promise<number> {
  const [row] = await tx.select({ rows: count() }).from(table).where(where)
  return row?.rows ?? 0
}

/**
 * The live work a provider holds, each counted on the company and the
 * provider alone and never `inProjects`, since a count that refuses a write
 * must not be the one statement that could miss a row: its open routes, the
 * running groups of route schemes in force today that name it, the live
 * allocations of its vehicles (as the vehicle or the trailer) and of its
 * drivers, and its Service Area awards running past today on their project's
 * clock.
 */
async function liveWorkOf(tx: Tx, companyId: string, id: string, now: Date): Promise<ProviderWork> {
  const vehicles = tx.select({ id: vehicle.id }).from(vehicle).where(and(eq(vehicle.companyId, companyId), eq(vehicle.serviceProviderId, id)))
  const drivers = tx.select({ id: driver.id }).from(driver).where(and(eq(driver.companyId, companyId), eq(driver.serviceProviderId, id)))
  const awardProject = tx
    .select({ id: project.id })
    .from(project)
    .where(
      and(
        eq(project.companyId, serviceAreaAssignment.companyId),
        eq(project.id, serviceAreaAssignment.projectId),
        or(isNull(serviceAreaAssignment.validTo), gt(serviceAreaAssignment.validTo, todayOnClock(now, project.timezone))),
      ),
    )
  const [openRoutes, groups, allocations, awards] = await Promise.all([
    counted(tx, route, and(eq(route.companyId, companyId), eq(route.plannedServiceProviderId, id), inArray(route.status, [...OPEN_ROUTE_STATUSES]))),
    counted(tx, collectionGroup, groupsInForceNaming(tx, collectionGroup.serviceProviderId, companyId, id, now)),
    counted(
      tx,
      vehicleAllocation,
      liveAllocationsNaming(companyId, or(inArray(vehicleAllocation.vehicleId, vehicles), inArray(vehicleAllocation.trailerId, vehicles), inArray(vehicleAllocation.driverId, drivers)), now),
    ),
    counted(tx, serviceAreaAssignment, and(eq(serviceAreaAssignment.companyId, companyId), eq(serviceAreaAssignment.serviceProviderId, id), exists(awardProject))),
  ])
  return { openRoutes, groups, allocations, awards }
}

/** Moves one provider to `status`, under its row lock: a provider already there answers as it stands, and a deactivation under live work is refused counting it. */
async function moveProvider(tx: Tx, principal: Principal, id: string, status: ServiceProvider["status"], now: Date): Promise<ServiceProvider> {
  if (providerIdOf(principal) !== null) throw problem(403, { detail: OFFICE_MOVES_PROVIDER_STATUS })
  const current = await lockedProvider(tx, principal, id)
  if (current.status === status) return serviceProviderOf(current)
  if (status === "inactive") {
    const work = await liveWorkOf(tx, principal.companyId, id, now)
    if (!holdsNoWork(work)) throw problem(409, { detail: providerHoldsWork(current.legalName, work) })
  }
  const [row] = await tx
    .update(serviceProvider)
    .set({ status })
    .where(and(eq(serviceProvider.companyId, principal.companyId), eq(serviceProvider.id, id)))
    .returning(columns)
  if (row === undefined) throw noSuchProvider(id)
  return serviceProviderOf(row)
}

export function serviceProviderRoutes(deps: RouteDeps) {
  const { now } = deps
  return routes(deps)
    .get(
      "/service-providers",
      {
        operationId: "listServiceProviders",
        summary: "The company's service providers",
        description:
          "One page of the service providers the company works with, oldest first (ids are time-ordered), each with its `status`; `status` narrows the page to the active or the inactive. Hand `nextCursor` back as `cursor` for the next page; `nextCursor` is null on the last one.",
        module: MODULE,
        action: "view",
        query: ServiceProviderListQuery,
        invalid: ["the status is not one of the two"],
        responses: {
          200: describeJson("One page of service providers.", ServiceProviderPage),
        },
      },
      async (c) => {
        const { limit, cursor, status } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const page = await listProviders(c.get("tx"), c.get("principal"), at, status === undefined ? undefined : eq(serviceProvider.status, status))
        return c.json(mapPage(page, serviceProviderOf))
      },
    )
    .post(
      "/service-providers",
      {
        operationId: "createServiceProvider",
        summary: "Add a service provider",
        description:
          "Registers a service provider for the caller's company, `active`. The contact is required: a provider nobody can call is a provider nobody can dispatch. The status is the server's, moved by the deactivate and reactivate commands, so a body naming it is refused. The server mints the id.",
        module: MODULE,
        action: "create",
        body: ServiceProviderCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, or names one the server owns"],
        responses: {
          201: describeCreated("The service provider as it was written.", ServiceProvider),
          409: describeProblem("The company already has a service provider with that registration number in that country."),
        },
      },
      async (c) => {
        const values = c.req.valid("json")
        const [row] = await refuseDuplicate({ [REGISTRATION_TAKEN]: registrationTaken(values.registrationNumber, values.country) }, () =>
          c
            .get("tx")
            .insert(serviceProvider)
            // The body first, the server's own last: a member the strict
            // schema would have refused still could not take the id or the
            // tenant from the two that decide them.
            .values({ ...values, id: newId(), companyId: c.get("principal").companyId })
            .returning(columns),
        )
        return created(c, "/service-providers", serviceProviderOf(row))
      },
    )
    .get(
      "/service-providers/:id",
      {
        operationId: "getServiceProvider",
        summary: "One service provider",
        description: "One service provider of the caller's company. Another company's provider is a provider that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The service provider.", ServiceProvider),
          404: describeProblem("No service provider with that id in this company."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const row = await getProvider(c.get("tx"), c.get("principal"), id)
        return c.json(serviceProviderOf(row))
      },
    )
    .patch(
      "/service-providers/:id",
      {
        operationId: "patchServiceProvider",
        summary: "Change a service provider",
        description:
          "Changes one service provider of the caller's company; every field is optional and at least one must be given. The status is not patchable: it moves through `POST /service-providers/{id}/deactivate` and `/reactivate`. An inactive provider's details are still corrected here.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: ServiceProviderPatch,
        invalid: ["the patch is empty, names a field the caller does not own, or holds a value of the wrong shape"],
        responses: {
          200: describeJson("The service provider as it now stands.", ServiceProvider),
          404: describeProblem("No service provider with that id in this company."),
          409: describeProblem("The company already has another service provider with that registration number in that country."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        // The unique is (company, country, registration number), so a patch
        // that names only the country collides just as one that names only
        // the number; the constraint is mapped whichever it names, and the
        // sentence leaves out what the patch did not say.
        const [row] = await refuseDuplicate({ [REGISTRATION_TAKEN]: registrationTaken(patch.registrationNumber, patch.country) }, () =>
          c
            .get("tx")
            .update(serviceProvider)
            .set(patch)
            .where(and(eq(serviceProvider.companyId, c.get("principal").companyId), eq(serviceProvider.id, id)))
            .returning(columns),
        )
        if (row === undefined) throw noSuchProvider(id)
        return c.json(serviceProviderOf(row))
      },
    )
    .post(
      "/service-providers/:id/deactivate",
      {
        operationId: "deactivateServiceProvider",
        summary: "End the company's relationship with a service provider",
        description:
          "Sets the provider's `status` to `inactive`: from then on no route, collection group, vehicle, driver or Service Area award names it afresh (409 at each such door), while every reference already made — its routes, groups, fleet, awards, prices and settlements — stands. Refused (409) while the provider still holds live work: an open route (planned, ready or active) planned for it, a running collection group of a route scheme in force today that names it, a live allocation — planned or confirmed and not yet over — of one of its vehicles, as the vehicle or the trailer, or of one of its drivers, or a Service Area awarded to it that runs past today on its project's clock; the detail counts each, and they are ended or handed over first. The counts run under the provider's row lock. A provider already inactive answers 200 unchanged. The office's command: a Service Provider's account is refused (403).",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: {
          200: describeJson("The service provider, inactive.", ServiceProvider),
          403: describeProblem("No active account here, the caller's role does not allow `edit` on `service-providers.service-providers`, or the caller is a Service Provider's account."),
          404: describeProblem("No service provider with that id in this company."),
          409: describeProblem("The provider still holds live work — open routes, collection groups of schemes in force, live allocations of its fleet, or Service Area awards running today or later: the detail counts them."),
        },
      },
      async (c) => c.json(await moveProvider(c.get("tx"), c.get("principal"), c.req.valid("param").id, "inactive", now())),
    )
    .post(
      "/service-providers/:id/reactivate",
      {
        operationId: "reactivateServiceProvider",
        summary: "Take a service provider on again",
        description:
          "Sets the provider's `status` back to `active`, so routes, collection groups, vehicles, drivers and Service Area awards may name it again. A provider already active answers 200 unchanged. The office's command: a Service Provider's account is refused (403).",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: {
          200: describeJson("The service provider, active again.", ServiceProvider),
          403: describeProblem("No active account here, the caller's role does not allow `edit` on `service-providers.service-providers`, or the caller is a Service Provider's account."),
          404: describeProblem("No service provider with that id in this company."),
        },
      },
      async (c) => c.json(await moveProvider(c.get("tx"), c.get("principal"), c.req.valid("param").id, "active", now())),
    )
}
