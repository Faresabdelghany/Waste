// A role that does not view the organisation (Issue #217): only the Company
// Administrator views configure.organization, so for every other role a
// row's project resolved to an id chip, which the workspace's pinned scope
// never matched, and every project-scoped switched module showed nothing.
// `/me` names the person's projects without that grant: the store files them
// where the resolver finds them, under the web id the organisation module
// would give each, and the pinned scope derives from them (the plan on #81).
import assert from "node:assert/strict"
import { projectScopeLabel } from "@/lib/data/project-scope"
import { describe, test } from "node:test"

import type { Vehicle } from "@waste/contracts/fleet"

import { ALL_PROJECTS, isInProjectScope, type ProjectRecordId } from "../../data/project-scope"
import { NOTHING_RESOLVED, recordFrom } from "../records/adapter"
import { webIdOf } from "@/lib/records/fields"
import { calendarProjectsOf, ME_PROJECTS, projectRecordOf, projectScopeOfMe, projectServerIdIn, projectWebIdOf, withMeProjects, projectsForLabels } from "../records/me-projects"
import { resolveProjectCalendar, schemeCalendarOf } from "@/lib/prototype/route-schemes/project-calendar"
import { holidayDecision } from "@waste/domain/planning/occurrences"
import { fleetVehiclesModule, vehicleAdapter } from "../records/fleet"
import { loadModule, resolverOver, type ServerRecordsState } from "../records/server-records"
import { clientOver, json, scripted } from "./scripted-fetch"

const copenhagen = { id: "01a0d2a4-a280-7002-8000-000000000001", name: "Copenhagen Central", timezone: "Europe/Copenhagen", currency: "DKK", weekend: ["saturday" as const, "sunday" as const], holidayList: null }
const harbor = { id: "01a0d2a4-a280-7002-8000-000000000002", name: "Harbor Commercial", timezone: "Europe/Copenhagen", currency: "DKK", weekend: ["saturday" as const, "sunday" as const], holidayList: null }
const unnamed = { id: "01a0d2a4-a280-7002-8000-000000000009", name: "Roskilde Pilot", timezone: "Europe/Copenhagen", currency: "DKK", weekend: ["saturday" as const, "sunday" as const], holidayList: null }
const STAMPS = { createdAt: "2026-09-29T02:00:00.000Z", updatedAt: "2026-09-29T02:00:00.000Z" }

const wh24: Vehicle = { id: "01a0d2a4-a280-7013-8000-000000000001", ...STAMPS, projectId: copenhagen.id, registration: "CN 42 018", callsign: "WH-24", kind: "powered-vehicle", vehicleTypeId: "01a0d2a4-a280-7008-8000-000000000001", vehicleTypeName: "Rear loader", ownership: "company", serviceProviderId: null, status: "active", capacityKg: 18_000, requiredLicenceClass: "c", homeDepotId: null, homeDepotName: null, fuel: "hvo", telematicsDeviceId: null, notes: null, compartments: [] }

describe("the person's projects from /me, where the role does not view the organisation", () => {
  const state: ServerRecordsState = withMeProjects(new Map(), [copenhagen, harbor, unnamed])
  const copenhagenId = webIdOf("project", copenhagen.id) as ProjectRecordId

  test("each is filed under the web id the organisation module gives it, project-<uuid>", () => {
    const resolve = resolverOver(state)
    assert.equal(resolve.byServerId(copenhagen.id)?.id, copenhagenId)
    assert.equal(resolve.byServerId(copenhagen.id)?.name, "Copenhagen Central")
    assert.equal(resolve.byServerId(harbor.id)?.id, `project-${harbor.id}`)
    assert.equal(resolve.byServerId(unnamed.id)?.id, `project-${unnamed.id}`)
    assert.equal(resolve.serverIdOf(copenhagenId), copenhagen.id)
    assert.ok(state.has(ME_PROJECTS))
  })

  test("a row a module loads names its project so, and the pinned scope finds it", async () => {
    const { fetch } = scripted([() => json({ items: [wh24], nextCursor: null })])
    const { records } = await loadModule(clientOver(fetch), fleetVehiclesModule, { state })
    assert.deepEqual(records[0].projectIds, [copenhagenId])
    assert.equal(records[0].facts.Project, "Copenhagen Central")
    assert.ok(isInProjectScope(records[0], copenhagenId))
    const unresolved = recordFrom(vehicleAdapter, wh24, { resolve: NOTHING_RESOLVED })
    assert.equal(unresolved.facts.Project, undefined, "without them, the row names no project")
  })

  test("nothing is filed for a person with no project, a provider's user", () => {
    assert.equal(withMeProjects(new Map(), []).get(ME_PROJECTS)?.records.length, 0)
  })
})

describe("the pinned project scope on the Pilot", () => {
  test("is the one project /me names where the person works in exactly one", () => {
    assert.equal(projectScopeOfMe([copenhagen]), webIdOf("project", copenhagen.id))
    assert.equal(projectScopeOfMe([unnamed]), `project-${unnamed.id}`)
  })

  test("is every project for a person who works in several, whatever they are named", () => {
    assert.equal(projectScopeOfMe([harbor, copenhagen]), ALL_PROJECTS)
    assert.equal(projectScopeOfMe([copenhagen, harbor, unnamed]), ALL_PROJECTS)
  })

  test("is every project for a person with none, and until /me is read", () => {
    assert.equal(projectScopeOfMe([]), ALL_PROJECTS)
    assert.equal(projectScopeOfMe(undefined), ALL_PROJECTS)
  })
})

describe("the projects a scope's label is read from", () => {
  const copenhagen = { id: "01a0d2a4-a280-7002-8000-000000000001", name: "Copenhagen Central", timezone: "Europe/Copenhagen", currency: "DKK", weekend: ["saturday" as const, "sunday" as const], holidayList: null }
  const harbor = { id: "01a0d2a4-a280-7002-8000-000000000002", name: "Harbor Commercial", timezone: "Europe/Copenhagen", currency: "DKK", weekend: ["saturday" as const, "sunday" as const], holidayList: null }

  test("are /me's own where the role reads no organisation, so a scheme names its project and never its id", () => {
    const labels = projectsForLabels([], [copenhagen])
    assert.equal(projectScopeLabel([`project-${copenhagen.id}`], labels), "Copenhagen Central")
  })

  test("keep the organisation's record over /me's, and add only what it does not hold", () => {
    const records = [{ id: `project-${copenhagen.id}`, name: "Copenhagen Central (renamed)" }]
    assert.deepEqual(projectsForLabels(records, [copenhagen, harbor]), [...records, { id: `project-${harbor.id}`, name: "Harbor Commercial" }])
    assert.deepEqual(projectsForLabels(records, undefined), records)
  })
})

// #777: an Operations Manager, who views neither the organisation nor the
// holiday lists, read Cairo as "None on this project · Sat–Sun weekend ·
// 0 dates", and a preview on that calendar listed dates generation skips.
describe("a project's calendar from /me, for a role that views neither the organisation nor the holiday lists", () => {
  const cairo = {
    id: "01a0d2a4-a280-7002-8000-000000000003",
    name: "Cairo Operations",
    timezone: "Africa/Cairo",
    currency: "EGP",
    weekend: ["friday" as const, "saturday" as const],
    holidayList: { name: "Egyptian public holidays", holidays: [{ day: "2027-01-07", name: null }, { day: "2027-04-25", name: "Sinai Liberation Day" }] },
  }
  const cairoId = webIdOf("project", cairo.id)
  const meRecords = withMeProjects(new Map(), [cairo]).get(ME_PROJECTS)?.records ?? []

  test("resolves the project's holiday list, its days and its weekend with no organisation or calendar record held", () => {
    const calendar = resolveProjectCalendar(cairoId, { projects: calendarProjectsOf([], meRecords), calendars: [] })
    assert.equal(calendar.known, true)
    assert.equal(calendar.list?.name, "Egyptian public holidays")
    assert.equal(calendar.list?.dates.size, 2)
    assert.equal(calendar.list?.dates.get("2027-04-25"), "Sinai Liberation Day")
    assert.deepEqual(calendar.weekend, ["friday", "saturday"])
  })

  test("so a preview skips the holiday generation skips", () => {
    const calendar = schemeCalendarOf(resolveProjectCalendar(cairoId, { projects: calendarProjectsOf([], meRecords), calendars: [] }))
    assert.equal(holidayDecision("2027-04-25", "skip", calendar).status, "skipped")
  })

  test("a project with no list rests on its weekend alone, and an empty weekend works every day", () => {
    const record = projectRecordOf({ ...cairo, weekend: [], holidayList: null })
    const calendar = resolveProjectCalendar(cairoId, { projects: [record], calendars: [] })
    assert.equal(calendar.known, true)
    assert.equal(calendar.list, null)
    assert.deepEqual(calendar.weekend, [])
  })

  test("the organisation's record is kept over /me's, and /me's adds only what it does not hold", () => {
    const held = { ...projectRecordOf(cairo), name: "Cairo (organisation)" }
    assert.deepEqual(calendarProjectsOf([held], meRecords), [held])
    assert.deepEqual(calendarProjectsOf([], meRecords), meRecords)
  })
})

// Balance day sends a project's server id (#793). It took it from the
// organisation module alone, which only the Company Administrator views, so an
// Operations Manager, a Route Planner or a Dispatcher was told "The project has
// not been read from the API yet" and could never balance a day.
describe("a project's server id, for a command on a project's day", () => {
  const copenhagenId = projectWebIdOf(copenhagen)

  test("is /me's project where the organisation module is not granted", () => {
    assert.equal(projectServerIdIn(copenhagenId, { serverIds: new Map() }, [copenhagen, harbor]), copenhagen.id)
    assert.equal(projectServerIdIn(copenhagenId, null, [copenhagen]), copenhagen.id)
  })

  test("is the organisation module's where the store holds the project", () => {
    assert.equal(projectServerIdIn(copenhagenId, { serverIds: new Map([[copenhagenId, "held-server-id"]]) }, [copenhagen]), "held-server-id")
  })

  test("is undefined only where neither names the project", () => {
    assert.equal(projectServerIdIn(copenhagenId, null, undefined), undefined)
    assert.equal(projectServerIdIn(copenhagenId, { serverIds: new Map() }, []), undefined)
    assert.equal(projectServerIdIn("project-elsewhere", null, [copenhagen]), undefined)
    assert.equal(projectServerIdIn(undefined, null, [copenhagen]), undefined)
    assert.equal(projectServerIdIn("", null, [copenhagen]), undefined)
  })
})
