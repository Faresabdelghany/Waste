// A company of a test file's own on the shared local database. The API's
// tests connect as the API role and nothing else (database.ts), so a tenant is
// seeded the way the API would write it: as `wms_api`, inside `withCompany`,
// the company row first with `company_id = id` so the fence's WITH CHECK
// passes, then everything else in dependency order; and it is dropped the same
// way, in reverse, so a failing test leaves no rows behind. Every value that
// is unique across companies (the registration number, the e-mails, the auth
// user ids) is random, so two files run at once without meeting each other or
// the seeded demo company, whose registration number, e-mails and ids are
// spoken for.
//
// The shape is the demo company's, so a test's expectations read like the
// issue: Olivia (Company Administrator, all projects, primary administrator)
// and Lars (Service Provider Manager at NordRen, one Service Provider Access,
// no projects), plus what the request path needs beyond them: a deactivated
// account, an invited one that no login is bound to, and a viewer on a custom
// role with one grant and one project, which is the other branch of every
// rule Olivia takes the wide side of.
import { randomBytes, randomInt, randomUUID } from "node:crypto"

import type { Database, Tx } from "@waste/db/client"
import { apiKey, projectAccess, role, roleGrant, serviceProviderAccess, userAccount } from "@waste/db/schema/access"
import { agreement, subscription, subscriptionPause } from "@waste/db/schema/agreements"
import { containerType, product, serviceFrequency, wasteFraction } from "@waste/db/schema/catalogue"
import { collectionCalendar } from "@waste/db/schema/collection-calendars"
import { vehicleAllocation, vehicleAllocationEvent } from "@waste/db/schema/allocations"
import { driverAbsence, vehicleUnavailability } from "@waste/db/schema/availability"
import { container, containerServicePlacement } from "@waste/db/schema/containers"
import { driverCommand, outboxEvent, pickup, proofOfService, route, session, sessionPosition, unload } from "@waste/db/schema/execution"
import { maintenanceOrder, vehicleMaintenancePlan } from "@waste/db/schema/maintenance"
import { fieldInspection, fieldInspectionPhoto, rightSizingProposal } from "@waste/db/schema/inspections"
import { weighbridgeTicket } from "@waste/db/schema/weighbridge"
import { scaleTicket, scaleTicketLine, vehicleTare } from "@waste/db/schema/scale-house"
import { tankInspection, tankInstallation } from "@waste/db/schema/tanks"
import {
  billableEvent,
  invoiceReminder,
  billingRun,
  billingRunExclusion,
  invoice,
  invoiceLine,
  payment,
  paymentAllocation,
  refund,
  refundBankLine,
  priceList,
  priceListRow,
  serviceArea,
  serviceAreaAssignment,
  serviceAreaPlanningArea,
  serviceAreaWasteFraction,
  serviceProviderPrice,
  settlement,
  settlementEvent,
  settlementLine,
  settlementStatement,
  ticketKindProduct,
  weightReview,
} from "@waste/db/schema/finance"
import { dunningPolicy, dunningStep } from "@waste/db/schema/dunning"
import { driver, vehicle, vehicleCompartment, vehicleCompartmentFraction } from "@waste/db/schema/fleet"
import { accessCredential, siteVisit, siteVisitFraction, visitRule, visitRuleFreeFraction, visitRuleStep } from "@waste/db/schema/site-visits"
import { containerTypeVehicleType, vehicleType } from "@waste/db/schema/fleet-types"
import { generationMatch, generationRun } from "@waste/db/schema/generation"
import { importRun, importRunRow } from "@waste/db/schema/imports"
import { plan, planLeg, planStop, routingQuota } from "@waste/db/schema/routing"
import { dropOffPoint, dropOffPointException, dropOffPointFraction, dropOffPointHours } from "@waste/db/schema/drop-off-points"
import { bale, commodityGrade, salesContract, salesContractPrice } from "@waste/db/schema/commodities"
import { materialAdjustment, outboundLoad } from "@waste/db/schema/haul-out"
import { fillReading, sensor, sensorPairing } from "@waste/db/schema/sensors"
import { depot, unloadingStation, unloadingStationFraction, unloadingStationProject, warehouse } from "@waste/db/schema/places"
import { decommissionReason, stockMinimum, stockMovement } from "@waste/db/schema/stock"
import {
  customer,
  customerContact,
  property,
  propertyGroup,
  propertyGroupMember,
  propertyParty,
  sharedCollectionPoint,
  sharedCollectionPointMember,
} from "@waste/db/schema/customers"
import { message, messageTemplate } from "@waste/db/schema/messaging"
import { portalAccount } from "@waste/db/schema/portal"
import { routeMessage } from "@waste/db/schema/route-messages"
import { notificationPreference, notificationRule, notificationRuleArea } from "@waste/db/schema/notifications"
import { company, holidayList, holidayListHoliday, project, serviceProvider } from "@waste/db/schema/organisation"
import { contaminantCode, contaminantCodeFraction, pickupExceptionRule, pickupExceptionRuleStep } from "@waste/db/schema/pickup-exceptions"
import { planningArea, planningAreaBoundary } from "@waste/db/schema/planning-areas"
import { defaultTicketTypeRows } from "@waste/db/commands/company-defaults"
import { alert, countingRule, team, teamMember, ticket, ticketBooking, ticketEvent, ticketSla, ticketTeamDefault, ticketType, ticketTypeAction, ticketTypeField, ticketTypePermission } from "@waste/db/schema/resolution"
import { application, applicationDecision } from "@waste/db/schema/applications"
import { lead, leadActivity, quotation, quotationLine } from "@waste/db/schema/sales"
import { bulkyBooking, bulkyBookingItem, bulkySchedule } from "@waste/db/schema/bulky"
import { serviceProviderActivity, serviceProviderActivityContainer, serviceProviderActivityFraction } from "@waste/db/schema/service-provider-activities"
import { collectionGroup, collectionGroupContainer, collectionGroupContainerType, collectionGroupFraction, routeScheme, routeSchemeSeason } from "@waste/db/schema/route-schemes"
import { invoiceDelivery } from "@waste/db/schema/invoice-delivery"
import { withCompany } from "@waste/db/tenant"
import { normaliseGrants, type Grant } from "@waste/domain/access/grants"
import { SYSTEM_ROLES, type SystemRoleKey } from "@waste/domain/access/system-roles"
import { and, eq, isNotNull } from "drizzle-orm"

/**
 * A UUID version 7 for a test row: the clock in the first 48 bits, the version
 * and variant nibbles, randomness in the rest. The contracts' `Id` accepts
 * version 7 only, so a test row's id must be one; the API mints its own from
 * slice 4 on (ADR-0004), and this stays a test's.
 */
export function testId(now = Date.now()): string {
  const time = now.toString(16).padStart(12, "0")
  const random = randomBytes(10).toString("hex")
  const variant = (0x8 | (parseInt(random[3], 16) & 0x3)).toString(16)
  return `${time.slice(0, 8)}-${time.slice(8, 12)}-7${random.slice(0, 3)}-${variant}${random.slice(4, 7)}-${random.slice(7, 19)}`
}

export type Account = {
  id: string
  /** The auth user id a token's `sub` must carry; null for an invited account. */
  authUserId: string | null
  email: string
  fullName: string
}

export type Tenant = {
  companyId: string
  name: string
  /** As `/me` names each: its clock and its currency beside its name. */
  projects: Record<"copenhagen" | "harbor" | "cairo", { id: string; name: string; timezone: string; currency: string }>
  serviceProviders: { nordren: { id: string; legalName: string }; cityhaul: { id: string; legalName: string } }
  roles: {
    administrator: { id: string; key: SystemRoleKey; grants: Grant[] }
    providerManager: { id: string; key: SystemRoleKey; grants: Grant[] }
    /** A custom role: no key, `view` on configure.access and nothing else. */
    viewer: { id: string; grants: Grant[] }
  }
  users: {
    olivia: Account
    lars: Account
    /** On the administrator role, deactivated a moment ago. */
    deactivated: Account
    /** Never signed in: no auth user id. */
    invited: Account
    /** On the viewer role, with Project Access to Copenhagen Central only. */
    viewer: Account
  }
}

const charter = (key: SystemRoleKey): Grant[] => {
  const found = SYSTEM_ROLES.find((systemRole) => systemRole.key === key)
  if (!found) throw new Error(`no system role ${key}`)
  return normaliseGrants(found.grants)
}

const grantRows = (companyId: string, roleId: string, grants: Grant[]) =>
  grants.flatMap((grant) => grant.actions.map((action) => ({ companyId, roleId, moduleKey: grant.moduleKey, action })))

/** Seeds a company as `wms_api` and answers its ids; drop it with `dropTenant` in `after`. */
export async function seedTenant(pool: Database): Promise<Tenant> {
  const companyId = testId()
  const slug = randomBytes(4).toString("hex")
  const domain = `${slug}.example`
  const account = (localPart: string, fullName: string, authUserId: string | null = randomUUID()): Account => ({
    id: testId(),
    authUserId,
    email: `${localPart}@${domain}`,
    fullName,
  })

  const tenant: Tenant = {
    companyId,
    name: `Test Company ${slug}`,
    projects: {
      copenhagen: { id: testId(), name: "Copenhagen Central", timezone: "Europe/Copenhagen", currency: "DKK" },
      harbor: { id: testId(), name: "Harbor Commercial", timezone: "Europe/Copenhagen", currency: "DKK" },
      cairo: { id: testId(), name: "Cairo Operations", timezone: "Africa/Cairo", currency: "EGP" },
    },
    serviceProviders: {
      nordren: { id: testId(), legalName: "NordRen ApS" },
      cityhaul: { id: testId(), legalName: "CityHaul A/S" },
    },
    roles: {
      administrator: { id: testId(), key: "company-administrator", grants: charter("company-administrator") },
      providerManager: { id: testId(), key: "service-provider-manager", grants: charter("service-provider-manager") },
      viewer: { id: testId(), grants: normaliseGrants([{ moduleKey: "configure.access", actions: ["view"] }]) },
    },
    users: {
      olivia: account("olivia.larsen", "Olivia Larsen"),
      lars: account("lars.mikkelsen", "Lars Mikkelsen"),
      deactivated: account("former.colleague", "Former Colleague"),
      invited: account("new.colleague", "New Colleague", null),
      viewer: account("viewer", "Vera Viewer"),
    },
  }

  await withCompany(pool.db, companyId, async (tx) => {
    await tx.insert(company).values({
      id: companyId,
      companyId,
      name: tenant.name,
      legalName: `${tenant.name} A/S`,
      // Eight digits like a CVR number; the demo company's is 12345678.
      registrationNumber: String(randomInt(10_000_000, 100_000_000)),
      // The seller's address an invoice prints, without which none is issued.
      postalAddress: "Havnegade 4\n2100 København Ø",
      country: "DK",
      status: "active",
    })
    // The company's two Holiday Lists (2026-11-05), empty: a project names a list by its name, a key into them.
    await tx.insert(holidayList).values([
      { companyId, country: "DK", name: "Danish public holidays" },
      { companyId, country: "EG", name: "Egyptian public holidays" },
    ])
    await tx.insert(project).values([
      { ...tenant.projects.copenhagen, companyId, kind: "Municipality", language: "da", status: "active" },
      { ...tenant.projects.harbor, companyId, kind: "Business unit", language: "da", status: "onboarding" },
      { ...tenant.projects.cairo, companyId, kind: "Municipality", language: "ar", status: "active" },
    ])
    await tx.insert(serviceProvider).values([
      { id: tenant.serviceProviders.nordren.id, companyId, legalName: "NordRen ApS", registrationNumber: String(randomInt(10_000_000, 100_000_000)), country: "DK", contactName: "Lars Mikkelsen", contactEmail: `lars.mikkelsen@${domain}` },
      { id: tenant.serviceProviders.cityhaul.id, companyId, legalName: "CityHaul A/S", registrationNumber: String(randomInt(10_000_000, 100_000_000)), country: "DK", contactName: "Mikkel Andersen", contactEmail: `mikkel.andersen@${domain}` },
    ])
    await tx.insert(role).values([
      { id: tenant.roles.administrator.id, companyId, key: "company-administrator", name: "Company Administrator", scope: "Company", description: "Everything in the company", system: true },
      { id: tenant.roles.providerManager.id, companyId, key: "service-provider-manager", name: "Service Provider Manager", scope: "Own service provider", description: "Runs the provider's routes", system: true },
      { id: tenant.roles.viewer.id, companyId, key: null, name: "Viewer", scope: "Assigned projects", description: "Looks at access settings", system: false },
    ])
    const { olivia, lars, deactivated, invited, viewer } = tenant.users
    await tx.insert(userAccount).values([
      { id: olivia.id, companyId, authUserId: olivia.authUserId, email: olivia.email, fullName: olivia.fullName, roleId: tenant.roles.administrator.id, allProjects: true, primaryAdministrator: true },
      { id: lars.id, companyId, authUserId: lars.authUserId, email: lars.email, fullName: lars.fullName, roleId: tenant.roles.providerManager.id, serviceProviderId: tenant.serviceProviders.nordren.id },
      { id: deactivated.id, companyId, authUserId: deactivated.authUserId, email: deactivated.email, fullName: deactivated.fullName, roleId: tenant.roles.administrator.id, allProjects: true, deactivatedAt: new Date() },
      { id: invited.id, companyId, authUserId: null, email: invited.email, fullName: invited.fullName, roleId: tenant.roles.administrator.id, allProjects: true },
      { id: viewer.id, companyId, authUserId: viewer.authUserId, email: viewer.email, fullName: viewer.fullName, roleId: tenant.roles.viewer.id },
    ])
    await tx.insert(roleGrant).values([
      ...grantRows(companyId, tenant.roles.administrator.id, tenant.roles.administrator.grants),
      ...grantRows(companyId, tenant.roles.providerManager.id, tenant.roles.providerManager.grants),
      ...grantRows(companyId, tenant.roles.viewer.id, tenant.roles.viewer.grants),
    ])
    await tx.insert(projectAccess).values({ companyId, userAccountId: viewer.id, projectId: tenant.projects.copenhagen.id })
    await tx.insert(serviceProviderAccess).values({ companyId, userAccountId: lars.id, serviceProviderId: tenant.serviceProviders.nordren.id })
    // A default ticket type per kind (#545 of #544), as a provisioned company starts with.
    await tx.insert(ticketType).values(defaultTicketTypeRows(companyId, testId))
  })

  return tenant
}

/** A company with no project yet: its administrator, and nothing else to seed. */
export type BareTenant = { companyId: string; roles: { administrator: { id: string } }; users: { olivia: Account } }

/**
 * A company that has registered no project, for the one rule that turns on
 * it (Issue #101, review round A): an account granted every project reaches
 * what serves every project — an unloading station — before the company has
 * its first project, since `allProjects` is a grant and not a count
 * (routes/unloading-stations.ts). Olivia is seeded as in `seedTenant`, on
 * the administrator charter, `allProjects` and primary. Drop it with
 * `dropTenant` like any tenant.
 */
export async function seedCompanyWithoutProjects(pool: Database): Promise<BareTenant> {
  const companyId = testId()
  const slug = randomBytes(4).toString("hex")
  const tenant: BareTenant = {
    companyId,
    roles: { administrator: { id: testId() } },
    users: { olivia: { id: testId(), authUserId: randomUUID(), email: `olivia.larsen@${slug}.example`, fullName: "Olivia Larsen" } },
  }
  await withCompany(pool.db, companyId, async (tx) => {
    await tx.insert(company).values({
      id: companyId,
      companyId,
      name: `Test Company ${slug}`,
      legalName: `Test Company ${slug} A/S`,
      registrationNumber: String(randomInt(10_000_000, 100_000_000)),
      country: "DK",
      status: "active",
    })
    await tx.insert(role).values({ id: tenant.roles.administrator.id, companyId, key: "company-administrator", name: "Company Administrator", scope: "Company", description: "Everything in the company", system: true })
    const { olivia } = tenant.users
    await tx.insert(userAccount).values({ id: olivia.id, companyId, authUserId: olivia.authUserId, email: olivia.email, fullName: olivia.fullName, roleId: tenant.roles.administrator.id, allProjects: true, primaryAdministrator: true })
    await tx.insert(roleGrant).values(grantRows(companyId, tenant.roles.administrator.id, charter("company-administrator")))
  })
  return tenant
}

/**
 * Grants a seeded role rows beyond its charter, the way a company does when
 * it edits the permission matrix. A route test of a context the seeded
 * charters say nothing about — the Registry's master data, its products, its
 * customers — grants the role it calls as exactly the actions that test needs,
 * so what a call may do is spelled in the file that makes the call and no
 * charter here has to grow for a test's sake. A grant the role already holds
 * is left as it is (`on conflict do nothing`): `edit` implies `view`
 * (@waste/domain/access/grants), and a charter that grants `view` already
 * makes the normalised row a repeat, which a company editing its matrix would
 * not write twice either.
 */
export async function grantRole(pool: Database, companyId: string, roleId: string, grants: readonly Grant[]): Promise<void> {
  await withCompany(pool.db, companyId, async (tx: Tx) => {
    await tx.insert(roleGrant).values(grantRows(companyId, roleId, normaliseGrants(grants))).onConflictDoNothing()
  })
}

/**
 * Deletes everything of the company, as `wms_api` under the fence, children
 * first. Nothing there is fine. The Registry's fifteen tables go before
 * Organisation & Access's, since every one of them keys on the company and
 * most on a project (Issue #78). Planning's nine tables go before the
 * Registry's, children first, since a collection group names the Registry's
 * fractions, container types and containers (Issue #97), and Resources'
 * eleven go between them — a group names a vehicle and a driver, a scheme a
 * depot and a station, a movement a container and a placement (Issue #101).
 * The ledgers are swept first and as the owner (`owner`, a pool on
 * `DATABASE_ADMIN_URL`), since `wms_api` may not delete from them and the keys
 * would stop the rows they name going otherwise (#101 §6.24): Resources' two,
 * `stock_movement` and `vehicle_allocation_event`, and Execution's three,
 * `proof_of_service`, `unload` and `driver_command` (Issue #104), which name
 * sessions, pickups and routes — and, before them all, Resolution's
 * `ticket_event` (Issue #109), the fourth server-keyed ledger, which names
 * tickets and accounts. A suite that writes no ledger row passes none, and one
 * that does and passes none fails loudly on the key. Resolution's other two go
 * next as `wms_api`, `alert` before `ticket` (an alert names a ticket) and both
 * before the outbox, since a ticket names routes, pickups, containers,
 * properties, points, agreements, drivers and tickets (its own parent key is
 * fine in one statement: Postgres checks a `NO ACTION` key at the statement's
 * end). Execution's other four go next, children first — the outbox, then
 * sessions, pickups and routes — and before Planning's and Resources', since a
 * route names a scheme, a group, vehicles, drivers, a depot and a station, and
 * a pickup names containers, properties, points and fractions. Finance's
 * sixteen (Issue #112) go first of all, in the order their keys demand: the
 * five ledgers as the owner — `invoice_line` (it names events, invoices and
 * lines), `invoice` (it names runs), `billing_run_exclusion`,
 * `settlement_event` and `weight_review` (before `unload`: a review names the
 * unload it judged and the one it wrote) — then, as `wms_api`,
 * `settlement_line` (it names events and provider prices), `settlement` (it
 * names assignments), `billing_run`, `billable_event` before `ticket`,
 * `pickup`, `route` and `agreement` (it names all four, and price rows),
 * `service_provider_price`, `service_area_assignment`, the area's two sets and
 * `service_area` before `planning_area` and `service_provider`, and
 * `price_list_row` before the planning areas, products, container types,
 * fractions and customers its conditions name; `price_list` alone goes later,
 * after `agreement` (which names the list) and before `product`. Generation's
 * two (Issue #97 part B) go with Execution's: `generation_match` before
 * `route` (both name a run) and `generation_run` after `route` (a route names
 * the run that wrote it) and before `route_scheme` (a run names its scheme).
 * The CSV import's two (#291 slice 12) go first: `import_run_row`, a ledger,
 * as the owner, then `import_run`, which names a project and an account.
 * A driver's absences and a vehicle's unavailability (O6 of #290) go before
 * the drivers and the vehicles they name. The payments' two ledgers (#291 C6)
 * go before `invoice`, as the owner: `payment_allocation` (it names
 * payments, invoices and the allocation it reverses), then `payment`. The
 * refunds' two (#429) go before them: `refund_bank_line` (it names a refund),
 * then `refund` (it names payments, credit notes and the refund it reverses);
 * and the documents' deliveries (C16 of #291), which name an invoice and a message.
 */
export async function dropTenant(pool: Database, companyId: string, owner?: Database): Promise<void> {
  if (owner !== undefined) {
    // A payment reminder (#291 C17), a ledger naming its invoice and its message, which its fee's event names: the fees, then the reminders, before the invoices.
    await owner.db.delete(billableEvent).where(and(eq(billableEvent.companyId, companyId), isNotNull(billableEvent.reminderId)))
    await owner.db.delete(invoiceReminder).where(eq(invoiceReminder.companyId, companyId))
    // A tank's inspections (M11 of #293), a ledger naming the tank and an account.
    await owner.db.delete(tankInspection).where(eq(tankInspection.companyId, companyId))
    await owner.db.delete(importRunRow).where(eq(importRunRow.companyId, companyId))
    await owner.db.delete(refundBankLine).where(eq(refundBankLine.companyId, companyId))
    await owner.db.delete(refund).where(eq(refund.companyId, companyId))
    await owner.db.delete(paymentAllocation).where(eq(paymentAllocation.companyId, companyId))
    await owner.db.delete(payment).where(eq(payment.companyId, companyId))
    // A document's deliveries (C16 of #291), a ledger naming the invoice and its message.
    await owner.db.delete(invoiceDelivery).where(eq(invoiceDelivery.companyId, companyId))
    await owner.db.delete(invoiceLine).where(eq(invoiceLine.companyId, companyId))
    await owner.db.delete(invoice).where(eq(invoice.companyId, companyId))
    await owner.db.delete(billingRunExclusion).where(eq(billingRunExclusion.companyId, companyId))
    // A closed settlement's statements (#291 C25), a ledger naming the settlement.
    await owner.db.delete(settlementStatement).where(eq(settlementStatement.companyId, companyId))
    await owner.db.delete(settlementEvent).where(eq(settlementEvent.companyId, companyId))
    await owner.db.delete(weightReview).where(eq(weightReview.companyId, companyId))
    await owner.db.delete(planLeg).where(eq(planLeg.companyId, companyId))
    await owner.db.delete(planStop).where(eq(planStop.companyId, companyId))
    await owner.db.delete(ticketBooking).where(eq(ticketBooking.companyId, companyId))
    await owner.db.delete(ticketEvent).where(eq(ticketEvent.companyId, companyId))
    await owner.db.delete(applicationDecision).where(eq(applicationDecision.companyId, companyId))
    // A lead's activities (M9 of #293), a ledger naming the lead and an account.
    await owner.db.delete(leadActivity).where(eq(leadActivity.companyId, companyId))
    await owner.db.delete(proofOfService).where(eq(proofOfService.companyId, companyId))
    await owner.db.delete(routeMessage).where(eq(routeMessage.companyId, companyId))
    await owner.db.delete(sessionPosition).where(eq(sessionPosition.companyId, companyId))
    // A weight charge names the Unload it charges a share of (O28 of #290), so the events, and the settlement lines that name them, go before the ledger.
    await owner.db.delete(settlementLine).where(eq(settlementLine.companyId, companyId))
    await owner.db.delete(billableEvent).where(eq(billableEvent.companyId, companyId))
    // A weighbridge's ticket names the Unload it was written as (O27 of #290): it goes first.
    await owner.db.delete(weighbridgeTicket).where(eq(weighbridgeTicket.companyId, companyId))
    await owner.db.delete(fillReading).where(eq(fillReading.companyId, companyId))
    // A scale ticket's lines are a ledger, and the ticket names its Unload and its tare (M16a of #293): all three go before the Unload.
    await owner.db.delete(scaleTicketLine).where(eq(scaleTicketLine.companyId, companyId))
    await owner.db.delete(scaleTicket).where(eq(scaleTicket.companyId, companyId))
    await owner.db.delete(vehicleTare).where(eq(vehicleTare.companyId, companyId))
    // An inspection's photos (M23 of #293), a ledger, before the inspections they name.
    await owner.db.delete(fieldInspectionPhoto).where(eq(fieldInspectionPhoto.companyId, companyId))
    await owner.db.delete(materialAdjustment).where(eq(materialAdjustment.companyId, companyId))
    await owner.db.delete(unload).where(eq(unload.companyId, companyId))
    await owner.db.delete(driverCommand).where(eq(driverCommand.companyId, companyId))
    await owner.db.delete(vehicleAllocationEvent).where(eq(vehicleAllocationEvent.companyId, companyId))
    await owner.db.delete(stockMovement).where(eq(stockMovement.companyId, companyId))
  }
  await withCompany(pool.db, companyId, async (tx: Tx) => {
    // A dunning policy's steps name its templates, and the policy its fee product (#291 C17): before both.
    await tx.delete(dunningStep).where(eq(dunningStep.companyId, companyId))
    await tx.delete(dunningPolicy).where(eq(dunningPolicy.companyId, companyId))
    await tx.delete(weighbridgeTicket).where(eq(weighbridgeTicket.companyId, companyId))
    await tx.delete(scaleTicket).where(eq(scaleTicket.companyId, companyId))
    await tx.delete(vehicleTare).where(eq(vehicleTare.companyId, companyId))
    await tx.delete(importRun).where(eq(importRun.companyId, companyId))
    await tx.delete(settlementLine).where(eq(settlementLine.companyId, companyId))
    await tx.delete(settlement).where(eq(settlement.companyId, companyId))
    await tx.delete(billingRun).where(eq(billingRun.companyId, companyId))
    await tx.delete(billableEvent).where(eq(billableEvent.companyId, companyId))
    // Recycling-centre visits (M4 of #293): a charge names its visit, so the ledger goes after the events and before the sites, the credentials, the agreements and the properties it names; a rule's sets before the products they name.
    await tx.delete(siteVisitFraction).where(eq(siteVisitFraction.companyId, companyId))
    await tx.delete(siteVisit).where(eq(siteVisit.companyId, companyId))
    // Field inspections (M23 of #293) name a container or a property and an account: before all three.
    await tx.delete(fieldInspection).where(eq(fieldInspection.companyId, companyId))
    // Right-sizing proposals (M23b of #293) name subscriptions and products: before both.
    await tx.delete(rightSizingProposal).where(eq(rightSizingProposal.companyId, companyId))
    await tx.delete(accessCredential).where(eq(accessCredential.companyId, companyId))
    await tx.delete(visitRuleStep).where(eq(visitRuleStep.companyId, companyId))
    await tx.delete(visitRuleFreeFraction).where(eq(visitRuleFreeFraction.companyId, companyId))
    await tx.delete(visitRule).where(eq(visitRule.companyId, companyId))
    await tx.delete(serviceProviderPrice).where(eq(serviceProviderPrice.companyId, companyId))
    await tx.delete(serviceAreaAssignment).where(eq(serviceAreaAssignment.companyId, companyId))
    await tx.delete(serviceAreaWasteFraction).where(eq(serviceAreaWasteFraction.companyId, companyId))
    await tx.delete(serviceAreaPlanningArea).where(eq(serviceAreaPlanningArea.companyId, companyId))
    await tx.delete(serviceArea).where(eq(serviceArea.companyId, companyId))
    // The sales pipeline (M9 of #293): a line names a price row, a product and a place, a quotation a lead, an agreement and a customer, a lead a customer — before all of them.
    await tx.delete(quotationLine).where(eq(quotationLine.companyId, companyId))
    await tx.delete(quotation).where(eq(quotation.companyId, companyId))
    await tx.delete(lead).where(eq(lead.companyId, companyId))
    await tx.delete(priceListRow).where(eq(priceListRow.companyId, companyId))
    await tx.delete(ticketKindProduct).where(eq(ticketKindProduct.companyId, companyId))
    // The Pickup Exceptions' rules (M5 of #293): a step names a product, so the ladders go before the products.
    await tx.delete(pickupExceptionRuleStep).where(eq(pickupExceptionRuleStep.companyId, companyId))
    await tx.delete(pickupExceptionRule).where(eq(pickupExceptionRule.companyId, companyId))
    await tx.delete(alert).where(eq(alert.companyId, companyId))
    await tx.delete(ticket).where(eq(ticket.companyId, companyId))
    await tx.delete(outboxEvent).where(eq(outboxEvent.companyId, companyId))
    await tx.delete(routingQuota).where(eq(routingQuota.companyId, companyId))
    await tx.delete(ticketSla).where(eq(ticketSla.companyId, companyId))
    // A counting rule (#547 of #544) names a type, a team, a fraction and a container type, and a ticket named it: after the tickets, before all four.
    await tx.delete(countingRule).where(eq(countingRule.companyId, companyId))
    // A ticket type's actions (#546 of #544) name a team, a person and a type, so they go before all three.
    await tx.delete(ticketTypeAction).where(eq(ticketTypeAction.companyId, companyId))
    // The ticket teams (O30 of #290): the defaults and the members name a team, and a ticket did, so the team goes after the tickets.
    await tx.delete(ticketTeamDefault).where(eq(ticketTeamDefault.companyId, companyId))
    await tx.delete(teamMember).where(eq(teamMember.companyId, companyId))
    await tx.delete(team).where(eq(team.companyId, companyId))
    // The ticket types (#545 of #544): the fields and the permissions name a type, and a ticket did, so the type goes after the tickets and before the roles.
    await tx.delete(ticketTypeField).where(eq(ticketTypeField.companyId, companyId))
    await tx.delete(ticketTypePermission).where(eq(ticketTypePermission.companyId, companyId))
    await tx.delete(ticketType).where(eq(ticketType.companyId, companyId))
    // The Drop-off Points (#293 M3): the three sets, then the point, before the fractions and the project they name.
    await tx.delete(dropOffPointFraction).where(eq(dropOffPointFraction.companyId, companyId))
    await tx.delete(dropOffPointHours).where(eq(dropOffPointHours.companyId, companyId))
    await tx.delete(dropOffPointException).where(eq(dropOffPointException.companyId, companyId))
    await tx.delete(dropOffPoint).where(eq(dropOffPoint.companyId, companyId))
    // The providers' activities (#474) before the schemes, groups, awards, providers and accounts they name.
    await tx.delete(serviceProviderActivityContainer).where(eq(serviceProviderActivityContainer.companyId, companyId))
    await tx.delete(serviceProviderActivityFraction).where(eq(serviceProviderActivityFraction.companyId, companyId))
    await tx.delete(serviceProviderActivity).where(eq(serviceProviderActivity.companyId, companyId))
    await tx.delete(plan).where(eq(plan.companyId, companyId))
    await tx.delete(session).where(eq(session.companyId, companyId))
    await tx.delete(pickup).where(eq(pickup.companyId, companyId))
    // The bulky bookings (O11 of #290) after the stops that name them, before the schedules, places, agreements and products they name.
    await tx.delete(bulkyBookingItem).where(eq(bulkyBookingItem.companyId, companyId))
    await tx.delete(bulkyBooking).where(eq(bulkyBooking.companyId, companyId))
    await tx.delete(bulkySchedule).where(eq(bulkySchedule.companyId, companyId))
    // A stop and its proofs name the code they were tagged with, so the codes go after them, before the fractions they apply to.
    await tx.delete(contaminantCodeFraction).where(eq(contaminantCodeFraction.companyId, companyId))
    await tx.delete(contaminantCode).where(eq(contaminantCode.companyId, companyId))
    await tx.delete(decommissionReason).where(eq(decommissionReason.companyId, companyId))
    await tx.delete(generationMatch).where(eq(generationMatch.companyId, companyId))
    await tx.delete(route).where(eq(route.companyId, companyId))
    await tx.delete(generationRun).where(eq(generationRun.companyId, companyId))
    await tx.delete(collectionGroupContainer).where(eq(collectionGroupContainer.companyId, companyId))
    await tx.delete(collectionGroupContainerType).where(eq(collectionGroupContainerType.companyId, companyId))
    await tx.delete(collectionGroupFraction).where(eq(collectionGroupFraction.companyId, companyId))
    await tx.delete(collectionGroup).where(eq(collectionGroup.companyId, companyId))
    await tx.delete(routeSchemeSeason).where(eq(routeSchemeSeason.companyId, companyId))
    await tx.delete(routeScheme).where(eq(routeScheme.companyId, companyId))
    await tx.delete(driverAbsence).where(eq(driverAbsence.companyId, companyId))
    await tx.delete(maintenanceOrder).where(eq(maintenanceOrder.companyId, companyId))
    await tx.delete(vehicleMaintenancePlan).where(eq(vehicleMaintenancePlan.companyId, companyId))
    await tx.delete(vehicleUnavailability).where(eq(vehicleUnavailability.companyId, companyId))
    await tx.delete(vehicleAllocation).where(eq(vehicleAllocation.companyId, companyId))
    await tx.delete(vehicleCompartmentFraction).where(eq(vehicleCompartmentFraction.companyId, companyId))
    await tx.delete(vehicleCompartment).where(eq(vehicleCompartment.companyId, companyId))
    // A transfer station's outbound loads (M17 of #293) name a vehicle and two stations; the adjustments went above, as the owner.
    await tx.delete(outboundLoad).where(eq(outboundLoad.companyId, companyId))
    // Commodity sales (M25 of #293): a contract's prices before it, the contract before its customer, the bales before their station, and the grades they name before the fractions.
    await tx.delete(salesContractPrice).where(eq(salesContractPrice.companyId, companyId))
    await tx.delete(salesContract).where(eq(salesContract.companyId, companyId))
    await tx.delete(bale).where(eq(bale.companyId, companyId))
    await tx.delete(commodityGrade).where(eq(commodityGrade.companyId, companyId))
    await tx.delete(vehicle).where(eq(vehicle.companyId, companyId))
    await tx.delete(driver).where(eq(driver.companyId, companyId))
    await tx.delete(unloadingStationFraction).where(eq(unloadingStationFraction.companyId, companyId))
    await tx.delete(unloadingStationProject).where(eq(unloadingStationProject.companyId, companyId))
    await tx.delete(unloadingStation).where(eq(unloadingStation.companyId, companyId))
    await tx.delete(stockMinimum).where(eq(stockMinimum.companyId, companyId))
    await tx.delete(warehouse).where(eq(warehouse.companyId, companyId))
    await tx.delete(depot).where(eq(depot.companyId, companyId))
    await tx.delete(containerTypeVehicleType).where(eq(containerTypeVehicleType.companyId, companyId))
    await tx.delete(vehicleType).where(eq(vehicleType.companyId, companyId))
    await tx.delete(collectionCalendar).where(eq(collectionCalendar.companyId, companyId))
    await tx.delete(notificationRuleArea).where(eq(notificationRuleArea.companyId, companyId))
    await tx.delete(planningAreaBoundary).where(eq(planningAreaBoundary.companyId, companyId))
    await tx.delete(planningArea).where(eq(planningArea.companyId, companyId))
    await tx.delete(containerServicePlacement).where(eq(containerServicePlacement.companyId, companyId))
    // The fill-level sensors (O26 of #290): a pairing names its sensor and its container, so both go before the containers; the readings went above, as the owner.
    await tx.delete(sensorPairing).where(eq(sensorPairing.companyId, companyId))
    await tx.delete(sensor).where(eq(sensor.companyId, companyId))
    // A tank names its container and its property (M11 of #293): it goes before both.
    await tx.delete(tankInstallation).where(eq(tankInstallation.companyId, companyId))
    // An Application names a customer, a place and a subscription (M7 of #293): it goes before all three.
    await tx.delete(application).where(eq(application.companyId, companyId))
    await tx.delete(subscriptionPause).where(eq(subscriptionPause.companyId, companyId))
    await tx.delete(subscription).where(eq(subscription.companyId, companyId))
    await tx.delete(agreement).where(eq(agreement.companyId, companyId))
    // Finance's tariff: an agreement names its list, so the list goes after the agreements; its rows went above, before the planning areas they name.
    await tx.delete(priceList).where(eq(priceList.companyId, companyId))
    await tx.delete(container).where(eq(container.companyId, companyId))
    await tx.delete(product).where(eq(product.companyId, companyId))
    await tx.delete(serviceFrequency).where(eq(serviceFrequency.companyId, companyId))
    await tx.delete(sharedCollectionPointMember).where(eq(sharedCollectionPointMember.companyId, companyId))
    await tx.delete(sharedCollectionPoint).where(eq(sharedCollectionPoint.companyId, companyId))
    await tx.delete(propertyGroupMember).where(eq(propertyGroupMember.companyId, companyId))
    await tx.delete(propertyGroup).where(eq(propertyGroup.companyId, companyId))
    await tx.delete(propertyParty).where(eq(propertyParty.companyId, companyId))
    await tx.delete(property).where(eq(property.companyId, companyId))
    // Messaging (#291 C15): the delivery log names its template, its customer and its contact, so it goes first, then the templates.
    await tx.delete(message).where(eq(message.companyId, companyId))
    await tx.delete(notificationRule).where(eq(notificationRule.companyId, companyId))
    await tx.delete(messageTemplate).where(eq(messageTemplate.companyId, companyId))
    // A customer's contact persons (#291 C14) go before it.
    await tx.delete(customerContact).where(eq(customerContact.companyId, companyId))
    // A Portal Account (#382) names its Customer.
    await tx.delete(portalAccount).where(eq(portalAccount.companyId, companyId))
    await tx.delete(customer).where(eq(customer.companyId, companyId))
    await tx.delete(containerType).where(eq(containerType.companyId, companyId))
    await tx.delete(wasteFraction).where(eq(wasteFraction.companyId, companyId))
    await tx.delete(serviceProviderAccess).where(eq(serviceProviderAccess.companyId, companyId))
    await tx.delete(projectAccess).where(eq(projectAccess.companyId, companyId))
    await tx.delete(apiKey).where(eq(apiKey.companyId, companyId))
    await tx.delete(roleGrant).where(eq(roleGrant.companyId, companyId))
    await tx.delete(notificationPreference).where(eq(notificationPreference.companyId, companyId))
    await tx.delete(userAccount).where(eq(userAccount.companyId, companyId))
    await tx.delete(role).where(eq(role.companyId, companyId))
    await tx.delete(serviceProvider).where(eq(serviceProvider.companyId, companyId))
    await tx.delete(project).where(eq(project.companyId, companyId))
    await tx.delete(holidayListHoliday).where(eq(holidayListHoliday.companyId, companyId))
    await tx.delete(holidayList).where(eq(holidayList.companyId, companyId))
    await tx.delete(company).where(eq(company.companyId, companyId))
  })
}
