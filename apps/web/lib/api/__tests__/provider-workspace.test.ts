// The service-provider workspace on the Pilot (#291 C24): the shell read off
// `/me` — the provider and the actor, its grants being grants.test.ts's — the team switched onto
// `/users` under its own module, its invite held against the contracts'
// `UserInvite`, and a provider's ticket opened in its route's project, which
// it names by the id chip its route carries since a provider reads no project.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { UserInvite } from "@waste/contracts/access"
import { TicketCreate } from "@waste/contracts/tickets"
import { PROVIDER_ROLE_SCOPE } from "@waste/domain/access/system-roles"

import { type BusinessRecord } from "../../data/business-modules"
import { createProviderTicketRecord, createTeamMemberRecord, isTeamMember, isTeamRole, PROVIDER_TICKET_FORM, providerWorkspaceOf, TEAM_MODULE, teamInviteForm, teamRoleOptions } from "@/lib/data/provider-workspace"
import { commandOffered, PATCH_RECORD } from "@/lib/api/provider-commands"
import type { Grants } from "@/lib/modules/grants"
import { type MappingContext, type Resolver } from "../records/adapter"
import { moduleKeyOf } from "@/lib/modules/keys"
import { isLocalRefusal, webIdOf } from "@/lib/records/fields"
import { serverModuleOf } from "../records/modules"
import { teamModule, teamUserAdapter, userAdapter } from "../records/organisation"
import { ticketAdapter } from "../records/tickets"
import { clientOver, json, scripted } from "./scripted-fetch"

const TEAM_KEY = moduleKeyOf(TEAM_MODULE.workspaceId, TEAM_MODULE.moduleId)
const providerId = "01a0d2a4-a280-7003-8000-000000000001"
const projectId = "01a0d2a4-a280-7002-8000-000000000001"
const routeId = "01a0d2a4-a280-7030-8000-000000000001"
const roleId = "01a0d2a4-a280-7001-8000-000000000009"

const record = (id: string, extra: Partial<BusinessRecord> = {}): BusinessRecord => ({
  id,
  name: id,
  context: "",
  status: "Active",
  owner: "",
  value: "",
  updated: "Now",
  description: "",
  facts: {},
  related: [],
  source: "Waste API",
  freshness: "Now",
  ...extra,
})

/** A resolver over the rows given, each by its web id and server id. */
function resolverOf(rows: readonly [BusinessRecord, string][]): Resolver {
  return {
    byServerId: (serverId) => rows.find(([, id]) => id === serverId)?.[0],
    serverIdOf: (webId) => rows.find(([row]) => row.id === webId)?.[1],
    find: (_module, predicate) => rows.map(([row]) => row).find(predicate),
    filter: (_module, predicate) => rows.map(([row]) => row).filter(predicate),
  }
}

const context = (resolve: Resolver): MappingContext => ({ resolve })

describe("the shell reads /me", () => {
  test("a provider's account is its provider's workspace", () => {
    const workspace = providerWorkspaceOf({ serviceProvider: { id: providerId, legalName: "NordRen ApS" } })
    assert.deepEqual(workspace, { providerId, legalName: "NordRen ApS" })
  })

  test("an office account has no provider's workspace", () => {
    assert.equal(providerWorkspaceOf({ serviceProvider: null }), null)
  })
})

describe("the team", () => {
  test("is switched under its own module, the roles read before the members", () => {
    assert.equal(serverModuleOf(TEAM_MODULE.workspaceId, TEAM_MODULE.moduleId), teamModule)
    assert.deepEqual(teamModule.resources.map((adapter) => adapter.prefix), ["role", "user"])
  })

  test("lists the providers' accounts alone, never the office's", async () => {
    const office = { id: "a", serviceProviderId: null }
    const member = { id: "b", serviceProviderId: providerId }
    const { fetch, calls } = scripted([() => json({ items: [office, member], nextCursor: null })])
    const users = await teamUserAdapter.list!(clientOver(fetch))
    assert.deepEqual(users, [member])
    assert.equal(new URL(calls[0].url).pathname, "/users")
  })

  test("its rows are the accounts, and the roles it offers a provider's", () => {
    assert.equal(isTeamMember({ id: "user-0190", recordKind: "User" }), true)
    assert.equal(isTeamMember({ id: "team-user-1", recordKind: "Service provider user" }), true)
    assert.equal(isTeamMember({ id: "role-driver", recordKind: "Role" }), false)
    const foreman = record("role-service-provider-foreman", { name: "Service Provider Foreman", recordKind: "Role", submittedValues: { scope: PROVIDER_ROLE_SCOPE } })
    const planner = record("role-route-planner", { name: "Route Planner", recordKind: "Role", submittedValues: { scope: "Company or project" } })
    assert.equal(isTeamRole(foreman), true)
    assert.equal(isTeamRole(planner), false)
    assert.deepEqual(teamRoleOptions([foreman, planner]), [{ value: foreman.id, label: "Service Provider Foreman" }])
  })

  test("it offers the seeded Driver too, so a provider makes its own driver (providers-5), and never a custom lookalike", () => {
    const driver = record("role-driver", { name: "Driver", recordKind: "Role", submittedValues: { scope: "Assigned routes", system: true } })
    const lookalike = record("role-0190aaaa", { name: "Driver", recordKind: "Role", submittedValues: { scope: "Assigned routes", system: false } })
    assert.equal(isTeamRole(driver), true)
    assert.equal(isTeamRole(lookalike), false)
    assert.deepEqual(teamRoleOptions([driver, lookalike]), [{ value: "role-driver", label: "Driver" }])
  })

  test("is read for a provider's account alone, whose invite asks no provider: it is its own", () => {
    assert.equal(teamModule.providersOnly, true)
    assert.deepEqual(teamInviteForm([]).sections.flatMap((section) => section.fields.map((field) => field.id)), ["fullName", "email", "roleId"])
  })

  test("an invite goes out as `UserInvite` under the provider, on the role picked", () => {
    const provider = record("service-provider-nordren", { recordKind: "Service provider company" })
    const role = record("role-service-provider-foreman", { recordKind: "Role" })
    const invited = createTeamMemberRecord({ fullName: " Mette Holm ", email: "mette@nordren.example", roleId: role.id }, provider.id, 1)
    assert.equal(teamUserAdapter.owns(invited), true)
    const body = userAdapter.toCreateBody!(invited, context(resolverOf([[provider, providerId], [role, roleId]])))
    assert.equal(isLocalRefusal(body), false)
    assert.deepEqual(UserInvite.parse(body), { email: "mette@nordren.example", fullName: "Mette Holm", roleId, serviceProviderId: providerId })
  })

  test("a member names its role under the fact the team's table, filter and grouping read", () => {
    const role = record("role-service-provider-foreman", { name: "Service Provider Foreman", recordKind: "Role" })
    const member = { id: "01a0d2a4-a280-7005-8000-000000000009", createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-24T09:00:00.000Z", email: "mette@nordren.example", fullName: "Mette Holm", status: "active" as const, roleId, allProjects: false, projectIds: [], serviceProviderId: providerId, primaryAdministrator: false, deactivatedAt: null }
    const mapped = teamUserAdapter.toRecord(member, context(resolverOf([[role, roleId]])))
    assert.equal(mapped.facts.Role, "Service Provider Foreman")
    assert.equal(mapped.facts.Roles, "Service Provider Foreman", "Settings' table keeps its own")
  })

  test("an invite names its provider by its chip where the providers module is not read", () => {
    const role = record("role-service-provider-foreman", { recordKind: "Role" })
    const invited = createTeamMemberRecord({ fullName: "Mette Holm", email: "mette@nordren.example", roleId: role.id }, webIdOf("service-provider", providerId), 1)
    const body = userAdapter.toCreateBody!(invited, context(resolverOf([[role, roleId]])))
    assert.equal(isLocalRefusal(body), false)
    assert.equal(UserInvite.parse(body).serviceProviderId, providerId)
  })
})

describe("what a surface offers the account signed in", () => {
  const manager: Grants = [
    { moduleKey: "route-studio.routes", actions: ["view", "edit"] },
    { moduleKey: "route-studio.pickups", actions: ["view", "edit"] },
    { moduleKey: "operate.tickets", actions: ["view", "create"] },
    { moduleKey: TEAM_KEY, actions: ["view", "create", "edit"] },
  ]
  const foreman: Grants = [{ moduleKey: "route-studio.routes", actions: ["view"] }, { moduleKey: TEAM_KEY, actions: ["view"] }]

  test("every command to the office, as before", () => {
    for (const command of ["cancel", "remove", "start", PATCH_RECORD]) assert.equal(commandOffered({ provider: false, grants: undefined }, "route-studio.routes", command), true)
  })

  test("a provider's account the crew of a route it runs and its own team's accounts, and none of the office's", () => {
    const provider = { provider: true, grants: manager }
    assert.deepEqual(["assign", "dispatch", "reschedule", "cancel", "add-stop", "reorder", "optimise"].filter((command) => commandOffered(provider, "route-studio.routes", command)), ["assign", "dispatch"])
    assert.equal(commandOffered(provider, "route-studio.pickups", "remove"), false)
    assert.equal(commandOffered(provider, "route-studio.pickups", "correct"), false)
    assert.equal(commandOffered(provider, "operate.tickets", "assign"), false)
    assert.equal(commandOffered(provider, "operate.tickets", PATCH_RECORD), false)
    assert.equal(commandOffered(provider, TEAM_KEY, "deactivate"), true)
  })

  test("and only where its role allows `edit`: a foreman reads the routes and the team, and moves neither", () => {
    const provider = { provider: true, grants: foreman }
    assert.equal(commandOffered(provider, "route-studio.routes", "dispatch"), false)
    assert.equal(commandOffered(provider, TEAM_KEY, "deactivate"), false)
  })
})

describe("a provider's ticket", () => {
  test("asks for the route it is about, and no project, source or assignee", () => {
    const ids = PROVIDER_TICKET_FORM.sections.flatMap((section) => section.fields.map((field) => field.id))
    assert.deepEqual(ids, ["subject", "description", "kind", "priority", "routeId", "pickupId"])
    assert.equal(PROVIDER_TICKET_FORM.sections.flatMap((section) => section.fields).find((field) => field.id === "routeId")?.required, true)
  })

  test("offers the kinds under their labels, the hyphen kept", () => {
    const kind = PROVIDER_TICKET_FORM.sections.flatMap((section) => section.fields).find((field) => field.id === "kind")
    assert.deepEqual(kind?.options?.find((option) => option.value === "fly-tipping"), { value: "fly-tipping", label: "Fly-tipping" })
  })

  test("is opened in its route's project, named by the chip a provider reads it by", () => {
    const projectChip = webIdOf("project", projectId)
    const route = record(webIdOf("route", routeId), { recordKind: "Route", projectIds: [projectChip], submittedValues: { projectId: projectChip, status: "planned" } })
    const ticket = createProviderTicketRecord({ subject: "Gate locked", description: "The yard gate at Parkvej was locked.", kind: "complaint", priority: "none", routeId: route.id }, [route], 1)
    assert.equal(ticket.submittedValues?.projectId, projectChip)
    const body = ticketAdapter.toCreateBody!(ticket, context(resolverOf([[route, routeId]])))
    assert.equal(isLocalRefusal(body), false)
    const parsed = TicketCreate.parse(body)
    assert.equal(parsed.projectId, projectId)
    assert.equal(parsed.links?.routeId, routeId)
    assert.equal(parsed.assigneeUserAccountId, undefined)
  })

  test("names no project where it names no route the store holds", () => {
    const ticket = createProviderTicketRecord({ subject: "Gate locked", description: "Locked.", kind: "complaint" }, [], 1)
    assert.equal(ticket.submittedValues?.projectId, undefined)
    assert.equal(isLocalRefusal(ticketAdapter.toCreateBody!(ticket, context(resolverOf([])))), true)
  })
})
