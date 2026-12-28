// What one row of a CSV import becomes (#291 slice 12, row 20.1): the row's
// cells read into the family's own create body and checked by the family's
// own schema, the record it names found by the key a person knows it by,
// and the write made through the family's own create or patch
// (property-writes.ts, container-writes.ts, containers.ts and the stock
// ledger for a container's placement, and for the catalogue and the fleet catalogue.ts,
// vehicle-types.ts, vehicles.ts and drivers.ts, collection-calendars.ts and
// planning-areas.ts) —
// never a second writer, so an imported record is held to
// every rule a form's is and a refusal says what a form's would.
//
// A row is written inside its own savepoint, so a refused row leaves nothing
// behind and the rows around it stand. Its outcome is `created` when it made
// a record, `updated` when it changed the one it matched, `unchanged` when
// the matched record already says what the row says, and `refused` with the
// sentence why: the column it names first, then the API's own words. A
// containers row that names a property is the container and its placement
// there, both in the one savepoint: it is `created` when it made the
// container, `updated` when it changed or placed one it matched.
//
// The keys: a property by its address in the import's project, case and spacing aside; a container by its label,
// which is the company's, so a label in another project is refused, and
// its placement by its property and its first day; a waste
// fraction and a vehicle type by their key, a container type by its name, a
// vehicle by its registration, a driver by the workforce reference, a
// collection calendar by its name and a planning area by its code (O30 of
// #290). Other
// records are named by the keys the template's column guide gives
// (@waste/domain/imports/columns): a container type and a service
// frequency by name, a property by its address.
//
// An empty cell is no value: a create takes the field's default, and an
// update leaves the field as it stands — so a file cannot clear a field, and
// the key's own cells are never patched. The grant is the target module's:
// `create` for a row that makes a record, `edit` for one that changes it,
// asked per row, so a role that may edit but not create has its new rows
// refused and its matches written.
import { ContainerTypeCreate, ContainerTypePatch, WasteFractionCreate, WasteFractionPatch } from "@waste/contracts/catalogue"
import { CollectionCalendarCreate, CollectionCalendarPatch } from "@waste/contracts/collection-calendars"
import { ContainerCreate, ContainerPatch } from "@waste/contracts/containers"
import { IsoDate } from "@waste/contracts/dates"
import { DriverCreate, DriverPatch, VehicleCreate, VehiclePatch } from "@waste/contracts/fleet"
import { PlanningAreaBoundaryCreate, PlanningAreaCreate, PlanningAreaPatch } from "@waste/contracts/planning-areas"
import { PropertyCreate, PropertyPatch } from "@waste/contracts/properties"
import { VehicleTypeCreate, VehicleTypePatch } from "@waste/contracts/vehicle-types"
import type { ImportKind, ImportRowResult, ImportRowValues } from "@waste/contracts/imports"
import type { Tx } from "@waste/db/client"
import { issueContainer, move } from "@waste/db/commands/stock-ledger"
import { containerType, serviceFrequency } from "@waste/db/schema/catalogue"
import { containerServicePlacement } from "@waste/db/schema/containers"
import { stockMovement } from "@waste/db/schema/stock"
import { serviceProvider } from "@waste/db/schema/organisation"
import { depot, warehouse } from "@waste/db/schema/places"
import type { ModuleKey } from "@waste/domain/access/modules"
import { STOCKING_WAREHOUSE_STATUSES } from "@waste/domain/resources/vocabulary"
import { and, asc, eq, inArray } from "drizzle-orm"
import type * as z from "zod"

import { actorOf, type Principal } from "../auth/principal"
import { requireAllowed } from "../auth/require"
import { refusalOf } from "../problem"
import { containerTypeByName, createContainerType, createWasteFraction, patchContainerType, patchWasteFraction, wasteFractionByKey } from "./catalogue"
import { calendarByName, createCalendar, patchCalendar } from "./collection-calendars"
import { containerByLabel, containerOf, createContainer, findContainer, patchContainer } from "./container-writes"
import { patchPlacement } from "./containers"
import { createDriver, driverByWorkforceReference, patchDriver } from "./drivers"
import { addPlanningAreaBoundary, createPlanningArea, patchPlanningArea, patchPlanningAreaBoundary, planningAreaByCode } from "./planning-areas"
import { createProperty, patchProperty, propertiesAt, propertyOf } from "./property-writes"
import { createVehicleType, patchVehicleType, replaceVehicleTypeContainerTypes, vehicleTypeByKey } from "./vehicle-types"
import { createVehicle, patchVehicle, replaceVehicleCompartments, vehicleByRegistration } from "./vehicles"

export const IMPORT_MODULES: Readonly<Record<ImportKind, ModuleKey>> = {
  properties: "customers.properties",
  containers: "resources.containers",
  "waste-fractions": "configure.master",
  "container-types": "configure.master",
  "vehicle-types": "configure.master",
  vehicles: "fleet.vehicles",
  drivers: "fleet.drivers",
  "collection-calendars": "configure.calendars",
  "planning-areas": "configure.areas",
}

/** What a row is written in: the request's transaction, the caller, and the project the file is imported into (none for the company's catalogue). */
export type ImportContext = {
  tx: Tx
  principal: Principal
  projectId: string | null
  /** The request's clock: a fleet row's project is reached on it, as its form's is. */
  now: () => Date
  /** The containers the request's rows have placed, each with its first day there: what the batch asks generation to run again for. */
  placed: { containerId: string; validFrom: string }[]
}

type Cells = Readonly<Record<string, string>>
type Written = { outcome: "created" | "updated" | "unchanged"; resourceId: string }

/** A row the import will not write, in the sentence it is refused with. */
class RowRefused extends Error {}

const refuse = (header: string, message: string): RowRefused => new RowRefused(`${header}: ${message}`)

/** Each body field by the column a file names it in, so a refusal names the column a person can fix. */
type Columns = Readonly<Record<string, string>>

const PROPERTY_COLUMNS: Columns = { address: "address", name: "name", kind: "kind", registryId: "registry id", notes: "notes", status: "status" }
const CONTAINER_COLUMNS: Columns = {
  label: "label",
  containerTypeId: "container type",
  barcode: "barcode",
  rfid: "rfid",
  serialNumber: "serial number",
  ownership: "ownership",
  notes: "notes",
}
const PLACEMENT_COLUMNS: Columns = { propertyId: "property", wasteFractionId: "waste fraction", serviceFrequencyId: "service frequency", validFrom: "placed from" }
const FRACTION_COLUMNS: Columns = { key: "key", name: "name", wasteCode: "waste code", treatment: "treatment", densityKgPerCubicMetre: "density" }
const CONTAINER_TYPE_COLUMNS: Columns = { name: "name", volumeLitres: "volume", serviceSeconds: "service seconds" }
const VEHICLE_TYPE_COLUMNS: Columns = { key: "key", name: "name", description: "description", containerTypeIds: "container types" }
const VEHICLE_COLUMNS: Columns = {
  registration: "registration",
  kind: "kind",
  vehicleTypeId: "vehicle type",
  requiredLicenceClass: "licence class",
  compartments: "compartments",
  callsign: "callsign",
  ownership: "ownership",
  serviceProviderId: "service provider",
  status: "status",
  capacityKg: "capacity kg",
  fuel: "fuel",
  homeDepotId: "home depot",
  notes: "notes",
}
const DRIVER_COLUMNS: Columns = {
  workforceReference: "workforce reference",
  name: "name",
  employment: "employment",
  serviceProviderId: "service provider",
  licenceClass: "licence class",
  licenceNumber: "licence number",
  licenceExpiry: "licence expiry",
  homeDepotId: "home depot",
  status: "status",
  notes: "notes",
}
const CALENDAR_COLUMNS: Columns = { name: "calendar", validFrom: "valid from", validTo: "valid to" }
const AREA_COLUMNS: Columns = { code: "code", name: "name", purpose: "purpose", boundary: "boundary" }
const BOUNDARY_COLUMNS: Columns = { boundary: "boundary", validFrom: "valid from", validTo: "valid to" }

function sentenceOf(errors: readonly { path: string; message: string }[], columns: Columns, fallback: string): string {
  if (errors.length === 0) return fallback
  return errors
    .map(({ path, message }) => {
      const column = columns[path.split(".")[0] ?? ""]
      return column === undefined ? message : `${column}: ${message}`
    })
    .join("; ")
}

/** The row's refusal an error is: the import's own, or one a request could have earned (`refusalOf`), named by the columns; undefined for anything else, which stays the 500 it is. */
function rowRefusalOf(error: unknown, columns: Columns): RowRefused | undefined {
  if (error instanceof RowRefused) return error
  const refused = refusalOf(error)
  return refused === undefined ? undefined : new RowRefused(sentenceOf(refused.body.errors ?? [], columns, refused.body.detail ?? refused.body.title))
}

async function step<T>(columns: Columns, write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    throw rowRefusalOf(error, columns) ?? error
  }
}

function parsed<T>(schema: z.ZodType<T>, raw: unknown, columns: Columns): T {
  const result = schema.safeParse(raw)
  if (result.success) return result.data
  throw new RowRefused(sentenceOf(result.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })), columns, "The row is invalid"))
}

function required(cells: Cells, header: string): string {
  const value = cells[header]
  if (value === undefined) throw refuse(header, "give it on every row")
  return value
}

/** A coded cell as the vocabulary spells it: lowercase. */
const coded = (value: string | undefined): string | undefined => value?.toLowerCase()

/** A day cell, checked before any statement reads it: Postgres refusing a malformed date is a 500, not a refusal. */
function day(cells: Cells, header: string): string | undefined {
  const value = cells[header]
  if (value === undefined) return undefined
  if (!IsoDate.safeParse(value).success) throw refuse(header, "a day as YYYY-MM-DD")
  return value
}

/** The largest number a whole-number column holds: the database's integer, so a pasted barcode is the row's refusal and never Postgres's 22003, which would fail the whole batch. */
const WHOLE_MAX = 2_147_483_647

/** A whole-number cell; the schema holds the rest of its range. */
function whole(cells: Cells, header: string): number | undefined {
  const value = cells[header]
  if (value === undefined) return undefined
  if (!/^\d+$/.test(value) || Number(value) > WHOLE_MAX) throw refuse(header, `a whole number no larger than ${WHOLE_MAX}`)
  return Number(value)
}

function changes<T extends object>(current: object, body: T, given: ReadonlySet<string>): Partial<T> {
  const stored = current as Record<string, unknown>
  return Object.fromEntries(Object.entries(body).filter(([field, value]) => given.has(field) && stored[field] !== value)) as Partial<T>
}

const givenFields = (cells: Cells, columns: Columns): Set<string> =>
  new Set(Object.entries(columns).filter(([, header]) => cells[header] !== undefined).map(([field]) => field))

const isEmpty = (patch: object): boolean => Object.keys(patch).length === 0

async function namedId(lookup: Promise<{ id: string }[]>, header: string, missing: string): Promise<string> {
  const [row] = await lookup
  if (row === undefined) throw refuse(header, missing)
  return row.id
}

const projectOf = (context: ImportContext): string => {
  if (context.projectId === null) throw new Error("a project's kind of import ran without its project")
  return context.projectId
}

async function importProperty(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const projectId = projectOf(context)
  const address = required(cells, "address")
  required(cells, "name")
  required(cells, "kind")
  const body = parsed(
    PropertyCreate,
    {
      projectId,
      name: cells.name,
      address,
      registryId: cells["registry id"],
      kind: coded(cells.kind),
      notes: cells.notes,
      status: coded(cells.status),
    },
    PROPERTY_COLUMNS,
  )
  const matches = await propertiesAt(tx, principal, projectId, address)
  if (matches.length > 1) throw refuse("address", `${matches.length} properties of this project are at ${address}: correct them in Properties first`)
  const [match] = matches
  if (match === undefined) {
    requireAllowed(principal.grants, IMPORT_MODULES.properties, "create")
    return { outcome: "created", resourceId: (await step(PROPERTY_COLUMNS, () => createProperty(tx, principal, body))).id }
  }
  const current = propertyOf(match)
  // The address is the key, not a patch's.
  const given = givenFields(cells, PROPERTY_COLUMNS)
  given.delete("address")
  const { projectId: _projectId, ...fields } = body
  const patch = changes(current, fields, given)
  if (isEmpty(patch)) return { outcome: "unchanged", resourceId: current.id }
  requireAllowed(principal.grants, IMPORT_MODULES.properties, "edit")
  await step(PROPERTY_COLUMNS, () => patchProperty(tx, principal, current.id, parsed(PropertyPatch, patch, PROPERTY_COLUMNS)))
  return { outcome: "updated", resourceId: current.id }
}

/** Where a row places its container. */
type PlaceNamed = { propertyId: string; wasteFractionId: string; serviceFrequencyId: string | undefined; validFrom: string }

/** The columns that say more of a placement; any of them without a property is a row that cannot say where. */
const PLACEMENT_CELLS = ["waste fraction", "service frequency", "placed from"] as const

/** The place a containers row names, each part by the key a person knows it by; undefined for a row that names none. */
async function placeNamed(context: ImportContext, cells: Cells): Promise<PlaceNamed | undefined> {
  const { tx, principal } = context
  const projectId = projectOf(context)
  const address = cells.property
  if (address === undefined) {
    const said = PLACEMENT_CELLS.find((header) => cells[header] !== undefined)
    if (said !== undefined) throw refuse("property", `give it with the ${said}: a container is placed at a property`)
    return undefined
  }
  const key = coded(cells["waste fraction"])
  if (key === undefined) throw refuse("waste fraction", "give it with the property")
  const validFrom = day(cells, "placed from")
  if (validFrom === undefined) throw refuse("placed from", "give it with the property")
  const at = await propertiesAt(tx, principal, projectId, address)
  if (at.length > 1) throw refuse("property", `${at.length} properties of this project are at ${address}: correct them in Properties first`)
  const [property] = at
  if (property === undefined) throw refuse("property", `No property of this project is at ${address}`)
  const fraction = await wasteFractionByKey(tx, principal.companyId, key)
  if (fraction === undefined) throw refuse("waste fraction", `No waste fraction of this company has the key ${key}`)
  const frequency = cells["service frequency"]
  const serviceFrequencyId =
    frequency === undefined
      ? undefined
      : await namedId(
          tx
            .select({ id: serviceFrequency.id })
            .from(serviceFrequency)
            .where(and(eq(serviceFrequency.companyId, principal.companyId), eq(serviceFrequency.projectId, projectId), eq(serviceFrequency.name, frequency)))
            .limit(1),
          "service frequency",
          `No service frequency of this project is named ${frequency}`,
        )
  return { propertyId: property.id, wasteFractionId: fraction.id, serviceFrequencyId, validFrom }
}

/**
 * Receives a container with no stock record into the project's first
 * warehouse that takes stock: the ledger issues a container into service from
 * stock alone, and a file of the containers already standing at their
 * properties names none.
 */
async function receiveUnrecorded(context: ImportContext, container: { id: string; projectId: string; label: string }): Promise<void> {
  const { tx, principal } = context
  const [recorded] = await tx
    .select({ id: stockMovement.id })
    .from(stockMovement)
    .where(and(eq(stockMovement.companyId, principal.companyId), eq(stockMovement.containerId, container.id)))
    .limit(1)
  if (recorded !== undefined) return
  const [into] = await tx
    .select({ id: warehouse.id })
    .from(warehouse)
    .where(and(eq(warehouse.companyId, principal.companyId), eq(warehouse.projectId, container.projectId), inArray(warehouse.status, [...STOCKING_WAREHOUSE_STATUSES])))
    .orderBy(asc(warehouse.id))
    .limit(1)
  if (into === undefined) throw refuse("property", "This project has no warehouse that takes stock, and a container is received into one before it is placed")
  await move(tx, actorOf(principal), container, { kind: "receipt", to: { kind: "warehouse", warehouseId: into.id }, at: context.now() })
}

/** Places the container where its row says, through the ledger's `issue`; the placement it has at that property from that day is corrected instead. */
async function placeContainer(context: ImportContext, container: { id: string; projectId: string; label: string }, place: PlaceNamed): Promise<"placed" | "corrected" | "unchanged"> {
  const { tx, principal } = context
  const { propertyId, wasteFractionId, serviceFrequencyId, validFrom } = place
  const [current] = await tx
    .select({ id: containerServicePlacement.id, wasteFractionId: containerServicePlacement.wasteFractionId, serviceFrequencyId: containerServicePlacement.serviceFrequencyId })
    .from(containerServicePlacement)
    .where(
      and(
        eq(containerServicePlacement.companyId, principal.companyId),
        eq(containerServicePlacement.containerId, container.id),
        eq(containerServicePlacement.propertyId, propertyId),
        eq(containerServicePlacement.validFrom, validFrom),
      ),
    )
    .limit(1)
  if (current !== undefined) {
    const patch = {
      ...(current.wasteFractionId === wasteFractionId ? {} : { wasteFractionId }),
      ...(serviceFrequencyId === undefined || current.serviceFrequencyId === serviceFrequencyId ? {} : { serviceFrequencyId }),
    }
    if (isEmpty(patch)) return "unchanged"
    requireAllowed(principal.grants, IMPORT_MODULES.containers, "edit")
    await step(PLACEMENT_COLUMNS, () => patchPlacement(tx, principal, current.id, patch))
    return "corrected"
  }
  requireAllowed(principal.grants, IMPORT_MODULES.containers, "create")
  await receiveUnrecorded(context, container)
  await step(PLACEMENT_COLUMNS, () => issueContainer(tx, actorOf(principal), container, { propertyId, wasteFractionId, serviceFrequencyId, validFrom }, { at: context.now() }))
  context.placed.push({ containerId: container.id, validFrom })
  return "placed"
}

async function importContainer(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const projectId = projectOf(context)
  const label = required(cells, "label")
  const typeName = required(cells, "container type")
  const containerTypeId = await namedId(
    tx
      .select({ id: containerType.id })
      .from(containerType)
      .where(and(eq(containerType.companyId, principal.companyId), eq(containerType.name, typeName)))
      .limit(1),
    "container type",
    `No container type of this company is named ${typeName}`,
  )
  const body = parsed(
    ContainerCreate,
    {
      projectId,
      label,
      containerTypeId,
      barcode: cells.barcode,
      rfid: cells.rfid,
      serialNumber: cells["serial number"],
      ownership: coded(cells.ownership),
      notes: cells.notes,
    },
    CONTAINER_COLUMNS,
  )
  const place = await placeNamed(context, cells)
  const found = await containerByLabel(tx, principal.companyId, label)
  if (found === undefined) {
    requireAllowed(principal.grants, IMPORT_MODULES.containers, "create")
    const made = await step(CONTAINER_COLUMNS, () => createContainer(tx, principal, body))
    if (place !== undefined) await placeContainer(context, made, place)
    return { outcome: "created", resourceId: made.id }
  }
  // A label is the company's: one in another project is that project's container, never this file's to move.
  const row = found.projectId === projectId ? await findContainer(tx, principal, found.id) : undefined
  if (row === undefined) throw refuse("label", `This company already has a container labelled ${label}, in another project`)
  const given = givenFields(cells, CONTAINER_COLUMNS)
  given.delete("label")
  const { projectId: _projectId, ...fields } = body
  const patch = changes(containerOf(row), fields, given)
  if (!isEmpty(patch)) {
    requireAllowed(principal.grants, IMPORT_MODULES.containers, "edit")
    await step(CONTAINER_COLUMNS, () => patchContainer(tx, principal, row.id, parsed(ContainerPatch, patch, CONTAINER_COLUMNS)))
  }
  const placed = place === undefined ? "unchanged" : await placeContainer(context, row, place)
  return { outcome: isEmpty(patch) && placed === "unchanged" ? "unchanged" : "updated", resourceId: row.id }
}

async function importWasteFraction(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const key = coded(required(cells, "key"))!
  required(cells, "name")
  const body = parsed(
    WasteFractionCreate,
    { key, name: cells.name, wasteCode: cells["waste code"], treatment: coded(cells.treatment), densityKgPerCubicMetre: whole(cells, "density") },
    FRACTION_COLUMNS,
  )
  const current = await wasteFractionByKey(tx, principal.companyId, key)
  if (current === undefined) {
    requireAllowed(principal.grants, IMPORT_MODULES["waste-fractions"], "create")
    return { outcome: "created", resourceId: (await step(FRACTION_COLUMNS, () => createWasteFraction(tx, principal, body))).id }
  }
  const given = givenFields(cells, FRACTION_COLUMNS)
  given.delete("key")
  const patch = changes(current, body, given)
  if (isEmpty(patch)) return { outcome: "unchanged", resourceId: current.id }
  requireAllowed(principal.grants, IMPORT_MODULES["waste-fractions"], "edit")
  await step(FRACTION_COLUMNS, () => patchWasteFraction(tx, principal, current.id, parsed(WasteFractionPatch, patch, FRACTION_COLUMNS)))
  return { outcome: "updated", resourceId: current.id }
}

async function importContainerType(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const name = required(cells, "name")
  const body = parsed(ContainerTypeCreate, { name, volumeLitres: whole(cells, "volume"), serviceSeconds: whole(cells, "service seconds") }, CONTAINER_TYPE_COLUMNS)
  const current = await containerTypeByName(tx, principal.companyId, name)
  if (current === undefined) {
    requireAllowed(principal.grants, IMPORT_MODULES["container-types"], "create")
    return { outcome: "created", resourceId: (await step(CONTAINER_TYPE_COLUMNS, () => createContainerType(tx, principal, body))).id }
  }
  const given = givenFields(cells, CONTAINER_TYPE_COLUMNS)
  given.delete("name")
  const patch = changes(current, body, given)
  if (isEmpty(patch)) return { outcome: "unchanged", resourceId: current.id }
  requireAllowed(principal.grants, IMPORT_MODULES["container-types"], "edit")
  await step(CONTAINER_TYPE_COLUMNS, () => patchContainerType(tx, principal, current.id, parsed(ContainerTypePatch, patch, CONTAINER_TYPE_COLUMNS)))
  return { outcome: "updated", resourceId: current.id }
}

/** `240 L bin; 660 L bin`: each a container type of the company by name, once; the row's refusal at the column otherwise. */
async function containerTypesNamed(context: ImportContext, text: string): Promise<string[]> {
  const ids: string[] = []
  for (const name of text.split(";").map((part) => part.trim()).filter((part) => part !== "")) {
    const found = await containerTypeByName(context.tx, context.principal.companyId, name)
    if (found === undefined) throw refuse("container types", `No container type of this company is named ${name}`)
    if (ids.includes(found.id)) throw refuse("container types", `${name} is named twice`)
    ids.push(found.id)
  }
  return ids
}

const sameIds = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().join(",") === [...b].sort().join(",")

async function importVehicleType(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const key = coded(required(cells, "key"))!
  required(cells, "name")
  const containerTypeIds = cells["container types"] === undefined ? undefined : await containerTypesNamed(context, cells["container types"])
  const body = parsed(VehicleTypeCreate, { key, name: cells.name, description: cells.description, containerTypeIds: containerTypeIds ?? [] }, VEHICLE_TYPE_COLUMNS)
  const current = await vehicleTypeByKey(tx, principal.companyId, key)
  if (current === undefined) {
    requireAllowed(principal.grants, IMPORT_MODULES["vehicle-types"], "create")
    return { outcome: "created", resourceId: (await step(VEHICLE_TYPE_COLUMNS, () => createVehicleType(tx, principal, body))).id }
  }
  const given = givenFields(cells, VEHICLE_TYPE_COLUMNS)
  given.delete("key")
  given.delete("containerTypeIds")
  const { containerTypeIds: _set, ...fields } = body
  const patch = changes(current, fields, given)
  const setMoved = containerTypeIds !== undefined && !sameIds(current.containerTypeIds, containerTypeIds)
  if (isEmpty(patch) && !setMoved) return { outcome: "unchanged", resourceId: current.id }
  requireAllowed(principal.grants, IMPORT_MODULES["vehicle-types"], "edit")
  if (!isEmpty(patch)) await step(VEHICLE_TYPE_COLUMNS, () => patchVehicleType(tx, principal, current.id, parsed(VehicleTypePatch, patch, VEHICLE_TYPE_COLUMNS)))
  if (setMoved) await step(VEHICLE_TYPE_COLUMNS, () => replaceVehicleTypeContainerTypes(tx, principal, current.id, containerTypeIds))
  return { outcome: "updated", resourceId: current.id }
}

// The fleet (O30 of #290, row 1.18) ------------------------------------------
//
// A project's. A vehicle is matched on its registration, the company's, so a
// plate in another project is refused rather than moved; a driver on the
// workforce reference, the company's where given, which the import asks of
// every row since a name is no key. A vehicle's type is named by its key, a
// depot by its name in the import's project, a service provider by its
// registration number in the company. A vehicle's compartments are named in position order,
// separated by semicolons, each its fractions by key separated by commas, a
// name before a colon where it has one; given, they replace the vehicle's,
// unless they name the same compartments and fractions, which keeps the
// capacities recorded on them. The kind is set once: a row naming another
// for a vehicle it matches is refused.

const depotNamed = (context: ImportContext, header: string, name: string): Promise<string> =>
  namedId(
    context.tx
      .select({ id: depot.id })
      .from(depot)
      .where(and(eq(depot.companyId, context.principal.companyId), eq(depot.projectId, projectOf(context)), eq(depot.name, name)))
      .limit(1),
    header,
    `No depot of this project is named ${name}`,
  )

const providerNamed = (context: ImportContext, header: string, registrationNumber: string): Promise<string> =>
  namedId(
    context.tx
      .select({ id: serviceProvider.id })
      .from(serviceProvider)
      .where(and(eq(serviceProvider.companyId, context.principal.companyId), eq(serviceProvider.registrationNumber, registrationNumber)))
      .limit(1),
    header,
    `No service provider of this company has registration number ${registrationNumber}`,
  )

type CompartmentCells = { name: string | null; wasteFractionIds: string[] }

/** `Left: residual; Right: paper, cardboard`: each compartment's name where it has one and its fractions by key, in position order. */
async function compartmentsNamed(context: ImportContext, text: string): Promise<CompartmentCells[]> {
  const compartments: CompartmentCells[] = []
  for (const entry of text.split(";").map((part) => part.trim()).filter((part) => part !== "")) {
    const colon = entry.indexOf(":")
    const name = colon < 0 ? null : entry.slice(0, colon).trim() || null
    const keys = (colon < 0 ? entry : entry.slice(colon + 1)).split(",").map((key) => key.trim().toLowerCase()).filter((key) => key !== "")
    if (keys.length === 0) throw refuse("compartments", `"${entry}" names no waste fraction`)
    const wasteFractionIds: string[] = []
    for (const key of keys) {
      const fraction = await wasteFractionByKey(context.tx, context.principal.companyId, key)
      if (fraction === undefined) throw refuse("compartments", `No waste fraction of this company has the key ${key}`)
      wasteFractionIds.push(fraction.id)
    }
    compartments.push({ name, wasteFractionIds })
  }
  return compartments
}

const sameCompartments = (current: readonly CompartmentCells[], named: readonly CompartmentCells[]): boolean =>
  current.length === named.length && current.every((compartment, index) => compartment.name === named[index]!.name && sameIds(compartment.wasteFractionIds, named[index]!.wasteFractionIds))

async function importVehicle(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const projectId = projectOf(context)
  const registration = required(cells, "registration")
  required(cells, "kind")
  const typeKey = coded(required(cells, "vehicle type"))!
  required(cells, "licence class")
  const type = await vehicleTypeByKey(tx, principal.companyId, typeKey)
  if (type === undefined) throw refuse("vehicle type", `No vehicle type of this company has the key ${typeKey}`)
  const compartments = cells.compartments === undefined ? undefined : await compartmentsNamed(context, cells.compartments)
  const serviceProviderId = cells["service provider"] === undefined ? undefined : await providerNamed(context, "service provider", cells["service provider"])
  const homeDepotId = cells["home depot"] === undefined ? undefined : await depotNamed(context, "home depot", cells["home depot"])
  // The row's values as both doors read them: the create's schema holds a new vehicle, the patch's a match, whose compartments a row may leave as they are.
  const values = {
    projectId,
    registration,
    callsign: cells.callsign,
    kind: coded(cells.kind),
    vehicleTypeId: type.id,
    // A provider named is the provider's vehicle unless the row says otherwise.
    ownership: coded(cells.ownership) ?? (serviceProviderId === undefined ? undefined : "service-provider"),
    serviceProviderId,
    status: coded(cells.status),
    capacityKg: whole(cells, "capacity kg"),
    requiredLicenceClass: coded(cells["licence class"]),
    homeDepotId,
    fuel: coded(cells.fuel),
    notes: cells.notes,
  }
  const current = await vehicleByRegistration(tx, principal.companyId, registration)
  if (current === undefined) {
    const body = parsed(VehicleCreate, { ...values, compartments: compartments ?? [] }, VEHICLE_COLUMNS)
    requireAllowed(principal.grants, IMPORT_MODULES.vehicles, "create")
    return { outcome: "created", resourceId: (await step(VEHICLE_COLUMNS, () => createVehicle(tx, principal, body, context.now))).id }
  }
  // A plate is the company's: one in another project is that project's vehicle, never this file's to move.
  if (current.projectId !== projectId) throw refuse("registration", `This company already has a vehicle registered ${registration}, in another project`)
  if (current.kind !== values.kind) throw refuse("kind", `${registration} is a ${current.kind}; a vehicle's kind is set once`)
  const given = givenFields(cells, VEHICLE_COLUMNS)
  for (const field of ["registration", "kind", "compartments"]) given.delete(field)
  if (serviceProviderId !== undefined && cells.ownership === undefined) given.add("ownership")
  const { projectId: _projectId, kind: _kind, ...fields } = values
  const patch = changes(current, fields, given)
  const compartmentsMoved = compartments !== undefined && !sameCompartments(current.compartments, compartments)
  if (isEmpty(patch) && !compartmentsMoved) return { outcome: "unchanged", resourceId: current.id }
  requireAllowed(principal.grants, IMPORT_MODULES.vehicles, "edit")
  if (!isEmpty(patch)) await step(VEHICLE_COLUMNS, () => patchVehicle(tx, principal, current.id, parsed(VehiclePatch, patch, VEHICLE_COLUMNS), context.now))
  if (compartmentsMoved) await step(VEHICLE_COLUMNS, () => replaceVehicleCompartments(tx, principal, current.id, compartments))
  return { outcome: "updated", resourceId: current.id }
}

async function importDriver(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const projectId = projectOf(context)
  const workforceReference = required(cells, "workforce reference")
  required(cells, "name")
  required(cells, "employment")
  const serviceProviderId = cells["service provider"] === undefined ? undefined : await providerNamed(context, "service provider", cells["service provider"])
  const homeDepotId = cells["home depot"] === undefined ? undefined : await depotNamed(context, "home depot", cells["home depot"])
  const body = parsed(
    DriverCreate,
    {
      projectId,
      name: cells.name,
      workforceReference,
      employment: coded(cells.employment),
      serviceProviderId,
      homeDepotId,
      licenceClass: coded(cells["licence class"]),
      licenceNumber: cells["licence number"],
      licenceExpiry: day(cells, "licence expiry"),
      status: coded(cells.status),
      notes: cells.notes,
    },
    DRIVER_COLUMNS,
  )
  const current = await driverByWorkforceReference(tx, principal.companyId, workforceReference)
  if (current === undefined) {
    requireAllowed(principal.grants, IMPORT_MODULES.drivers, "create")
    return { outcome: "created", resourceId: (await step(DRIVER_COLUMNS, () => createDriver(tx, principal, body, context.now))).id }
  }
  // A workforce reference is the company's: one in another project is that project's driver, never this file's to move.
  if (current.projectId !== projectId) throw refuse("workforce reference", `This company already has a driver with the workforce reference ${workforceReference}, in another project`)
  const given = givenFields(cells, DRIVER_COLUMNS)
  given.delete("workforceReference")
  const { projectId: _projectId, ...fields } = body
  const patch = changes(current, fields, given)
  if (isEmpty(patch)) return { outcome: "unchanged", resourceId: current.id }
  requireAllowed(principal.grants, IMPORT_MODULES.drivers, "edit")
  await step(DRIVER_COLUMNS, () => patchDriver(tx, principal, current.id, parsed(DriverPatch, patch, DRIVER_COLUMNS), context.now))
  return { outcome: "updated", resourceId: current.id }
}

// Collection calendars and planning areas (O30 of #290, row 1.18) -----------
//
// A project's. A calendar is matched on its name in the project, and a row is
// the calendar: the period the row gives moves the calendar's. A calendar
// carries no holidays (2026-11-05): a project's are the days of the company's
// Holiday List it names. A planning area is matched
// on its code, the reference the rest of the system quotes and set once, and
// a row is the area with at most one version of its boundary, the polygon
// from a day: the version starting that day is redrawn where there is one,
// and otherwise a new version starts, ending the one open before it so the
// two meet, as a person drawing a new outline would.

async function importCalendar(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const projectId = projectOf(context)
  const name = required(cells, "calendar")
  const validFrom = day(cells, "valid from") ?? required(cells, "valid from")
  const validTo = day(cells, "valid to")
  const current = await calendarByName(tx, principal, projectId, name)
  if (current === undefined) {
    const body = parsed(CollectionCalendarCreate, { projectId, name, validFrom, validTo }, CALENDAR_COLUMNS)
    requireAllowed(principal.grants, IMPORT_MODULES["collection-calendars"], "create")
    return { outcome: "created", resourceId: (await step(CALENDAR_COLUMNS, () => createCalendar(tx, principal, body))).id }
  }
  const given = givenFields(cells, CALENDAR_COLUMNS)
  given.delete("name")
  const patch = changes(current, { validFrom, validTo }, given)
  if (isEmpty(patch)) return { outcome: "unchanged", resourceId: current.id }
  requireAllowed(principal.grants, IMPORT_MODULES["collection-calendars"], "edit")
  await step(CALENDAR_COLUMNS, () => patchCalendar(tx, principal, current.id, parsed(CollectionCalendarPatch, patch, CALENDAR_COLUMNS)))
  return { outcome: "updated", resourceId: current.id }
}

/** The boundary cell read as the GeoJSON it holds; the row's refusal at the column where it is not JSON. Its shape is the schema's to judge. */
function boundaryCell(cells: Cells): unknown {
  const text = cells.boundary
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw refuse("boundary", "a GeoJSON Polygon")
  }
}

const sameOutline = (a: unknown, b: unknown): boolean => JSON.stringify((a as { coordinates?: unknown }).coordinates) === JSON.stringify((b as { coordinates?: unknown }).coordinates)

async function importPlanningArea(context: ImportContext, cells: Cells): Promise<Written> {
  const { tx, principal } = context
  const projectId = projectOf(context)
  const code = required(cells, "code")
  required(cells, "name")
  required(cells, "purpose")
  const outline = boundaryCell(cells)
  const validFrom = day(cells, "valid from")
  const validTo = day(cells, "valid to")
  if (outline !== undefined && validFrom === undefined) throw refuse("valid from", "give the boundary's first day")
  const version = outline === undefined ? undefined : parsed(PlanningAreaBoundaryCreate, { boundary: outline, validFrom, validTo }, BOUNDARY_COLUMNS)
  const current = await planningAreaByCode(tx, principal, projectId, code)
  if (current === undefined) {
    const body = parsed(PlanningAreaCreate, { projectId, code, name: cells.name, purpose: coded(cells.purpose), boundary: version }, AREA_COLUMNS)
    requireAllowed(principal.grants, IMPORT_MODULES["planning-areas"], "create")
    return { outcome: "created", resourceId: (await step(AREA_COLUMNS, () => createPlanningArea(tx, principal, body))).id }
  }
  const patch = changes(current.area, parsed(PlanningAreaPatch, { name: cells.name, purpose: coded(cells.purpose) }, AREA_COLUMNS), givenFields(cells, { name: "name", purpose: "purpose" }))
  const starting = version === undefined ? undefined : current.boundaries.find((candidate) => candidate.validFrom === version.validFrom)
  const redraw = version !== undefined && starting !== undefined && (!sameOutline(starting.boundary, version.boundary) || (validTo !== undefined && starting.validTo !== validTo))
  const added = version !== undefined && starting === undefined
  if (isEmpty(patch) && !redraw && !added) return { outcome: "unchanged", resourceId: current.area.id }
  requireAllowed(principal.grants, IMPORT_MODULES["planning-areas"], "edit")
  if (!isEmpty(patch)) await step(AREA_COLUMNS, () => patchPlanningArea(tx, principal, current.area.id, parsed(PlanningAreaPatch, patch, AREA_COLUMNS)))
  if (redraw) await step(BOUNDARY_COLUMNS, () => patchPlanningAreaBoundary(tx, principal, starting.id, { boundary: version.boundary, ...(validTo === undefined ? {} : { validTo }) }))
  if (added) {
    // The version open across the new one's first day ends there, so the two meet; a later one is the file's to end, and the overlap's sentence says so.
    const open = current.boundaries.find((candidate) => candidate.validFrom < version.validFrom && (candidate.validTo === null || candidate.validTo > version.validFrom))
    if (open !== undefined) await step(BOUNDARY_COLUMNS, () => patchPlanningAreaBoundary(tx, principal, open.id, { validTo: version.validFrom }))
    requireAllowed(principal.grants, IMPORT_MODULES["planning-areas"], "create")
    await step(BOUNDARY_COLUMNS, () => addPlanningAreaBoundary(tx, principal, current.area.id, version))
  }
  return { outcome: "updated", resourceId: current.area.id }
}

const IMPORTERS: Readonly<Record<ImportKind, (context: ImportContext, cells: Cells) => Promise<Written>>> = {
  properties: importProperty,
  containers: importContainer,
  "waste-fractions": importWasteFraction,
  "container-types": importContainerType,
  "vehicle-types": importVehicleType,
  vehicles: importVehicle,
  drivers: importDriver,
  "collection-calendars": importCalendar,
  "planning-areas": importPlanningArea,
}

/** A row's cells as they are read: each trimmed, an empty one no cell at all, as the browser's reader sends them (@waste/domain/imports/csv) and whoever else sends a row. */
const cellsOf = (values: Cells): Cells =>
  Object.fromEntries(
    Object.entries(values)
      .map(([header, value]) => [header, value.trim()] as const)
      .filter(([, value]) => value !== ""),
  )

/** What a row was matched on, as a person reads it; null when the row lacks its key. */
export function keyOf(kind: ImportKind, cells: Cells): string | null {
  switch (kind) {
    case "properties":
      return cells.address === undefined ? null : `address ${cells.address}`
    case "containers":
      return cells.label === undefined ? null : `label ${cells.label}`
    case "waste-fractions":
    case "vehicle-types":
      return cells.key === undefined ? null : `key ${cells.key.toLowerCase()}`
    case "container-types":
      return cells.name === undefined ? null : `name ${cells.name}`
    case "vehicles":
      return cells.registration === undefined ? null : `registration ${cells.registration}`
    case "drivers":
      return cells["workforce reference"] === undefined ? null : `workforce reference ${cells["workforce reference"]}`
    case "collection-calendars":
      return cells.calendar === undefined ? null : `calendar ${cells.calendar}`
    case "planning-areas":
      return cells.code === undefined ? null : `code ${cells.code}${cells["valid from"] === undefined || cells.boundary === undefined ? "" : `, boundary from ${cells["valid from"]}`}`
  }
}

/**
 * One row, inside its own savepoint of `context.tx`: its outcome, or its
 * refusal with the savepoint rolled back. An error no request could have
 * earned is not a refusal and is thrown, so the whole request fails as the
 * 500 it is rather than reading as one row's problem.
 */
export async function importRow(context: ImportContext, kind: ImportKind, row: ImportRowValues): Promise<ImportRowResult> {
  const cells = cellsOf(row.values)
  const key = keyOf(kind, cells)
  try {
    const written = await context.tx.transaction((savepoint) => IMPORTERS[kind]({ ...context, tx: savepoint }, cells))
    return { row: row.row, outcome: written.outcome, key, resourceId: written.resourceId, detail: null }
  } catch (error) {
    const refusal = rowRefusalOf(error, {})
    if (refusal === undefined) throw error
    return { row: row.row, outcome: "refused", key, resourceId: null, detail: refusal.message }
  }
}
