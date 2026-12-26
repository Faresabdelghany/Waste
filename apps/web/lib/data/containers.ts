// The container's forms on the Pilot (Issue #181, slice 5b of #81): what the
// Containers module offers once it reads the API — the create and edit form
// of the identity the wire carries, and one dialog per command of the
// container's lifecycle — for the command surfaces
// (components/waste/commands/container-surfaces.tsx) to render. Fixture mode
// keeps the registry's Add container form and its asset sheet untouched.
//
// Every field id here is a key the adapter reads (lib/api/records/
// containers.ts): the form's values go onto the record as its typed values,
// or into a command's input, and `toBody` makes the contract's body of them.
// lib/data/__tests__/container-forms.test.ts holds the two together through
// the adapter itself, so a renamed field cannot quietly send nothing.
//
// Relations name another module's row by web id: the project
// (configure.organization), the container type, the fraction and the
// frequency (master data, filtered by kind in the dialog), the warehouse
// (resources.warehouses, slice 5a), and the subscription (customers.
// agreements, slice 9a), offered with the place it is delivered at (#184),
// since that is where the container will serve; the API's 409 says when the
// place is not served (#79).
import { MOVEMENT_SHAPES } from "@waste/domain/resources/asset-state"
import { ADJUSTMENT_TARGETS, ASSET_STATUSES, STOCK_PLACES, type AssetStatus, type StockMovementKind, type StockPlaceKind } from "@waste/domain/resources/vocabulary"
import { CONTAINER_OWNERSHIPS } from "@waste/domain/registry/vocabulary"

import { moduleAt } from "@/lib/modules/keys"
import { statusToken } from "@/lib/records/fields"

import { AGREEMENTS_MODULE } from "./agreements"
import { type BusinessRecord } from "./business-modules"
import type { BusinessFormField, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import { MASTER_DATA_MODULE } from "./master-data"
import { NO_FITTING_SUBSCRIPTION, NO_SERVING_POINT, NO_STOCKING_WAREHOUSE, SERVING_POINTS, STOCKING_WAREHOUSES } from "./referable"

export const ORGANISATION_MODULE = moduleAt("configure.organization")
export const WAREHOUSES_MODULE = moduleAt("resources.warehouses")
export const CONTAINERS_MODULE = moduleAt("resources.containers")

/**
 * The container's commands as the dialogs offer them, in the ledger's order: into stock, into service, on under another
 * subscription where it stands (#771, no movement), back, between places, out, and the correction door.
 */
export const CONTAINER_COMMANDS_OFFERED = ["receive", "issue", "moveSubscription", "return", "transfer", "decommission", "adjust"] as const
export type OfferedContainerCommand = (typeof CONTAINER_COMMANDS_OFFERED)[number]

/** The command that moves a container to another subscription where it stands (#771): no Stock Movement, so offered in service alone. */
export const MOVE_SUBSCRIPTION = "moveSubscription" satisfies OfferedContainerCommand

/** What a container with no Stock Movement yet reads as: it has no asset state. */
export const NO_STOCK_RECORD = "No stock movement"

/**
 * What a container's row says under Address: its place's address, else where
 * it serves (a place not located yet), else where the ledger has it — its
 * asset state and warehouse, nothing before its first movement, which its
 * status says — and only a row with none of these, a fixture's, its own
 * context line, which is its type and project on the Pilot.
 */
export function containerAddress(record: Pick<BusinessRecord, "facts" | "context">): string {
  const place = record.facts.Address ?? record.facts["Serves at"]
  if (place !== undefined && place !== "") return place
  const state = record.facts["Asset state"]
  if (state === undefined) return record.context
  if (state === NO_STOCK_RECORD) return "—"
  const warehouse = record.facts.Warehouse
  return warehouse === undefined ? state : `${state} · ${warehouse}`
}

/** The Stock Movement each command appends; a move to another subscription appends none. */
const MOVEMENT_OF: Readonly<Record<Exclude<OfferedContainerCommand, typeof MOVE_SUBSCRIPTION>, StockMovementKind>> = { receive: "receipt", issue: "issue", return: "return", transfer: "transfer", decommission: "decommission", adjust: "adjustment" }

/** Where a container stands in each asset state, the place its next movement leaves from; with no stock record it has yet to come from its supplier. */
const PLACE_OF: Readonly<Record<AssetStatus, StockPlaceKind>> = { "in-warehouse": "warehouse", "in-maintenance": "maintenance", "in-service": "service", retired: "scrap" }

/**
 * The commands a container's asset state takes, by the movement shapes the
 * API and the database hold it to (`MOVEMENT_SHAPES`): no Issue before it is
 * received, no second Receive, no Return out of a warehouse, and a move to
 * another subscription only in service. A state this
 * does not know offers every command, and the API decides.
 */
export function containerCommandsTaken(assetStatus: string): readonly OfferedContainerCommand[] {
  const token = statusToken(assetStatus)
  const from: StockPlaceKind | undefined = token === statusToken(NO_STOCK_RECORD) ? "supplier" : (ASSET_STATUSES as readonly string[]).includes(token) ? PLACE_OF[token as AssetStatus] : undefined
  if (from === undefined) return CONTAINER_COMMANDS_OFFERED
  return CONTAINER_COMMANDS_OFFERED.filter((name) => (name === MOVE_SUBSCRIPTION ? from === "service" : MOVEMENT_SHAPES[MOVEMENT_OF[name]].from.includes(from)))
}

/** How a form and a fact spell an ownership, as the fixtures do. */
export const OWNERSHIP_LABELS: Readonly<Record<(typeof CONTAINER_OWNERSHIPS)[number], string>> = { company: "Company owned", customer: "Customer owned", unrecorded: "Unrecorded" }
const PLACE_LABELS: Readonly<Record<(typeof ADJUSTMENT_TARGETS)[number], string>> = { warehouse: "Warehouse", maintenance: "Maintenance at the warehouse", scrap: "Scrap" }

const IDENTITY_FIELDS: readonly BusinessFormField[] = [
  { id: "projectId", label: "Operating project", type: "select", required: true, relation: ORGANISATION_MODULE },
  { id: "containerId", label: "Container ID", type: "text", required: true, placeholder: "BIN-82014", description: "What a person reads off the bin; unique across the company." },
  { id: "barcode", label: "Barcode", type: "text" },
  { id: "rfid", label: "RFID", type: "text" },
  { id: "serialNumber", label: "Serial number", type: "text" },
  { id: "containerType", label: "Container type", type: "select", required: true, relation: MASTER_DATA_MODULE },
  { id: "ownership", label: "Ownership", type: "select", required: true, defaultValue: "company", options: CONTAINER_OWNERSHIPS.map((value) => ({ value, label: OWNERSHIP_LABELS[value] })) },
  { id: "description", label: "Notes", type: "textarea" },
]

/** The create form: the identity the wire carries. Where it serves and where it stands are the commands'. */
export const CONTAINER_FORM: BusinessFormSchema = {
  key: "resources.containers",
  mode: "create",
  recordKind: "Container",
  title: "Add container",
  description: "Register one physical container in a project. It enters stock by Receive and service by Issue into service.",
  submitLabel: "Add container",
  nameField: "containerId",
  contextFieldIds: ["containerType", "projectId"],
  sections: [{ id: "identity", title: "Identity", fields: IDENTITY_FIELDS }],
  execution: { kind: "create-record", completionMessage: "The container was registered." },
}

export function containerEditForm(record: BusinessRecord): BusinessFormSchema {
  const values = record.submittedValues ?? {}
  const placed = typeof values.placementId === "string" && values.placementId !== ""
  const ended = typeof values.placementTo === "string" && values.placementTo !== ""
  const placement: BusinessFormField[] = placed
    ? [
        { id: "wasteFraction", label: "Waste fraction", type: "select", required: true, relation: MASTER_DATA_MODULE },
        { id: "serviceFrequencyId", label: "Service frequency", type: "select", relation: MASTER_DATA_MODULE, description: "Blank serves at the product's cadence." },
        ...(ended ? [{ id: "placementTo", label: "Last day in service", type: "date" as const, required: true, description: "Corrects the end the return or decommission set." }] : []),
      ]
    : []
  return {
    ...CONTAINER_FORM,
    title: "Edit container",
    description: `Correct ${record.name}. Its project does not move, and where it stands moves by its commands.`,
    submitLabel: "Save container",
    sections: [
      { id: "identity", title: "Identity", fields: IDENTITY_FIELDS.map((field) => (field.id === "projectId" ? { ...field, readOnly: true } : field)) },
      ...(placement.length === 0 ? [] : [{ id: "placement", title: "Where it serves", description: "The placement it serves at.", fields: placement }]),
    ],
  }
}

export function containerFormValues(record: BusinessRecord): BusinessFormValues {
  const fieldIds = new Set(containerEditForm(record).sections.flatMap((section) => section.fields.map((field) => field.id)))
  return Object.fromEntries(Object.entries(record.submittedValues ?? {}).filter(([key, value]) => fieldIds.has(key) && typeof value === "string"))
}

/** A container the create form made: the generic create path's id and kind, so the adapter owns it until the API's answer replaces it. */
export function createContainerRecord(values: BusinessFormValues, { now }: { now: number }): BusinessRecord {
  const label = typeof values.containerId === "string" ? values.containerId.trim() : ""
  return mintedRecord({ id: `resources-container-${now}`, name: label, status: NO_STOCK_RECORD, recordKind: "Container", facts: { "Container ID": label }, values })
}

/**
 * A row a Pilot form has just made, before the API has answered: the
 * generic create path's id shape and the form's `recordKind`, which the
 * adapter owns it by (`ofKind`), its values as its typed ones and
 * its project from them. The API's answer replaces everything but the id.
 */
export function mintedRecord({ id, name, status, recordKind, facts = {}, values }: { id: string; name: string; status: string; recordKind: string; facts?: Record<string, string>; values: BusinessFormValues }): BusinessRecord {
  const projectId = typeof values.projectId === "string" ? values.projectId : ""
  return {
    id,
    name,
    context: "",
    status,
    owner: "",
    value: "",
    updated: "Now",
    description: "",
    facts,
    related: [],
    source: "Waste API",
    freshness: "Now",
    projectIds: projectId === "" ? [] : [projectId],
    recordKind,
    submittedValues: values,
  }
}

export function updateContainerRecord(record: BusinessRecord, values: BusinessFormValues): BusinessRecord {
  const label = typeof values.containerId === "string" && values.containerId.trim() !== "" ? values.containerId.trim() : record.name
  return { ...record, name: label, submittedValues: { ...record.submittedValues, ...values } }
}

// A movement arrives only at an active or a restricted warehouse of the container's project (#746).
const warehouse = (description?: string): BusinessFormField => ({ id: "warehouseId", label: "Warehouse", type: "select", required: true, relation: STOCKING_WAREHOUSES, emptyLabel: NO_STOCKING_WAREHOUSE, description })
const occurredAt: BusinessFormField = { id: "occurredAt", label: "When it happened", type: "datetime", description: "Now when blank." }
const reference: BusinessFormField = { id: "reference", label: "Reference", type: "text", placeholder: "A delivery note or a ticket" }
const reason = (required: boolean): BusinessFormField => ({ id: "reason", label: "Reason", type: "textarea", required })
const stockPlace: BusinessFormField = { id: "toKind", label: "Arrives in", type: "select", defaultValue: "warehouse", options: STOCK_PLACES.map((value) => ({ value, label: PLACE_LABELS[value] })) }
const lastDay = (required: boolean, description: string): BusinessFormField => ({ id: "lastDay", label: "Last day in service", type: "date", required, description })

const commandForm = (title: string, description: string, submitLabel: string, fields: readonly BusinessFormField[], warning?: string): BusinessFormSchema => ({
  key: "resources.containers",
  mode: "action",
  recordKind: "Stock movement",
  title,
  description,
  ...(warning === undefined ? {} : { warning }),
  submitLabel,
  sections: [{ id: "command", title, fields }],
  execution: { kind: "append-event", completionMessage: `${title} recorded.` },
})

/** How an issue serves (M12 of #293): under a subscription, or publicly at one of the project's shared points. */
export const SERVED_BY_SUBSCRIPTION = "subscription"
export const SERVED_PUBLICLY = "public"
const SERVED_BY_OPTIONS = [
  { value: SERVED_BY_SUBSCRIPTION, label: "Under a subscription" },
  { value: SERVED_PUBLICLY, label: "Publicly, at a shared point" },
]
const UNDER_A_SUBSCRIPTION = { fieldId: "servedBy", equals: SERVED_BY_SUBSCRIPTION } as const
const SERVING_PUBLICLY = { fieldId: "servedBy", equals: SERVED_PUBLICLY } as const

/** Each command's dialog, its fields the keys its `toBody` reads. */
export const CONTAINER_COMMAND_FORMS: Readonly<Record<OfferedContainerCommand, BusinessFormSchema>> = {
  receive: commandForm("Receive", "The container arrives from a supplier into a warehouse: its first stock record.", "Receive", [warehouse(), occurredAt, reference]),
  issue: commandForm("Issue into service", "The container enters service at a subscription's place, or publicly at one of the project's shared points, from the stock it stands in: the placement and the issue movement together.", "Issue into service", [
    { id: "servedBy", label: "Serves", type: "select", defaultValue: SERVED_BY_SUBSCRIPTION, options: SERVED_BY_OPTIONS },
    // The fraction before the subscription: the subscriptions offered are those whose product collects it (#792).
    { id: "wasteFractionId", label: "Waste fraction", type: "select", required: true, relation: MASTER_DATA_MODULE },
    { id: "subscriptionId", label: "Subscription", type: "select", relation: AGREEMENTS_MODULE, emptyLabel: NO_FITTING_SUBSCRIPTION, visibleWhen: UNDER_A_SUBSCRIPTION, requiredWhen: UNDER_A_SUBSCRIPTION, description: "The subscription it serves, at the place the subscription is delivered at: one whose product takes this container's type and collects the waste fraction picked, and a full one is listed but not offered (#754, #792)." },
    { id: "sharedPointId", label: "Shared point", type: "select", relation: SERVING_POINTS, emptyLabel: NO_SERVING_POINT, visibleWhen: SERVING_PUBLICLY, requiredWhen: SERVING_PUBLICLY, description: "A litter or dog bin the project serves itself: no subscription, so its collections are charged to nobody." },
    { id: "serviceFrequencyId", label: "Service frequency", type: "select", relation: MASTER_DATA_MODULE, description: "Blank serves at the product's cadence." },
    { id: "validFrom", label: "First day in service", type: "date", required: true },
    occurredAt,
    reference,
  ]),
  moveSubscription: commandForm("Move to another subscription", "The container stays where it stands and in service: its placement ends the day before and goes on under the new subscription, with no warehouse movement.", "Move to another subscription", [
    { id: "from", label: "Under the new subscription from", type: "date", required: true, description: "The first day it serves the new subscription." },
    { id: "toSubscriptionId", label: "New subscription", type: "select", required: true, relation: AGREEMENTS_MODULE, emptyLabel: "No subscription of this project at the place it serves, in force from that day", description: "A subscription of the container's project at the place it serves, in force from that day." },
  ]),
  return: commandForm("Return", "Out of service into stock: the placement ends and the return is recorded together.", "Return", [warehouse(), stockPlace, lastDay(true, "The placement ends after this day."), occurredAt, reason(false), reference], "The container's placement ends."),
  transfer: commandForm("Transfer", "From one place in stock to another, recorded on arrival.", "Transfer", [warehouse("Where it arrives."), stockPlace, occurredAt, reason(false), reference]),
  decommission: commandForm("Decommission", "To scrap, from stock or from service. A retired container does not come back.", "Decommission", [
    // The company's reasons, kept in Settings › Master data (O30 of #290); the note says more where the reason does not.
    { id: "decommissionReasonId", label: "Reason", type: "select", required: true, relation: MASTER_DATA_MODULE, description: "One of the company's decommission reasons, kept in Settings › Master data." },
    { id: "reason", label: "Note", type: "textarea" },
    lastDay(false, "For a container in service: its placement ends after this day."),
    occurredAt,
    reference,
  ], "A retired container does not come back."),
  adjust: commandForm("Adjust", "The correction door: where the ledger should have the container, never into or out of service.", "Adjust", [
    { id: "toKind", label: "The ledger should have it in", type: "select", required: true, options: ADJUSTMENT_TARGETS.map((value) => ({ value, label: PLACE_LABELS[value] })) },
    { ...warehouse(), required: false, visibleWhen: { fieldId: "toKind", notIn: ["scrap"] }, requiredWhen: { fieldId: "toKind", notIn: ["scrap"] } },
    reason(true),
    { id: "correctsMovementId", label: "Corrects movement", type: "text", description: "The id of the movement this corrects, from the container's ledger." },
    occurredAt,
  ]),
}
