// The modules an address shows, read off the address alone: what the session's
// load reads first (`loadFirst`, #707) while the page that will say so
// (`useLoadFirst`) is still downloading. `/me` often answers before the page's
// chunk is in, and the load would otherwise begin on modules nobody is
// looking at. A guess that costs nothing where it is wrong: the page's own
// word replaces it as it mounts, and an address that names no workspace's
// page names nothing.
import { migrateLegacyModuleId } from "@/lib/data/legacy-ids"
import { moduleAt, moduleKeyOf } from "@/lib/modules/keys"
import { WORKSPACES, pageModuleIds, type ModuleLocation } from "@/lib/modules/manifest"

import { CONTAINER_PLACE_MODULES } from "./container-places"

/**
 * What Map Planning draws, in the order the session's load reads it (#707):
 * the containers first, behind the modules a container is placed through
 * (`CONTAINER_PLACE_MODULES`: its subscription, its property or shared point,
 * the planning areas, the master data), since a container mapped before them
 * stands nowhere until the whole load ahead of it in SERVER_MODULES has
 * landed; then the schemes, the routes, the pickups and the service areas.
 */
export const MAP_PLANNING_LOAD_FIRST: readonly ModuleLocation[] = [
  ...CONTAINER_PLACE_MODULES,
  moduleAt("resources.containers"),
  moduleAt("route-studio.schemes"),
  moduleAt("route-studio.routes"),
  moduleAt("route-studio.pickups"),
  moduleAt("service-providers.service-areas"),
]

/**
 * What a list's columns read of other modules, read ahead of the list: a
 * property's customers, and its services, which are its subscriptions under
 * their products' names. Read after it, or left to their own turns, they land
 * under a person already reading the rows, which grow and move; and a
 * subscription read before the products stands under their bare ids.
 */
const COLUMNS_READ: Readonly<Record<string, readonly ModuleLocation[]>> = {
  "customers.properties": [moduleAt("commercial.products"), moduleAt("customers.contacts"), moduleAt("customers.agreements")],
}

/** The modules a list is drawn from, in the order the session's load reads them: what its columns read, then its own. */
export function listLoadFirst(module: ModuleLocation): readonly ModuleLocation[] {
  return [...(COLUMNS_READ[moduleKeyOf(module.workspaceId, module.moduleId)] ?? []), module]
}

/** The pages that open a workspace on a module other than its first (`initialModuleId`). */
const PAGE_OPENS: Readonly<Record<string, ModuleLocation>> = {
  "/tickets": moduleAt("operate.tickets"),
  "/routes": moduleAt("route-studio.routes"),
}

export function modulesAtAddress(pathname: string, search: string): readonly ModuleLocation[] {
  const page = pathname.replace(/\/+$/, "")
  if (page === WORKSPACES.plan.path) return MAP_PLANNING_LOAD_FIRST
  const opens = PAGE_OPENS[page]
  const workspaceId = opens?.workspaceId ?? Object.values(WORKSPACES).find((workspace) => workspace.path === page)?.id
  if (workspaceId === undefined) return []
  const offered = pageModuleIds(workspaceId)
  const named = new URLSearchParams(search).get("module")
  const moduleId = [named === null ? undefined : migrateLegacyModuleId(named), opens?.moduleId, offered[0]].find((id) => id !== undefined && offered.includes(id))
  return moduleId === undefined ? [] : listLoadFirst({ workspaceId, moduleId })
}
