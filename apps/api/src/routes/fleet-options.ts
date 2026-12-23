// What a vehicle's and a driver's forms pick from, by name (`GET
// /fleet/options`). A Service Provider's manager keeps its own fleet whole
// (#291 slice 23b: its charter grants every action on the vehicles and the
// drivers), but the forms name a project, a vehicle type and the waste
// fractions a compartment carries, and a provider's role reads neither
// projects (`configure.organization`) nor master data (`configure.master`).
// Rather than grant either, this read answers their names alone, the way a
// route's read carries its depot's and its station's names to a role that
// reads no places (#760): the projects the caller may register fleet in — an
// office account's own, a provider's those its provider holds a Service Area
// in today, exactly what `requireReachedProject` accepts on a create — and the
// company's vehicle types and waste fractions, which a create holds a body to
// (`requireVehicleType`, `requireWasteFraction`). No key, no density, no
// container types, no timezone or currency: a name and the id a body names.
//
// The depots are those projects' active ones, an id, a name and the project
// it belongs to: a vehicle's or a driver's home depot is a depot of its own
// project (`requireDepot`), and a provider's may name only an active one of a
// project its provider holds today (`requireProviderDepot`, auth/provider.ts),
// so this list is exactly what such a body may name. No address, no position,
// no hours: `/depots` stays the office's.
//
// The grant is the fleet's own, either module's `view`: whoever reads the
// vehicles or the drivers reads what their forms name.
import { FleetOptions } from "@waste/contracts/fleet"
import { wasteFraction } from "@waste/db/schema/catalogue"
import { vehicleType } from "@waste/db/schema/fleet-types"
import { project } from "@waste/db/schema/organisation"
import { depot } from "@waste/db/schema/places"
import type { ModuleKey } from "@waste/domain/access/modules"
import { and, asc, eq, inArray } from "drizzle-orm"

import type { Principal } from "../auth/principal"
import { allows } from "../auth/require"
import { inProjects } from "../auth/projects"
import { projectsHeldToday, providerIdOf } from "../auth/provider"
import type { RouteDeps } from "../deps"
import { describeJson, routes } from "../operation"
import { describeProblem } from "../problem"

const VEHICLES: ModuleKey = "fleet.vehicles"
const DRIVERS: ModuleKey = "fleet.drivers"

/** The read's module: the vehicles' for an account that reads them, else the drivers'. */
const moduleOf = (principal: Principal): ModuleKey => (allows(principal.grants, VEHICLES, "view") ? VEHICLES : DRIVERS)

const FORBIDDEN = describeProblem(`No active account here, or the caller's role allows \`view\` on neither \`${VEHICLES}\` nor \`${DRIVERS}\`.`)

export function fleetOptionRoutes(deps: RouteDeps) {
  const { now } = deps
  return routes(deps).get(
    "/fleet/options",
    {
      operationId: "getFleetOptions",
      summary: "What the vehicle and driver forms pick from, by name",
      description:
        "The names a vehicle's and a driver's forms pick from, without the rows: `projects`, the ones the caller may register fleet in — the projects an office account works in, or for a Service Provider's account the projects its provider holds a Service Area in today, the ones `POST /vehicles` and `POST /drivers` accept from it — the company's `vehicleTypes` and `wasteFractions`, which a vehicle and its compartments name, and `depots`, the active depots of those projects with the project each belongs to, the home depots a vehicle or a driver of that project may name. Each an id and a name, by name. A provider's account reads no projects and no master data otherwise; this read grants neither.",
      module: moduleOf,
      action: "view",
      responses: {
        200: describeJson("The projects, vehicle types, waste fractions and depots by name.", FleetOptions),
        403: FORBIDDEN,
      },
    },
    async (c) => {
      const tx = c.get("tx")
      const principal = c.get("principal")
      const { companyId } = principal
      const [projects, vehicleTypes, wasteFractions] = await Promise.all([
        providerIdOf(principal) === null
          ? tx.select({ id: project.id, name: project.name }).from(project).where(and(eq(project.companyId, companyId), inProjects(project.id, principal))).orderBy(asc(project.name))
          : projectsHeldToday(tx, principal, now),
        tx.select({ id: vehicleType.id, name: vehicleType.name }).from(vehicleType).where(eq(vehicleType.companyId, companyId)).orderBy(asc(vehicleType.name)),
        tx.select({ id: wasteFraction.id, name: wasteFraction.name }).from(wasteFraction).where(eq(wasteFraction.companyId, companyId)).orderBy(asc(wasteFraction.name)),
      ])
      const depots =
        projects.length === 0
          ? []
          : await tx
              .select({ id: depot.id, name: depot.name, projectId: depot.projectId })
              .from(depot)
              .where(and(eq(depot.companyId, companyId), inArray(depot.projectId, projects.map((held) => held.id)), eq(depot.status, "active")))
              .orderBy(asc(depot.name))
      const body: FleetOptions = { projects, vehicleTypes, wasteFractions, depots }
      return c.json(body)
    },
  )
}
