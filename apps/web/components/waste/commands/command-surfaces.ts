// The command surfaces (Issue #181): how a module switched onto the API is
// operated on the Pilot beyond its own create and edit forms. A status the
// wire moves only by command (a container's asset state, an allocation's
// status) is never an edit, so the module's rows offer their commands here —
// in their details, through the store's `sendCommand` — and a module whose
// create is a command of its own, or which the wire only reads, says so in
// place of the primary action its fixture form had.
//
// The workspace consults this registry in four places — the primary action,
// the details' actions, `whileShown`, mounted beside the module's table
// while the module is shown on the Pilot, for what a module does on its own
// while a person watches it (the service areas' read), and `list`, which of
// the module's records are its rows and how they are filtered: the shape a
// module of two shapes lists (#185: the price rows, never their lists), the
// toolbar's categories read off a row for the person looking, and the filters
// the module opens with (#147: tickets list the open ones first) — and only
// while the adapter is configured and the
// module is switched (`commandSurfaceFor`): fixture mode never reaches it,
// and the fixture forms and filters stand exactly as before. A later slice
// adds its module here rather than another branch in business-workspace.tsx;
// every key is a switched module's (`SwitchedModuleKey`, its adapter's key in
// lib/api/records/modules.ts).
import type { ComponentType } from "react"

import { mayTake, type Grants, type ModuleAction } from "@/lib/modules/grants"
import type { BusinessRecord, ModuleLocation, WorkspaceId } from "@/lib/data/business-modules"
import { lazyComponent, type Preloadable } from "@/components/platform/lazy-component"
import type { PrimarySurfaceProps, RowSurfaceProps } from "@/components/platform/surface-props"
import { moduleKeyOf } from "@/lib/modules/keys"
import { isServerBacked, type SwitchedModuleKey } from "@/lib/api/records/modules"
import { ALERT_LIST_INITIAL, alertListReaders } from "@/lib/data/alerts"
import { applicationCorrectable } from "@/lib/data/applications"
import { inspectionOpen } from "@/lib/data/inspections"
import { isTeamMember } from "@/lib/data/provider-workspace"
import { TICKET_LIST_INITIAL, ticketListReaders } from "@/lib/data/tickets"
import { emptyBusinessFilters, matchesBusinessFilters, singleFilterValue, type BusinessFilters, type FilterValueReaders } from "@/lib/prototype/business-filters"

import { BILLING_LIST, EVENTS_LIST, INVOICES_LIST, PAYMENTS_LIST, PRICE_ROWS_LIST } from "./commercial-lists"
import { PRICE_ROWS_PRIMARY_ACTIONS, ROUTES_PRIMARY_ACTIONS } from "./primary-actions"
import { PROVIDER_PRICES_LIST, SCALE_HOUSE_LIST, SERVICE_AREAS_LIST, SETTLEMENTS_LIST, WEIGHBRIDGE_LIST, WEIGHTS_LIST } from "./provider-money-lists"

// Each surface is loaded when it is drawn, or when the workspace asks ahead for the open module's (`preload`): the registry is read on every page, and one module's dialogs are no other's to download.
const AlertCommandsSurface = lazyComponent(() => import("@/components/tickets/resolution-surfaces").then((surfaces) => surfaces.AlertCommandsSurface))
const NewTicketSurface = lazyComponent(() => import("@/components/tickets/resolution-surfaces").then((surfaces) => surfaces.NewTicketSurface))
const RaiseAlertSurface = lazyComponent(() => import("@/components/tickets/resolution-surfaces").then((surfaces) => surfaces.RaiseAlertSurface))
const AgreementCommandsSurface = lazyComponent(() => import("./agreement-surfaces").then((surfaces) => surfaces.AgreementCommandsSurface))
const ActivityCommandsSurface = lazyComponent(() => import("./activity-surfaces").then((surfaces) => surfaces.ActivityCommandsSurface))
const LogActivitySurface = lazyComponent(() => import("./activity-surfaces").then((surfaces) => surfaces.LogActivitySurface))
const ApplicationCommandsSurface = lazyComponent(() => import("./application-surfaces").then((surfaces) => surfaces.ApplicationCommandsSurface))
const BookBulkySurface = lazyComponent(() => import("./bulky-surfaces").then((surfaces) => surfaces.BookBulkySurface))
const BulkyBookingCommandsSurface = lazyComponent(() => import("./bulky-surfaces").then((surfaces) => surfaces.BulkyBookingCommandsSurface))
const AllocateSurface = lazyComponent(() => import("./allocation-surfaces").then((surfaces) => surfaces.AllocateSurface))
const AllocationCommandsSurface = lazyComponent(() => import("./allocation-surfaces").then((surfaces) => surfaces.AllocationCommandsSurface))
const DriverAbsenceSurface = lazyComponent(() => import("./availability-surfaces").then((surfaces) => surfaces.DriverAbsenceSurface))
const VehicleRowSurface = lazyComponent(() => import("./compartment-surfaces").then((surfaces) => surfaces.VehicleRowSurface))
const AddManualEventSurface = lazyComponent(() => import("./billing-surfaces").then((surfaces) => surfaces.AddManualEventSurface))
const BillingRunSurface = lazyComponent(() => import("./billing-surfaces").then((surfaces) => surfaces.BillingRunSurface))
const EventCommandsSurface = lazyComponent(() => import("./billing-surfaces").then((surfaces) => surfaces.EventCommandsSurface))
const InvoiceSurface = lazyComponent(() => import("./billing-surfaces").then((surfaces) => surfaces.InvoiceSurface))
const RunBillingSurface = lazyComponent(() => import("./billing-surfaces").then((surfaces) => surfaces.RunBillingSurface))
const AddContainerSurface = lazyComponent(() => import("./container-surfaces").then((surfaces) => surfaces.AddContainerSurface))
const ContainerCommandsSurface = lazyComponent(() => import("./container-surfaces").then((surfaces) => surfaces.ContainerCommandsSurface))
const CustomerCommandsSurface = lazyComponent(() => import("./customer-surfaces").then((surfaces) => surfaces.CustomerCommandsSurface))
const PaymentCommandsSurface = lazyComponent(() => import("./payment-surfaces").then((surfaces) => surfaces.PaymentCommandsSurface))
const PaymentsPrimarySurface = lazyComponent(() => import("./payment-surfaces").then((surfaces) => surfaces.PaymentsPrimarySurface))
const AddPropertyGroupSurface = lazyComponent(() => import("./place-surfaces").then((surfaces) => surfaces.AddPropertyGroupSurface))
const AddPropertySurface = lazyComponent(() => import("./place-surfaces").then((surfaces) => surfaces.AddPropertySurface))
const AddSharedPointSurface = lazyComponent(() => import("./place-surfaces").then((surfaces) => surfaces.AddSharedPointSurface))
const PropertyCommandsSurface = lazyComponent(() => import("./place-surfaces").then((surfaces) => surfaces.PropertyCommandsSurface))
const PropertyGroupCommandsSurface = lazyComponent(() => import("./place-surfaces").then((surfaces) => surfaces.PropertyGroupCommandsSurface))
const SharedPointCommandsSurface = lazyComponent(() => import("./place-surfaces").then((surfaces) => surfaces.SharedPointCommandsSurface))
const PriceRowCommandsSurface = lazyComponent(() => import("./pricing-surfaces").then((surfaces) => surfaces.PriceRowCommandsSurface))
const PriceRowsPrimarySurface = lazyComponent(() => import("./pricing-surfaces").then((surfaces) => surfaces.PriceRowsPrimarySurface))
const ProductCommandsSurface = lazyComponent(() => import("./pricing-surfaces").then((surfaces) => surfaces.ProductCommandsSurface))
const ProductsPrimarySurface = lazyComponent(() => import("./pricing-surfaces").then((surfaces) => surfaces.ProductsPrimarySurface))
const CreateServiceAreaSurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.CreateServiceAreaSurface))
const OpenSettlementSurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.OpenSettlementSurface))
const ProviderPriceCommandsSurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.ProviderPriceCommandsSurface))
const ProviderPricesPrimarySurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.ProviderPricesPrimarySurface))
const RecordUnloadSurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.RecordUnloadSurface))
const ServiceAreaCommandsSurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.ServiceAreaCommandsSurface))
const ServiceAreasRead = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.ServiceAreasRead))
const SettlementSurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.SettlementSurface))
const WeightReviewSurface = lazyComponent(() => import("./provider-money-surfaces").then((surfaces) => surfaces.WeightReviewSurface))
const InspectionSurface = lazyComponent(() => import("./inspection-surfaces").then((surfaces) => surfaces.InspectionSurface))
const ProposeRightSizingSurface = lazyComponent(() => import("./right-sizing-surfaces").then((surfaces) => surfaces.ProposeRightSizingSurface))
const RightSizingSurface = lazyComponent(() => import("./right-sizing-surfaces").then((surfaces) => surfaces.RightSizingSurface))
const SalesPrimarySurface = lazyComponent(() => import("./sales-surfaces").then((surfaces) => surfaces.SalesPrimarySurface))
const SalesRowSurface = lazyComponent(() => import("./sales-surfaces").then((surfaces) => surfaces.SalesRowSurface))
const ScaleHousePrimarySurface = lazyComponent(() => import("./scale-house-surfaces").then((surfaces) => surfaces.ScaleHousePrimarySurface))
const ScaleHouseRowSurface = lazyComponent(() => import("./scale-house-surfaces").then((surfaces) => surfaces.ScaleHouseRowSurface))
const SensorPairingSurface = lazyComponent(() => import("./sensor-surfaces").then((surfaces) => surfaces.SensorPairingSurface))
const InviteTeamMemberSurface = lazyComponent(() => import("./team-surfaces").then((surfaces) => surfaces.InviteTeamMemberSurface))
const TeamMemberCommandsSurface = lazyComponent(() => import("./team-surfaces").then((surfaces) => surfaces.TeamMemberCommandsSurface))
const PickupCommandsSurface = lazyComponent(() => import("./route-surfaces").then((surfaces) => surfaces.PickupCommandsSurface))
const RouteCommandsSurface = lazyComponent(() => import("./route-surfaces").then((surfaces) => surfaces.RouteCommandsSurface))
const RoutesPrimarySurface = lazyComponent(() => import("./route-surfaces").then((surfaces) => surfaces.RoutesPrimarySurface))
const WarehouseStockSurface = lazyComponent(() => import("./stock-surfaces").then((surfaces) => surfaces.WarehouseStockSurface))
const BaleSurface = lazyComponent(() => import("./commodity-surfaces").then((surfaces) => surfaces.BaleSurface))
const SalesContractSurface = lazyComponent(() => import("./commodity-surfaces").then((surfaces) => surfaces.SalesContractSurface))
const TransferStationSurface = lazyComponent(() => import("./haul-out-surfaces").then((surfaces) => surfaces.TransferStationSurface))
const WeighbridgeTicketSurface = lazyComponent(() => import("./weighbridge-surfaces").then((surfaces) => surfaces.WeighbridgeTicketSurface))

export type CommandSurface = {
  /**
   * What stands in for the module's primary action on the Pilot: its own
   * create form (`"form"`, the create going through the adapter as ever), a
   * dialog of the module's own, or nothing, for a module the wire only reads.
   * A dialog of the module's own is offered with its grants alone — the
   * create unless `primaryActions` names others — whatever the fixture form
   * (#186: Settlements' is disabled); the form, where the module's fixture
   * form offers one (`primaryOf`).
   */
  primary: "form" | Preloadable<PrimarySurfaceProps> | null
  /**
   * The actions a dialog of the module's own holds where not all are its
   * create, each the grant its API route checks: the dialog stands where any
   * is held, and shows each action under its own (`primaryGranted`).
   */
  primaryActions?: readonly ModuleAction[]
  /** The row's commands, and what they read (a ledger, a history), in its details. */
  rowActions?: Preloadable<RowSurfaceProps>
  /**
   * Whether the row keeps the generic Edit beside its surface: a surface
   * changes the row otherwise, so the workspace offers no Edit (#179). The
   * fleet's (O6 of #290) add what the row is away for and change nothing the
   * form holds. A rule keeps it for the rows it holds for alone, offered in
   * the row's details, where the row is known (M7 of #293: an Application
   * while undecided, `genericEditOffered`).
   */
  genericEdit?: true | ((record: BusinessRecord) => boolean)
  /** Mounted beside the module's table while the module is shown, rendering nothing itself: the service areas' read. */
  whileShown?: ComponentType
  /** Which of the module's records are its rows on the Pilot, and how they are filtered, in place of the workspace's own per-module matching. */
  list?: ModuleList
}

/** Who is looking at a list: the account `/me` answered, null until it has — what a reader that says "Mine" compares with. */
export type ListViewer = { accountId: string | null }

/**
 * A module's list on the Pilot. `readers` are its toolbar's categories, in
 * the order offered, each reading a row's values for the person looking —
 * the popover offers them and the rows are matched through them, so the two
 * never disagree. `initial` is what the module opens with, applied when it
 * becomes the active module and never again while it stays so: a filter the
 * person changed is theirs, whatever loads after. `shows` scopes the
 * module's rows: where a module holds records of two shapes, the one it
 * lists — the price rows, never the price lists they are filed under (#185)
 * — before any filter, so the count, the filter values and the column
 * options are that shape's alone; one column set over two shapes reads
 * neither. `first` names, through the same readers, the rows a work queue
 * lists ahead of the rest in its default order — what still waits for the
 * office — so the queue opens on every row with the waiting ones on top
 * rather than filtered to them.
 */
export type ModuleList = {
  readers: (viewer: ListViewer) => FilterValueReaders
  initial: Partial<BusinessFilters>
  shows?: (record: BusinessRecord) => boolean
  first?: Partial<BusinessFilters>
}

/** The rows in their default order with the ones `first` names ahead, each side in the order it came: as they came where the list names none. */
export function waitingFirst(rows: BusinessRecord[], list: ModuleList | undefined, readers: FilterValueReaders | undefined): BusinessRecord[] {
  if (list?.first === undefined || readers === undefined) return rows
  const filters = { ...emptyBusinessFilters, ...list.first }
  const waiting = rows.filter((record) => matchesBusinessFilters(record, filters, readers))
  return waiting.length === 0 || waiting.length === rows.length ? rows : [...waiting, ...rows.filter((record) => !waiting.includes(record))]
}

/** Whether a record is one of a module's rows on the Pilot: every record, unless its list says which (`shows`); the workspace scopes the module by it before any filter. */
export function listShows(list: ModuleList | undefined, record: BusinessRecord): boolean {
  return list?.shows?.(record) ?? true
}

export function genericEditOffered(surface: CommandSurface | undefined, record: BusinessRecord | null | undefined): boolean {
  if (surface?.genericEdit === true) return true
  return typeof surface?.genericEdit === "function" && record != null && surface.genericEdit(record)
}

/**
 * Whether a module keeps the generic Edit for some of its rows, offered in a
 * row's details where the surface's rule reads the row (M7 of #293): with a
 * form that writes and the edit grant, whatever its list draws. A module with
 * no rich table has no row menu, yet its details edit the rows the rule keeps
 * (an open inspection, an undecided application).
 */
export function someRowsEditable(surface: CommandSurface | undefined, formWrites: boolean, granted: boolean): boolean {
  return formWrites && granted && typeof surface?.genericEdit === "function"
}

export function primaryGranted(surface: CommandSurface | undefined, module: ModuleLocation, grants: Grants | null): boolean {
  return (surface?.primaryActions ?? [{ module, action: "create" }]).some((action) => mayTake(grants, action))
}

export function primaryOf(surface: CommandSurface | undefined, granted: boolean, formOffered: boolean): "surface" | "form" | null {
  if (!granted) return null
  if (surface !== undefined && surface.primary !== "form") return surface.primary === null ? null : "surface"
  return formOffered ? "form" : null
}

export function initialFiltersOf(surface: CommandSurface | undefined): BusinessFilters {
  return { ...emptyBusinessFilters, ...surface?.list?.initial }
}

const fact = (key: string) => (record: BusinessRecord) => singleFilterValue(record.facts[key])

/** The leads and the quotations in one list: filtered by their kind, their status, and a lead's source. */
const SALES_LIST: ModuleList = {
  readers: (): FilterValueReaders => ({ kinds: fact("Kind"), statuses: (record) => [record.status], sources: fact("Source") }),
  initial: {},
}

const TEAM_LIST: ModuleList = {
  shows: isTeamMember,
  readers: (): FilterValueReaders => ({ statuses: (record) => [record.status], roles: (record) => singleFilterValue(record.facts.Roles) }),
  initial: {},
}

/** The surfaces as given, each under a switched module's key: a surface for a module still on fixtures is a compile error. */
function surfacesOf<Key extends SwitchedModuleKey>(surfaces: { readonly [K in Key]: CommandSurface }): { readonly [K in Key]: CommandSurface } {
  return surfaces
}

export const COMMAND_SURFACES = surfacesOf({
  // Slice 5b (#181): the identity by its own form, the lifecycle by command.
  "resources.containers": { primary: AddContainerSurface, rowActions: ContainerCommandsSurface },
  // The ledger is read-only on the wire: a movement is a container's command.
  "resources.inventory": { primary: null },
  // O30 of #290: a warehouse by its own form as before, and its stock against its minimums in its details.
  "resources.warehouses": { primary: "form", rowActions: WarehouseStockSurface, genericEdit: true },
  // O26 of #290: a sensor by its own form, corrected and retired by Edit, its pairings and readings in its details.
  "resources.sensors": { primary: "form", rowActions: SensorPairingSurface, genericEdit: true },
  // A transfer station's stock and loads (M17 of #293); a depot and any other station show none.
  "resources.depots": { primary: "form", rowActions: TransferStationSurface, genericEdit: true },
  // M25 of #293: a bale pressed by its own form, re-weighed and moved by Edit while it stands, voided in its details.
  "resources.bales": { primary: "form", rowActions: BaleSurface, genericEdit: (record) => record.submittedValues?.status === "in-stock" },
  "fleet.vehicle-planning": { primary: AllocateSurface, rowActions: AllocationCommandsSurface },
  // O6 of #290: a driver's absences and a vehicle's periods out of use, in the row's details; the row itself by its own form as before.
  "fleet.drivers": { primary: "form", rowActions: DriverAbsenceSurface, genericEdit: true },
  "fleet.vehicles": { primary: "form", rowActions: VehicleRowSurface, genericEdit: true },
  // Slice 9b (#184): each place by its own form, its set replaced whole by its Edit; the status by the lifecycle's actions.
  "customers.properties": { primary: AddPropertySurface, rowActions: PropertyCommandsSurface },
  "customers.groups": { primary: AddPropertyGroupSurface, rowActions: PropertyGroupCommandsSurface },
  "customers.shared": { primary: AddSharedPointSurface, rowActions: SharedPointCommandsSurface },
  // Slice 10 of #291: an agreement and a subscription by their forms, as ever; their lifecycle — a termination, a change of service, a pause — by command.
  "customers.agreements": { primary: "form", rowActions: AgreementCommandsSurface },
  // M7 of #293: an Application recorded and corrected by its own form while undecided, moved by its commands, its Decisions and letter in its details.
  "customers.applications": { primary: "form", rowActions: ApplicationCommandsSurface, genericEdit: applicationCorrectable },
  // #474: an Activity opened by its side's own form, closed by its commands and corrected by its own form while open; the registry's form stays disabled.
  "service-providers.activities": { primary: LogActivitySurface, rowActions: ActivityCommandsSurface },
  // Slice 6 (#179): generation writes routes and their stops; a route and a
  // stop move by their commands. A route's
  // details are these, not the fixture route page. #111: New route makes the
  // office's ad-hoc route, and a route's Add stop the office's stop, so the
  // stops still have no create of their own. O5 of #290: Dispatch day stands
  // beside New route, a project's day of routes dispatched in one request.
  "route-studio.routes": { primary: RoutesPrimarySurface, primaryActions: Object.values(ROUTES_PRIMARY_ACTIONS), rowActions: RouteCommandsSurface },
  "route-studio.pickups": { primary: null, rowActions: PickupCommandsSurface },
  // O11 of #290: a bulky collection booked by its own dialog, its days read from the place's schedule; a booked one routed onto a route of its day or cancelled.
  "operate.bulky-bookings": { primary: BookBulkySurface, rowActions: BulkyBookingCommandsSurface },
  // M23 of #293: an inspection recorded by the module's form, its photos added and Close in its details; corrected by the generic Edit while open.
  "operate.inspections": { primary: "form", rowActions: InspectionSurface, genericEdit: inspectionOpen },
  // M23b of #293: proposals the run makes, Propose now the primary; approved or dismissed in their details.
  "customers.right-sizing": { primary: ProposeRightSizingSurface, rowActions: RightSizingSurface },
  // M9 of #293: a lead and a quotation each by its own dialog — New lead the primary, New quotation beside it — and moved, corrected and quoted in their details; the list filters the two kinds by their Kind.
  "customers.sales": { primary: SalesPrimarySurface, rowActions: SalesRowSurface, list: SALES_LIST },
  // Slice 8 (#182, #147): a ticket opened by the office's own form and worked
  // in its own details (LiveTicketDetailsDialog), the list opening on the open
  // ones; an alert raised by hand and moved by its commands, the queue
  // opening on what still needs attention.
  "operate.tickets": { primary: NewTicketSurface, list: { readers: ({ accountId }) => ticketListReaders(accountId), initial: {}, first: TICKET_LIST_INITIAL } },
  "operate.exceptions": { primary: RaiseAlertSurface, rowActions: AlertCommandsSurface, list: { readers: alertListReaders, initial: {}, first: ALERT_LIST_INITIAL } },
  // Slice 10 (#185): a product is made in Settings, so both pricing modules'
  // primary is Add price, the price rows' with Explain price beside it; an
  // event moves by its two commands; a run is previewed before it runs; an
  // invoice is read and credited, never edited.
  "commercial.products": { primary: ProductsPrimarySurface, rowActions: ProductCommandsSurface },
  "commercial.price-rows": { primary: PriceRowsPrimarySurface, primaryActions: Object.values(PRICE_ROWS_PRIMARY_ACTIONS), rowActions: PriceRowCommandsSurface, list: PRICE_ROWS_LIST },
  "commercial.events": { primary: AddManualEventSurface, rowActions: EventCommandsSurface, list: EVENTS_LIST },
  "commercial.billing": { primary: RunBillingSurface, rowActions: BillingRunSurface, list: BILLING_LIST },
  "commercial.invoices": { primary: null, rowActions: InvoiceSurface, list: INVOICES_LIST },
  // Slice 6 (#291 C6): a payment registered by hand or a bank statement's
  // lines imported; a payment matched and its match undone in its details,
  // never edited. A customer's details offer its statement beside its Edit.
  "commercial.payments": { primary: PaymentsPrimarySurface, rowActions: PaymentCommandsSurface, list: PAYMENTS_LIST },
  "customers.contacts": { primary: "form", rowActions: CustomerCommandsSurface, genericEdit: true },
  // Slice 11 (#186): an award by its own form, its assignments in its
  // details; a price's fee moved by Apply index alone; a settlement by the
  // commands its status moves by; an unload by its reviews, the desk's queue
  // first. Weights are written by the Driver App, never the office. The
  // awards are read again where their assignments are listed or picked: an
  // award the map or the provider page made has its first assignment on the
  // server alone.
  "service-providers.service-areas": { primary: CreateServiceAreaSurface, rowActions: ServiceAreaCommandsSurface, list: SERVICE_AREAS_LIST, whileShown: ServiceAreasRead },
  "commercial.service-provider-prices": { primary: ProviderPricesPrimarySurface, rowActions: ProviderPriceCommandsSurface, list: PROVIDER_PRICES_LIST, whileShown: ServiceAreasRead },
  "commercial.settlements": { primary: OpenSettlementSurface, rowActions: SettlementSurface, list: SETTLEMENTS_LIST, whileShown: ServiceAreasRead },
  "route-studio.weights": { primary: RecordUnloadSurface, rowActions: WeightReviewSurface, list: WEIGHTS_LIST },
  // A weighbridge's tickets (O27 of #290): sent by the weighbridge, never made by the office; an unmatched one matched or dismissed in its details, the queue first.
  // M25 of #293: a contract by its own form, its kilograms, terms and end by Edit while open, its price change and cancel in its details.
  "commercial.sales-contracts": { primary: "form", rowActions: SalesContractSurface, genericEdit: (record) => record.submittedValues?.status === "open" },
  "route-studio.weighbridge": { primary: null, rowActions: WeighbridgeTicketSurface, list: WEIGHBRIDGE_LIST },
  // The scale house (M16a of #293): Weigh in and Register tare at the window; a ticket weighed out or voided, a tare re-weighed or retired, in its details.
  "operate.scale-house": { primary: ScaleHousePrimarySurface, rowActions: ScaleHouseRowSurface, list: SCALE_HOUSE_LIST },
  // #291 C24: a provider's team invited through its own dialog on a provider's role, a member switched off and on in its details; the module lists the accounts, never the roles it reads beside them.
  "service-providers.service-provider-workspace": { primary: InviteTeamMemberSurface, rowActions: TeamMemberCommandsSurface, list: TEAM_LIST },
})

const surfaceByKey: ReadonlyMap<string, CommandSurface> = new Map(Object.entries(COMMAND_SURFACES))

/** The module's surface while the adapter is configured and the module switched; undefined otherwise, and always in fixture mode. */
export function commandSurfaceFor(workspaceId: WorkspaceId, moduleId: string): CommandSurface | undefined {
  if (!isServerBacked(workspaceId, moduleId)) return undefined
  return surfaceByKey.get(moduleKeyOf(workspaceId, moduleId))
}
