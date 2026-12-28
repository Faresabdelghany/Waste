// Where the company serves, on the wire (Issue #78): the Property, the address
// a container stands at and a stop is made at, with what a driver is told
// there. It carries a status, and is deactivated rather than deleted.
//
// A Property's `location` is null until the address is geocoded. It is a
// `FlatPoint` (geojson.ts): the column is `geometry(Point, 4326)`, flat, so a
// third ordinate is refused here at `coordinates` and never by PostGIS as a
// 500.
//
// A Property may be found in the address register (#291 C13): a body that
// names the register's `addressId` instead of typing `address` is stored with
// the register's designation as its address, its parts beside it, and the
// register's BFE number and point wherever the body sets neither — a point
// placed by hand at the bins' gate wins. Typing the address is still whole:
// a register that does not answer leaves the office the typed address and a
// point placed by hand, and a typed address is no longer the register's, so
// a patch of `address` alone lets the register's id and parts go.
import { AN_ADDRESS, ONE_ADDRESS } from "@waste/domain/registry/address"
import { PROPERTY_KINDS, PROPERTY_STATUSES } from "@waste/domain/registry/vocabulary"
import * as z from "zod"

import { AddressId, AddressParts } from "./addresses"
import { FlatPoint } from "./geojson"
import { Id } from "./ids"
import { ProjectScopedListQuery } from "./queries"
import { resourceBodies, stamped } from "./resource"
import { TimeWindow } from "./shifts"
import { Label, Paragraph } from "./text"

/** What stands on the Property. */
export const PropertyKind = z.enum(PROPERTY_KINDS)
export type PropertyKind = z.infer<typeof PropertyKind>

/** Whether the Property is served. */
export const PropertyStatus = z.enum(PROPERTY_STATUSES)
export type PropertyStatus = z.infer<typeof PropertyStatus>

export const Property = z.object({
  ...stamped,
  projectId: Id,
  /** The display name: `Parkvej 18`. */
  name: Label,
  /** The service address as one text: the register's designation where the property was found there. */
  address: Paragraph,
  /** The address register's id for the address (DAR, #291 C13); null where the address was typed. */
  addressId: AddressId.nullable(),
  /** The address's parts as the register holds them, with `addressId` and only with it. */
  addressParts: AddressParts.nullable(),
  /** The property registry's identifier: a BFE number in Denmark. */
  registryId: Label.nullable(),
  kind: PropertyKind,
  /** Geocoded, null until it is. */
  location: FlatPoint.nullable(),
  /** The office's own, never shown to a driver. */
  notes: Paragraph.nullable(),
  /** What the driver is told at the place — the gate code, where the bins stand: the Driver App's stop shows it. */
  driverInstructions: Paragraph.nullable(),
  /** The property's access hours (O14 of #290): when in the day a stop here may be served, on the project's clock; null is any time. */
  serviceWindow: TimeWindow.nullable(),
  status: PropertyStatus,
})
export type Property = z.infer<typeof Property>

/** A body names the address one way: typed, or the register's. */
const oneAddress = { message: ONE_ADDRESS, path: ["addressId"] }
const typedOrFound = (body: { address?: string; addressId?: string | null }) => !(body.address !== undefined && body.addressId != null)

/**
 * A create gives the address typed, or leaves it out and names `addressId`
 * (`GET /addresses`): the address, its parts, and the BFE number and point
 * the body does not set are read from the register. A patch's typed address
 * lets the register's id and parts go with the text they no longer spell; its
 * `addressId` reads the address and its parts from the register, the BFE
 * number and point too where the body sets neither, and its null lets the
 * register's id and parts go and keeps the text. The service window is
 * written whole, a null clearing it to any time of the day. The project is not a
 * property's to change.
 */
const propertyBodies = resourceBodies(
  {
    projectId: Id,
    name: Label,
    address: Paragraph.optional(),
    addressId: AddressId.optional(),
    registryId: Label.nullable().optional(),
    kind: PropertyKind,
    location: FlatPoint.nullable().optional(),
    notes: Paragraph.nullable().optional(),
    driverInstructions: Paragraph.nullable().optional(),
    serviceWindow: TimeWindow.nullable().optional(),
    status: PropertyStatus.default("active").describe("Defaults to active when absent: a property is registered in order to be served."),
  },
  { createOnly: { projectId: true }, patch: { addressId: AddressId.nullable().optional() } },
)

export const PropertyCreate = propertyBodies.create
  .refine(typedOrFound, oneAddress)
  .refine((body) => body.address !== undefined || body.addressId !== undefined, { message: AN_ADDRESS, path: ["address"] })
export type PropertyCreate = z.infer<typeof PropertyCreate>

export const PropertyPatch = propertyBodies.patch.refine(typedOrFound, oneAddress)
export type PropertyPatch = z.infer<typeof PropertyPatch>

export const PropertyListQuery = ProjectScopedListQuery
export type PropertyListQuery = z.infer<typeof PropertyListQuery>
