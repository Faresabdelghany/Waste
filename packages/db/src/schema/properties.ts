// Where a Container serves (Issue #78): the Property, the service address,
// which carries a status and no period.
//
// Its `location` is stored, not derived: a geocoded property, so map planning
// does not guess positions from address text. It is nullable because a property
// is registered before it is geocoded, and `registry_id` (a BFE number in
// Denmark) is unique per company where given, a partial index and not a
// constraint, since most rows have none.
//
// A property found in the address register (#291 C13) carries the register's
// id for its address, `address_id` (DAR's, a UUID the register mints), and the
// parts the register holds beside it: the street and the house number, a floor
// and a door for a unit, the postcode, its town and the municipality's code.
// The parts are all there with the id or none is (`property_address_shape`),
// a floor or a door only with them, and a postcode and a municipality code
// are four digits. A typed address has none of them; `address` stays the text
// a person reads either way.
import { FOUR_DIGITS_PATTERN } from "@waste/domain/registry/address"
import { PROPERTY_KINDS, PROPERTY_STATUSES } from "@waste/domain/registry/vocabulary"
import { sql } from "drizzle-orm"
import { check, text, time, uniqueIndex, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { oneOf, timeWindow } from "./checks"
import { id, projectScoped, timestamps } from "./columns"
import { geometry, validGeometry } from "./geometry"
import { company, project } from "./organisation"
import { policies } from "./policies"
import { companyReference, projectKey, tenantReference, tenantUnique } from "./references"
import { wms } from "./wms"

export const property = wms.table(
  "property",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The display name: `Parkvej 18`. */
    name: text().notNull(),
    /** The service address as one text: the register's designation where the property was found there. */
    address: text().notNull(),
    /** The address register's id for the address (DAR, #291 C13); null where the address was typed. */
    addressId: uuid(),
    /** The address's parts as the register holds them, with `address_id` and only with it. */
    streetName: text(),
    houseNumber: text(),
    floor: text(),
    door: text(),
    postcode: text(),
    postTown: text(),
    municipalityCode: text(),
    /** The property registry's identifier: a BFE number in Denmark. */
    registryId: text(),
    kind: text({ enum: PROPERTY_KINDS }).notNull(),
    /** Geocoded, null until it is. */
    location: geometry.point(),
    /** The office's own, never shown to a driver. */
    notes: text(),
    /** What the driver is told at the place — the gate code, where the bins stand (migration 0019): the Driver App's stop shows it. */
    driverInstructions: text(),
    status: text({ enum: PROPERTY_STATUSES }).notNull(),
    /** The property's access hours (O14 of #290): when in the day a stop here may be served, both ends on the project's clock or neither. */
    serviceWindowStart: time(),
    serviceWindowEnd: time(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantUnique(t, t.projectId, t.name),
    timeWindow(t, "service", [t.serviceWindowStart, t.serviceWindowEnd]),
    projectKey(t),
    oneOf(t.kind),
    oneOf(t.status),
    validGeometry(t.location),
    check(
      tableObjectName(t.id.table, "address_shape", "property"),
      sql`(${t.addressId} is null) = (${t.streetName} is null) and (${t.addressId} is null) = (${t.houseNumber} is null) and (${t.addressId} is null) = (${t.postcode} is null) and (${t.addressId} is null) = (${t.postTown} is null) and (${t.addressId} is null) = (${t.municipalityCode} is null) and (${t.addressId} is not null or (${t.floor} is null and ${t.door} is null))`,
    ),
    check(tableObjectName(t.id.table, "postcode_shape", "property"), sql`${t.postcode} ~ ${sql.raw(`'${FOUR_DIGITS_PATTERN}'`)}`),
    check(tableObjectName(t.id.table, "municipality_code_shape", "property"), sql`${t.municipalityCode} ~ ${sql.raw(`'${FOUR_DIGITS_PATTERN}'`)}`),
    uniqueIndex(tableObjectName(t.companyId.table, "registry_id_idx", "property")).on(t.companyId, t.registryId).where(sql`${t.registryId} is not null`),
  ],
)

export const propertyPolicies = policies(property, { audited: {} })
