"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useMemo } from "react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { IconTile, type AreaIcon } from "@/components/icon-tile"
import { SIDEBAR_ROW_CLASS, SidebarActiveRoutes, SidebarBrand, SidebarPages, SidebarSearch } from "@/components/sidebar-parts"
import {
  Buildings,
  CaretUpDown,
  ChartBar,
  ChatText,
  Gear,
  MapPinArea,
  Package,
  Path,
  Tag,
  Ticket,
  Truck,
  Users,
} from "@phosphor-icons/react/dist/ssr"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useProjectChoice, type ProjectChoice } from "@/components/platform/project-choice-store"
import { ALL_PROJECTS_LABEL, projectChoiceLabel } from "@/lib/data/project-choice"
import { useApiSession } from "@/components/platform/api-session-store"
import { viewsNavItem } from "@/lib/api/landing"
import { useBusinessRecordStore, useServerModuleState } from "@/components/platform/business-record-store"
import {
  resolveActiveRouteSummaries,
  useActiveRoutes,
} from "@/components/platform/active-routes-store"
import { projectScopeOfMe, projectWebIdOf } from "@/lib/api/records/me-projects"
import { ROUTES_MODULE } from "@/lib/data/routes"
import { opennessOf, TICKETS_MODULE } from "@/lib/data/tickets"
import { settingsHref } from "@/lib/modules/settings-panes"
import { footerItemsFor, navBadgeOf, navItemActive, navItems, type NavItem, type NavItemId, type SidebarFooterItem, type SidebarFooterItemId } from "@/lib/data/sidebar"
import { OPERATOR_PROJECT_NAME } from "@/lib/data/fixture-identity"
import { ALL_PROJECTS, isProjectRecordId, projectScopeLabel, selectedProjectIds } from "@/lib/data/project-scope"
import { officeSearchModules } from "@/lib/data/global-search"
import { isServerBacked } from "@/lib/api/records/modules"

const navItemIcons: Record<NavItemId, AreaIcon> = {
  improve: { icon: ChartBar, tone: "violet" },
  operate: { icon: Ticket, tone: "red" },
  plan: { icon: MapPinArea, tone: "teal" },
  "route-studio": { icon: Path, tone: "blue" },
  fleet: { icon: Truck, tone: "amber" },
  customers: { icon: Users, tone: "pink" },
  resources: { icon: Package, tone: "cyan" },
  "service-providers": { icon: Buildings, tone: "indigo" },
  commercial: { icon: Tag, tone: "green" },
}

const footerItemIcons: Record<SidebarFooterItemId, AreaIcon> = {
  settings: { icon: Gear, tone: "slate" },
  templates: { icon: ChatText, tone: "slate" },
}

// The office searches every module of its workspaces; the store holds rows only of those its role views.
const OFFICE_SEARCH_MODULES = officeSearchModules()
// On the Pilot only the modules the API holds: another module's rows are the prototype's fixtures, which no page there shows.
const OFFICE_SEARCH_MODULES_ON_API = OFFICE_SEARCH_MODULES.filter(({ location }) => isServerBacked(location.workspaceId, location.moduleId))

/** The pages the office's Search offers: the sidebar's own, its footer's among them. */
const searchPagesOf = (pathname: string, pages: readonly NavItem[], footer: readonly SidebarFooterItem[]) => [
  ...pages.map((item) => ({ label: item.label, href: item.href })),
  ...footer.map((item) => ({ label: item.label, href: settingsHref(item.pane, { from: pathname }) })),
]

/**
 * The office's project switcher (insight-4): "All projects" or one of the
 * account's projects, which every list of the workspace is narrowed to; the
 * trigger names the one in force.
 */
function ProjectSwitcher({ choice }: { choice: ProjectChoice }) {
  const label = projectChoiceLabel(choice.scope, choice.projects)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="unstyled"
          type="button"
          aria-label={`Project: ${label}. Switch project`}
          data-testid="project-switcher"
          className="-mx-1 flex min-w-0 items-center gap-1 rounded px-1 text-left text-xs text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground"
        >
          <span className="truncate">{label}</span>
          <CaretUpDown className="size-3 shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Work in</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={choice.scope}
          onValueChange={(value) => choice.choose(isProjectRecordId(value) ? value : ALL_PROJECTS)}
        >
          <DropdownMenuRadioItem value={ALL_PROJECTS}>{ALL_PROJECTS_LABEL}</DropdownMenuRadioItem>
          <DropdownMenuSeparator />
          {choice.projects.map((project) => (
            <DropdownMenuRadioItem key={project.id} value={project.id}>
              {project.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AppSidebar() {
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()
  const { starredRouteIds } = useActiveRoutes("operator")
  const { getRecords } = useBusinessRecordStore()
  // The project scope the office's workspace runs in on the Pilot (`projectScopeOfMe`), read as a record's scope reads.
  const { apiConfigured, me } = useApiSession()
  // On the Pilot, only the pages the role views anything on: a page it views nothing of would only say so.
  const grants = apiConfigured ? (me?.role.grants ?? null) : null
  const pages = navItems.filter(viewsNavItem(grants))
  // The footer by the same rule: a Settings pane Settings' own nav would not list to the role is not offered (#778).
  const footer = footerItemsFor(grants)
  const meProjects = (me?.projects ?? []).map((project) => ({ id: projectWebIdOf(project), name: project.name }))
  // An account of several projects switches between them here (insight-4); one of one project, or fixture mode, reads its label as before.
  const projectChoice = useProjectChoice()
  const projectLabel = apiConfigured ? projectScopeLabel(selectedProjectIds(projectScopeOfMe(me?.projects), {}, meProjects), meProjects) : OPERATOR_PROJECT_NAME
  // The Tickets badge is the open tickets the store has loaded, and none until it has (#147); no other item carries a number (#248).
  const ticketsOnApi = useServerModuleState(TICKETS_MODULE.workspaceId, TICKETS_MODULE.moduleId)
  const badgeOf = (item: NavItem): number | undefined =>
    navBadgeOf(item, ticketsOnApi?.status === "ready" ? ticketsOnApi.records.filter((record) => opennessOf(record) === "Open").length : undefined)

  // A pin is a starred route the API holds, read from its rows alone (#248).
  const activeRouteItems = useMemo(
    () => resolveActiveRouteSummaries(starredRouteIds, getRecords(ROUTES_MODULE.workspaceId, ROUTES_MODULE.moduleId), "operator"),
    [getRecords, starredRouteIds],
  )

  return (
    <Sidebar collapsible="icon" className="border-none shadow-none">
      <SidebarBrand scope={projectChoice.offered ? <ProjectSwitcher choice={projectChoice} /> : projectLabel} />

      <SidebarContent className="px-0 gap-0">
        <SidebarSearch pages={searchPagesOf(pathname, pages, footer)} modules={apiConfigured ? OFFICE_SEARCH_MODULES_ON_API : OFFICE_SEARCH_MODULES} />
        <SidebarPages
          pages={pages.map((item) => ({ href: item.href, label: item.label, icon: navItemIcons[item.id], active: navItemActive(item, pathname), badge: badgeOf(item) }))}
        />
        <SidebarActiveRoutes routes={activeRouteItems} hint="Star a route in Route Studio to pin it here." />
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-2">
        <SidebarMenu className="gap-[3px]">
          {footer.map((item) => {
            const href = settingsHref(item.pane, { from: pathname })

            return (
              <SidebarMenuItem key={item.label}>
                <SidebarMenuButton asChild tooltip={item.label} className={SIDEBAR_ROW_CLASS}>
                  <Link href={href} aria-label={item.label} onClick={() => setOpenMobile(false)}>
                    <IconTile {...footerItemIcons[item.id]} />
                    <span className="group-data-[collapsible=icon]:hidden">{item.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarFooter>

    </Sidebar>
  )
}
