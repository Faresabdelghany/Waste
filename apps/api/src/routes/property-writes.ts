// A Property's writes (Issue #78), the one spelling `POST /properties`,
// `PATCH /properties/:id` and the CSV import (#291 slice 12) all run: the
// project held to the caller's, a name one property's inside its project and
// a registry identifier one property's inside the company, in the routes' own
// sentences. Each takes the request's transaction, or a savepoint of it, and
// the caller; the grant is the caller's to have checked. `propertiesAt` is
// the key a person knows a property by in a file, its address in a project.
//
// A body may name the address register's `addressId` (#291 C13): the route
// read the address before its transaction opened (routes/addresses.ts) and
// hands it here, and the property stores the register's designation as its
// address with the parts and the id beside it, and the register's BFE number
// and point where the body sets neither. An id the register does not hold is
// a 400 on `addressId`. A typed address is no longer the register's, so a
// patch of `address` alone lets the id and the parts go.
import type { Address } from "@waste/contracts/addresses"
import { AN_ADDRESS, type AddressParts } from "@waste/domain/registry/address"
import type { FlatPoint } from "@waste/contracts/geojson"
import type { Property, PropertyCreate, PropertyPatch } from "@waste/contracts/properties"
import type { Tx } from "@waste/db/client"
import { property } from "@waste/db/schema/properties"
import { and, asc, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm"
import { newId } from "@waste/db/ids"
import { refuseDuplicate } from "@waste/db/commands/shared"
import { stampsOf } from "@waste/db/shapes/times"

import type { Principal } from "../auth/principal"
import { requireProject } from "../auth/projects"
import { invalidRequest } from "../problem"
import { scoped } from "../scoped"
import { serviceWindowOf, serviceWindowValues } from "./time-windows"

export const propertyColumns = {
  id: property.id,
  projectId: property.projectId,
  name: property.name,
  address: property.address,
  addressId: property.addressId,
  streetName: property.streetName,
  houseNumber: property.houseNumber,
  floor: property.floor,
  door: property.door,
  postcode: property.postcode,
  postTown: property.postTown,
  municipalityCode: property.municipalityCode,
  registryId: property.registryId,
  kind: property.kind,
  location: property.location,
  notes: property.notes,
  driverInstructions: property.driverInstructions,
  serviceWindowStart: property.serviceWindowStart,
  serviceWindowEnd: property.serviceWindowEnd,
  status: property.status,
  createdAt: property.createdAt,
  updatedAt: property.updatedAt,
}

export type PropertyRow = Pick<typeof property.$inferSelect, keyof typeof propertyColumns>

/** The row on the wire. `kind` and `status` are text with a CHECK in the database and an enum here; the point is the contracts' `FlatPoint`, since the column is `geometry(Point, 4326)`, flat, and refuses a third ordinate on write, however the column's type spells the altitude as optional. */
export function propertyOf(row: PropertyRow): Property {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    address: row.address,
    addressId: row.addressId,
    addressParts: partsOf(row),
    registryId: row.registryId,
    kind: row.kind,
    location: row.location as FlatPoint | null,
    notes: row.notes,
    driverInstructions: row.driverInstructions,
    serviceWindow: serviceWindowOf(row),
    status: row.status,
    ...stampsOf(row),
  }
}

/** The register's parts of a row, null for a typed address; the database's `property_address_shape` holds them all present with the id. */
function partsOf(row: PropertyRow): AddressParts | null {
  if (row.addressId === null || row.streetName === null || row.houseNumber === null || row.postcode === null || row.postTown === null || row.municipalityCode === null) return null
  return { streetName: row.streetName, houseNumber: row.houseNumber, floor: row.floor, door: row.door, postcode: row.postcode, postTown: row.postTown, municipalityCode: row.municipalityCode }
}

/** The columns of a register's address, or of none: what a typed address clears. */
const addressColumns = (found: Address | null) => ({
  addressId: found?.id ?? null,
  streetName: found?.parts.streetName ?? null,
  houseNumber: found?.parts.houseNumber ?? null,
  floor: found?.parts.floor ?? null,
  door: found?.parts.door ?? null,
  postcode: found?.parts.postcode ?? null,
  postTown: found?.parts.postTown ?? null,
  municipalityCode: found?.parts.municipalityCode ?? null,
})

/**
 * What a body's `addressId` writes, given what the register said of it: the
 * register's designation and parts, and its BFE number and point where the
 * body sets neither. Nothing where the body names no id; a 400 on
 * `addressId` where the register holds none by it.
 */
type RegisterValues = Partial<ReturnType<typeof addressColumns> & { address: string; registryId: string | null; location: FlatPoint | null }>

function registerValues(body: { addressId?: string | null; registryId?: string | null; location?: unknown }, found: Address | null | undefined): RegisterValues {
  if (body.addressId == null) return {}
  if (found == null || found.id !== body.addressId) {
    throw invalidRequest("body", [{ path: "addressId", message: `No address ${body.addressId} in the address register` }])
  }
  return {
    address: found.designation,
    ...addressColumns(found),
    ...(body.registryId === undefined ? { registryId: found.registryId } : {}),
    ...(body.location === undefined ? { location: found.location } : {}),
  }
}

/** `unique (company_id, project_id, name)`: a name is one property's inside a project, and free in the next. */
const NAME_TAKEN = "property_project_id_name_key"
const nameTaken = (name: string) => `This project already has a property called ${JSON.stringify(name)}`

/** The partial unique index `(company_id, registry_id) where registry_id is not null`, which Postgres names as the constraint it refused with. */
const REGISTRY_TAKEN = "property_registry_id_idx"
const registryTaken = (registryId: string) => `This company already has a property with the registry identifier ${registryId}`

const collisions = (values: { name?: string; registryId?: string | null }): Record<string, string> => ({
  ...(values.name === undefined ? {} : { [NAME_TAKEN]: nameTaken(values.name) }),
  ...(values.registryId == null ? {} : { [REGISTRY_TAKEN]: registryTaken(values.registryId) }),
})

export const { scope: propertyScope, noSuch: noSuchProperty, find: findProperty, get: getProperty, list: listProperties } = scoped(property, { noun: "property", reach: "projects", columns: propertyColumns })

/** Registers a property in one of the caller's projects; `found` is what the register said of the body's `addressId`. */
export async function createProperty(tx: Tx, principal: Principal, body: PropertyCreate, found?: Address | null): Promise<Property> {
  const { serviceWindow, addressId: _named, ...given } = body
  requireProject(principal, given.projectId)
  const fromRegister = registerValues(body, found)
  const address = fromRegister.address ?? given.address
  // The contract holds a create to one address, typed or the register's; this is its type's word for it.
  if (address === undefined) throw invalidRequest("body", [{ path: "address", message: AN_ADDRESS }])
  const values = { ...given, ...fromRegister, address }
  const [row] = await refuseDuplicate(collisions(values), () =>
    tx
      .insert(property)
      .values({ ...values, ...serviceWindowValues(serviceWindow), id: newId(), companyId: principal.companyId })
      .returning(propertyColumns),
  )
  return propertyOf(row)
}

/** Changes one property of the caller's projects; a 404 for one they do not reach. `found` is what the register said of the body's `addressId`. */
export async function patchProperty(tx: Tx, principal: Principal, id: string, body: PropertyPatch, found?: Address | null): Promise<Property> {
  const { serviceWindow, addressId, ...given } = body
  // The path's row first (404), then the body's id (400), as a route judges them.
  if (addressId != null) await getProperty(tx, principal, id)
  const patch = {
    ...given,
    // A typed address, or an id let go, is no longer the register's; an id named is the register's whole.
    ...(given.address !== undefined || addressId === null ? addressColumns(null) : {}),
    ...registerValues(body, found),
  }
  const [row] = await refuseDuplicate(collisions(patch), () =>
    tx
      .update(property)
      .set({ ...patch, ...serviceWindowValues(serviceWindow) })
      .where(and(propertyScope(principal), eq(property.id, id)))
      .returning(propertyColumns),
  )
  if (row === undefined) throw noSuchProperty(id)
  return propertyOf(row)
}

/** The properties of one of the caller's projects at an address, compared as a person reads it: case and spacing aside. In creation order. */
export async function propertiesAt(tx: Tx, principal: Principal, projectId: string, address: string): Promise<PropertyRow[]> {
  return await tx
    .select(propertyColumns)
    .from(property)
    .where(and(propertyScope(principal), eq(property.projectId, projectId), sql`${addressKey(property.address)} = ${addressKey(address)}`))
    .orderBy(asc(property.id))
}

/** An address as it is compared — trimmed, lowercase, its runs of white space one space — spelled in SQL for the column and the value alike, so one `lower` reads both whatever the database's locale makes of a letter. */
const addressKey = (address: string | SQLWrapper): SQL => sql`lower(regexp_replace(trim(${address}::text), '\\s+', ' ', 'g'))`
