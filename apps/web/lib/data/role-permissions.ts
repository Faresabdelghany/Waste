import { ACTIONS, WORKSPACE_KEYS, type Action } from "@waste/domain/access/modules"

import { charterOf } from "@/lib/modules/grants"
import { offersGrant } from "@/lib/modules/manifest"
import {
  businessWorkspaces,
  type WorkspaceId,
} from "@/lib/data/business-modules"

export const ROLE_PERMISSION_ACTION_LABELS: Record<
  Action,
  string
> = {
  view: "Can view",
  edit: "Can edit",
  create: "Can create",
  delete: "Can delete",
}

/**
 * Sparse map of granted permissions: `${workspaceId}.${moduleId}` → granted
 * actions. Items and actions absent from the map are not granted.
 */
export type RoleAccessMap = Record<string, Action[]>

export type RolePermissionItem = {
  key: string
  label: string
}

export type RolePermissionSection = {
  id: WorkspaceId
  label: string
  items: RolePermissionItem[]
}

// Every module of every workspace a person is offered to grant
// (`offersGrant`: never one that is not available yet), in the domain's order
// of workspaces and each workspace's page order: one row per surface. Control
// Center's twin workspace is no row, since Configure already carries its module.
export const rolePermissionSections: RolePermissionSection[] =
  WORKSPACE_KEYS.map((workspaceId) => {
    const workspace = businessWorkspaces[workspaceId]
    return {
      id: workspace.id,
      label: workspace.label,
      items: workspace.modules
        .map((module) => ({
          key: `${workspace.id}.${module.id}`,
          label: module.label,
        }))
        .filter((item) => offersGrant(item.key)),
    }
  }).filter((section) => section.items.length > 0)

type AccessDraft = Map<string, Set<Action>>

function draftOf(access: RoleAccessMap): AccessDraft {
  return new Map(Object.entries(access).map(([key, actions]) => [key, new Set(actions)]))
}

function accessOf(draft: AccessDraft): RoleAccessMap {
  const next: RoleAccessMap = {}
  for (const [key, actions] of draft) {
    if (actions.size > 0) next[key] = ACTIONS.filter((action) => actions.has(action))
  }
  return next
}

/**
 * The matrix's change to a role's access: `grant` or `revoke` of the actions
 * on the rows named, every other entry as it was — so a grant on a module the
 * matrix does not show (`offersGrant`) is carried through untouched to the
 * save, which sends the whole map. Editing, creating or deleting implies
 * viewing; revoking view revokes the row.
 */
export function changedAccess(access: RoleAccessMap, keys: readonly string[], actions: readonly Action[], granted: boolean): RoleAccessMap {
  const draft = draftOf(access)
  for (const key of keys) {
    for (const action of actions) {
      if (granted) {
        const held = draft.get(key) ?? new Set<Action>()
        held.add(action)
        if (action !== "view") held.add("view")
        draft.set(key, held)
      } else {
        const held = draft.get(key)
        if (held === undefined) continue
        if (action === "view") held.clear()
        else held.delete(action)
      }
    }
  }
  return accessOf(draft)
}

export const rolePermissionItemCount = rolePermissionSections.reduce(
  (sum, section) => sum + section.items.length,
  0,
)

export const rolePermissionCellCount =
  rolePermissionItemCount * ACTIONS.length

const ACTION_SET: ReadonlySet<string> = new Set(ACTIONS)

export function isRoleAccessMap(value: unknown): value is RoleAccessMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  return Object.values(value).every(
    (actions) =>
      Array.isArray(actions) &&
      actions.every(
        (action) => typeof action === "string" && ACTION_SET.has(action),
      ),
  )
}

const FIXTURE_ROLE_PREFIX = "role-"

/**
 * A role's seeded grants as the permission matrix draws them, by fixture role
 * id, so the matrix reflects each role's charter out of the box. The charters
 * live in @waste/domain/access/system-roles, where the database seed reads
 * them too (Issue #70), read here through `charterOf`. The web's fixture
 * roles are ided `role-<key>`; custom roles (and any unknown id) start with
 * nothing granted. The map is the caller's own.
 */
export function defaultAccessForRole(roleId: string): RoleAccessMap {
  if (!roleId.startsWith(FIXTURE_ROLE_PREFIX)) return {}
  return Object.fromEntries(charterOf(roleId.slice(FIXTURE_ROLE_PREFIX.length)).map((grant) => [grant.moduleKey, [...grant.actions]]))
}
