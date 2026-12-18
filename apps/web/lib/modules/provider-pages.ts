// The service provider's own workspace (#291 C24): its pages in its sidebar's
// order, each at `/service-provider-workspace/<page>` and showing the modules
// the manifest places on it (`providerPage`). The restricted shell, its
// sidebar and the Active Routes' routes page read them here.
import type { WorkspaceId } from "./keys"
import { providerPageModules } from "./manifest"
import type { ProviderPageId } from "./spec"

/** The workspace's own address, which lands on its first page. */
export const PROVIDER_WORKSPACE_PATH = "/service-provider-workspace"

type ProviderPageSpec = {
  id: ProviderPageId
  label: string
  showWorkspaceActions: boolean
  /**
   * The primary action on the Pilot, where it differs: a provider's routes
   * are the office's to make. Its fleet it adds itself, the forms picking
   * the project, the type, the fractions and the home depot by name from
   * the API's fleet options (lib/modules/fleet.ts).
   */
  showWorkspaceActionsOnApi?: boolean
  /**
   * A page its own component draws rather than its modules' lists, with no
   * module placed on it: the workspace whose modules' grants it reads. The
   * Prices & settlements page reads the API's provider-facing reads of
   * `commercial.service-provider-prices` and `commercial.settlements`
   * (components/waste/provider-money-page.tsx), since the office's modules
   * name products, projects and events a provider's role does not read.
   */
  ownView?: { workspaceId: WorkspaceId }
}

export type ProviderPage = ProviderPageSpec & {
  path: string
  /** The workspace its modules are of, and its modules' ids in the manifest's order: the first is where the page lands. */
  workspaceId: WorkspaceId
  moduleIds: readonly string[]
}

const PAGES: readonly ProviderPageSpec[] = [
  // Dispatch day and Balance day are the office's: each picks a project's day, and a provider's account works in no project.
  { id: "routes", label: "Routes", showWorkspaceActions: true, showWorkspaceActionsOnApi: false },
  { id: "fleet", label: "Fleet", showWorkspaceActions: true },
  { id: "tickets", label: "Tickets", showWorkspaceActions: true },
  { id: "activities", label: "Activities", showWorkspaceActions: true },
  { id: "team", label: "Team", showWorkspaceActions: true },
  { id: "settlements", label: "Prices & settlements", showWorkspaceActions: false, ownView: { workspaceId: "commercial" } },
]

export function providerPagePath(id: ProviderPageId): string {
  return `${PROVIDER_WORKSPACE_PATH}/${id}`
}

export const PROVIDER_PAGES: readonly ProviderPage[] = PAGES.map((page) => {
  const modules = providerPageModules(page.id)
  return { ...page, path: providerPagePath(page.id), workspaceId: page.ownView?.workspaceId ?? modules[0].workspaceId, moduleIds: modules.map((module) => module.moduleId) }
})
