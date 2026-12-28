"use client"

// What draws each pane of the Settings table (lib/modules/settings-panes.ts),
// loaded when the pane is first shown, and the glyph of each icon the table
// names. Every view takes the same props, so the shell never learns how a
// pane navigates: a pane's own state travels in the params it declares.

import type { ComponentType } from "react"
import dynamic from "next/dynamic"
import { Bell, Buildings, CalendarCheck, Database, LinkSimple, MapTrifold, Ticket, UserCircle, UsersThree } from "@phosphor-icons/react/dist/ssr"

import type { SettingsPaneIcon, SettingsPaneId, SettingsPaneProps } from "@/lib/modules/settings-panes"

export const SETTINGS_PANE_ICONS: Record<SettingsPaneIcon, ComponentType<{ className?: string }>> = {
  bell: Bell,
  buildings: Buildings,
  "calendar-check": CalendarCheck,
  database: Database,
  "link-simple": LinkSimple,
  "map-trifold": MapTrifold,
  ticket: Ticket,
  "user-circle": UserCircle,
  "users-three": UsersThree,
}

export const SETTINGS_PANE_VIEWS: Record<SettingsPaneId, ComponentType<SettingsPaneProps>> = {
  account: dynamic(() => import("./fixture-settings").then((module) => module.AccountSettings)),
  "notifications-on-api": dynamic(() => import("./notifications-settings-on-api").then((module) => module.NotificationsSettingsOnApi)),
  company: dynamic(() => import("./company-projects-settings").then((module) => module.CompanyProjectsSettings)),
  access: dynamic(() => import("./organization-access-management").then((module) => module.OrganizationAccessManagement)),
  areas: dynamic(() => import("./planning-areas-settings").then((module) => module.PlanningAreasSettings)),
  "holiday-lists": dynamic(() => import("./holiday-lists-settings").then((module) => module.HolidayListsSettings)),
  "master-data": dynamic(() => import("./master-data-settings").then((module) => module.MasterDataSettings)),
  tickets: dynamic(() => import("./tickets-settings").then((module) => module.TicketsSettings)),
  "integrations-on-api": dynamic(() => import("./integrations-settings-on-api").then((module) => module.IntegrationsSettingsOnApi)),
}
