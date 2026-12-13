// The person's projects from `/me`, where the role does not view the
// organisation (Issue #217). Only the Company Administrator views
// configure.organization, so for every other role nothing loaded carried a
// project, and a row's project resolved to an id chip (`project-<uuid>`).
// `/me` names the person's projects without that grant (the plan on #81:
// "the pinned project scope derives from /me's projects on the Pilot"), so
// the store files them in its state under `ME_PROJECTS`, a source the
// resolver reads beside the loaded modules and never a module: each under the
// web id the organisation module gives it (`projectWebIdOf`), so a row names
// its project as it would for an administrator. The pinned scope derives from
// the same projects (`projectScopeOfMe`). Each carries its timezone and its
// currency as the organisation's record does, so a row is read on its
// project's clock whatever the role views, and its calendar — its weekend, its
// holiday list's name and the list's days (#777) — so a scheme's holidays and
// its preview's dates are the project's for a role that views neither the
// organisation nor the holiday lists (`resolveProjectCalendar`). A role that
// views the organisation reads its rows, whole, and nothing is filed here.
import type { Me } from "@waste/contracts/me"

import type { BusinessRecord } from "@/lib/data/business-modules"
import { ALL_PROJECTS, type ProjectScope } from "@/lib/data/project-scope"
import { HOLIDAY_LIST_KEYS } from "@/lib/prototype/route-schemes/holiday-list-records"
import { holidayEntryValues } from "@/lib/prototype/route-schemes/holiday-lists"

import { webIdOf } from "@/lib/records/fields"
import type { ModuleState, ServerRecordsState } from "./server-records"

/** Where the store files the person's `/me` projects: a key no module has. */
export const ME_PROJECTS = "me.projects"

export type MeProject = Me["projects"][number]

/** The web id the organisation module gives a project. */
export function projectWebIdOf(project: Pick<MeProject, "id">): string {
  return webIdOf("project", project.id)
}

/**
 * A project as the resolver reads it: its web id and name, its clock and
 * currency and its weekend and holiday list under the organisation record's
 * keys, and the list's days under a holiday list record's (`holidayDates`,
 * `holidayNames`), which `resolveProjectCalendar` reads where no list record
 * is held; nothing else its read would add.
 */
export function projectRecordOf(project: MeProject): BusinessRecord {
  const id = projectWebIdOf(project)
  const list = project.holidayList
  const days = list === null ? null : holidayEntryValues(list.holidays.map((holiday) => ({ date: holiday.day, name: holiday.name ?? "" })))
  return {
    id,
    name: project.name,
    context: "Project",
    status: "Active",
    owner: "",
    value: "",
    updated: "",
    description: "",
    facts: { Currency: project.currency, Timezone: project.timezone },
    related: [],
    source: "Waste API",
    freshness: "",
    projectIds: [id],
    recordKind: "Project",
    submittedValues: {
      timezone: project.timezone,
      currency: project.currency,
      // As the organisation's mapping spells it: an empty text is a project that works every day.
      weekend: project.weekend.join(", "),
      ...(list === null || days === null
        ? {}
        : {
            holidayList: list.name,
            [HOLIDAY_LIST_KEYS.dates]: days.holidayDates,
            ...(days.holidayNames === "" ? {} : { [HOLIDAY_LIST_KEYS.names]: days.holidayNames }),
          }),
    },
  }
}

/**
 * The project records a calendar is resolved over (#777): the organisation
 * module's, then each of `/me`'s it does not hold. A role that views no
 * organisation — an Operations Manager, a Route Planner — reads its
 * projects' weekend and holidays off `/me`, never a default.
 */
export function calendarProjectsOf(organisation: readonly BusinessRecord[], meProjects: readonly BusinessRecord[]): readonly BusinessRecord[] {
  if (meProjects.length === 0) return organisation
  const held = new Set(organisation.map((record) => record.id))
  return [...organisation, ...meProjects.filter((record) => !held.has(record.id))]
}

/**
 * The projects a scope's label is read from: the organisation module's, then
 * each of `/me`'s it does not hold, by its name. A role that does not view
 * the organisation (a Route Planner, a Dispatcher) still works in its own
 * projects, so a scheme names Copenhagen Central and never its id.
 */
export function projectsForLabels(
  records: readonly Pick<BusinessRecord, "id" | "name">[],
  projects: readonly MeProject[] | undefined,
): Pick<BusinessRecord, "id" | "name">[] {
  const held = new Set(records.map((record) => record.id))
  const own = (projects ?? []).map((project) => ({ id: projectWebIdOf(project), name: project.name })).filter((project) => !held.has(project.id))
  return [...records, ...own]
}

/** The state with the person's projects filed under `ME_PROJECTS`, for the resolver: ready, since `/me` has answered. */
export function withMeProjects(state: ServerRecordsState, projects: readonly MeProject[]): ServerRecordsState {
  const records = projects.map(projectRecordOf)
  const filed: ModuleState = { status: "ready", records, serverIds: new Map(records.map((record, index) => [record.id, projects[index].id])), problem: null, loadedAt: null }
  return new Map(state).set(ME_PROJECTS, filed)
}

/**
 * The project scope a workspace pins on the Pilot: the one project `/me`
 * names, where the person works in exactly one; every project otherwise —
 * for a person who works in several, for one in none (a provider's user,
 * whose rows the API fences by their provider), and while `/me` is unread.
 */
export function projectScopeOfMe(projects: readonly MeProject[] | undefined): ProjectScope {
  return projects?.length === 1 ? (projectWebIdOf(projects[0]) as ProjectScope) : ALL_PROJECTS
}

/**
 * The timezone of the project of that web id, the clock an office page reads
 * its times on (#721): the organisation module's record where the store holds
 * it, else the project as `/me` names it, which every role reads — a
 * Dispatcher or a Route Planner views no configure.organization, and its
 * pages read on the same clock as the administrator's. Undefined when
 * neither names it, and only then the browser's clock stands in.
 */
export function projectTimezoneIn(
  projectId: string | undefined,
  organisation: readonly Pick<BusinessRecord, "id" | "submittedValues">[],
  meProjects: readonly Pick<MeProject, "id" | "timezone">[] | undefined,
): string | undefined {
  if (projectId === undefined || projectId === "") return undefined
  const held = organisation.find((record) => record.id === projectId)?.submittedValues?.timezone
  if (typeof held === "string" && held !== "") return held
  const own = meProjects?.find((project) => projectWebIdOf(project) === projectId)?.timezone
  return own === undefined || own === "" ? undefined : own
}

/**
 * The server id of the project of that web id, which a command on a project's
 * day sends (Balance day, #793): the organisation module's where the store
 * holds it, else the project as `/me` names it — an Operations Manager, a
 * Route Planner or a Dispatcher views no configure.organization and still
 * balances a day of its own projects. Undefined when neither names it.
 */
export function projectServerIdIn(
  projectId: string | undefined,
  organisation: Pick<ModuleState, "serverIds"> | null | undefined,
  meProjects: readonly Pick<MeProject, "id">[] | undefined,
): string | undefined {
  if (projectId === undefined || projectId === "") return undefined
  const held = organisation?.serverIds.get(projectId)
  if (held !== undefined) return held
  return meProjects?.find((project) => projectWebIdOf(project) === projectId)?.id
}
