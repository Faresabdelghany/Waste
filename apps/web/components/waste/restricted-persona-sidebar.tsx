"use client"

import { usePathname } from "next/navigation"
import { useMemo, type ComponentType } from "react"
import {
  ClipboardText,
  Path,
  Ticket,
  Truck,
  UsersThree,
} from "@phosphor-icons/react/dist/ssr"

import { Sidebar, SidebarContent } from "@/components/ui/sidebar"
import { SidebarActiveRoutes, SidebarBrand, SidebarPages, SidebarSearch, type SidebarSearchModule } from "@/components/sidebar-parts"
import { useApiConfigured } from "@/components/platform/api-session-store"
import { useBusinessRecordStore } from "@/components/platform/business-record-store"
import { useProviderWorkspace } from "@/components/platform/provider-account"
import { ROUTES_MODULE } from "@/lib/data/routes"
import { PROVIDER_PAGES, PROVIDER_WORKSPACE_PATH } from "@/lib/modules/provider-pages"
import { moduleSpecOf, providerPageModules, type ProviderPageId } from "@/lib/modules/manifest"
import {
  resolveActiveRouteSummaries,
  useActiveRoutes,
} from "@/components/platform/active-routes-store"

type PersonaNavItem = {
  label: string
  href: string
  icon: ComponentType<{ className?: string }>
}

const PROVIDER_PAGE_ICONS: Record<ProviderPageId, PersonaNavItem["icon"]> = {
  routes: Path,
  fleet: Truck,
  tickets: Ticket,
  activities: ClipboardText,
  team: UsersThree,
}

const serviceProviderNavItems: PersonaNavItem[] = PROVIDER_PAGES.map((page) => ({ label: page.label, href: page.path, icon: PROVIDER_PAGE_ICONS[page.id] }))

/**
 * What a provider's Search reads: its pages' modules, each record opening on
 * its page. Only on the Pilot, where the API fences every row to the
 * provider's own; in fixture mode the store holds every provider's, so the
 * search offers the pages alone (#648).
 */
const PROVIDER_SEARCH_MODULES: readonly SidebarSearchModule[] = PROVIDER_PAGES.flatMap((page) =>
  providerPageModules(page.id).map((location) => ({ location, label: moduleSpecOf(location)?.title ?? page.label, page: page.path })),
)

/** The workspace's landing, its first page: its routes (#291 C24). */
const LANDING_PAGE = PROVIDER_PAGES[0].path

/**
 * The service provider manager sidebar mirrors the operator AppSidebar's layout and
 * typography — compact rows, search field, Active Routes group — scoped to
 * NordRen ApS pages and route days in fixture mode, and on the Pilot to the
 * provider `/me` names, with no Dashboard.
 */
export function RestrictedPersonaSidebar() {
  const pathname = usePathname()
  const apiConfigured = useApiConfigured()
  const { starredRouteIds } = useActiveRoutes("service-provider")
  const { getRecords } = useBusinessRecordStore()
  const provider = useProviderWorkspace()

  // A pin is a starred route the API holds, read from its rows alone (#248).
  const activeRouteItems = useMemo(
    () => resolveActiveRouteSummaries(starredRouteIds, getRecords(ROUTES_MODULE.workspaceId, ROUTES_MODULE.moduleId), "service-provider"),
    [getRecords, starredRouteIds],
  )

  const isItemActive = (href: string): boolean => {
    if (pathname === PROVIDER_WORKSPACE_PATH) return href === LANDING_PAGE
    return pathname.startsWith(href)
  }

  return (
    <Sidebar collapsible="icon" className="border-none shadow-none">
      <SidebarBrand scope={apiConfigured ? provider?.legalName ?? "" : "NordRen ApS"} />

      <SidebarContent className="px-0 gap-0">
        <SidebarSearch pages={serviceProviderNavItems} modules={apiConfigured ? PROVIDER_SEARCH_MODULES : []} />
        <SidebarPages pages={serviceProviderNavItems.map((item) => ({ ...item, active: isItemActive(item.href) }))} />
        <SidebarActiveRoutes routes={activeRouteItems} hint="Star a route on the Routes page to pin it here." />
      </SidebarContent>
    </Sidebar>
  )
}
