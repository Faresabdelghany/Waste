// What a module of the office is, as the web knows it: one spec per
// `ModuleKey`, written in its workspace's file beside the others of that
// workspace (operate.ts … configure.ts) and gathered by manifest.ts. A
// workspace's file must spell exactly the domain's keys of that workspace
// (`ModuleIdOf`), so a module added to `MODULE_KEYS` is a compile error here
// until it is placed, and a module named here that the domain does not hold
// is one too. The order a workspace's file writes its modules in is the
// order its page offers them.
import type { WorkspaceKey } from "@waste/domain/access/modules"

import type { SettingsAddress, SettingsPaneId } from "@/lib/modules/settings-panes"
import type { BusinessRecord } from "@/lib/prototype/prototype-record"

import type { ModuleIdOf, ModuleLocation, WorkspaceId } from "./keys"

/**
 * Where the office shows a module: a tab of its workspace's page, under the
 * page's More, a surface of its own and not its workspace's page (the module's
 * `deepLink`: the citizen portal, a provider's own workspace, Control Center),
 * an app of its own, which is not on the web (the Driver App), or a Settings pane. A pane's module whose records are kept
 * on other panes by their kind names where a record opens (`opens`). A
 * `grant` module is shown nowhere: its key is a grant alone, governing what
 * other surfaces read (a route's track and estimates on the route's page),
 * and an address naming it is redirected (`MOVED_MODULES` in
 * lib/data/legacy-ids.ts).
 */
export type ModulePlacement =
  | "tab"
  | "more"
  | "elsewhere"
  | "app"
  | "grant"
  | { readonly pane: SettingsPaneId; readonly opens?: (recordId: string) => SettingsAddress }

/** A page of the service provider's own workspace (`/service-provider-workspace/<page>`). */
export type ProviderPageId = "routes" | "fleet" | "tickets" | "activities" | "team" | "settlements"

/**
 * The facts a module's Timeline is drawn from: the first of `start` a record
 * holds, to its `duration` after it or the first of `end`, on its `day` — a
 * typed value or a fact — where its records stand on days. A module naming no
 * day (a scheme runs on many) is drawn whole, with no day to pick.
 */
export type TimelineFacts = {
  start: readonly string[]
  end?: readonly string[]
  duration?: string
  day?: string
}

/**
 * One of the facts a module's rows are read by, drawn as a column of its own:
 * the first of `facts` a record holds (the label's own fact where none are
 * named), or the `part`th value of its `context`, for what no fact says.
 */
export type ContextColumn = {
  label: string
  facts?: readonly string[]
  part?: number
}

export type RichModuleTable = {
  /** Fact columns seeded into view options when the module opens. */
  seededFactColumns: readonly string[]
  /**
   * Facts the table already renders another way (dedicated or derived
   * columns, the title/description cell), so they are never offered again.
   */
  excludedColumnFacts?: ReadonlySet<string>
  /** False when the table has a fixed column set and offers no extra facts. */
  offersFactColumns?: boolean
  /**
   * False when records are worked through their own lifecycle transitions
   * and details view rather than generic row Edit/Delete.
   */
  rowActions?: boolean
  /** The facts the rows may be grouped by besides their status and their fact columns. */
  groupBy?: readonly string[]
  /** The view options list the fact columns as the table draws them, not as chips. */
  columnsShown?: "display"
  /** The list always offers the Timeline, drawn from these facts. */
  timeline?: TimelineFacts
}

/**
 * How a module's list renders: the operator's triage queue of task rows, or
 * the rich record view (a table with configurable fact columns and grouping,
 * list/board/timeline layouts, row-level edit/delete actions). A module
 * naming neither has the standard list.
 */
export type ModuleView = "queue" | RichModuleTable

/**
 * A module's list where it is laid out its own way: Map Planning's map in
 * place of a list, the containers' asset register, the routes' (a star that
 * pins a route day, Project and Area columns), a provider's accounts (Full
 * name, Email, Phone number, Role), the schemes' and the calendars' rows
 * derived from their typed values, and the vehicle plan's timeline.
 */
export type ModuleLayout = "map-planning" | "containers" | "routes" | "accounts" | "schemes" | "calendars" | "allocations"

/** What a record of the module opens as, in place of its details sheet. */
export type ModuleDetails = "scheme-page" | "route-page" | "provider-page" | "ticket-dialog"

/**
 * How the generic form's write is shaped for the module beyond the record it
 * derives: a route's system-issued name and its generation keys, a scheme's
 * draft, edit policy and licence rule, a container's issued name, and an
 * account's name from its parts and its provider's stamps.
 */
export type ModuleWrites = "route" | "scheme" | "container" | "account"

/** The categories the module's filter offers where they are not the default ones. */
export type ModuleFilters = "containers" | "service-providers" | "service-provider-users" | "tickets"

/** How a form shown to a service provider's own account differs from the office's. */
export type ProviderForm = {
  description: string
  /** The fields the account's own scope answers, which the form does not ask. */
  hides: readonly string[]
  /** A field of references the account uploads instead, as its Attachments. */
  uploads?: string
  /** What a create carries that the account's own scope answers, stamped at submit and never asked; the provider itself is stamped from the scope. */
  stamps?: Readonly<Record<string, string>>
  /**
   * The fields picked from the API's names-only fleet options (`GET
   * /fleet/options`) rather than from a module the account's role does not
   * read: the projects its provider holds an award in, the company's vehicle
   * types and waste fractions.
   */
  named?: Readonly<Record<string, "projects" | "vehicleTypes" | "wasteFractions" | "depots">>
  /** The fields picked from another module than the office's: a driver's login from the provider's own team. */
  relations?: Readonly<Record<string, ModuleLocation>>
}

/** How a form's picker offers the module's rows, where it is not every row of the project. */
export type ModulePicked = {
  /** Whether a field of that id is offered the row. */
  offers?: (fieldId: string, record: BusinessRecord) => boolean
  /** The label the row is offered under. */
  label?: (record: BusinessRecord) => string
  /** The name a fact gives the row once picked. */
  named?: (record: BusinessRecord) => string
}

export type ModuleSpec = {
  shown: ModulePlacement
  /** False for a module the form registry holds no schema for: a Settings pane's own forms, or a surface's. */
  form?: false
  /** The service provider's workspace page it is shown on, besides the office's. */
  providerPage?: ProviderPageId
  view?: ModuleView
  layout?: ModuleLayout
  details?: ModuleDetails
  writes?: ModuleWrites
  filters?: ModuleFilters
  /** Its rows are a party's own (a provider's fleet, routes, awards, money): a provider's scope offers its own alone, never the unattributed ones. */
  providerOperated?: true
  providerForm?: ProviderForm
  picked?: ModulePicked
  /** A receive, transfer, reserve, adjust, release or issue appends a movement to its ledger rather than changing the row. */
  movements?: true
  /** What deleting a row of it also does, said in the delete dialog. */
  deletes?: string
  label: string
  title: string
  description: string
  entityLabel: string
  /** The heading of the records' `context` where it is one fact, drawn as one column. */
  contextLabel?: string
  /** The columns the table draws where `context` joins several facts, one for each. A module names these or the label, never both. */
  contextColumns?: readonly ContextColumn[]
  valueLabel: string
  primaryAction: string
  /** The surface of its own a module shown `elsewhere` opens: its workspace offers a link there. */
  deepLink?: string
  /**
   * The page a module is, where its workspace's page does not show it:
   * Improve's Performance is the Dashboard (`/performance`) and its Imports
   * `/improve/imports`. An address naming the module opens that page.
   */
  page?: string
  /**
   * False for a module no API read backs yet, whose records are the
   * prototype's alone: on the Pilot its address says it is not available yet
   * and no record links to it; fixture mode shows its records as before.
   */
  onApi?: false
  /** A preview of its form opens that surface once it is ready (the citizen portal's); any other preview stays where it was asked. */
  previewOpens?: "deepLink"
  /** The fixture records of a module still on the browser's path; a switched module has none. */
  records?: BusinessRecord[]
  lifecycle: string[]
  rules: string[]
}

/** Where a workspace's page is: Configure has none, its modules being Settings'. */
export type WorkspacePath<W extends WorkspaceId> = W extends "configure" ? { readonly path?: undefined } : { readonly path: string }

export type WorkspaceSpec<W extends WorkspaceKey> = {
  label: string
  description: string
  /** The other pages that show the workspace, besides its own (`/routes` opens Route Studio on its routes). */
  alsoAt?: readonly string[]
  modules: { readonly [Module in ModuleIdOf<W>]: ModuleSpec }
} & WorkspacePath<W>

export function workspaceSpec<W extends WorkspaceKey>(id: W, spec: WorkspaceSpec<W>): WorkspaceSpec<W> & { id: W } {
  return { id, ...spec }
}
