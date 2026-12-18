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
  parseKeptProjectChoice,
  projectChoiceOffered,
  projectChoiceOptions,
  type KeptProjectChoice,
  type ProjectChoiceOption,
} from "@/lib/data/project-choice"
import { ALL_PROJECTS, type ProjectScope } from "@/lib/data/project-scope"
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
}

export function useProjectChoice(): ProjectChoice {
  const { apiConfigured, me } = useApiSession()
  const raw = useSyncExternalStore(subscribe, snapshot, () => null)
  const userId = me?.user.id
  const projects = useMemo<ProjectChoiceOption[]>(
    () => (apiConfigured ? projectChoiceOptions((me?.projects ?? []).map((project) => ({ id: projectWebIdOf(project), name: project.name }))) : []),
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
  return { offered: projectChoiceOffered(projects), projects, scope, choose }
}
