// Containers on the prototype's records (Issue #181, slice 5b of #81): the
// Registry's Container as the rows of `resources.containers`, each with the
// Container Service Placement it serves at filed under it. The wire shapes are
// the contracts' (`@waste/contracts/containers`, `stock`), imported as types
// so no zod reaches the bundle; the routes are apps/api/src/routes/
// containers.ts and lifecycle.ts.
//
// A container is two resources on the wire — the identity a person reads off
// the bin, and the effective-dated placements of where it serves — and one
// record here: the read lists both and files every placement under its
// container, and the record shows one: the placement the ledger has the
// container in service at, else the one serving on the project's day, else
// its latest by start (a placement the seed wrote before any movement, or one
// that has ended). The status is the Container Asset State, the ledger's
// reading (ADR-0003) — In warehouse, In service, In maintenance, Retired, or
// No stock record for a container with no movement yet — which moves only by
// the lifecycle's commands, so the adapter lists no `statuses` and the store
// refuses every move an edit makes.
//
// An edit corrects the identity through `PATCH /containers/:id` and, where
// the container has a placement, that placement's fraction, its cadence
// override and an end the ledger has already set, through
// `PATCH /placements/:id`: two requests, the container's first, then the row
// read back with its placements (the residual the planning adapters accept:
// two requests are not one transaction). A placement's end is the ledger's:
// an open one ends only when its container is returned or decommissioned, and
// an end is corrected, never taken back — both refused here in those words.
// A period's end is spelled as everywhere in the web: the form's last day in,
// the wire's first day out (ADR-0005), a day added on the way out.
//
// Relations by web id through the store's resolver: the project and the
// container type (master data, slice 2) by name; the warehouse (slice 5a) and
// the subscription (slice 9a) as id chips until their modules load. Where the
// container stands is the place its placement in force today is delivered
// at, through its subscription (container-places.ts, #184): the point as
// typed coordinates, the name and address as facts, and the planning area
// containing the point, which the map and the rule preview read. No fixture
// lends its id: a server container is `asset-<uuid>` from the start, the
// API's id the handle the schemes' groups name it by (the plan on #81,
// fixture ids (b)).
import type { Container, ContainerOwnership, ContainerServicePlacement, SubscriptionMove } from "@waste/contracts/containers"
import type { StockMovement } from "@waste/contracts/stock"
import { CONTAINER_OWNERSHIPS } from "@waste/domain/registry/vocabulary"
import { WAREHOUSE_WITH_A_STOCK_PLACE } from "@waste/domain/resources/asset-state"
import { ADJUSTMENT_TARGETS, STOCK_PLACES } from "@waste/domain/resources/vocabulary"
import { firstDayOut, lastDayIn } from "@waste/domain/periods"
import { intervalCollectionsPerWeek } from "@waste/domain/planning/frequency-reconciliation"
import { moduleAt, moduleKeyOf } from "@/lib/modules/keys"
import { PROMISED_RATE_KEY } from "@/lib/prototype/service-frequencies"

import { SHARED_POINT_PREFIX } from "@/lib/data/agreements"
import { type BusinessRecord } from "@/lib/data/business-modules"
import { formLabels } from "@/lib/data/business-form-records"
import { CONTAINER_COMMAND_FORMS, CONTAINERS_MODULE, NO_STOCK_RECORD, OWNERSHIP_LABELS, SERVED_PUBLICLY, type OfferedContainerCommand } from "@/lib/data/containers"
import { masterDataKindOf } from "@/lib/data/master-data"
import { isSharedPointRecord } from "@/lib/data/properties"
import { MASTER_DATA_KIND_DETAILS } from "@/lib/data/master-data-kinds"

import { command, create, get, listAll, patch } from "../client"
import { patchOf, said, type Client, type CommandInput, type MappingContext, type RecordCommand, type ResourceAdapter, type ServerModule } from "./adapter"
import { isLocalRefusal, ofKind, statusLabel, typed, webIdOf, type LocalRefusal } from "@/lib/records/fields"
import { projectTimezoneOf, todayIn } from "./clock"
import { instantOn, shownOn } from "@/lib/format/clock"
import { containerPlace, servesOn } from "./container-places"
import { projectMoved, projectServerIdOf, refusal, warehouseAdapter } from "./places"
import { nameVia, referencedServerId, typedReference, webIdVia, type ReferenceRule } from "./references"

export const INVENTORY_MODULE = moduleAt("resources.inventory")

/** A container as the adapter reads it: the resource, and every placement it has had. */
export type ContainerResource = Container & { placements: ContainerServicePlacement[] }

export { NO_STOCK_RECORD }

const CONTAINER_PREFIX = "asset"
const MOVEMENT_PREFIX = "movement"
const CONTAINER_TYPE_PREFIX = MASTER_DATA_KIND_DETAILS["container-type"].prefix
const KIND = {
  warehouse: { owns: warehouseAdapter.owns },
  containerType: { owns: (record: BusinessRecord) => masterDataKindOf(record) === "container-type" },
  fraction: { owns: (record: BusinessRecord) => masterDataKindOf(record) === "waste-fraction" },
  frequency: { owns: (record: BusinessRecord) => masterDataKindOf(record) === "service-frequency" },
  decommissionReason: { owns: (record: BusinessRecord) => masterDataKindOf(record) === "decommission-reason" },
  movement: { owns: (record: BusinessRecord) => record.recordKind === "Stock movement", bare: true },
  subscription: { bare: true },
  sharedPoint: { owns: isSharedPointRecord },
} satisfies Record<string, ReferenceRule>

const isOwnership = (value: string): value is ContainerOwnership => (CONTAINER_OWNERSHIPS as readonly string[]).includes(value)

/**
 * The placement a container's record shows: the one in force on the project's
 * day, the ledger's where that is the one (#776). A container returned with a
 * last day ahead and issued again from the day after has the ledger on the
 * booked placement while it still stands where today's serves, so the
 * ledger's is shown only where none serves today; then the latest.
 */
function placementShown(resource: ContainerResource, day: string): ContainerServicePlacement | undefined {
  const serving = resource.assetState?.placementId
  const ledgers = serving ? resource.placements.find((placement) => placement.id === serving) : undefined
  if (ledgers !== undefined && servesOn(ledgers, day)) return ledgers
  const latestFirst = [...resource.placements].sort((a, b) => b.validFrom.localeCompare(a.validFrom) || b.id.localeCompare(a.id))
  return latestFirst.find((placement) => servesOn(placement, day)) ?? ledgers ?? latestFirst[0]
}

const periodOf = (placement: ContainerServicePlacement) => (placement.validTo === null ? `From ${placement.validFrom}, open` : `From ${placement.validFrom} to ${lastDayIn(placement.validTo)}`)

const PICK_CONTAINER_TYPE = "Pick a container type the API holds"
const PICK_FRACTION = "Pick a waste fraction the API holds"
const PICK_REASON = "Pick a decommission reason the API holds"
const PICK_FREQUENCY = "Pick a service frequency the API holds"
const OWNERSHIP_WORDS = `Ownership is ${CONTAINER_OWNERSHIPS.slice(0, -1).join(", ")} or ${CONTAINER_OWNERSHIPS.at(-1)}`
export const PLACEMENT_ENDS_BY_THE_LEDGER = "A placement ends when its container is returned or decommissioned"
const PLACEMENT_END_KEPT = "A placement's end is corrected, never taken back"

function identityOf(record: BusinessRecord, context: MappingContext) {
  const ownership = typed(record, "ownership")
  return {
    label: typed(record, "containerId") ?? record.name,
    containerTypeId: referencedServerId(typed(record, "containerType") ?? "", CONTAINER_TYPE_PREFIX, context, KIND.containerType),
    barcode: typed(record, "barcode") ?? null,
    rfid: typed(record, "rfid") ?? null,
    serialNumber: typed(record, "serialNumber") ?? null,
    ownership: ownership !== undefined && isOwnership(ownership) ? ownership : undefined,
    notes: typed(record, "description") ?? null,
  }
}

type ContainerWrite = {
  container?: Record<string, unknown>
  placement?: { id: string; patch: Record<string, unknown> }
}

/**
 * The promise a placement's effective frequency makes, from the API's
 * interval as the master data read it (O22 of #290): collections per week,
 * or "" where there is none to reconcile — on demand, or a frequency this
 * account has not read. The browser's preview reconciles a scheme's cadence
 * against it (`schemeFrequencyPromiseOfRecord`), never the fixture catalog.
 */
function promisedRateOf(context: MappingContext, frequencyId: string | null): string {
  const values = frequencyId === null ? undefined : context.resolve.byServerId(frequencyId)?.submittedValues
  if (values === undefined) return ""
  const whole = (key: string): number | null => {
    const value = values[key]
    return typeof value === "string" && value.trim() !== "" && Number.isInteger(Number(value)) ? Number(value) : null
  }
  const rate = intervalCollectionsPerWeek({ collectionsPerWeek: whole("collectionsPerWeek"), weeksBetween: whole("weeksBetween"), daysBetween: whole("daysBetween") })
  return rate === null ? "" : String(rate)
}

/** The placement half of an edit: the fraction, the cadence override and a corrected end; null when none moved. */
function placementPatchOf(before: BusinessRecord, after: BusinessRecord, context: MappingContext): { id: string; patch: Record<string, unknown> } | null | LocalRefusal {
  const moved = (key: string) => typed(before, key) !== typed(after, key)
  if (!moved("wasteFraction") && !moved("serviceFrequencyId") && !moved("placementTo")) return null
  const placementId = typed(before, "placementId")
  if (placementId === undefined) return refusal("wasteFraction", `${before.name} serves nowhere yet: issue it into service first`)
  const body: Record<string, unknown> = {}
  if (moved("wasteFraction")) {
    const id = typedReference(after, "wasteFraction", "fraction", context, PICK_FRACTION, KIND.fraction)
    if (id === undefined) return refusal("wasteFraction", PICK_FRACTION)
    if (isLocalRefusal(id)) return id
    body.wasteFractionId = id
  }
  if (moved("serviceFrequencyId")) {
    const id = typedReference(after, "serviceFrequencyId", "frequency", context, PICK_FREQUENCY, KIND.frequency)
    if (isLocalRefusal(id)) return id
    body.serviceFrequencyId = id ?? null
  }
  if (moved("placementTo")) {
    if (typed(before, "placementTo") === undefined) return refusal("placementTo", PLACEMENT_ENDS_BY_THE_LEDGER)
    const lastDay = typed(after, "placementTo")
    if (lastDay === undefined) return refusal("placementTo", PLACEMENT_END_KEPT)
    body.validTo = firstDayOut(lastDay)
  }
  return { id: placementId, patch: body }
}

// The ledger's five commands (`receive`, `return`, `transfer`,
// `decommission`, `adjust`: `POST /containers/:id/<command>`) and the one door
// into service, `issue`, which is the Registry's `POST
// /containers/:id/placements`. Each dialog's input becomes the contract's
// body here — a warehouse, a fraction, a frequency by web id through the
// resolver, or by the id chip a row of a module not yet read shows; the
// form's last day in service as the wire's first day out — or a refusal
// naming the field.
// What the container's state allows is the API's to say: every command is
// offered and its 409 speaks (the rules on #81). A command answers the
// movement (or the placement) it wrote, so the row is read back after it,
// with its placements, and replaces the one the store holds; the movement
// is the ledger's too, which each command names (`touches`) so the store
// reads it again once the command is done (#198). The `issue` door answers
// the placement, not the issue movement it writes with it, so the ledger
// is read, not filed from the answer.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** The server id a dialog names a row by (references.ts), undefined when it names none the API holds. */
function inputReference(input: CommandInput, key: string, prefix: string, context: MappingContext, rule: ReferenceRule): string | undefined {
  const value = said(input, key)
  return value === undefined ? undefined : referencedServerId(value, prefix, context, rule)
}

/** When it happened, on the person's word and the container's project's clock, as an instant; absent is the request's clock. */
function occurredOf(input: CommandInput, record: BusinessRecord, context: MappingContext): { occurredAt?: string } | LocalRefusal {
  const value = said(input, "occurredAt")
  if (value === undefined) return {}
  const occurredAt = instantOn(value, projectTimezoneOf(record, context))
  return occurredAt === undefined ? refusal("occurredAt", "Give when it happened as a date and a time") : { occurredAt }
}

/** The optional words a movement carries: the paper it quotes and why. */
const wordsOf = (input: CommandInput, keys: readonly ("reason" | "reference")[]) => Object.fromEntries(keys.flatMap((key) => (said(input, key) === undefined ? [] : [[key, said(input, key)]])))

const PICK_WAREHOUSE = "Pick a warehouse the API holds"
const IN_STOCK = "It arrives in a warehouse or in maintenance at one"

function warehouseOf(input: CommandInput, context: MappingContext): string | LocalRefusal {
  return inputReference(input, "warehouseId", "warehouse", context, KIND.warehouse) ?? refusal("warehouseId", PICK_WAREHOUSE)
}

/** A place in stock the dialog names; the contract's default (a warehouse) when it names none. */
function stockPlaceOf(input: CommandInput): { toKind?: string } | LocalRefusal {
  const toKind = said(input, "toKind")
  if (toKind === undefined) return {}
  return (STOCK_PLACES as readonly string[]).includes(toKind) ? { toKind } : refusal("toKind", IN_STOCK)
}

/** The wire's first day out from the dialog's last day in service; a refusal when it is no day. */
/** Told where a placement's last day would come before its first, which the API refuses by the wire's validTo. */
export const endsBeforePlaced = (placementFrom: string) => `It serves from ${placementFrom}: the last day in service is that day or later`

function endOf(input: CommandInput, record: BusinessRecord): string | undefined | LocalRefusal {
  const lastDay = said(input, "lastDay")
  if (lastDay === undefined) return undefined
  if (!ISO_DAY.test(lastDay)) return refusal("lastDay", "Give the last day it serves")
  const placementFrom = typed(record, "placementFrom")
  if (placementFrom !== undefined && lastDay < placementFrom) return refusal("lastDay", endsBeforePlaced(placementFrom))
  return firstDayOut(lastDay)
}

function bodyOf(...parts: Array<Record<string, unknown> | LocalRefusal>): Record<string, unknown> | LocalRefusal {
  const refused = parts.find(isLocalRefusal)
  if (refused !== undefined) return refused
  return Object.assign({}, ...parts) as Record<string, unknown>
}

/** The container as it now stands, with its placements: what every command answers, since the API answers the movement it wrote. */
async function readBack(client: Client, serverId: string): Promise<ContainerResource> {
  const [container, placements] = await Promise.all([get<Container>(client, `/containers/${serverId}`), listAll<ContainerServicePlacement>(client, "/placements", { containerId: serverId })])
  return { ...container, placements }
}

/** The wire's paths a command's refusal names, by the form field each is sent from; the rest share the field's id. */
const WIRE_FIELDS = { validTo: "lastDay", sharedCollectionPointId: "sharedPointId" }

/** A command's labels: its form's, so a refusal names the field the person filled in. */
const labelsOf = (name: OfferedContainerCommand) => formLabels(CONTAINER_COMMAND_FORMS[name], WIRE_FIELDS)

const lifecycle = (path: string, verb: string, toBody: NonNullable<RecordCommand<ContainerResource>["toBody"]>, labels?: RecordCommand<ContainerResource>["labels"]): RecordCommand<ContainerResource> => ({
  toBody,
  ...(labels === undefined ? {} : { labels }),
  run: async (client, serverId, body) => {
    await command<StockMovement | ContainerServicePlacement>(client, `/containers/${serverId}/${path}`, body)
    return readBack(client, serverId)
  },
  refused: (record) => `${record.name} was not ${verb}`,
  touches: [moduleKeyOf(INVENTORY_MODULE.workspaceId, INVENTORY_MODULE.moduleId)],
})

const reasonOf = (input: CommandInput): { reason: string } | LocalRefusal => {
  const reason = said(input, "reason")
  return reason === undefined ? refusal("reason", "Say why") : { reason }
}

export const CONTAINER_COMMANDS = {
  receive: lifecycle("receive", "received", (input, record, context) => {
    const warehouseId = warehouseOf(input, context)
    return bodyOf(isLocalRefusal(warehouseId) ? warehouseId : { warehouseId }, occurredOf(input, record, context), wordsOf(input, ["reference"]))
  }, labelsOf("receive")),
  return: lifecycle("return", "returned", (input, record, context) => {
    const warehouseId = warehouseOf(input, context)
    const validTo = endOf(input, record) ?? refusal("lastDay", "Give the last day it serves")
    return bodyOf(isLocalRefusal(warehouseId) ? warehouseId : { warehouseId }, stockPlaceOf(input), isLocalRefusal(validTo) ? validTo : { validTo }, occurredOf(input, record, context), wordsOf(input, ["reason", "reference"]))
  }, labelsOf("return")),
  transfer: lifecycle("transfer", "transferred", (input, record, context) => {
    const warehouseId = warehouseOf(input, context)
    return bodyOf(isLocalRefusal(warehouseId) ? warehouseId : { warehouseId }, stockPlaceOf(input), occurredOf(input, record, context), wordsOf(input, ["reason", "reference"]))
  }, labelsOf("transfer")),
  decommission: lifecycle("decommission", "decommissioned", (input, record, context) => {
    // In service the API requires the last day, out of service it refuses one: the route knows which.
    const validTo = endOf(input, record)
    // Why: one of the master data's reasons (O30 of #290), a note beside it if the person says more.
    const decommissionReasonId = inputReference(input, "decommissionReasonId", MASTER_DATA_KIND_DETAILS["decommission-reason"].prefix, context, KIND.decommissionReason)
    if (decommissionReasonId === undefined) return refusal("decommissionReasonId", PICK_REASON)
    return bodyOf({ decommissionReasonId }, validTo === undefined ? {} : isLocalRefusal(validTo) ? validTo : { validTo }, occurredOf(input, record, context), wordsOf(input, ["reason", "reference"]))
  }, labelsOf("decommission")),
  adjust: lifecycle("adjust", "adjusted", (input, record, context) => {
    const toKind = said(input, "toKind")
    if (toKind === undefined || !(ADJUSTMENT_TARGETS as readonly string[]).includes(toKind)) return refusal("toKind", "Say where the ledger should have it: a warehouse, maintenance at one, or scrap")
    const named = said(input, "warehouseId") !== undefined
    if ((toKind === "scrap") === named) return refusal("warehouseId", WAREHOUSE_WITH_A_STOCK_PLACE)
    const warehouseId = toKind === "scrap" ? null : warehouseOf(input, context)
    const corrects = said(input, "correctsMovementId")
    const correctedId = corrects === undefined ? undefined : referencedServerId(corrects, MOVEMENT_PREFIX, context, KIND.movement)
    const correctsMovementId = corrects === undefined ? {} : correctedId !== undefined ? { correctsMovementId: correctedId } : refusal("correctsMovementId", "Give the id of the movement it corrects")
    return bodyOf({ toKind }, isLocalRefusal(warehouseId) ? warehouseId : { warehouseId }, reasonOf(input), correctsMovementId, occurredOf(input, record, context))
  }, labelsOf("adjust")),
  // The Registry's one door into service: the placement and the issue movement together.
  issue: lifecycle("placements", "issued into service", (input, record, context) => {
    // Under a subscription, or a public placement at one of the project's shared points (M12 of #293).
    const publicly = said(input, "servedBy") === SERVED_PUBLICLY
    const served = publicly ? inputReference(input, "sharedPointId", SHARED_POINT_PREFIX, context, KIND.sharedPoint) : inputReference(input, "subscriptionId", "subscription", context, KIND.subscription)
    if (served === undefined) return publicly ? refusal("sharedPointId", "Pick a shared collection point the API holds") : refusal("subscriptionId", "Give the subscription's id")
    const wasteFractionId = inputReference(input, "wasteFractionId", "fraction", context, KIND.fraction)
    if (wasteFractionId === undefined) return refusal("wasteFractionId", PICK_FRACTION)
    const frequencyNamed = said(input, "serviceFrequencyId") !== undefined
    const serviceFrequencyId = inputReference(input, "serviceFrequencyId", "frequency", context, KIND.frequency)
    if (frequencyNamed && serviceFrequencyId === undefined) return refusal("serviceFrequencyId", PICK_FREQUENCY)
    const validFrom = said(input, "validFrom")
    if (validFrom === undefined || !ISO_DAY.test(validFrom)) return refusal("validFrom", "Give the first day it serves")
    return bodyOf(publicly ? { sharedCollectionPointId: served } : { subscriptionId: served }, { wasteFractionId }, serviceFrequencyId === undefined ? {} : { serviceFrequencyId }, { validFrom }, occurredOf(input, record, context), wordsOf(input, ["reference"]))
  }, labelsOf("issue")),
  // On under another subscription where it stands (#771): its placement ends on the day and goes on under the new one, with no
  // movement, so the ledger is not read again.
  moveSubscription: {
    toBody: (input, _record, context) => {
      const subscriptionId = inputReference(input, "toSubscriptionId", "subscription", context, KIND.subscription)
      if (subscriptionId === undefined) return refusal("toSubscriptionId", "Pick a subscription the API holds")
      const on = said(input, "from")
      if (on === undefined || !ISO_DAY.test(on)) return refusal("from", "Give the first day under the new subscription")
      return { subscriptionId, on } satisfies SubscriptionMove
    },
    labels: formLabels(CONTAINER_COMMAND_FORMS.moveSubscription, { subscriptionId: "toSubscriptionId", on: "from" }),
    run: async (client, serverId, body) => {
      await command<ContainerServicePlacement>(client, `/containers/${serverId}/subscription-move`, body)
      return readBack(client, serverId)
    },
    refused: (record) => `${record.name} was not moved to another subscription`,
  },
} satisfies Record<string, RecordCommand<ContainerResource>>

export type ContainerCommand = keyof typeof CONTAINER_COMMANDS

/** One container's ledger, oldest first: its details' history. */
export function containerMovements(client: Client, serverId: string): Promise<StockMovement[]> {
  return listAll<StockMovement>(client, `/containers/${serverId}/movements`)
}

export const containerAdapter: ResourceAdapter<ContainerResource, unknown, ContainerWrite> = {
  prefix: CONTAINER_PREFIX,
  auditTable: "container",
  owns: ofKind(CONTAINER_PREFIX, ["Container"]),
  // The asset state is the ledger's, moved only by the lifecycle's commands.
  statuses: undefined,
  list: async (client) => {
    const [containers, placements] = await Promise.all([listAll<Container>(client, "/containers"), listAll<ContainerServicePlacement>(client, "/placements")])
    const byContainer = new Map<string, ContainerServicePlacement[]>()
    for (const placement of placements) {
      const filed = byContainer.get(placement.containerId)
      if (filed === undefined) byContainer.set(placement.containerId, [placement])
      else filed.push(placement)
    }
    return containers.map((container) => ({ ...container, placements: byContainer.get(container.id) ?? [] }))
  },
  toRecord: (resource, context) => {
    const project = context.resolve.byServerId(resource.projectId)
    const projectWebId = project?.id ?? webIdOf("project", resource.projectId)
    const typeName = nameVia(context, CONTAINER_TYPE_PREFIX, resource.containerTypeId)
    const state = resource.assetState
    const status = state === null ? NO_STOCK_RECORD : statusLabel(state.status)
    const timezone = project === undefined ? undefined : typed(project, "timezone")
    const placement = placementShown(resource, todayIn(context, timezone))
    const facts: Record<string, string> = {
      "Container ID": resource.label,
      Barcode: resource.barcode ?? "Not recorded",
      RFID: resource.rfid ?? "Not recorded",
      "Serial number": resource.serialNumber ?? "Not recorded",
      "Container type": typeName,
      Ownership: OWNERSHIP_LABELS[resource.ownership],
      Project: project?.name ?? projectWebId,
      "Asset state": status,
    }
    if (state !== null) {
      if (state.warehouseId !== null) facts.Warehouse = nameVia(context, "warehouse", state.warehouseId)
      facts["State since"] = shownOn(state.since, timezone)
    }
    if (placement !== undefined) {
      facts["Waste fractions"] = nameVia(context, "fraction", placement.wasteFractionId)
      facts.Placement = periodOf(placement)
      if (placement.subscriptionId !== null) facts.Subscription = nameVia(context, "subscription", placement.subscriptionId)
      // A public placement (M12 of #293): the project's own bin at its point, served under no subscription and charged to nobody.
      if (placement.sharedCollectionPointId !== null) facts["Public placement"] = nameVia(context, SHARED_POINT_PREFIX, placement.sharedCollectionPointId)
      if (placement.effectiveServiceFrequencyId !== null) facts["Service frequency"] = nameVia(context, "frequency", placement.effectiveServiceFrequencyId)
    }
    if (resource.notes !== null) facts.Notes = resource.notes
    // The ledger has it out of service — returned or retired, its placement's last day still ahead — so it stands at no place today (#776).
    const outOfService = state !== null && state.status !== "in-service"
    const place = containerPlace(placement, resource.placements, projectWebId, timezone, context, { outOfService })
    Object.assign(facts, place.facts)
    return {
      name: resource.label,
      context: [typeName, project?.name].filter(Boolean).join(" · "),
      status,
      description: "A container of the registry; where it stands is its Stock Movement ledger's reading.",
      facts,
      projectIds: [projectWebId],
      recordKind: "Container",
      submittedValues: {
        projectId: projectWebId,
        containerId: resource.label,
        barcode: resource.barcode ?? "",
        rfid: resource.rfid ?? "",
        serialNumber: resource.serialNumber ?? "",
        containerType: webIdVia(context, CONTAINER_TYPE_PREFIX, resource.containerTypeId),
        ownership: resource.ownership,
        description: resource.notes ?? "",
        assetStatus: state?.status ?? "",
        warehouseId: state?.warehouseId ? webIdVia(context, "warehouse", state.warehouseId) : "",
        placementId: placement?.id ?? "",
        subscriptionId: placement?.subscriptionId ? webIdVia(context, "subscription", placement.subscriptionId) : "",
        sharedPointId: placement?.sharedCollectionPointId ? webIdVia(context, SHARED_POINT_PREFIX, placement.sharedCollectionPointId) : "",
        wasteFraction: placement ? webIdVia(context, "fraction", placement.wasteFractionId) : "",
        serviceFrequencyId: placement?.serviceFrequencyId ? webIdVia(context, "frequency", placement.serviceFrequencyId) : "",
        [PROMISED_RATE_KEY]: placement === undefined ? "" : promisedRateOf(context, placement.effectiveServiceFrequencyId),
        placementFrom: placement?.validFrom ?? "",
        placementTo: placement?.validTo ? lastDayIn(placement.validTo) : "",
        ...place.values,
      },
    }
  },
  toCreateBody: (record, context) => {
    const projectId = projectServerIdOf(record, context)
    if (isLocalRefusal(projectId)) return projectId
    const label = typed(record, "containerId")
    if (label === undefined) return refusal("containerId", "A container needs its Container ID")
    const containerTypeId = typedReference(record, "containerType", CONTAINER_TYPE_PREFIX, context, PICK_CONTAINER_TYPE, KIND.containerType)
    if (containerTypeId === undefined) return refusal("containerType", PICK_CONTAINER_TYPE)
    if (isLocalRefusal(containerTypeId)) return containerTypeId
    const ownership = typed(record, "ownership")
    if (ownership !== undefined && !isOwnership(ownership)) return refusal("ownership", OWNERSHIP_WORDS)
    const optional = (key: string, member: string) => {
      const value = typed(record, key)
      return value === undefined ? {} : { [member]: value }
    }
    return {
      projectId,
      label,
      containerTypeId,
      ...optional("barcode", "barcode"),
      ...optional("rfid", "rfid"),
      ...optional("serialNumber", "serialNumber"),
      ...(ownership === undefined ? {} : { ownership }),
      ...optional("description", "notes"),
    }
  },
  toPatchBody: (before, after, context) => {
    if (projectMoved(before, after)) return refusal("projectId", "A container stays in its project")
    if (typed(after, "containerId") === undefined && after.name.trim() === "") return refusal("containerId", "A container needs its Container ID")
    if (typed(before, "containerType") !== typed(after, "containerType")) {
      const id = typedReference(after, "containerType", CONTAINER_TYPE_PREFIX, context, PICK_CONTAINER_TYPE, KIND.containerType)
      if (id === undefined) return refusal("containerType", PICK_CONTAINER_TYPE)
      if (isLocalRefusal(id)) return id
    }
    const ownership = typed(after, "ownership")
    if (ownership !== undefined && !isOwnership(ownership)) return refusal("ownership", OWNERSHIP_WORDS)
    const container = patchOf(before, after, (record) => identityOf(record, context))
    const placement = placementPatchOf(before, after, context)
    if (isLocalRefusal(placement)) return placement
    if (container === null && placement === null) return null
    const write: ContainerWrite = { ...(container === null ? {} : { container }), ...(placement === null ? {} : { placement }) }
    return write
  },
  create: async (client, body) => {
    const created = await create<Container>(client, "/containers", body)
    // A container just registered serves nowhere: it has no placement to read.
    return { ...created.body, placements: [] }
  },
  update: async (client, serverId, write) => {
    let container: Container | undefined
    if (write.container !== undefined) container = await patch<Container>(client, `/containers/${serverId}`, write.container)
    if (write.placement !== undefined) await patch<ContainerServicePlacement>(client, `/placements/${write.placement.id}`, write.placement.patch)
    container ??= await get<Container>(client, `/containers/${serverId}`)
    const placements = await listAll<ContainerServicePlacement>(client, "/placements", { containerId: serverId })
    return { ...container, placements }
  },
  commands: CONTAINER_COMMANDS,
}

/** Resources › Containers: the registry's containers, each with where it serves. */
export const containersModule = {
  ...CONTAINERS_MODULE,
  resources: [containerAdapter],
} satisfies ServerModule

// `resources.inventory` on the wire is what moved (`GET /stock-movements`,
// oldest first), not the prototype's stock items with their balances: what
// stands in a warehouse today is the containers' own reading, and a movement
// is recorded by a command on its container. So the module lists the ledger
// read-only — a row per movement, its container named by label from the
// containers loaded before it — and every write is refused: the ledger is
// append-only, and a wrong movement is corrected by adjusting its container.
// A container's command appends to it, and the store reads the ledger again
// once the command is done (the commands' `touches`, #198).

const APPEND_ONLY = "The ledger is append-only: a wrong movement is corrected by adjusting its container"

function placeOf(kind: StockMovement["fromKind"], warehouseId: string | null, context: MappingContext): string {
  const warehouse = warehouseId === null ? undefined : nameVia(context, "warehouse", warehouseId)
  if (kind === "warehouse") return warehouse ?? "Warehouse"
  if (kind === "maintenance") return warehouse === undefined ? "Maintenance" : `Maintenance at ${warehouse}`
  return statusLabel(kind)
}

/**
 * A movement's placement as a person reads it: the property or shared point
 * it serves at where its container's record shows that placement, else the
 * placement of its container by the container's name ("…" while it loads).
 */
function placementLabel(containerId: string, placementId: string, context: MappingContext): string {
  const container = context.resolve.byServerId(containerId, CONTAINER_PREFIX)
  if (container === undefined) return nameVia(context, CONTAINER_PREFIX, containerId)
  const place = typed(container, "placementId") === placementId ? (container.facts?.Property ?? container.facts?.["Shared collection point"]) : undefined
  return place ?? `Placement of ${container.name}`
}

/** A ledger row as the store holds a resource: it is never updated, so both its stamps are the instant it was appended. */
export type LedgerRow = StockMovement & { createdAt: string; updatedAt: string }
export const ledgerRow = (movement: StockMovement): LedgerRow => ({ ...movement, createdAt: movement.recordedAt, updatedAt: movement.recordedAt })

export const stockMovementAdapter: ResourceAdapter<LedgerRow> = {
  prefix: MOVEMENT_PREFIX,
  owns: ofKind(MOVEMENT_PREFIX, ["Stock movement"]),
  statuses: undefined,
  list: async (client) => (await listAll<StockMovement>(client, "/stock-movements")).map(ledgerRow),
  toRecord: (movement, context) => {
    const project = context.resolve.byServerId(movement.projectId)
    const timezone = project === undefined ? undefined : typed(project, "timezone")
    const projectWebId = project?.id ?? webIdOf("project", movement.projectId)
    const container = nameVia(context, CONTAINER_PREFIX, movement.containerId)
    const kind = statusLabel(movement.kind)
    const from = placeOf(movement.fromKind, movement.fromWarehouseId, context)
    const to = placeOf(movement.toKind, movement.toWarehouseId, context)
    const facts: Record<string, string> = {
      Kind: kind,
      Container: container,
      From: from,
      To: to,
      "Occurred at": shownOn(movement.occurredAt, timezone),
      "Recorded at": shownOn(movement.recordedAt, timezone),
      Project: project?.name ?? projectWebId,
    }
    if (movement.reason !== null) facts.Reason = movement.reason
    if (movement.reference !== null) facts.Reference = movement.reference
    if (movement.placementId !== null) facts.Placement = placementLabel(movement.containerId, movement.placementId, context)
    if (movement.correctsMovementId !== null) facts.Corrects = webIdOf(MOVEMENT_PREFIX, movement.correctsMovementId)
    return {
      name: `${kind} · ${container}`,
      context: `${from} → ${to}`,
      status: kind,
      value: shownOn(movement.occurredAt, timezone).slice(0, 10),
      description: "A Stock Movement of the container ledger, append-only.",
      facts,
      projectIds: [projectWebId],
      recordKind: "Stock movement",
      submittedValues: { containerId: webIdVia(context, CONTAINER_PREFIX, movement.containerId), kind: movement.kind },
    }
  },
  kept: { path: "kind", message: APPEND_ONLY },
}

/** Resources › Inventory: the ledger, after the containers its rows name. */
export const inventoryModule = {
  ...INVENTORY_MODULE,
  resources: [stockMovementAdapter],
} satisfies ServerModule

export type { Client }
