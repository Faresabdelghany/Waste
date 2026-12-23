"use client"

// The office's project switcher as a hook (insight-4): the sidebar sets it, every
// generic workspace list reads it. The choice is kept in localStorage under
// `PROJECT_CHOICE_STORAGE_KEY` per login, so it survives navigation and a
// reload, and other tabs follow it through the `storage` event. Only on the
// Pilot and only for an account of several projects; elsewhere it is every
// project and the switcher is not offered.
import { useCallback, useMemo, useSyncExternalStore } from "react"

import { useApiSession } from "@/components/platform/api-session-store"
import { projectWebIdOf } from "@/lib/api/records/me-projects"
import {
  chosenProjectScope,
  keepsRowProjects,
  narrowingLabel,
  parseKeptProjectChoice,
  projectChoiceOffered,
  projectChoiceOptions,
  scopeOfServerId,
  serverIdOfScope,
  type KeptProjectChoice,
  type ProjectChoiceOption,
} from "@/lib/data/project-choice"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { ALL_PROJECTS, isInProjectScope, type ProjectScope } from "@/lib/data/project-scope"
import { persistedStore } from "@/lib/persisted-store"
import { PROJECT_CHOICE_STORAGE_KEY, readPersisted } from "@/lib/storage-keys"

const kept = persistedStore<KeptProjectChoice>(PROJECT_CHOICE_STORAGE_KEY, { parse: parseKeptProjectChoice })

const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === PROJECT_CHOICE_STORAGE_KEY) listener()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

/** The kept text itself: a string snapshot, stable between writes. */
function snapshot(): string | null {
  try {
    return readPersisted(window.localStorage, PROJECT_CHOICE_STORAGE_KEY)
  } catch {
    return null
  }
}

export type ProjectChoice = {
  /** Whether the switcher is offered: on the Pilot, to an account of several projects. */
  offered: boolean
  /** The account's projects by name. */
  projects: readonly ProjectChoiceOption[]
  /** The scope in force: "all", or the chosen project's web id. */
  scope: ProjectScope
  /** Puts a scope in force and keeps it for this login. */
  choose: (scope: ProjectScope) => void
  /** The API's id of the project in force, which a report or a per-project pane asks by; undefined on every project. */
  chosenServerId: string | undefined
  /** Puts in force the project of that API id, or every project for null. */
  chooseServerId: (serverId: string | null) => void
}

export function useProjectChoice(): ProjectChoice {
  const { apiConfigured, me } = useApiSession()
  const raw = useSyncExternalStore(subscribe, snapshot, () => null)
  const userId = me?.user.id
  const projects = useMemo<ProjectChoiceOption[]>(
    () => (apiConfigured ? projectChoiceOptions((me?.projects ?? []).map((project) => ({ id: projectWebIdOf(project), name: project.name, serverId: project.id }))) : []),
    [apiConfigured, me],
  )
  const scope = useMemo<ProjectScope>(() => {
    if (raw === null) return ALL_PROJECTS
    let parsed: KeptProjectChoice | null = null
    try {
      parsed = parseKeptProjectChoice(raw)
    } catch {
      parsed = null
    }
    return chosenProjectScope(parsed, userId, projects)
  }, [raw, userId, projects])
  const choose = useCallback(
    (next: ProjectScope) => {
      if (next === ALL_PROJECTS || userId === undefined) kept.forget()
      else kept.write({ userId, projectId: next })
      for (const listener of listeners) listener()
    },
    [userId],
  )
  const chooseServerId = useCallback((serverId: string | null) => choose(scopeOfServerId(serverId, projects)), [choose, projects])
  return { offered: projectChoiceOffered(projects), projects, scope, choose, chosenServerId: serverIdOfScope(scope, projects), chooseServerId }
}

export type ProjectNarrowing = {
  /** The project's name while one is chosen, which a narrowed list says beside its count; undefined on every project. */
  label: string | undefined
  /** The project's web id while one is chosen, which a create form preselects. */
  projectId: ProjectScope | undefined
  /** The rows shown: by the workspace lists' rule (`isInProjectScope`), a company-wide row always. */
  narrow: <T extends Pick<BusinessRecord, "projectIds">>(rows: readonly T[]) => T[]
  /** Whether a row naming its project or projects by the API's id is shown (`keepsRowProjects`). */
  keeps: (rowProjects: string | readonly string[] | null | undefined) => boolean
  /** The same for a row naming its projects by the web's ids (`project-<uuid>`). */
  keepsWebIds: (rowProjects: readonly string[]) => boolean
}

/** The switcher's narrowing for a surface with no project control of its own: a Settings list, the map. Every row on every project. */
export function useProjectNarrowing(): ProjectNarrowing {
  const choice = useProjectChoice()
  const scope = choice.offered ? choice.scope : ALL_PROJECTS
  const chosenServerId = choice.offered ? choice.chosenServerId : undefined
  return useMemo(
    () => ({
      label: narrowingLabel(scope, choice.projects),
      projectId: scope === ALL_PROJECTS ? undefined : scope,
      narrow: (rows) => (scope === ALL_PROJECTS ? [...rows] : rows.filter((row) => isInProjectScope(row, scope))),
      keeps: (rowProjects) => keepsRowProjects(rowProjects, chosenServerId),
      keepsWebIds: (rowProjects) => keepsRowProjects(rowProjects, scope === ALL_PROJECTS ? undefined : scope),
    }),
    [scope, chosenServerId, choice.projects],
  )
}

