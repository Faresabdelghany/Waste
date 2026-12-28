// The Service Area (Issue #112, ADR-0005): the contract area a Service Provider
// is awarded, with its two sets — the planning areas it covers and the waste
// fractions it is for — and the Assignment that says who holds it when. All
// four are a Project's, fenced and triggered.
//
// Two of them are effective-dated, with `validity`, `validPeriod` and one
// `excludeOverlapping` each in the migration: one area of a code in force at a
// time (`service_area_no_overlap`), and one provider holding an area
// (`service_area_assignment_no_overlap`), a transfer being a new row. That an
// assignment lies inside its area's period is the API's rule, under the area's
// row lock (routes/periods.ts), since Postgres cannot say it across rows
// without a trigger.
import { text, unique, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { wasteFraction } from "./catalogue"
import { id, projectScoped, timestamps, validity, validPeriod } from "./columns"
import { company, project, serviceProvider } from "./organisation"
import { planningArea } from "./planning-areas"
import { policies } from "./policies"
import { companyReference, projectKey, projectReference, tenantIndex, tenantReference } from "./references"
import { wms } from "./wms"

export const serviceArea = wms.table(
  "service_area",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    /** The award's code as the contract spells it: `CA-Ø-2`. Set once; one area of a code in force at a time. */
    code: text().notNull(),
    name: text().notNull(),
    /** The contract's own boundary text: the authoritative legal boundary, where the planning areas are the operational geography. */
    boundaryText: text().notNull(),
    notes: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectKey(t),
    validPeriod(t),
    tenantIndex(t, t.projectId, t.name),
  ],
)

export const serviceAreaPolicies = policies(serviceArea, { audited: {} })

export const serviceAreaPlanningArea = wms.table(
  "service_area_planning_area",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    serviceAreaId: uuid().notNull(),
    planningAreaId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaId], serviceArea),
    projectReference(t, [t.planningAreaId], planningArea),
    // One membership per planning area in an area; named for what it holds, like the other sets.
    unique(tableObjectName(t.companyId.table, "membership_key", "serviceAreaPlanningArea")).on(t.companyId, t.serviceAreaId, t.planningAreaId),
    tenantIndex(t, t.projectId),
    // The provider predicate's probe: which areas name this planning area.
    tenantIndex(t, t.planningAreaId),
  ],
)

export const serviceAreaPlanningAreaPolicies = policies(serviceAreaPlanningArea, { audited: { parent: serviceAreaPlanningArea.serviceAreaId } })

export const serviceAreaWasteFraction = wms.table(
  "service_area_waste_fraction",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    serviceAreaId: uuid().notNull(),
    wasteFractionId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaId], serviceArea),
    tenantReference(t, [t.wasteFractionId], wasteFraction),
    unique(tableObjectName(t.companyId.table, "membership_key", "serviceAreaWasteFraction")).on(t.companyId, t.serviceAreaId, t.wasteFractionId),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.wasteFractionId),
  ],
)

export const serviceAreaWasteFractionPolicies = policies(serviceAreaWasteFraction, { audited: { parent: serviceAreaWasteFraction.serviceAreaId } })

export const serviceAreaAssignment = wms.table(
  "service_area_assignment",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    ...validity,
    serviceAreaId: uuid().notNull(),
    /** The company's provider that holds the area over the period; a transfer is a new row. */
    serviceProviderId: uuid().notNull(),
    notes: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.serviceAreaId], serviceArea),
    tenantReference(t, [t.serviceProviderId], serviceProvider),
    validPeriod(t),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.serviceAreaId),
    // The provider's own read, and the predicate's probe.
    tenantIndex(t, t.serviceProviderId),
  ],
)

export const serviceAreaAssignmentPolicies = policies(serviceAreaAssignment, { audited: { parent: serviceAreaAssignment.serviceAreaId } })
