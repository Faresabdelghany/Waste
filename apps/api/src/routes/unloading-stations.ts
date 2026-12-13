// Where a route empties (Issue #101): the Unloading Station and the fractions
// it accepts. `GET /unloading-stations` lists them, `POST /unloading-stations`
// registers one, `GET`/`PATCH /unloading-stations/:id` read and change one,
// `PUT /unloading-stations/:id/fractions` replaces what it accepts, and
// `PUT /unloading-stations/:id/projects` the projects it serves (#759). No
// delete: a station the schemes point at and the Unloads (step 6) will
// happen at is behind those rows, and `status: "closed"` is what "remove a
// station" means here.
//
// An Unloading Station is not a Depot and not a Warehouse, and unlike them it
// is the company's and no project's: ARC Amager is where every Copenhagen
// project unloads — the reasoning that made a Customer the company's — so
// there is no `projectId`, and the code and the name are unique per company.
// What it has instead is `projectIds` (#759), the projects it serves: none is
// every project of the company, as ARC Amager serves them, and a station
// naming projects serves those alone, so a route, a scheme, an unload, a bale
// or an outbound load of another project may not name it
// (`refuseStationNotServing`, routes/references.ts). Each id is a project of
// the company, whichever the caller works in, since the station is the
// company's (400 at `projectIds.N`); the list reads every station still.
//
// The second fence still applies, in the one way a company-wide row can
// carry it. Until step 7 resolves a Service Provider's visibility through
// Service Area Assignment (ADR-0001), a provider account works in no project
// and reaches nothing of Resources (#101 §1, §4), and a station is the one
// Resources row `inProjects` cannot fence, having no project column. So every
// station statement is bounded by `reaches(principal)`: the tenant, and
// `false` for an account that works in no project at all — the same `false`
// `inProjects` answers such an account — so its list is an empty page, its
// reads are 404s, and its writes find no row; a create, which no scope can
// bound, is refused up front (403 stating the rule, since a better body would
// not help). An account that works in any project of the company reaches
// every station, since a station is the company's, and so does one that
// works in all of them while the company has none yet: `allProjects` is the
// grant, not the count, and a company registers its plant before its first
// project. This is deliberately not the rule the other company-wide families
// (waste fractions, container types, vehicle types) follow, where a provider
// with the grant reads the company's vocabulary: a vocabulary says nothing
// about the company's operation, and where it unloads does. The driver door
// is the one other reader, and it answers a driver and not an account:
// `GET /driver/me` lists the company's stations that receive loads and serve
// the driver profile's project to every active driver, a provider's among
// them, since `record-unload` takes such a station and a driver who unloads
// names one (routes/driver.ts, `pickLists`).
//
// The fractions are the set that travels with the record, through the
// company-wide, role-less sibling in routes/id-sets.ts: read with the station
// sorted by id, a page's loaded in one query, a create may carry the set it
// starts with, a patch never touches it, the PUT replaces it whole and moves
// the stamp. Every id is a waste fraction of this company (400 at
// `wasteFractionIds.N`), and a create and the PUT answer the set they were
// given, in read order, rather than reading it back. `?wasteFractionId=` on
// the list answers the stations that accept a fraction, as one `exists`, and
// is held to a fraction of this company (400 on the query), like the
// containers list's `warehouseId`. The projects are the second such set, the
// same mechanics (`projects`): read with the station, a create may carry them,
// the PUT replaces them whole.
//
// The two shape rules and the hours are the depot's (routes/place-rules.ts):
// the owning provider is named with `service-provider` ownership and with
// nothing else, the hours are both or neither, a patch is held against the
// stored row in the contracts' words under the row's lock, the table's two
// checks answer in the same words behind that, and the point goes through
// `unloading_station_location_valid` behind `refuseCheck`. The grant is
// `resources.depots`, shared with the depots (#101 §6.22: one module key, two
// families).
import type { FlatPoint } from "@waste/contracts/geojson"
import { Page } from "@waste/contracts/pagination"
import { UnloadingStation, UnloadingStationCreate, UnloadingStationFractionsSet, UnloadingStationListQuery, UnloadingStationPatch, UnloadingStationProjectsSet } from "@waste/contracts/places"
import type { Tx } from "@waste/db/client"
import { wasteFraction } from "@waste/db/schema/catalogue"
import { project } from "@waste/db/schema/organisation"
import { unloadingStation, unloadingStationFraction, unloadingStationProject } from "@waste/db/schema/places"
import { and, eq, exists, sql } from "drizzle-orm"
import { newId } from "@waste/db/ids"
import { refuseCheck, refuseDuplicate, strengthFor } from "@waste/db/commands/shared"
import { stampsOf } from "@waste/db/shapes/times"

import type { Principal } from "../auth/principal"
import { projectIdsOf } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { pageAt } from "../pagination"
import { describeProblem, problem } from "../problem"
import { scoped } from "../scoped"
import { asRead, idsFor, idsOf, replaceIdSet, requireEachOf, writeIds, type IdSet } from "./id-sets"
import { hourOf, placeShapeInvalid, pointInvalid, requirePlacePatch } from "./place-rules"
import { requireCompanyProject, requireServiceProvider, requireWasteFraction } from "./references"

const MODULE = "resources.depots"
const UnloadingStationPage = Page(UnloadingStation)

const columns = {
  id: unloadingStation.id,
  code: unloadingStation.code,
  name: unloadingStation.name,
  address: unloadingStation.address,
  location: unloadingStation.location,
  ownership: unloadingStation.ownership,
  serviceProviderId: unloadingStation.serviceProviderId,
  opensAt: unloadingStation.opensAt,
  closesAt: unloadingStation.closesAt,
  weighbridge: unloadingStation.weighbridge,
  transfer: unloadingStation.transfer,
  status: unloadingStation.status,
  notes: unloadingStation.notes,
  createdAt: unloadingStation.createdAt,
  updatedAt: unloadingStation.updatedAt,
}

type Row = Pick<typeof unloadingStation.$inferSelect, keyof typeof columns>

/** What the station accepts: the waste fractions of this company, one row per fraction. */
export const fractions: IdSet<typeof unloadingStationFraction> = {
  table: unloadingStationFraction,
  parentId: unloadingStationFraction.unloadingStationId,
  entryId: unloadingStationFraction.wasteFractionId,
  rowOf: (wasteFractionId, owner) => ({ id: newId(), companyId: owner.companyId, unloadingStationId: owner.id, wasteFractionId }),
  require: requireEachOf(wasteFraction, "wasteFractionIds", requireWasteFraction),
}

/** The projects the station serves (#759): the projects of this company, one row per project; none is every project. */
export const projects: IdSet<typeof unloadingStationProject> = {
  table: unloadingStationProject,
  parentId: unloadingStationProject.unloadingStationId,
  entryId: unloadingStationProject.projectId,
  rowOf: (projectId, owner) => ({ id: newId(), companyId: owner.companyId, unloadingStationId: owner.id, projectId }),
  require: requireEachOf(project, "projectIds", requireCompanyProject),
}

/** The two sets of a station, by id, as a page loads them. */
type Sets = { wasteFractionIds: readonly string[]; projectIds: readonly string[] }

/** The row on the wire, with the fractions and the projects the page loaded for it, by id. The two coded fields are text with a CHECK in the database and an enum here; the hours drop Postgres's seconds; the point is the contracts' `FlatPoint`, since the column is flat and refuses a third ordinate on write, however the column's type spells the altitude as optional. */
function stationOf(row: Row, { wasteFractionIds, projectIds }: Sets): UnloadingStation {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    address: row.address,
    location: row.location as FlatPoint,
    ownership: row.ownership,
    serviceProviderId: row.serviceProviderId,
    opensAt: hourOf(row.opensAt),
    closesAt: hourOf(row.closesAt),
    weighbridge: row.weighbridge,
    transfer: row.transfer,
    status: row.status,
    notes: row.notes,
    wasteFractionIds: [...wasteFractionIds],
    projectIds: [...projectIds],
    ...stampsOf(row),
  }
}

/** One station on the wire, its sets read back the way a page reads them, so an answer equals the next read. */
async function stationWithSets(tx: Tx, companyId: string, row: Row): Promise<UnloadingStation> {
  return stationOf(row, { wasteFractionIds: await idsFor(tx, fractions, companyId, row.id), projectIds: await idsFor(tx, projects, companyId, row.id) })
}

/** `unique (company_id, code)` and `unique (company_id, name)`: each is one station's inside a company, and free in the next. */
const CODE_TAKEN = "unloading_station_code_key"
const NAME_TAKEN = "unloading_station_name_key"
const codeTaken = (code: string) => `This company already has an unloading station coded ${JSON.stringify(code)}`
const nameTaken = (name: string) => `This company already has an unloading station called ${JSON.stringify(name)}`

/** `CHECK (st_isvalid(location) and not st_isempty(location) and <WGS 84>)`: the one check only the database runs on the point. */
const LOCATION_INVALID = "unloading_station_location_valid"

/** Every check the table runs that a body can be told about: the point, and the two shape rules behind `requirePlaceShape`. */
const CHECKS = { ...pointInvalid(LOCATION_INVALID), ...placeShapeInvalid("unloading_station") }

/** What an account that works in no project is told when it tries to register a station: the rule in the header, as a 403 since a better body would not help. */
const REACHES_NO_STATION = "This account works in no project and reaches no unloading station"

/** Whether the caller works in any project of the company — or in all of them, which is a grant and holds while the company has none yet: what reaching a station, which is the company's, takes. */
const worksInAProject = (principal: Principal): boolean => principal.user.allProjects || projectIdsOf(principal).length > 0

/**
 * The rows of this company, for an account that works in a project of it:
 * what every station statement is bounded by. `false` for an account that
 * works in none, as `inProjects` answers such an account for a project-scoped
 * row, so its page is empty and its reads and writes find nothing.
 */
export const { scope: reaches, noSuch: noSuchStation, find: findStation, get: getStation, locked: lockedStation, list: listStations } = scoped(unloadingStation, {
  noun: "unloading station",
  reach: (principal) => (worksInAProject(principal) ? undefined : sql`false`),
  place: "in this company",
  columns,
})

/** The stations that accept a fraction: one `exists` over the set, so a station accepting it twice could never read as two. */
const accepting = (companyId: string, wasteFractionId: string) =>
  exists(
    sql`(select 1 from ${unloadingStationFraction} where ${unloadingStationFraction.companyId} = ${companyId} and ${unloadingStationFraction.unloadingStationId} = ${unloadingStation.id} and ${unloadingStationFraction.wasteFractionId} = ${wasteFractionId})`,
  )

export function unloadingStationRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/unloading-stations",
      {
        operationId: "listUnloadingStations",
        summary: "The company's unloading stations",
        description:
          "One page of the company's unloading stations, oldest first (ids are time-ordered), each with `wasteFractionIds`, what it accepts, and `projectIds`, the projects it serves — none is every project of the company (#759) — by id. A station is the company's, so there is no `projectId` to narrow by; an account that works in no project of the company, such as a service provider's, reads an empty page, since where the company unloads is not its to see until step 7. `status` narrows it to the stations in that state and `wasteFractionId` to the stations that accept that fraction, which must be a waste fraction of this company (400 on the query). Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: UnloadingStationListQuery,
        invalid: ["`status` is not one of the four", "`wasteFractionId` is not a waste fraction of this company"],
        responses: {
          200: describeJson("One page of unloading stations, each with its fractions.", UnloadingStationPage),
        },
      },
      async (c) => {
        const { limit, cursor, status, wasteFractionId } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const principal = c.get("principal")
        await requireWasteFraction(tx, principal.companyId, wasteFractionId, "wasteFractionId", "query")
        const { items, nextCursor } = await listStations(
          tx,
          principal,
          at,
          status === undefined ? undefined : eq(unloadingStation.status, status),
          wasteFractionId === undefined ? undefined : accepting(principal.companyId, wasteFractionId),
        )
        const ids = items.map((row) => row.id)
        const held = await idsOf(tx, fractions, principal.companyId, ids)
        const served = await idsOf(tx, projects, principal.companyId, ids)
        return c.json({ items: items.map((row) => stationOf(row, { wasteFractionIds: held.get(row.id) ?? [], projectIds: served.get(row.id) ?? [] })), nextCursor })
      },
    )
    .post(
      "/unloading-stations",
      {
        operationId: "createUnloadingStation",
        summary: "Register an unloading station",
        description:
          "Registers an unloading station for the company — a station is the company's, so the body names no `projectId`, and an account that works in no project of the company may not register one (403). The code is the stable reference a person quotes (`ARC-AMAGER`) and is set once; the code and the name are each unique inside the company. The location is required — a route empties at a point — and one off the globe is refused before the database sees it. The ownership has no default, since the plant the company delivers to (`external`) is as common as its own; the owning service provider is named with `service-provider` ownership and with nothing else, this company's (400 on `serviceProviderId`). The opening hours are two times, both or neither (400 on `closesAt`); an overnight window is allowed. `weighbridge` says whether the station weighs what is delivered and defaults to false; the tickets themselves are Execution's. `transfer` says whether it is a transfer station, which holds what is tipped there and sends it on in outbound loads (M17 of #293), and defaults to false. `wasteFractionIds` is what the station starts out accepting, each a waste fraction of this company (400 at `wasteFractionIds.N` otherwise) and each named once, none when absent. `projectIds` is the projects the station serves, each a project of this company (400 at `projectIds.N` otherwise) and each named once; none when absent, which is every project of the company (#759). The status defaults to `active`. The server mints the id.",
        module: MODULE,
        action: "create",
        body: UnloadingStationCreate,
        invalid: ["the body is missing a field, names a member the server owns, holds a point off the globe, names a provider without service-provider ownership or none with it, gives one opening time without the other, names the same fraction or project twice, or names a service provider, a waste fraction or a project that is not this company's"],
        forbidden: "the account works in no project of the company and so reaches no station",
        responses: {
          201: describeCreated("The unloading station as it was written, with its fractions and its projects by id.", UnloadingStation),
          409: describeProblem("The company already has an unloading station with that code, or one with that name."),
        },
      },
      async (c) => {
        const { wasteFractionIds, projectIds, ...values } = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        if (!worksInAProject(principal)) throw problem(403, { detail: REACHES_NO_STATION })
        await requireServiceProvider(tx, principal.companyId, values.serviceProviderId)
        await fractions.require(tx, principal.companyId, wasteFractionIds)
        await projects.require(tx, principal.companyId, projectIds)
        const [row] = await refuseCheck(CHECKS, () =>
          refuseDuplicate({ [CODE_TAKEN]: codeTaken(values.code), [NAME_TAKEN]: nameTaken(values.name) }, () =>
            tx
              .insert(unloadingStation)
              .values({ ...values, id: newId(), companyId: principal.companyId })
              .returning(columns),
          ),
        )
        await writeIds(tx, fractions, { companyId: principal.companyId, id: row.id }, wasteFractionIds)
        await writeIds(tx, projects, { companyId: principal.companyId, id: row.id }, projectIds)
        return created(c, "/unloading-stations", stationOf(row, { wasteFractionIds: asRead(wasteFractionIds), projectIds: asRead(projectIds) }))
      },
    )
    .get(
      "/unloading-stations/:id",
      {
        operationId: "getUnloadingStation",
        summary: "One unloading station",
        description:
          "One unloading station of the caller's company, with the fractions it accepts. Another company's station is a station that does not exist here, and so is every station to an account that works in no project of the company.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The unloading station, with its fractions by id.", UnloadingStation),
          404: describeProblem("No unloading station with that id in this company, or none this account reaches."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getStation(tx, principal, id)
        return c.json(await stationWithSets(tx, principal.companyId, row))
      },
    )
    .patch(
      "/unloading-stations/:id",
      {
        operationId: "patchUnloadingStation",
        summary: "Change an unloading station",
        description:
          "Changes one unloading station of the caller's company; every field is optional and at least one must be given. The location may move but not be cleared, since a route empties at a point; a null clears the provider, the hours or the notes. The patch is held against the stored row, so a change that would leave the station naming a provider without service-provider ownership, or none with it, or with one opening time and not the other, is refused in the same words as on a create. The code does not change: it is the reference the schemes quote, and a station that needs another code is another station. The fractions and the projects are sets, so they are `PUT /unloading-stations/{id}/fractions` and `PUT /unloading-stations/{id}/projects`.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: UnloadingStationPatch,
        invalid: ["the patch is empty, names a field the caller does not own (the code, the fractions and the projects included), holds a point off the globe, would leave the ownership and the provider disagreeing or one opening time without the other, or names a service provider that is not this company's"],
        responses: {
          200: describeJson("The unloading station as it now stands, with its fractions.", UnloadingStation),
          404: describeProblem("No unloading station with that id in this company, or none this account reaches."),
          409: describeProblem("The company already has another unloading station with that name."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")

        // The row's lock, then the row, then what the patch points at and
        // what it leaves behind: the shape rules are held against the stored
        // row, and two patches of one station each read and then write, so
        // the lock makes the second read what the first wrote. An id nobody
        // minted locks nothing and is a 404 here as in every other family.
        const current = await lockedStation(tx, principal, id, strengthFor(unloadingStation, patch))
        // The provider's existence and the two shape rules, every refusal in one 400 (routes/place-rules.ts).
        await requirePlacePatch(tx, principal.companyId, current, patch)

        const sentences: Record<string, string> = patch.name === undefined ? {} : { [NAME_TAKEN]: nameTaken(patch.name) }
        const [row] = await refuseCheck(CHECKS, () =>
          refuseDuplicate(sentences, () =>
            tx
              .update(unloadingStation)
              .set(patch)
              .where(and(reaches(principal), eq(unloadingStation.id, id)))
              .returning(columns),
          ),
        )
        if (row === undefined) throw noSuchStation(id)
        return c.json(await stationWithSets(tx, principal.companyId, row))
      },
    )
    .put(
      "/unloading-stations/:id/fractions",
      {
        operationId: "putUnloadingStationFractions",
        summary: "Replace what an unloading station accepts",
        description:
          "Replaces the whole set of fractions with the one in the body: a fraction the body leaves out is not accepted afterwards, and an empty list is a station that takes nothing yet. Every id is a waste fraction of this company (400 at `wasteFractionIds.N` otherwise), each named once (400 on `wasteFractionIds`). The station's `updatedAt` moves, since the set is part of the station on the wire.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: UnloadingStationFractionsSet,
        invalid: ["the body is missing `wasteFractionIds`, names a member it does not own, names the same fraction twice, or names a waste fraction that is not this company's"],
        responses: {
          200: describeJson("The unloading station with the fractions it now accepts.", UnloadingStation),
          404: describeProblem("No unloading station with that id in this company, or none this account reaches."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { wasteFractionIds } = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await replaceIdSet(tx, fractions, principal.companyId, wasteFractionIds, (stamped) =>
          tx
            .update(unloadingStation)
            .set(stamped)
            .where(and(reaches(principal), eq(unloadingStation.id, id)))
            .returning(columns),
        )
        if (row === undefined) throw noSuchStation(id)
        return c.json(stationOf(row, { wasteFractionIds: asRead(wasteFractionIds), projectIds: await idsFor(tx, projects, principal.companyId, row.id) }))
      },
    )
    .put(
      "/unloading-stations/:id/projects",
      {
        operationId: "putUnloadingStationProjects",
        summary: "Replace the projects an unloading station serves",
        description:
          "Replaces the whole set of projects the station serves with the one in the body (#759): an empty list is a station that serves every project of the company, as one registered without projects does, and a station naming projects serves those alone — a route, a route scheme, an unload, a bale or an outbound load of another project may not name it afterwards (409), while what already names it is left as it is. Every id is a project of this company, whichever the caller works in (400 at `projectIds.N` otherwise), each named once (400 on `projectIds`). The station's `updatedAt` moves, since the set is part of the station on the wire.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: UnloadingStationProjectsSet,
        invalid: ["the body is missing `projectIds`, names a member it does not own, names the same project twice, or names a project that is not this company's"],
        responses: {
          200: describeJson("The unloading station with the projects it now serves.", UnloadingStation),
          404: describeProblem("No unloading station with that id in this company, or none this account reaches."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { projectIds } = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await replaceIdSet(tx, projects, principal.companyId, projectIds, (stamped) =>
          tx
            .update(unloadingStation)
            .set(stamped)
            .where(and(reaches(principal), eq(unloadingStation.id, id)))
            .returning(columns),
        )
        if (row === undefined) throw noSuchStation(id)
        return c.json(stationOf(row, { wasteFractionIds: await idsFor(tx, fractions, principal.companyId, row.id), projectIds: asRead(projectIds) }))
      },
    )
}
