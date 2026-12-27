// Settings › Users & roles on the Pilot (Issue #163), at the record store's
// seam and without React: the record Add user builds becomes the `UserInvite`
// body in each of its three forms, held against the contracts' own schema; a
// picker value that names no loaded record is refused before any request;
// the API's 409 and 400 come back as its own sentences; the lists are the
// API's rows alone; and the pickers read what the store loaded.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { RoleCreate, RoleGrants, UserInvite, UserPatch, type Role, type User } from "@waste/contracts/access"
import type { Company, Project, ServiceProvider } from "@waste/contracts/organisation"
import { systemRoleKept } from "@waste/domain/access/system-roles"

import {
  inviteMissing,
  newRoleMissing,
  accessChanged,
  COMPANY_ADMINISTRATOR_ROLE_ID,
  coversEveryProject,
  editedUserRecord,
  inviteRecord,
  newRoleRecord,
  userEditDraftOf,
  userEditMissing,
  pilotEmptyState,
  projectPickerOptions,
  providerPickerOptions,
  roleMatrixOf,
  rolePickerOptions,
  roleRowsOf,
  userRowsOf,
  type Invite,
} from "@/lib/api/users-roles"
import { problemSentence } from "../problem"
import { NOTHING_RESOLVED, recordFrom, type MappingContext, type Resolver } from "../records/adapter"
import { webIdOf } from "@/lib/records/fields"
import { accessModule, companyAdapter, projectAdapter, REMOVE_ROLE, REPLACE_ROLE_GRANTS, roleAdapter, roleWebIdOf, SERVICE_PROVIDER_ACCESS, serviceProviderAdapter, userAdapter } from "../records/organisation"
import { actOnRecord, commandRecord, IDLE, loaded, loadFailed, loading, notGranted, resolverOver, writeRecord, type ServerRecordsState } from "../records/server-records"
import { changedAccess } from "@/lib/data/role-permissions"
import { bodyOf, clientOver, json, problem, scripted } from "./scripted-fetch"

const NOW = new Date("2026-09-25T12:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }

const context = (resolve: Resolver = NOTHING_RESOLVED): MappingContext => ({ resolve, now: NOW })

// The seeded demo company as the API answers it.
const company: Company = { id: "01a0d2a4-a280-7001-8000-000000000001", ...STAMPS, name: "Kystbyen Renovation", legalName: "Kystbyen Renovation A/S", registrationNumber: "12345678", country: "DK", language: "da", status: "active", vatNumber: null, bankIban: null, bankBic: null, fikCreditorNumber: null, postalAddress: null }
const copenhagen: Project = { id: "01a0d2a4-a280-7002-8000-000000000001", ...STAMPS, name: "Copenhagen Central", kind: "Municipality", language: "da", currency: "DKK", timezone: "Europe/Copenhagen", status: "active", weekend: ["saturday", "sunday"], holidayList: null, publicSlug: null, weightTolerancePercent: 5, paymentTermsDays: 30, paymentReferenceScheme: "none", holdForReview: false, branding: { brandColor: null, logoUrl: null, accessibilityStatementUrl: null } }
const harbor: Project = { ...copenhagen, id: "01a0d2a4-a280-7002-8000-000000000002", name: "Harbor Commercial", kind: "Business unit", status: "onboarding" }
const nordren: ServiceProvider = { id: "01a0d2a4-a280-7003-8000-000000000001", ...STAMPS, legalName: "NordRen ApS", registrationNumber: "40291188", country: "DK", contactName: "Lars Mikkelsen", contactEmail: "contact@nordren.example", status: "active" }
const administrator: Role = { id: "01a0d2a4-a280-7004-8000-000000000001", ...STAMPS, key: "company-administrator", name: "Company Administrator", scope: "Company", description: "Company, projects, users, and settings", system: true, grants: [] }
const dispatcher: Role = { ...administrator, id: "01a0d2a4-a280-7004-8000-000000000003", key: "dispatcher", name: "Dispatcher", scope: "Assigned projects", description: "Live routes, assignments, and tickets" }
const nightShift: Role = { ...administrator, id: "019995e0-0000-7000-8000-0000000000aa", key: null, name: "Night Dispatch", scope: "Assigned projects", description: "Night shift", system: false }
const olivia: User = { id: "01a0d2a4-a280-7005-8000-000000000001", ...STAMPS, email: "olivia.larsen@kystbyen.example", fullName: "Olivia Larsen", status: "active", roleId: administrator.id, allProjects: true, projectIds: [], serviceProviderId: null, primaryAdministrator: true, deactivatedAt: null }
const lars: User = { ...olivia, id: "01a0d2a4-a280-7005-8000-000000000002", email: "lars.mikkelsen@nordren.example", fullName: "Lars Mikkelsen", status: "invited", roleId: nightShift.id, allProjects: false, serviceProviderId: nordren.id, primaryAdministrator: false }
const mads: User = { ...olivia, id: "01a0d2a4-a280-7005-8000-000000000003", email: "mads.jensen@kystbyen.example", fullName: "Mads Jensen", status: "deactivated", roleId: dispatcher.id, allProjects: false, projectIds: [copenhagen.id], primaryAdministrator: false, deactivatedAt: "2026-09-25T10:00:00.000Z" }

const companyRecord = recordFrom(companyAdapter, company, context())
const copenhagenRecord = recordFrom(projectAdapter, copenhagen, context())
const harborRecord = recordFrom(projectAdapter, harbor, context())
const nordrenRecord = recordFrom(serviceProviderAdapter, nordren, context())
const administratorRecord = recordFrom(roleAdapter, administrator, context())
const dispatcherRecord = recordFrom(roleAdapter, dispatcher, context())
const nightShiftRecord = recordFrom(roleAdapter, nightShift, context())
const earlier: ServerRecordsState = new Map([
  ["configure.organization", loaded({ records: [companyRecord, copenhagenRecord, harborRecord], serverIds: new Map([[companyRecord.id, company.id], [copenhagenRecord.id, copenhagen.id], [harborRecord.id, harbor.id]]) }, 1)],
  ["service-providers.service-providers", loaded({ records: [nordrenRecord], serverIds: new Map([[nordrenRecord.id, nordren.id]]) }, 1)],
])
const roleIds = new Map([[administratorRecord.id, administrator.id], [dispatcherRecord.id, dispatcher.id], [nightShiftRecord.id, nightShift.id]])
const byServerId = new Map([[administrator.id, administratorRecord], [dispatcher.id, dispatcherRecord], [nightShift.id, nightShiftRecord]])
const resolve = resolverOver(earlier, { records: [administratorRecord, dispatcherRecord, nightShiftRecord], serverIds: roleIds, byServerId })
const oliviaRecord = recordFrom(userAdapter, olivia, context(resolve))
const larsRecord = recordFrom(userAdapter, lars, context(resolve))
const madsRecord = recordFrom(userAdapter, mads, context(resolve))
const access = loaded(
  {
    records: [administratorRecord, dispatcherRecord, nightShiftRecord, oliviaRecord, larsRecord, madsRecord],
    serverIds: new Map([...roleIds, [oliviaRecord.id, olivia.id], [larsRecord.id, lars.id], [madsRecord.id, mads.id]]),
  },
  1,
)
const state: ServerRecordsState = new Map([...earlier, ["configure.access", access]])
const options = { state, now: NOW }
const invitedContext = (): MappingContext => ({ resolve: resolverOver(state), now: NOW })

const newPerson: Omit<Invite, "access"> = { fullName: "New Person", email: "new.person@kystbyen.example", role: { id: dispatcherRecord.id, name: "Dispatcher" }}

const ways = (body: unknown) => Object.keys(body as object).filter((key) => ["allProjects", "projectIds", "serviceProviderId"].includes(key))

describe("the invitation Add user builds", () => {
  test("every project: the record becomes a UserInvite with allProjects and nothing else about access", () => {
    const record = inviteRecord({ ...newPerson, access: { kind: "all-projects" } }, "access-user-1")
    assert.equal(record.id, "access-user-1")
    assert.equal(record.recordKind, "User", "so the user adapter owns it before the server has answered")
    assert.ok(userAdapter.owns(record))
    assert.equal(record.status, "Invited")
    assert.equal(record.facts.Identity, "Invitation pending")
    assert.equal(record.facts.Projects, "All projects")
    const body = userAdapter.toCreateBody?.(record, invitedContext())
    assert.deepEqual(body, { email: "new.person@kystbyen.example", fullName: "New Person", roleId: dispatcher.id, allProjects: true })
    assert.deepEqual(ways(body), ["allProjects"])
    assert.ok(UserInvite.safeParse(body).success)
  })

  test("some projects: the projects by their web ids, resolved to the server's, and the label names them", () => {
    const record = inviteRecord({ ...newPerson, access: { kind: "projects", projects: [{ id: copenhagenRecord.id, name: "Copenhagen Central" }, { id: harborRecord.id, name: "Harbor Commercial" }] } }, "access-user-2")
    assert.deepEqual(record.projectIds, [webIdOf("project", copenhagen.id), webIdOf("project", harbor.id)])
    assert.equal(record.facts.Projects, "Copenhagen Central, Harbor Commercial")
    const body = userAdapter.toCreateBody?.(record, invitedContext())
    assert.deepEqual(body, { email: "new.person@kystbyen.example", fullName: "New Person", roleId: dispatcher.id, projectIds: [copenhagen.id, harbor.id] })
    assert.deepEqual(ways(body), ["projectIds"])
    assert.ok(UserInvite.safeParse(body).success)
  })

  test("a service provider: the provider by its web id, and no project at all", () => {
    const record = inviteRecord({ ...newPerson, role: { id: nightShiftRecord.id, name: "Night Dispatch" }, access: { kind: "service-provider", provider: { id: nordrenRecord.id, name: "NordRen ApS" } } }, "access-user-3")
    assert.equal(record.serviceProviderId, webIdOf("service-provider", nordren.id))
    assert.equal(record.projectIds, undefined)
    assert.equal(record.facts["Service provider"], "NordRen ApS")
    assert.equal(record.context, "NordRen ApS · service provider")
    const body = userAdapter.toCreateBody?.(record, invitedContext())
    assert.deepEqual(body, { email: "new.person@kystbyen.example", fullName: "New Person", roleId: nightShift.id, serviceProviderId: nordren.id })
    assert.deepEqual(ways(body), ["serviceProviderId"])
    assert.ok(UserInvite.safeParse(body).success)
  })

  test("a project that happens to be named \"All projects\", ticked under selected projects, is sent as that project and never as every project", () => {
    const record = inviteRecord({ ...newPerson, access: { kind: "projects", projects: [{ id: copenhagenRecord.id, name: "All projects" }] } }, "access-user-11")
    const body = userAdapter.toCreateBody?.(record, invitedContext())
    assert.deepEqual(body, { email: "new.person@kystbyen.example", fullName: "New Person", roleId: dispatcher.id, projectIds: [copenhagen.id] })
    assert.deepEqual(ways(body), ["projectIds"])
  })

  test("the address is sent as typed, trimmed and lowercased, since it is what the hook binds on", () => {
    const record = inviteRecord({ ...newPerson, email: "  New.Person@Kystbyen.example ", access: { kind: "all-projects" } }, "access-user-4")
    const body = userAdapter.toCreateBody?.(record, invitedContext()) as { email: string }
    assert.equal(body.email, "new.person@kystbyen.example")
    assert.equal(record.facts.Email, "new.person@kystbyen.example")
  })
})

describe("the invitation through the store's write", () => {
  test("is POST /users with exactly the UserInvite body, and the answer is the account as the API wrote it, invited", async () => {
    const written: User = { ...olivia, id: "019995e0-0000-7000-8000-0000000000cc", email: "new.person@kystbyen.example", fullName: "New Person", status: "invited", roleId: dispatcher.id, allProjects: false, projectIds: [copenhagen.id], primaryAdministrator: false }
    const { fetch, calls } = scripted([() => json(written, 201, { location: `/users/${written.id}` })])
    const record = inviteRecord({ ...newPerson, access: { kind: "projects", projects: [{ id: copenhagenRecord.id, name: "Copenhagen Central" }] } }, "access-user-5")
    const outcome = await writeRecord(clientOver(fetch), accessModule, access, record, options)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, "http://api.test/users")
    assert.equal(calls[0].init.method, "POST")
    assert.deepEqual(bodyOf(calls[0]), { email: "new.person@kystbyen.example", fullName: "New Person", roleId: dispatcher.id, projectIds: [copenhagen.id] })
    assert.equal(outcome.kind, "created")
    if (outcome.kind !== "created") return
    assert.equal(outcome.optimisticId, "access-user-5")
    assert.equal(outcome.serverId, written.id)
    assert.equal(outcome.record.status, "Invited")
    assert.equal(outcome.record.facts.Identity, "Invitation pending")
    assert.equal(outcome.record.facts.Roles, "Dispatcher")
    assert.equal(outcome.record.facts.Projects, "Copenhagen Central")
  })

  test("an address the company already has is the API's 409, in its sentence", async () => {
    const detail = 'This company already has a user with the e-mail address "olivia.larsen@kystbyen.example"'
    const { fetch } = scripted([() => problem(409, detail)])
    const record = inviteRecord({ ...newPerson, email: "olivia.larsen@kystbyen.example", access: { kind: "all-projects" } }, "access-user-6")
    const outcome = await writeRecord(clientOver(fetch), accessModule, access, record, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.equal(outcome.recordId, "access-user-6")
    assert.equal(outcome.problem.status, 409)
    assert.equal(problemSentence(outcome.problem), detail)
  })

  test("a 400 names the field, and the sentence carries it", async () => {
    const { fetch } = scripted([() => problem(400, "The request body is invalid", [{ path: "email", message: "Invalid email address" }])])
    const record = inviteRecord({ ...newPerson, email: "not-an-address", access: { kind: "all-projects" } }, "access-user-7")
    const outcome = await writeRecord(clientOver(fetch), accessModule, access, record, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.equal(outcome.problem.status, 400)
    assert.equal(problemSentence(outcome.problem), "Email: Invalid email address")
  })

  test("a role the store has not loaded is refused before any request", async () => {
    const { fetch, calls } = scripted([])
    const record = inviteRecord({ ...newPerson, role: { id: "role-made-in-the-browser", name: "Browser Role" }, access: { kind: "all-projects" } }, "access-user-8")
    const outcome = await writeRecord(clientOver(fetch), accessModule, access, record, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.deepEqual(calls, [])
    assert.deepEqual(outcome.problem.errors, [{ path: "roleId", message: "Pick a role" }])
  })

  test("a project the store has not loaded is refused before any request, even beside one it has", async () => {
    const { fetch, calls } = scripted([])
    const record = inviteRecord({ ...newPerson, access: { kind: "projects", projects: [{ id: copenhagenRecord.id, name: "Copenhagen Central" }, { id: "project-nowhere", name: "Nowhere" }] } }, "access-user-9")
    const outcome = await writeRecord(clientOver(fetch), accessModule, access, record, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.deepEqual(calls, [])
    assert.deepEqual(outcome.problem.errors, [{ path: "projectIds", message: "Pick the projects the user works in, or all of them" }])
  })

  test("a service provider the store has not loaded is refused before any request", async () => {
    const { fetch, calls } = scripted([])
    const record = inviteRecord({ ...newPerson, access: { kind: "service-provider", provider: { id: "service-provider-nowhere", name: "Nowhere ApS" } } }, "access-user-10")
    const outcome = await writeRecord(clientOver(fetch), accessModule, access, record, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind !== "refused") return
    assert.deepEqual(calls, [])
    assert.deepEqual(outcome.problem.errors, [{ path: "serviceProviderId", message: "Not a service provider of this company" }])
  })
})

describe("what the Users tab lists", () => {
  test("with the module ready: the API's users alone", () => {
    const rows = userRowsOf(access, "Kystbyen Renovation")
    assert.deepEqual(rows.map((row) => row.name), ["Lars Mikkelsen", "Mads Jensen", "Olivia Larsen"], "sorted by name; the roles are not users")
    const [larsRow, madsRow, oliviaRow] = rows
    assert.equal(oliviaRow.email, "olivia.larsen@kystbyen.example")
    assert.equal(oliviaRow.role, "Company Administrator")
    assert.equal(oliviaRow.organization, "Kystbyen Renovation")
    assert.equal(oliviaRow.projectAccess, "All projects")
    assert.equal(oliviaRow.status, "Active")
    assert.equal(oliviaRow.primaryAdministrator, true)
    assert.equal(larsRow.organization, "NordRen ApS")
    assert.equal(larsRow.projectAccess, "Service provider")
    assert.equal(larsRow.status, "Invited")
    assert.equal(madsRow.projectAccess, "Copenhagen Central")
    assert.equal(madsRow.status, "Deactivated")
    assert.equal(madsRow.primaryAdministrator, false)
  })

  test("with the module not yet ready, or failed: nothing", () => {
    assert.deepEqual(userRowsOf(IDLE, "Kystbyen Renovation"), [])
    assert.deepEqual(userRowsOf(loading(IDLE), "Kystbyen Renovation"), [])
    assert.deepEqual(userRowsOf(loadFailed(loading(IDLE), { type: "about:blank", title: "Service Unavailable", status: 503 }), "Kystbyen Renovation"), [])
  })
})

describe("what the Roles tab lists", () => {
  test("the API's roles, their type, scope and description, and none before the module is ready", () => {
    const rows = roleRowsOf(access)
    assert.deepEqual(
      rows.map((row) => [row.id, row.name, row.type, row.scope, row.permissions]),
      [
        ["role-company-administrator", "Company Administrator", "System", "Company", "Company, projects, users, and settings"],
        ["role-dispatcher", "Dispatcher", "System", "Assigned projects", "Live routes, assignments, and tickets"],
        [`role-${nightShift.id}`, "Night Dispatch", "Custom", "Assigned projects", "Night shift"],
      ],
    )
    assert.deepEqual(roleRowsOf(loading(IDLE)), [])
  })
})

describe("what the pane says while it has no rows on the Pilot", () => {
  test("a module still loading: a reading sentence and the rule, for either noun; a failed one: the API's own detail", () => {
    assert.deepEqual(pilotEmptyState(IDLE, "users"), { message: "Reading the company's users from the API…", hint: "The list shows the API's users and nothing else." })
    assert.deepEqual(pilotEmptyState(loading(IDLE), "roles"), { message: "Reading the company's roles from the API…", hint: "The list shows the API's roles and nothing else." })
    const failed = loadFailed(loading(IDLE), { type: "about:blank", title: "Forbidden", status: 403, detail: "Your role does not allow view on configure.access" })
    assert.deepEqual(pilotEmptyState(failed, "roles"), { message: "The roles could not be read from the API.", hint: "Your role does not allow view on configure.access" })
    assert.deepEqual(pilotEmptyState(loadFailed(loading(IDLE), { type: "about:blank", title: "Service Unavailable", status: 503 }), "users"), { message: "The users could not be read from the API.", hint: "Service Unavailable" })
    assert.equal(pilotEmptyState(access, "users"), null)
  })

  test("a module the role does not view: the pane says it is not the role's to see, in the store's sentence, and never that a read is out or broke", () => {
    assert.deepEqual(pilotEmptyState(notGranted("configure.access"), "users"), { message: "The users are not shown to your role.", hint: "Your role is not allowed to view Configure › Users, Roles & Teams." })
    assert.deepEqual(pilotEmptyState(notGranted("configure.access"), "roles"), { message: "The roles are not shown to your role.", hint: "Your role is not allowed to view Configure › Users, Roles & Teams." })
  })
})

describe("a provider user whose provider the store could not resolve", () => {
  test("is listed under \"Service provider\", never under the company", () => {
    const withoutProviders = resolverOver(new Map([["configure.access", loaded({ records: [nightShiftRecord], serverIds: new Map([[nightShiftRecord.id, nightShift.id]]) }, 1)]]))
    const unresolved = recordFrom(userAdapter, lars, context(withoutProviders))
    assert.equal(unresolved.facts["Service provider"], undefined)
    assert.equal(unresolved.facts.Projects, SERVICE_PROVIDER_ACCESS)
    const rows = userRowsOf(loaded({ records: [unresolved], serverIds: new Map([[unresolved.id, lars.id]]) }, 1), "Kystbyen Renovation")
    assert.equal(rows[0].organization, SERVICE_PROVIDER_ACCESS)
    assert.equal(rows[0].projectAccess, SERVICE_PROVIDER_ACCESS)
  })
})

describe("the role that covers every project", () => {
  test("is the seeded Company Administrator by its web id, whatever it is called today", () => {
    assert.equal(COMPANY_ADMINISTRATOR_ROLE_ID, roleWebIdOf(administrator))
    assert.ok(coversEveryProject(administratorRecord.id))
    const renamed: Role = { ...administrator, name: "Tenant Owner" }
    assert.ok(coversEveryProject(recordFrom(roleAdapter, renamed, context()).id), "a renamed seeded role keeps its key")
    assert.ok(!coversEveryProject(dispatcherRecord.id))
    const impostor: Role = { ...nightShift, name: "Company Administrator" }
    assert.ok(!coversEveryProject(recordFrom(roleAdapter, impostor, context()).id), "a custom role with the name is not it")
  })
})

describe("a new role on the Pilot (#291)", () => {
  const ticketDesk: Role = { ...nightShift, grants: [{ moduleKey: "operate.tickets", actions: ["view", "edit"] }] }
  const ticketDeskRecord = recordFrom(roleAdapter, ticketDesk, context())

  test("is a RoleCreate of its name, its scope and its description, trimmed, starting from no permission at all", () => {
    const record = newRoleRecord({ name: " Depot Supervisor ", scope: "Assigned projects", description: " Depots and their stock " }, "access-role-1")
    assert.equal(record.id, "access-role-1")
    assert.equal(record.recordKind, "Role")
    assert.ok(roleAdapter.owns(record))
    const body = roleAdapter.toCreateBody?.(record, invitedContext())
    assert.deepEqual(body, { name: "Depot Supervisor", scope: "Assigned projects", description: "Depots and their stock", grants: [] })
    assert.ok(RoleCreate.safeParse(body).success)
  })

  test("may start from another role's permissions, a system role's among them: the way to change what a system role allows", () => {
    const record = newRoleRecord({ name: "Ticket desk, nights", scope: "Assigned projects", description: "Tickets after hours", startFrom: ticketDeskRecord }, "access-role-2")
    assert.deepEqual(roleAdapter.toCreateBody?.(record, invitedContext()), {
      name: "Ticket desk, nights",
      scope: "Assigned projects",
      description: "Tickets after hours",
      grants: [{ moduleKey: "operate.tickets", actions: ["view", "edit"] }],
    })
  })

  test("goes out through the store's write as POST /roles with exactly that body", async () => {
    const written: Role = { ...nightShift, id: "019995e0-0000-7000-8000-0000000000dd", name: "Depot Supervisor", description: "Depots and their stock" }
    const { fetch, calls } = scripted([() => json(written, 201, { location: `/roles/${written.id}` })])
    const record = newRoleRecord({ name: "Depot Supervisor", scope: "Assigned projects", description: "Depots and their stock" }, "access-role-3")
    const outcome = await writeRecord(clientOver(fetch), accessModule, access, record, options)
    assert.equal(calls[0].url, "http://api.test/roles")
    assert.equal(calls[0].init.method, "POST")
    assert.deepEqual(bodyOf(calls[0]), { name: "Depot Supervisor", scope: "Assigned projects", description: "Depots and their stock", grants: [] })
    assert.equal(outcome.kind, "created")
    if (outcome.kind === "created") assert.equal(outcome.record.facts.Type, "Custom")
  })
})

describe("a role's permissions on the Pilot (#291)", () => {
  const ticketDesk: Role = { ...nightShift, grants: [{ moduleKey: "operate.tickets", actions: ["view", "edit"] }, { moduleKey: "customers.contacts", actions: ["view"] }] }
  const ticketDeskRecord = recordFrom(roleAdapter, ticketDesk, context())
  const current = loaded({ records: [ticketDeskRecord, dispatcherRecord], serverIds: new Map([[ticketDeskRecord.id, ticketDesk.id], [dispatcherRecord.id, dispatcher.id]]) }, 1)

  test("a custom role's matrix is its grants as the panel reads them, to change; a system role's is read-only in the sentence the API refuses with", () => {
    assert.deepEqual(roleMatrixOf(ticketDeskRecord), {
      name: "Night Dispatch",
      access: { "operate.tickets": ["view", "edit"], "customers.contacts": ["view"] },
      readOnlyBecause: null,
    })
    const system = roleMatrixOf(recordFrom(roleAdapter, { ...dispatcher, name: "Disponent", grants: [{ moduleKey: "route-studio.live", actions: ["view"] }] }, context()))
    assert.deepEqual(system.access, { "route-studio.live": ["view"] })
    assert.equal(system.readOnlyBecause, systemRoleKept("Disponent"), "named as the tenant calls it")
  })

  test("a draft has changed only where it grants something else: an emptied module and the order of the actions are no change", () => {
    const saved = { "operate.tickets": ["view", "edit"], "customers.contacts": ["view"] } as const
    assert.equal(accessChanged(saved, { "customers.contacts": ["view"], "operate.tickets": ["edit", "view"], "fleet.vehicles": [] }), false)
    assert.equal(accessChanged(saved, { "operate.tickets": ["view", "edit", "create"], "customers.contacts": ["view"] }), true)
    assert.equal(accessChanged(saved, { "operate.tickets": ["view", "edit"] }), true)
  })

  test("are saved whole: one PUT of the matrix as the panel holds it, and the row is the role the API answers", async () => {
    const answered: Role = { ...ticketDesk, grants: [{ moduleKey: "operate.tickets", actions: ["view", "edit", "create"] }] }
    const { fetch, calls } = scripted([() => json(answered)])
    const outcome = await commandRecord(clientOver(fetch), accessModule, current, ticketDeskRecord, REPLACE_ROLE_GRANTS, { access: { "operate.tickets": ["view", "edit", "create"], "customers.contacts": [] } }, options)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].init.method, "PUT")
    assert.equal(calls[0].url, `http://api.test/roles/${ticketDesk.id}/grants`)
    const body = bodyOf(calls[0])
    assert.deepEqual(body, { grants: [{ moduleKey: "operate.tickets", actions: ["view", "edit", "create"] }] }, "a module granted nothing is left out")
    assert.ok(RoleGrants.safeParse(body).success)
    assert.equal(outcome.kind, "done")
    if (outcome.kind === "done") assert.equal(outcome.record.value, "3 permissions")
  })

  test("the API's refusal of a save comes back in its sentence under the role's name: a system role's 409, a grant's 403", async () => {
    const kept = scripted([() => problem(409, systemRoleKept("Dispatcher"))])
    const system = await commandRecord(clientOver(kept.fetch), accessModule, current, dispatcherRecord, REPLACE_ROLE_GRANTS, { access: { "route-studio.live": ["view"] } }, options)
    assert.equal(system.kind, "refused")
    if (system.kind !== "refused") return
    assert.equal(system.what, "Dispatcher's permissions were not saved")
    assert.equal(problemSentence(system.problem), systemRoleKept("Dispatcher"))

    const { fetch } = scripted([() => problem(403, "Your role does not allow edit on configure.access")])
    const outcome = await commandRecord(clientOver(fetch), accessModule, current, ticketDeskRecord, REPLACE_ROLE_GRANTS, { access: {} }, options)
    assert.equal(outcome.kind, "refused")
    if (outcome.kind === "refused") assert.equal(problemSentence(outcome.problem), "Your role does not allow edit on configure.access")
  })

  test("a grant on a module not available yet is kept: not counted or shown, carried through a save whole, and not copied by New role", async () => {
    const holding: Role = { ...ticketDesk, grants: [...ticketDesk.grants, { moduleKey: "improve.autopilot", actions: ["view"] }, { moduleKey: "improve.intelligence", actions: ["view", "edit"] }] }
    const holdingRecord = recordFrom(roleAdapter, holding, context())
    assert.equal(holdingRecord.value, "3 permissions", "the hidden three are not counted")
    const matrix = roleMatrixOf(holdingRecord)
    // The person ticks one box; the save sends the whole map, the hidden grants as they were.
    const draft = changedAccess(matrix.access, ["operate.tickets"], ["create"], true)
    const state = loaded({ records: [holdingRecord], serverIds: new Map([[holdingRecord.id, holding.id]]) }, 1)
    const { fetch, calls } = scripted([() => json(holding)])
    await commandRecord(clientOver(fetch), accessModule, state, holdingRecord, REPLACE_ROLE_GRANTS, { access: draft }, options)
    const sent = (bodyOf(calls[0]) as { grants: { moduleKey: string; actions: string[] }[] }).grants
    assert.deepEqual(sent.find((grant) => grant.moduleKey === "improve.intelligence"), { moduleKey: "improve.intelligence", actions: ["view", "edit"] })
    assert.deepEqual(sent.find((grant) => grant.moduleKey === "improve.autopilot"), { moduleKey: "improve.autopilot", actions: ["view"] })
    assert.deepEqual(sent.find((grant) => grant.moduleKey === "operate.tickets")?.actions, ["view", "edit", "create"])

    const copied = newRoleRecord({ name: "Copy", scope: "Assigned projects", description: "d", startFrom: holdingRecord }, "access-role-9")
    const startsWith = JSON.parse(String(copied.submittedValues?.grants)) as { moduleKey: string }[]
    assert.deepEqual(startsWith.map((grant) => grant.moduleKey).sort(), ["customers.contacts", "operate.tickets"])
  })

  test("Delete role sends one DELETE of the role, and the API's refusal comes back in its sentence", async () => {
    const { fetch, calls } = scripted([() => new Response(null, { status: 204 })])
    const done = await actOnRecord(clientOver(fetch), accessModule, current, ticketDeskRecord, REMOVE_ROLE, undefined, options)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].init.method, "DELETE")
    assert.equal(calls[0].url, `http://api.test/roles/${ticketDesk.id}`)
    assert.deepEqual(done, { kind: "done", answer: null })

    const held = "1 person holds Night Dispatch: give them another role first"
    const refused = await actOnRecord(clientOver(scripted([() => problem(409, held)]).fetch), accessModule, current, ticketDeskRecord, REMOVE_ROLE, undefined, options)
    assert.equal(refused.kind, "refused")
    if (refused.kind !== "refused") return
    assert.equal(refused.what, "Night Dispatch was not deleted")
    assert.equal(problemSentence(refused.problem), held)
  })
})

describe("the pickers on the Pilot", () => {
  test("the roles are the access module's role records, by web id, so a role that exists only in the browser is never offered", () => {
    assert.deepEqual(rolePickerOptions(access.records), [
      { id: "role-company-administrator", name: "Company Administrator" },
      { id: "role-dispatcher", name: "Dispatcher" },
      { id: `role-${nightShift.id}`, name: "Night Dispatch" },
    ])
    assert.deepEqual(rolePickerOptions([]), [])
  })

  test("the projects are the organisation module's project records, not its company row", () => {
    assert.deepEqual(projectPickerOptions([companyRecord, copenhagenRecord, harborRecord]), [
      { id: webIdOf("project", copenhagen.id), name: "Copenhagen Central" },
      { id: webIdOf("project", harbor.id), name: "Harbor Commercial" },
    ])
  })

  test("the service providers are the providers module's rows", () => {
    assert.deepEqual(providerPickerOptions([nordrenRecord]), [{ id: webIdOf("service-provider", nordren.id), name: "NordRen ApS" }])
  })
})

describe("Add user's missing parts", () => {
  const role = { id: "role-x", name: "Dispatcher" }
  const draft = { fullName: "Ada", email: "ada@kystbyen.example", role, accessKind: "all-projects" as const, access: { kind: "all-projects" as const } }

  test("are none once every part is given", () => {
    assert.equal(inviteMissing(draft), null)
  })

  test("name only what is missing: a project left unticked is said as such, not as every field", () => {
    assert.equal(inviteMissing({ ...draft, accessKind: "projects", access: null }), "Add at least one project.")
    assert.equal(inviteMissing({ ...draft, accessKind: "service-provider", access: null }), "Add the service provider.")
    assert.equal(inviteMissing({ ...draft, fullName: " ", role: undefined }), "Add the full name and a role.")
    assert.equal(inviteMissing({ ...draft, fullName: "", email: "", role: undefined, accessKind: "projects", access: null }), "Add the full name, the email address, a role and at least one project.")
  })
})

describe("New role's missing parts", () => {
  test("names only what is missing, so a role with its scope unpicked is told to pick one", () => {
    assert.equal(newRoleMissing({ name: "Depot Supervisor", scope: "", description: "Depot work" }), "Add a scope.")
    assert.equal(newRoleMissing({ name: " ", scope: "", description: "" }), "Add the role name, a scope and the description.")
    assert.equal(newRoleMissing({ name: "Depot Supervisor", scope: "Company", description: "Depot work" }), null)
  })
})

describe("the patch Edit user sends", () => {
  const patchOf = (before: typeof madsRecord, after: typeof madsRecord) => userAdapter.toPatchBody?.(before, after, invitedContext())
  const dispatcherOption = { id: dispatcherRecord.id, name: "Dispatcher" }
  const copenhagenOption = { id: copenhagenRecord.id, name: "Copenhagen Central" }
  const harborOption = { id: harborRecord.id, name: "Harbor Commercial" }

  test("starts from the account as it stands: its name, role and projects by the pickers' ids", () => {
    assert.deepEqual(userEditDraftOf(madsRecord), { fullName: "Mads Jensen", roleId: dispatcherRecord.id, accessKind: "projects", projectIds: [copenhagenRecord.id], providerId: "" })
    assert.equal(userEditDraftOf(oliviaRecord).accessKind, "all-projects")
    assert.deepEqual({ kind: userEditDraftOf(larsRecord).accessKind, provider: userEditDraftOf(larsRecord).providerId }, { kind: "service-provider", provider: nordrenRecord.id })
  })

  test("a name changed alone is the name alone: the role and the access are left as they stand", () => {
    const after = editedUserRecord(madsRecord, { fullName: " Mads B. Jensen ", role: dispatcherOption, access: { kind: "projects", projects: [copenhagenOption] } })
    const body = patchOf(madsRecord, after)
    assert.deepEqual(body, { fullName: "Mads B. Jensen" })
    assert.ok(UserPatch.safeParse(body).success)
  })

  test("another role is its server id", () => {
    const after = editedUserRecord(madsRecord, { fullName: "Mads Jensen", role: { id: nightShiftRecord.id, name: "Night Dispatch" }, access: { kind: "projects", projects: [copenhagenOption] } })
    assert.deepEqual(patchOf(madsRecord, after), { roleId: nightShift.id })
  })

  test("projects ticked or unticked send the access whole, as the projects' server ids", () => {
    const after = editedUserRecord(madsRecord, { fullName: "Mads Jensen", role: dispatcherOption, access: { kind: "projects", projects: [copenhagenOption, harborOption] } })
    const body = patchOf(madsRecord, after)
    assert.deepEqual(body, { projectIds: [copenhagen.id, harbor.id] })
    assert.ok(UserPatch.safeParse(body).success)
    assert.equal(after.facts.Projects, "Copenhagen Central, Harbor Commercial")
  })

  test("every project, or a provider, is the one way named and no other", () => {
    const everyProject = patchOf(madsRecord, editedUserRecord(madsRecord, { fullName: "Mads Jensen", role: dispatcherOption, access: { kind: "all-projects" } }))
    assert.deepEqual(everyProject, { allProjects: true })
    const provider = editedUserRecord(madsRecord, { fullName: "Mads Jensen", role: dispatcherOption, access: { kind: "service-provider", provider: { id: nordrenRecord.id, name: "NordRen ApS" } } })
    assert.deepEqual(patchOf(madsRecord, provider), { serviceProviderId: nordren.id })
    assert.equal(provider.facts["Service provider"], "NordRen ApS")
    // And back from a provider to projects: the provider is dropped from the record, not kept beside them.
    const back = editedUserRecord(larsRecord, { fullName: "Lars Mikkelsen", role: { id: nightShiftRecord.id, name: "Night Dispatch" }, access: { kind: "projects", projects: [copenhagenOption] } })
    assert.equal(back.serviceProviderId, undefined)
    assert.equal(back.facts["Service provider"], undefined)
    assert.deepEqual(patchOf(larsRecord, back), { projectIds: [copenhagen.id] })
  })

  test("nothing moved is no patch at all", () => {
    assert.equal(patchOf(oliviaRecord, editedUserRecord(oliviaRecord, { fullName: "Olivia Larsen", role: { id: administratorRecord.id, name: "Company Administrator" }, access: { kind: "all-projects" } })), null)
  })

  test("what is missing is named before anything is sent", () => {
    assert.equal(userEditMissing({ fullName: " ", role: undefined, accessKind: "projects", access: null }), "Add the full name, a role and at least one project.")
    assert.equal(userEditMissing({ fullName: "Mads", role: dispatcherOption, accessKind: "all-projects", access: { kind: "all-projects" } }), null)
  })
})
