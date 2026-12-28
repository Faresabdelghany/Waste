// What the Service Provider suites need of the awards beyond their own
// routes: a Service Area with its assignment, written directly through `tx` as
// `wms_api` inside `withCompany`, the way tenant.ts seeds its company and
// scheme-fixtures.ts seeds Planning; `dropTenant` drops it with the rest of the
// company.
//
// `seedServiceArea` writes one award over the planning areas the caller names,
// with its first assignment; `seedNordrensArea` lays the ground the provider
// suites read: NordRen's area over two Copenhagen planning areas with its
// assignment. The second planning area is written here, since
// scheme-fixtures.ts seeds one per project.
import type { Database, Tx } from "@waste/db/client"
import { planningArea } from "@waste/db/schema/planning-areas"
import { serviceArea, serviceAreaAssignment, serviceAreaPlanningArea, serviceAreaWasteFraction } from "@waste/db/schema/service-areas"
import { withCompany } from "@waste/db/tenant"

import type { PlanningFixtures } from "./scheme-fixtures"
import { testId, type Tenant } from "./tenant"

export type ServiceAreaSeed = {
  projectId?: string
  code: string
  name?: string
  planningAreaIds?: string[]
  wasteFractionIds?: string[]
  validFrom?: string
  validTo?: string | null
  /** The first assignment; none when absent. Its period defaults to the area's. */
  assignment?: { serviceProviderId: string; validFrom?: string; validTo?: string | null }
}

export type SeededServiceArea = {
  id: string
  code: string
  projectId: string
  validFrom: string
  validTo: string | null
  /** Null when the seed made none. */
  assignmentId: string | null
}

/** One award with its two sets and its first assignment, in Copenhagen Central unless said otherwise. */
export async function seedServiceArea(pool: Database, tenant: Tenant, seed: ServiceAreaSeed): Promise<SeededServiceArea> {
  const { companyId } = tenant
  const projectId = seed.projectId ?? tenant.projects.copenhagen.id
  const validFrom = seed.validFrom ?? "2026-01-01"
  const validTo = seed.validTo === undefined ? null : seed.validTo
  const id = testId()
  const assignmentId = seed.assignment === undefined ? null : testId()
  await withCompany(pool.db, companyId, async (tx: Tx) => {
    await tx.insert(serviceArea).values({ id, companyId, projectId, code: seed.code, name: seed.name ?? `Service area ${seed.code}`, boundaryText: `The contract's boundary for ${seed.code}`, validFrom, validTo })
    const planningAreaIds = seed.planningAreaIds ?? []
    if (planningAreaIds.length > 0) {
      await tx.insert(serviceAreaPlanningArea).values(planningAreaIds.map((planningAreaId) => ({ id: testId(), companyId, projectId, serviceAreaId: id, planningAreaId })))
    }
    const wasteFractionIds = seed.wasteFractionIds ?? []
    if (wasteFractionIds.length > 0) {
      await tx.insert(serviceAreaWasteFraction).values(wasteFractionIds.map((wasteFractionId) => ({ id: testId(), companyId, projectId, serviceAreaId: id, wasteFractionId })))
    }
    if (seed.assignment !== undefined && assignmentId !== null) {
      await tx.insert(serviceAreaAssignment).values({
        id: assignmentId,
        companyId,
        projectId,
        serviceAreaId: id,
        serviceProviderId: seed.assignment.serviceProviderId,
        validFrom: seed.assignment.validFrom ?? validFrom,
        validTo: seed.assignment.validTo === undefined ? validTo : seed.assignment.validTo,
      })
    }
  })
  return { id, code: seed.code, projectId, validFrom, validTo, assignmentId }
}

/** The year NordRen's award runs. */
export const AWARD_YEAR = { from: "2026-01-01", to: "2027-01-01" } as const
/** The day NordRen's assignment starts: the award ran two months before anyone held it. */
export const NORDREN_ASSIGNED_FROM = "2026-03-01"

/** NordRen's award, `CA-Ø-2`, over Planning's `OP-CEN-01` and a second Copenhagen Central area `OP-CEN-02`, 2026, with its assignment from 2026-03-01. */
export async function seedNordrensArea(pool: Database, tenant: Tenant, planning: PlanningFixtures): Promise<SeededServiceArea> {
  const { companyId } = tenant
  const centrumNorth = testId()
  await withCompany(pool.db, companyId, async (tx: Tx) => {
    await tx.insert(planningArea).values({ id: centrumNorth, companyId, projectId: tenant.projects.copenhagen.id, code: "OP-CEN-02", name: "Centrum Nord", purpose: "route-planning" })
  })
  return await seedServiceArea(pool, tenant, {
    code: "CA-Ø-2",
    name: "Østerbro 2",
    planningAreaIds: [planning.areas.centrum.id, centrumNorth],
    validFrom: AWARD_YEAR.from,
    validTo: AWARD_YEAR.to,
    assignment: { serviceProviderId: tenant.serviceProviders.nordren.id, validFrom: NORDREN_ASSIGNED_FROM },
  })
}
