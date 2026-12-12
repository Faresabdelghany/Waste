// The permission vocabulary: every surface a role can be granted something on,
// and the four things it can be granted. One `workspace.module` key per row of
// the prototype's permission matrix (Settings → Users, Roles & Teams), which is
// the ten workspaces of the sidebar and their modules; the standalone Control
// Center workspace is left out because Configure already carries a Control
// Center module — one row per surface, not one per route alias.
//
// The list lives here, not in the web and not in the database: `role_grant`
// stores `module_key` as text and the contracts' `z.enum(MODULE_KEYS)` is what
// checks it at the API boundary (Issue #70), so adding a module changes no
// constraint. It does need a migration for the companies already made: their
// system roles hold only the grants they were seeded with, so a module a
// charter (system-roles.ts) names reaches them through
// `systemRoleGrantsOf` (packages/db/src/sql/system-role-grants.ts), as
// migration 0126 did. The web's module manifest (apps/web/lib/modules)
// specifies each of these keys exactly once, by its workspace: a key added here
// is a compile error there until the web places it, and one the web places
// that is not named here is one too.

/** Every `workspace.module` key a grant can name, in sidebar order. */
export const MODULE_KEYS = [
  // Tickets
  "operate.tickets",
  // Bulky Bookings (O11 of #290): a customer's bulky items booked onto a collection day of their area, routed as a stop.
  "operate.bulky-bookings",
  "operate.exceptions",
  "operate.driver-app",
  // The recycling centres' visit ledger and the attendant's check-in (M4 of #293).
  "operate.site-visits",
  // The scale house's window: the tare register and the tickets weighed at our own sites (M16a of #293).
  "operate.scale-house",
  // An inspector's visits to containers and properties, with findings and photos (M23 of #293).
  "operate.inspections",
  // Map Planning
  "plan.map-planning",
  // Route Studio
  "route-studio.live",
  "route-studio.schemes",
  "route-studio.routes",
  "route-studio.pickups",
  "route-studio.weights",
  // A weighbridge's tickets read automatically and matched to routes (O27 of #290).
  "route-studio.weighbridge",
  // Fleet
  "fleet.vehicles",
  "fleet.drivers",
  "fleet.vehicle-planning",
  // Customers
  "customers.properties",
  "customers.groups",
  "customers.shared",
  "customers.contacts",
  "customers.agreements",
  // A customer's Applications and the office's Decisions on them (M7 of #293).
  "customers.applications",
  "customers.citizen-portal",
  // The register of plates and cards a recycling centre admits by (M4 of #293).
  "customers.site-access",
  // Right-sizing proposals (M23 of #293): a subscription's container a size down or up from its fill estimates, approved by the office into a subscription change.
  "customers.right-sizing",
  // The sales pipeline (M9 of #293): Leads, their activities, and the Quotations whose acceptance makes a Customer, an Agreement and Subscriptions.
  "customers.sales",
  // Assets & Inventory
  "resources.containers",
  "resources.inventory",
  "resources.warehouses",
  "resources.depots",
  "resources.drop-off-points",
  // The fill-level Sensors, their pairings with containers and the readings they send (O26 of #290).
  "resources.sensors",
  // Bales pressed at a sorting facility and the commodity stock they add up to (M25 of #293).
  "resources.bales",
  // Service providers
  "service-providers.service-providers",
  "service-providers.service-areas",
  "service-providers.activities",
  "service-providers.service-provider-workspace",
  // Price Engine
  "commercial.products",
  "commercial.price-rows",
  "commercial.service-provider-prices",
  "commercial.settlements",
  "commercial.events",
  "commercial.billing",
  "commercial.invoices",
  // The payments an invoice is paid by (#291 C6): registered, imported from a bank file and matched.
  "commercial.payments",
  // A commodity Grade sold to a buyer over a period at a price per tonne (M25 of #293).
  "commercial.sales-contracts",
  // Dashboard
  "improve.intelligence",
  "improve.autopilot",
  "improve.imports",
  "improve.performance",
  // Configure
  "configure.organization",
  "configure.access",
  "configure.master",
  "configure.areas",
  "configure.templates",
  "configure.finance",
  "configure.integrations",
  "configure.portals",
  "configure.control-center",
  "configure.calendars",
] as const

export type ModuleKey = (typeof MODULE_KEYS)[number]

/** The workspace half of a module key. Read off the keys themselves, so the two can never disagree. */
export type WorkspaceKey = ModuleKey extends `${infer Workspace}.${string}` ? Workspace : never

/**
 * The workspaces the keys name, in the order they first appear. Derived, so a
 * workspace exists exactly as long as it has a module; the cast is safe because
 * every key is a literal of the form above.
 */
export const WORKSPACE_KEYS: readonly WorkspaceKey[] = [
  ...new Set(MODULE_KEYS.map((key) => key.slice(0, key.indexOf(".")) as WorkspaceKey)),
]

/** The workspace's own module keys, in sidebar order: what a workspace-wide grant expands to. */
export function modulesOf(workspace: WorkspaceKey): ModuleKey[] {
  const prefix = `${workspace}.`
  return MODULE_KEYS.filter((key) => key.startsWith(prefix))
}

/** What a grant allows on a module. `view` is implied by the other three (grants.ts). */
export const ACTIONS = ["view", "edit", "create", "delete"] as const

export type Action = (typeof ACTIONS)[number]
