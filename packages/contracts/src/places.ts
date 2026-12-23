// The places work starts, ends and stocks, on the wire (Issue #101): the
// Depot, the Warehouse and the Unloading Station — three resources, as the
// glossary keeps three terms with three Avoid lists, and the prototype's
// mixed "Depots & Unloading" tab is split. Every rule of resource.ts holds: a
// resource spreads `stamped`, a write body is strict and says only what a
// caller may say, a patch is every field optional and at least one given, a
// project-scoped record never moves between projects.
//
// A Depot and a Warehouse are a project's; an Unloading Station is the
// company's, because ARC Amager is where every Copenhagen project unloads, so
// it carries no `projectId`. What it carries instead is `projectIds` (#759),
// the projects it serves: none is every project of the company, as ARC Amager
// serves them, and a station naming projects serves those alone. A depot and a station are always
// located — a route departs from a point and empties at one — and a
// warehouse is registered before it is geocoded, so its point is nullable
// like a property's. Every point is a `FlatPoint` (geojson.ts), since the
// column is flat and a third ordinate is a 400 here rather than PostGIS's
// 22023. The `code` of each is the stable reference a person quotes and is
// set once, like a planning area's.
//
// Two shape rules run through the depot and the station, spelled once each
// with their sentences so the routes can refuse a patch, which carries half
// the picture, in the same words against the stored row: the owning service
// provider is named with `service-provider` ownership and with nothing else
// (`providerShape`, the driver's `fleet.ts` runs it over `employment`), and
// the opening hours are both given or neither (`hoursShape`; an overnight
// window, 22:00 to 05:00, is two times and allowed). A half-seen pair is not
// judged, which is what a patch gives; a create treats an absent optional as
// null.
//
// A station's fractions — what it accepts — travel with the record and are
// replaced whole through `PUT /unloading-stations/:id/fractions`; a create
// may carry the set it starts with, a patch never does. Its projects are the
// same kind of set, through `PUT /unloading-stations/:id/projects`.
import { EACH_FRACTION_ONCE } from "@waste/domain/registry/catalogue"
import { eachOnce, SET_MAX } from "@waste/domain/requests"
import { BOTH_HOURS_OR_NEITHER, EACH_PROJECT_ONCE, hoursShape, PROVIDER_WITH_PROVIDER_OWNERSHIP, providerShape, providerShapeGiven } from "@waste/domain/resources/places"
import * as z from "zod"

import { IsoTime } from "./dates"
import { FlatPoint } from "./geojson"
import { Id } from "./ids"
import { PageRequest } from "./pagination"
import { ProjectScopedListQuery } from "./queries"
import { PositiveInt, resourceBodies, stamped } from "./resource"
import { DepotOwnership, DepotStatus, UnloadingStationOwnership, UnloadingStationStatus, WarehouseStatus } from "./resources"
import { Label, Paragraph } from "./text"

/** A count of vehicles a yard holds; zero is not a capacity. */
const VehicleCapacity = PositiveInt

export const providerWithProviderOwnership = { message: PROVIDER_WITH_PROVIDER_OWNERSHIP, path: ["serviceProviderId"] }

const bothHoursOrNeither = { message: BOTH_HOURS_OR_NEITHER, path: ["closesAt"] }

const hoursShapeGiven = (body: { opensAt?: string | null; closesAt?: string | null }): boolean => hoursShape({ opensAt: body.opensAt ?? null, closesAt: body.closesAt ?? null })

export const Warehouse = z.object({
  ...stamped,
  projectId: Id,
  /** The stable reference a person quotes: `WH-WEST`. Unique per project; set once. */
  code: Label,
  /** Unique per project. */
  name: Label,
  /** The address as one text; a structured address arrives with the address lookup (#77). */
  address: Paragraph,
  /** Geocoded, null until it is. */
  location: FlatPoint.nullable(),
  /** The depot this warehouse shares a yard with, if any. */
  depotId: Id.nullable(),
  status: WarehouseStatus,
  notes: Paragraph.nullable(),
})
export type Warehouse = z.infer<typeof Warehouse>

const warehouseBodies = resourceBodies(
  {
    projectId: Id,
    code: Label,
    name: Label,
    address: Paragraph,
    location: FlatPoint.nullable().optional(),
    depotId: Id.nullable().optional(),
    status: WarehouseStatus.default("active").describe("Defaults to active when absent: a warehouse is registered because stock already moves through it."),
    notes: Paragraph.nullable().optional(),
  },
  { createOnly: { projectId: true, code: true } },
)

export const WarehouseCreate = warehouseBodies.create
export type WarehouseCreate = z.infer<typeof WarehouseCreate>

export const WarehousePatch = warehouseBodies.patch
export type WarehousePatch = z.infer<typeof WarehousePatch>

export const Depot = z.object({
  ...stamped,
  projectId: Id,
  /** The stable reference a person quotes: `DEP-NORD`. Unique per project; set once. */
  code: Label,
  name: Label,
  address: Paragraph,
  /** A route departs from a point, so a depot is always located. */
  location: FlatPoint,
  ownership: DepotOwnership,
  /** The owning provider, given exactly with service-provider ownership. */
  serviceProviderId: Id.nullable(),
  /** Opening hours on the project's clock, both or neither; an overnight window is two times. */
  opensAt: IsoTime.nullable(),
  closesAt: IsoTime.nullable(),
  vehicleCapacity: VehicleCapacity.nullable(),
  status: DepotStatus,
  notes: Paragraph.nullable(),
})
export type Depot = z.infer<typeof Depot>

/** The two shape rules are held on a patch where it carries both halves, and by the route against the stored row otherwise. */
const depotBodies = resourceBodies(
  {
    projectId: Id,
    code: Label,
    name: Label,
    address: Paragraph,
    location: FlatPoint,
    ownership: DepotOwnership.default("company").describe("Defaults to company when absent: a depot the company runs is the common case; a provider's names its provider."),
    serviceProviderId: Id.nullable().optional(),
    opensAt: IsoTime.nullable().optional(),
    closesAt: IsoTime.nullable().optional(),
    vehicleCapacity: VehicleCapacity.nullable().optional(),
    status: DepotStatus.default("active").describe("Defaults to active when absent: a depot is registered because routes already leave from it."),
    notes: Paragraph.nullable().optional(),
  },
  { createOnly: { projectId: true, code: true } },
)

export const DepotCreate = depotBodies.create.refine((body) => providerShapeGiven(body.ownership, body), providerWithProviderOwnership).refine(hoursShapeGiven, bothHoursOrNeither)
export type DepotCreate = z.infer<typeof DepotCreate>

export const DepotPatch = depotBodies.patch.refine((patch) => providerShape(patch.ownership, patch), providerWithProviderOwnership).refine(hoursShape, bothHoursOrNeither)
export type DepotPatch = z.infer<typeof DepotPatch>

const eachFractionOnce = { message: EACH_FRACTION_ONCE, path: ["wasteFractionIds"] }

const WasteFractionIds = z.array(Id)
const WasteFractionIdsBody = WasteFractionIds.max(SET_MAX)
const ProjectIds = z.array(Id)
const ProjectIdsBody = ProjectIds.max(SET_MAX)
const eachProjectOnce = { message: EACH_PROJECT_ONCE, path: ["projectIds"] }

export const UnloadingStation = z.object({
  ...stamped,
  /** The stable reference a person quotes: `ARC-AMAGER`. Unique per company; set once. */
  code: Label,
  /** Unique per company. */
  name: Label,
  address: Paragraph,
  /** A route empties at a point, so a station is always located. */
  location: FlatPoint,
  ownership: UnloadingStationOwnership,
  serviceProviderId: Id.nullable(),
  opensAt: IsoTime.nullable(),
  closesAt: IsoTime.nullable(),
  /** Whether the station weighs what is delivered; the tickets themselves are Execution's. */
  weighbridge: z.boolean(),
  /** A Transfer Station (M17 of #293): it holds what is tipped there and sends it on in Outbound Loads. Absent from a row from before it, read as false. */
  transfer: z.boolean().default(false),
  status: UnloadingStationStatus,
  notes: Paragraph.nullable(),
  /** What the station accepts, by id; replaced whole through its own route. */
  wasteFractionIds: WasteFractionIds,
  /** The projects the station serves, by id; none is every project of the company (#759). Replaced whole through its own route. Absent from a row from before it, read as none. */
  projectIds: ProjectIds.default([]),
})
export type UnloadingStation = z.infer<typeof UnloadingStation>

/** The station is the company's, so no `projectId` is here, only the projects it serves; the ownership has no default, since the plant the company delivers to is as common as its own. A patch takes everything but the code, the fractions and the projects, sets with their own routes. */
const unloadingStationBodies = resourceBodies(
  {
    code: Label,
    name: Label,
    address: Paragraph,
    location: FlatPoint,
    ownership: UnloadingStationOwnership,
    serviceProviderId: Id.nullable().optional(),
    opensAt: IsoTime.nullable().optional(),
    closesAt: IsoTime.nullable().optional(),
    weighbridge: z.boolean().default(false).describe("Defaults to false when absent: whether the station weighs what is delivered."),
    transfer: z.boolean().default(false).describe("Defaults to false when absent: whether the station holds what is tipped there and sends it on."),
    status: UnloadingStationStatus.default("active").describe("Defaults to active when absent: a station is registered because routes already empty there."),
    notes: Paragraph.nullable().optional(),
    wasteFractionIds: WasteFractionIdsBody.default([]).describe("The fractions the station starts out accepting; none when absent."),
    projectIds: ProjectIdsBody.default([]).describe("The projects the station serves; none when absent, which is every project of the company."),
  },
  { createOnly: { code: true, wasteFractionIds: true, projectIds: true } },
)

export const UnloadingStationCreate = unloadingStationBodies.create
  .refine((body) => providerShapeGiven(body.ownership, body), providerWithProviderOwnership)
  .refine(hoursShapeGiven, bothHoursOrNeither)
  .refine((body) => eachOnce(body.wasteFractionIds), eachFractionOnce)
  .refine((body) => eachOnce(body.projectIds), eachProjectOnce)
export type UnloadingStationCreate = z.infer<typeof UnloadingStationCreate>

export const UnloadingStationPatch = unloadingStationBodies.patch.refine((patch) => providerShape(patch.ownership, patch), providerWithProviderOwnership).refine(hoursShape, bothHoursOrNeither)
export type UnloadingStationPatch = z.infer<typeof UnloadingStationPatch>

/** The whole set of fractions the station accepts, replacing what it had. */
export const UnloadingStationFractionsSet = z.strictObject({ wasteFractionIds: WasteFractionIdsBody }).refine((body) => eachOnce(body.wasteFractionIds), eachFractionOnce)
export type UnloadingStationFractionsSet = z.infer<typeof UnloadingStationFractionsSet>

/** The whole set of projects the station serves, replacing what it had; an empty list is every project of the company (#759). */
export const UnloadingStationProjectsSet = z.strictObject({ projectIds: ProjectIdsBody }).refine((body) => eachOnce(body.projectIds), eachProjectOnce)
export type UnloadingStationProjectsSet = z.infer<typeof UnloadingStationProjectsSet>

export const WarehouseListQuery = ProjectScopedListQuery.extend({
  status: WarehouseStatus.optional(),
})
export type WarehouseListQuery = z.infer<typeof WarehouseListQuery>

export const DepotListQuery = ProjectScopedListQuery.extend({
  status: DepotStatus.optional(),
})
export type DepotListQuery = z.infer<typeof DepotListQuery>

export const UnloadingStationListQuery = PageRequest.extend({
  status: UnloadingStationStatus.optional(),
  /** The stations that accept this fraction. */
  wasteFractionId: Id.optional(),
})
export type UnloadingStationListQuery = z.infer<typeof UnloadingStationListQuery>
