// Configure: the registry's twin of Settings. Its modules' records are
// business records (each its `configure.<module>` bucket) that the rest of the
// app names, and each module opens the Settings pane that manages it.
import { hasPrefix, serverIdIn } from "@/lib/records/fields"
import { userAccountLabel, userAccountRowOffered } from "@/lib/records/user-accounts"

import { record } from "./fixture-records"
import { workspaceSpec } from "./spec"

/** The ids Tickets & Communication's records carry by their kind (`<prefix>-<uuid>`): a ticket type's, a ticket team's. */
export const TICKET_TYPE_PREFIX = "ticket-type"
export const TICKET_TEAM_PREFIX = "team"

export const CONFIGURE = workspaceSpec("configure", {
  label: "Configure",
  description: "Control organization, access, master data, integrations, and tickets.",
  modules: {
    // Settings › Company & projects (#744): the pane's own forms make and
    // change a project; every project picker and timezone lookup reads this
    // module's rows, so its key stays.
    organization: {
      shown: { pane: "company" },
      form: false,
      label: "Company & projects",
      title: "Company & projects",
      description: "The company, as the operator set it up, and its projects: each one's timezone, language, weekend, holiday list and weight tolerance.",
      entityLabel: "Company or project",
      contextLabel: "Scope and role",
      valueLabel: "Configuration state",
      primaryAction: "New project",
      lifecycle: ["Onboarding", "Active"],
      rules: [
        "Every query and mutation is company-scoped and usually project-scoped.",
        "Project access is not inferred from company access.",
        "Company and project context are visible before high-impact actions.",
      ],
    },
    access: {
      shown: { pane: "access" },
      // It holds the roles beside the users: a field naming a user account is offered the users alone, each with its role (#758).
      picked: { offers: userAccountRowOffered, label: userAccountLabel },
      form: false,
      label: "Users, Roles & Teams",
      title: "Users, Roles, Teams, and Access",
      description: "Invitations, project assignment, granular permissions, service provider links, SSO, sessions, and access history.",
      entityLabel: "User or role",
      contextLabel: "Company and project scope",
      valueLabel: "Access",
      primaryAction: "Invite user",
      lifecycle: ["Invited", "Active", "Suspended", "Deactivated"],
      rules: [
        "Project access is explicitly granted and not inferred from company membership.",
        "Service provider managers cannot invite unrestricted company users.",
        "Destructive access changes require confirmation and audit history.",
      ],
    },
    master: {
      shown: { pane: "master-data" },
      label: "Operational Master Data",
      title: "Operational Master Data",
      description: "Fractions, container types, service reasons, depots, stations, weeks, holidays, units, and effective versions.",
      entityLabel: "Master-data set",
      contextLabel: "Scope and version",
      valueLabel: "Records",
      primaryAction: "Add master data",
      lifecycle: ["Draft", "Scheduled", "Effective", "Superseded", "Archived"],
      rules: [
        "Effective-dated changes retain historical meaning.",
        "Dependencies and feature status are visible before editing.",
        "Protected service provider changes are submitted as proposals.",
      ],
    },
    // Areas & Zones moved here from Plan on 2026-09-03 (D37): planning
    // geography is Settings-managed master data, and the records stay
    // business records (bucket "configure.areas") so schemes, containers, and
    // service areas keep referencing them.
    areas: {
      shown: { pane: "areas" },
      label: "Areas & Zones",
      title: "Areas, Zones, and Service Geography",
      description: "Planning areas, notification zones, and map validation.",
      entityLabel: "Area or zone",
      contextLabel: "Purpose and project",
      valueLabel: "Coverage",
      primaryAction: "New area",
      lifecycle: ["Draft", "Valid", "Upcoming", "Active", "Expired"],
      rules: [
        "Area boundary gaps and overlaps are visible before activation.",
        "Geographic scope is effective-dated.",
        "Notification zones and operational responsibility remain separate concepts.",
      ],
    },
    templates: {
      shown: {
        pane: "tickets",
        // A record opens where its kind is kept: a team under Users & roles' Teams, a ticket type on its own page of
        // Tickets' Types, named by the API's id as the pane names it. A link carries the id alone, and only an id the API
        // gave (`webIdOf`) holds a server id, so the kind is the id's half of `ofKind`: a row made this session opens the pane.
        opens: (recordId) =>
          hasPrefix(TICKET_TEAM_PREFIX)({ id: recordId })
            ? { pane: "access", params: { tab: "teams" } }
            : hasPrefix(TICKET_TYPE_PREFIX)({ id: recordId })
              ? { pane: "tickets", params: { type: serverIdIn(TICKET_TYPE_PREFIX, recordId) } }
              : { pane: "tickets", params: {} },
      },
      form: false,
      label: "Tickets & Communication",
      title: "Ticket Types and Teams",
      description: "Ticket types, their fields, teams, deadlines and automation, and the counting rules that open tickets.",
      entityLabel: "Ticket type or team",
      contextLabel: "Kind",
      valueLabel: "Usage",
      primaryAction: "New ticket type",
      lifecycle: ["Draft", "Active", "Deprecated", "Archived"],
      rules: [
        "Ticket lifecycles offer only valid configured transitions.",
        "Traditional rules and intelligence monitors expose source and migration ownership.",
      ],
    },
    integrations: {
      shown: { pane: "integrations-on-api" },
      form: false,
      label: "Integrations",
      title: "Integrations and External Data Exchange",
      description: "Authentication, flow direction, ownership, mappings, sync health, retries, and downloadable errors.",
      entityLabel: "Integration",
      contextLabel: "Category and direction",
      valueLabel: "Last synchronization",
      primaryAction: "Connect integration",
      lifecycle: ["Not connected", "Connecting", "Healthy", "Degraded", "Failed", "Disabled"],
      rules: [
        "Connection state, ownership, direction, freshness, and field mapping are visible.",
        "Partial and failed jobs expose affected records and retry guidance.",
        "Integration credentials and write scope are permission-controlled and audited.",
      ],
      records: [
        record(
          "integration-gps",
          "Fleet GPS · Webfleet",
          "IoT and telemetry · inbound",
          "Degraded",
          "Integration Owner · Fleet",
          "Last success 2 min ago",
          "2 min ago",
          "Position feed is healthy for twenty vehicles; WH-31 has not updated inside threshold.",
          { Direction: "Inbound", Authentication: "OAuth healthy", Mapping: "v4", Owner: "Fleet Team" },
          ["21 vehicles", "1 stale position alert", "Sync job GPS-9918"],
          "Webfleet API",
          "2 minutes",
          ["Retry", "Disable"],
        ),
      ],
    },
    "control-center": {
      shown: "elsewhere",
      form: false,
      label: "Control Center",
      title: "Waste Control Center",
      description: "Role-gated administration of the companies on the platform.",
      entityLabel: "Company",
      contextLabel: "Entitlement",
      valueLabel: "State",
      primaryAction: "New company",
      deepLink: "/control-center",
      lifecycle: ["Provisioning", "Active", "Suspended", "Archived"],
      rules: ["Administration of the platform is role-gated and remains separate from a company's own settings."],
    },
    // The company's holiday lists, under the API's grant key for them. The
    // per-year Collection Calendars the module once held are gone (2026-12-27).
    calendars: {
      shown: { pane: "holiday-lists" },
      label: "Holiday lists",
      title: "Holiday lists",
      description: "The company's holiday lists, one per country, and the dated holidays of each.",
      entityLabel: "Holiday list",
      contextLabel: "Country",
      valueLabel: "Holidays",
      primaryAction: "New list",
      lifecycle: ["Active"],
      rules: ["Each scheme's holiday policy decides whether a collection on a holiday shifts to a working day, skips, or goes ahead."],
    },
  },
})
