// The Drop-off Points (Issue #293, M3): the places residents bring waste to
// themselves, a project's recycling centres and bring banks. Not a Depot, an
// Unloading Station or a Warehouse, which are where the operation's own
// vehicles start, empty and stock; a Drop-off Point is where the public
// comes, so it is always located and carries the fractions it takes and when it
// is open.
//
// The point is the project's (`projectKey`), its code and name unique per
// project. Its three sets are project-scoped beside it and point at it with
// the project carried, each replaced whole through its own route:
//   drop_off_point_fraction   the fractions it takes, one row each;
//   drop_off_point_hours      its weekly windows, several a weekday allowed,
//                             each opening before it closes on the day;
//   drop_off_point_exception  a dated exception, its window or both times
//                             null for closed all day, one per date.
// `open_always` marks a point with no hours (a bring bank on a street), and
// `closed_on_holidays` closes it on the project's holidays, read from the
// project's holiday list as generation reads it. When a day is open is the
// domain's (`@waste/domain/resources/drop-off-points`).
//
// A status, not a period (ADR-0005: a place carries a status): a draft, an
// active point, and a closed one kept for the record.
import { SERVICE_DAYS } from "@waste/domain/planning/vocabulary"
import { DROP_OFF_POINT_KINDS, DROP_OFF_POINT_STATUSES } from "@waste/domain/resources/vocabulary"
import { sql } from "drizzle-orm"
import { boolean, check, date, text, time, unique, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { wasteFraction } from "./catalogue"
import { oneOf } from "./checks"
import { id, projectScoped, timestamps } from "./columns"
import { geometry, validGeometry } from "./geometry"
import { company, project } from "./organisation"
import { policies } from "./policies"
import { companyReference, projectKey, projectReference, tenantIndex, tenantReference, tenantUnique } from "./references"
import { wms } from "./wms"

export const dropOffPoint = wms.table(
  "drop_off_point",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The stable reference a person quotes: `GS-AMAGER`. Set once; unique per project. */
    code: text().notNull(),
    name: text().notNull(),
    kind: text({ enum: DROP_OFF_POINT_KINDS }).notNull(),
    /** The address as one text, as a depot's. */
    address: text().notNull(),
    /** Where residents find it, so a point is always located. */
    location: geometry.point().notNull(),
    /** Open at all hours, with no weekly windows: a bring bank on a street. */
    openAlways: boolean().notNull().default(false),
    /** Closed on the project's holidays unless an exception says otherwise. */
    closedOnHolidays: boolean().notNull().default(false),
    status: text({ enum: DROP_OFF_POINT_STATUSES }).notNull(),
    /** The office's own notes. */
    notes: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantUnique(t, t.projectId, t.code),
    tenantUnique(t, t.projectId, t.name),
    projectKey(t),
    oneOf(t.kind),
    oneOf(t.status),
    validGeometry(t.location),
  ],
)

export const dropOffPointPolicies = policies(dropOffPoint, { audited: {} })

export const dropOffPointFraction = wms.table(
  "drop_off_point_fraction",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    dropOffPointId: uuid().notNull(),
    wasteFractionId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    projectReference(t, [t.dropOffPointId], dropOffPoint),
    tenantReference(t, [t.wasteFractionId], wasteFraction),
    // One row per fraction a point takes; the derived name would pass 63 bytes, so the key is named for what it holds.
    unique(tableObjectName(t.companyId.table, "membership_key", "dropOffPointFraction")).on(t.companyId, t.dropOffPointId, t.wasteFractionId),
    tenantIndex(t, t.wasteFractionId),
  ],
)

export const dropOffPointFractionPolicies = policies(dropOffPointFraction, { audited: { parent: dropOffPointFraction.dropOffPointId } })

export const dropOffPointHours = wms.table(
  "drop_off_point_hours",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    dropOffPointId: uuid().notNull(),
    weekday: text({ enum: SERVICE_DAYS }).notNull(),
    /** On the project's clock; a window opens before it closes on the day. */
    opensAt: time().notNull(),
    closesAt: time().notNull(),
  },
  (t) => [
    companyReference(t, company),
    projectReference(t, [t.dropOffPointId], dropOffPoint),
    oneOf(t.weekday),
    check(tableObjectName(t.id.table, "window_shape", "dropOffPointHours"), sql`${t.opensAt} < ${t.closesAt}`),
    tenantIndex(t, t.dropOffPointId),
  ],
)

export const dropOffPointHoursPolicies = policies(dropOffPointHours, { audited: { parent: dropOffPointHours.dropOffPointId } })

export const dropOffPointException = wms.table(
  "drop_off_point_exception",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    dropOffPointId: uuid().notNull(),
    day: date().notNull(),
    /** The day's window, or both null for closed all day. */
    opensAt: time(),
    closesAt: time(),
    /** Why: `Christmas Eve`, `Closed for maintenance`. */
    note: text(),
  },
  (t) => [
    companyReference(t, company),
    projectReference(t, [t.dropOffPointId], dropOffPoint),
    // One exception a date; the derived name would pass 63 bytes.
    unique(tableObjectName(t.companyId.table, "day_key", "dropOffPointException")).on(t.companyId, t.dropOffPointId, t.day),
    check(tableObjectName(t.id.table, "window_shape", "dropOffPointException"), sql`(${t.opensAt} is null) = (${t.closesAt} is null) and (${t.opensAt} is null or ${t.opensAt} < ${t.closesAt})`),
  ],
)

export const dropOffPointExceptionPolicies = policies(dropOffPointException, { audited: { parent: dropOffPointException.dropOffPointId } })
