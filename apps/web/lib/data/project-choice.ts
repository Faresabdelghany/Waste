// The office's project switcher and the lists' Project facet (insight-4). An
// account that works in several projects narrows its lists to one of them in
// the sidebar — "All projects" or one — and a list's filter offers its
// projects by name. Both are a narrowing in the browser on top of the API's own
// fence by the caller's projects: they never widen what is read.
//
// The switcher's choice is kept in the browser per login (`KeptProjectChoice`
// under `PROJECT_CHOICE_STORAGE_KEY`) and read back only while the account still
// works in that project; anything else reads as every project.
import { ALL_PROJECTS, isProjectRecordId, type ProjectRecordId, type ProjectScope } from "./project-scope"
import type { BusinessRecord } from "./business-modules"

/** A project the account works in, as the switcher and the facet name it: its web id and name, and the API's id where a read or a pane names it so. */
export type ProjectChoiceOption = { id: string; name: string; serverId?: string }

/** What the browser keeps: the login it was chosen under, and the project's web id. */
export type KeptProjectChoice = { userId: string; projectId: ProjectRecordId }

/** The kept text read back; null for anything no writer of ours produced. */
export function parseKeptProjectChoice(raw: string): KeptProjectChoice | null {
  const value: unknown = JSON.parse(raw)
  if (typeof value !== "object" || value === null) return null
  const { userId, projectId } = value as Record<string, unknown>
  if (typeof userId !== "string" || userId === "" || !isProjectRecordId(projectId)) return null
  return { userId, projectId }
}

/** Whether the switcher is offered: an account that works in more than one project. One project is pinned already, none is a provider's account. */
export function projectChoiceOffered(projects: readonly ProjectChoiceOption[]): boolean {
  return projects.length > 1
}

/**
 * The scope the switcher puts in force: the kept project where it was kept
 * under this login and the account still works in it, else every project.
 */
export function chosenProjectScope(kept: KeptProjectChoice | null, userId: string | undefined, projects: readonly ProjectChoiceOption[]): ProjectScope {
  if (kept === null || userId === undefined || kept.userId !== userId || !projectChoiceOffered(projects)) return ALL_PROJECTS
  return projects.some((project) => project.id === kept.projectId) ? kept.projectId : ALL_PROJECTS
}

/** The switcher's projects in the order it lists them: by name. */
export function projectChoiceOptions(projects: readonly ProjectChoiceOption[]): ProjectChoiceOption[] {
  return [...projects].sort((one, other) => one.name.localeCompare(other.name))
}

export const ALL_PROJECTS_LABEL = "All projects"

/** How the switcher reads a scope: "All projects", or the project's name. */
export function projectChoiceLabel(scope: ProjectScope, projects: readonly ProjectChoiceOption[]): string {
  if (scope === ALL_PROJECTS) return ALL_PROJECTS_LABEL
  return projects.find((project) => project.id === scope)?.name ?? ALL_PROJECTS_LABEL
}

/** The Project facet a list offers: its options by name, and the names a row reads as. */
export type ProjectFacet = { options: readonly string[]; values: (record: Pick<BusinessRecord, "projectIds">) => string[] }

/**
 * The Project facet of a list, or null where it offers none: an account of
 * one project or none, a list already narrowed to one project by the
 * switcher, and a list whose rows carry no project.
 */
export function projectFacetOf(
  projects: readonly ProjectChoiceOption[],
  scope: ProjectScope,
  records: readonly Pick<BusinessRecord, "projectIds">[],
): ProjectFacet | null {
  if (!projectChoiceOffered(projects) || scope !== ALL_PROJECTS) return null
  if (!records.some((record) => (record.projectIds?.length ?? 0) > 0)) return null
  const nameOf = new Map(projects.map((project) => [project.id, project.name]))
  return {
    options: projectChoiceOptions(projects).map((project) => project.name),
    values: (record) => (record.projectIds ?? []).flatMap((id) => nameOf.get(id) ?? []),
  }
}

/**
 * Whether a row survives the Project facet: every row while nothing is
 * chosen; a row of no project (a company-wide row, which applies to every
 * project) always; otherwise a row one of whose projects is chosen.
 */
export function matchesProjectFacet(record: Pick<BusinessRecord, "projectIds">, chosen: readonly string[], facet: ProjectFacet | null): boolean {
  if (facet === null || chosen.length === 0) return true
  if ((record.projectIds?.length ?? 0) === 0) return true
  return facet.values(record).some((name) => chosen.includes(name))
}

/** The API's id of the project a scope puts in force, which a report or a per-project pane asks by; undefined on every project. */
export function serverIdOfScope(scope: ProjectScope, projects: readonly ProjectChoiceOption[]): string | undefined {
  if (scope === ALL_PROJECTS) return undefined
  return projects.find((project) => project.id === scope)?.serverId
}

/** The scope a control that names projects by the API's id puts in force: that project, or every project for "all", null or one the account does not work in. */
export function scopeOfServerId(serverId: string | null | undefined, projects: readonly ProjectChoiceOption[]): ProjectScope {
  const project = serverId === null || serverId === undefined ? undefined : projects.find((candidate) => candidate.serverId === serverId)
  return project !== undefined && isProjectRecordId(project.id) ? project.id : ALL_PROJECTS
}

/**
 * Whether a row that names its project or projects by id — the API's (a
 * portal's project) or the web's (the projects resting on a holiday list) —
 * is shown under the switcher: every row on every project; a row of no
 * project (company-wide) always; otherwise a row one of whose projects is the
 * chosen one, compared in the same kind of id.
 */
export function keepsRowProjects(rowProjects: string | readonly string[] | null | undefined, chosenId: string | undefined): boolean {
  if (chosenId === undefined) return true
  const ids = rowProjects === null || rowProjects === undefined ? [] : typeof rowProjects === "string" ? [rowProjects] : rowProjects
  return ids.length === 0 || ids.includes(chosenId)
}

/** What a narrowed list says beside its count: the chosen project's name; nothing on every project. */
export function narrowingLabel(scope: ProjectScope, projects: readonly ProjectChoiceOption[]): string | undefined {
  return scope === ALL_PROJECTS ? undefined : projects.find((project) => project.id === scope)?.name
}
