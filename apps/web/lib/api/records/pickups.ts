// Pickups on the prototype's records (Issue #179, slice 6 of #81): a route's
// stops, as the rows of `route-studio.pickups` — the Pickups table reads
// them, the route's details list them in their sequence, and the map draws a
// route through them. The wire shapes are the contracts'
// (`@waste/contracts/pickups`), imported as types so no zod reaches the
// bundle; the routes are apps/api/src/routes/pickups.ts.
//
// A pickup is written by generation or added by the office through its
// route's Add stop (#111: `origin = office`, a container or an address-only
// stop, its Added by fact saying so), never edited here: the driver's device
// decides it, and the dispatcher has two commands on it —
// `remove` takes a stop off a route that has not started, saying why
// (`planned → skipped · removed-by-dispatcher`), and `correct-outcome` is the
// audited correction after the fact, which appends a correction proof. So
// the adapter lists no `statuses` and refuses every patch; which command a
// stop may take is the API's to say, and its 409 speaks.
//
// Relations by web id through the store's resolver: the route (loaded just
// before, so a stop reads its label, its scheme and its dates), the
// container (5b's, by its label) and the fraction (the master data), each an
// id chip where its module has not loaded. The office pickup carries no
// place: the map puts a stop where its container stands — on the Pilot where
// its placement in force delivers (#184) — linking the two by the container's
// id and by its label (`Container ID`), which the stop carries as a fact; an
// address-only stop has neither, and is named by the property or the shared
// point it is collected at (customers.properties and .shared, an id chip until
// they load). The time a stop was decided is shown on its project's clock.
import type { NamedPickup, Pickup, PickupDetail, PickupListItem } from "@waste/contracts/pickups"
import type { ProofObjectLink, ProofObjectLinks } from "@waste/contracts/proof-objects"
import type { ProofOfService } from "@waste/contracts/proofs"
import { CODE_WITH_CONTAMINATION, REASON_WITH_A_MISS } from "@waste/domain/execution/office-stops"
import { PICKUP_OUTCOMES, PICKUP_REASONS } from "@waste/domain/execution/vocabulary"
import { stopNumber } from "@waste/domain/execution/routes"

import { FILL_LABELS } from "@/lib/data/fill-levels"
import { MASTER_DATA_KIND_DETAILS, masterDataKindOf } from "@/lib/data/master-data-kinds"
import { PICKUP_SERVICE_LABELS } from "@/lib/data/pickup-services"
import { LOCATION_FACT, pointText } from "@/lib/data/ticket-location"
import { NO_ONE } from "@/lib/data/properties"
import { workspaceHref } from "@/lib/data/workspace-href"

import { command, get, listAll } from "../client"
import { said, type Client, type MappingContext, type RecordCommand, type RecordFields, type ResourceAdapter, type ServerModule } from "./adapter"
import { moduleKeyOf } from "@/lib/modules/keys"
import { ofKind, statusLabel, typed, webIdOf } from "@/lib/records/fields"
import { shownOn, wallClockIn } from "@/lib/format/clock"
import { LIVE_MODULE } from "./live"
import { PROPERTY_PREFIX, SHARED_POINT_PREFIX, SUBSCRIPTION_PREFIX } from "@/lib/data/agreements"

import { referenced, refusal } from "./places"
import { nameVia, webIdVia } from "./references"
import { routesWindowFrom } from "./routes"
import { PICKUPS_MODULE, ROUTES_MODULE } from "@/lib/data/routes"

/** The stop's commands, by the names the surfaces send. */
export const REMOVE_PICKUP = "remove"
export const CORRECT_PICKUP = "correct"

/** The web id prefix of a contaminant code, a kind of the master data (M5 of #293). */
const CONTAMINANT_CODE_PREFIX = MASTER_DATA_KIND_DETAILS["contaminant-code"].prefix

const PICKUP_PREFIX = "pickup"

const clockOn = (instant: string, timezone: string | undefined) => wallClockIn(instant, timezone).slice(11, 16)

/** Who put a stop on its route, under its Added by fact (#111): the office's alone, a generated stop saying nothing. */
export const ADDED_BY_THE_OFFICE = "The office"

/**
 * A stop as the wire names it (#700): `GET /pickups` and a route's read carry
 * its container's label, its fraction's name and its place's address, which a
 * command's answer does not. A record of the store names a stop first; the
 * wire's names stand in where the store holds none — a Service Provider's
 * account reads no containers, master data or places — and an id chip only
 * where neither says.
 */
export type WireStop = Pickup & Partial<Pick<NamedPickup, "containerLabel" | "wasteFractionName" | "address">>

/** The place a stop is collected at, by web id, name and street address: the property's or the shared collection point's, whichever it names; the address is its record's, once its module is loaded, else the wire's (#700). `named` is what the reader may call it — its name, else the wire's address — never its id. */
function placeOf(pickup: WireStop, context: MappingContext): { key: "propertyId" | "sharedCollectionPointId"; webId: string; name: string; named: string | undefined; address: string | undefined } | undefined {
  const of = (key: "propertyId" | "sharedCollectionPointId", prefix: string, serverId: string) => {
    const { webId, name } = referenced(context, prefix, serverId)
    const address = context.resolve.byServerId(serverId)?.facts.Address ?? pickup.address
    return { key, webId, name: name ?? address ?? webId, named: name ?? address, address }
  }
  if (pickup.propertyId !== null) return of("propertyId", PROPERTY_PREFIX, pickup.propertyId)
  if (pickup.sharedCollectionPointId !== null) return of("sharedCollectionPointId", SHARED_POINT_PREFIX, pickup.sharedCollectionPointId)
  return undefined
}

/**
 * What a route's page calls a stop (#700): its container, else the place an
 * address-only stop the office added (#111) is collected at — by the store's
 * record where it holds one (`held`, by server id), else by the wire's names,
 * and by an id chip only where neither says.
 */
export function stopCalled(pickup: WireStop, held: (serverId: string) => string | undefined): string {
  if (pickup.containerId !== null) return held(pickup.containerId) ?? pickup.containerLabel ?? webIdOf("asset", pickup.containerId)
  if (pickup.propertyId !== null) return held(pickup.propertyId) ?? pickup.address ?? webIdOf(PROPERTY_PREFIX, pickup.propertyId)
  if (pickup.sharedCollectionPointId !== null) return held(pickup.sharedCollectionPointId) ?? pickup.address ?? webIdOf(SHARED_POINT_PREFIX, pickup.sharedCollectionPointId)
  return "A stop with no place"
}

export function toPickupRecord(pickup: WireStop, context: MappingContext): RecordFields {
  const project = referenced(context, "project", pickup.projectId)
  const projectRecord = context.resolve.byServerId(pickup.projectId)
  const timezone = projectRecord === undefined ? undefined : typed(projectRecord, "timezone")
  const route = context.resolve.byServerId(pickup.routeId)
  const routeWebId = webIdVia(context, "route", pickup.routeId)
  // An address-only stop the office added (#111) names no container.
  const container = pickup.containerId === null ? undefined : referenced(context, "asset", pickup.containerId)
  const containerRecord = pickup.containerId === null ? undefined : context.resolve.byServerId(pickup.containerId)
  const fraction = referenced(context, "fraction", pickup.wasteFractionId)
  const fractionName = fraction.name ?? pickup.wasteFractionName ?? fraction.webId
  const place = placeOf(pickup, context)
  const byTheOffice = pickup.origin === "office"
  // An API from before the service sends none: every stop then emptied its container.
  const service = pickup.service ?? "empty"
  const stop = stopNumber(pickup)
  const status = statusLabel(pickup.status)
  const facts: Record<string, string> = {
    // A role that reads no routes (Customer Service) is told no route rather than its id.
    ...(route === undefined ? {} : { Route: route.name }),
    Stop: String(stop),
    // An emptying reads as the collection it always was; a work order by its service (O3 of #290).
    Type: service === "empty" ? "Collection" : PICKUP_SERVICE_LABELS[service],
    "Waste fraction": fractionName,
    // A project the store does not hold — a Service Provider's account reads none — is not named by its id chip.
    ...(project.name === undefined ? {} : { Project: project.name }),
  }
  // The label a fixture container is linked by on the map; a container the store has not loaded has none to give.
  const label = containerRecord?.facts["Container ID"] ?? containerRecord?.name ?? pickup.containerLabel ?? undefined
  if (label !== undefined) facts["Container ID"] = label
  // The wire names neither (#676): the container's type and the route's planned driver are their records', which the scheme's Stops tab and the Pickups table read; the resolver notes both, so a container retyped or a route reassigned reads the stops again.
  const containerType = containerRecord?.facts["Container type"]
  if (containerType !== undefined) facts["Container Type"] = containerType
  const driver = route?.facts.Driver
  if (driver !== undefined) facts.Driver = driver
  // Where a container stop is: its container's record says it where the store holds one, the wire's address where it does not (#700).
  if (place !== undefined && (container === undefined || containerRecord === undefined)) facts.Address = place.address ?? place.name
  // A clearance stands at its ticket's point (M12 of #293), which names it and addresses it.
  const point = pickup.location == null ? undefined : pointText(pickup.location)
  if (point !== undefined) {
    facts[LOCATION_FACT] = point
    facts.Address = point
  }
  // What a delivery, a removal or a swap books beside its container (O3b of #290): the ledger moves it so when the driver completes the stop.
  if (pickup.subscriptionId != null) facts.Subscription = nameVia(context, SUBSCRIPTION_PREFIX, pickup.subscriptionId)
  if (pickup.replacementContainerId != null) {
    const replacement = context.resolve.byServerId(pickup.replacementContainerId)
    facts.Replacement = replacement?.facts["Container ID"] ?? replacement?.name ?? referenced(context, "asset", pickup.replacementContainerId).webId
  }
  if (pickup.warehouseId != null) facts["Back to warehouse"] = nameVia(context, "warehouse", pickup.warehouseId)
  if (byTheOffice) facts["Added by"] = ADDED_BY_THE_OFFICE
  if (pickup.arrivedAt !== null) facts["Arrived at"] = clockOn(pickup.arrivedAt, timezone)
  // When the stop was decided, under its outcome ("Completed at", "Skipped at"): the table's Service column says the service, not the time.
  if (pickup.status !== "planned" && pickup.outcomeAt !== null) facts[`${status} at`] = clockOn(pickup.outcomeAt, timezone)
  if (pickup.reason !== null) facts.Reason = statusLabel(pickup.reason)
  // The driver's latest estimate (M23 of #293); a payload from before it carries none.
  if (pickup.fill) facts["Fill estimate"] = FILL_LABELS[pickup.fill]
  // The wrong waste the stop was tagged with (M5 of #293), by the master data's row where it is loaded, its chip where it is not.
  const codeRow = pickup.contaminantCodeId == null ? undefined : context.resolve.byServerId(pickup.contaminantCodeId)
  const codeWebId = pickup.contaminantCodeId == null ? undefined : (codeRow?.id ?? webIdOf(CONTAMINANT_CODE_PREFIX, pickup.contaminantCodeId))
  if (codeWebId !== undefined) facts["Contaminant code"] = codeRow?.name ?? codeWebId
  if (pickup.note !== null) facts.Note = pickup.note
  const onRoute = (key: string) => {
    const value = route === undefined ? undefined : typed(route, key)
    return value === undefined ? {} : { [key]: value }
  }
  return {
    // A container the reader does not read is named by its label, its place, then its fraction (the wire's where the store holds none, #700), before its id; a clearance by its point (M12 of #293).
    name: `Stop ${stop} · ${container !== undefined ? (label ?? place?.named ?? fraction.name ?? pickup.wasteFractionName ?? container.webId) : point !== undefined ? `${PICKUP_SERVICE_LABELS[service]} at ${point}` : (place?.name ?? fractionName)}`,
    // The Pickups table's "Route · waste fraction" and "Service" (#675), the service as the route's own stop table says it; what the reader does not read is left out, never its id.
    context: [route?.name, fraction.name ?? pickup.wasteFractionName].filter(Boolean).join(" · "),
    status,
    value: PICKUP_SERVICE_LABELS[service],
    description: byTheOffice
      ? `A stop the office added to its route${point !== undefined ? ", at a point with no container" : container === undefined ? ", at an address with no container" : ""}: generation never moves or skips it, the driver decides it, the dispatcher may remove it or correct its outcome.`
      : "A stop of a dated route: generation wrote it, the driver decides it, the dispatcher may remove it or correct its outcome.",
    facts,
    deepLink: workspaceHref(ROUTES_MODULE, routeWebId),
    projectIds: [project.webId],
    recordKind: "Pickup",
    submittedValues: {
      routeId: routeWebId,
      ...(codeWebId === undefined ? {} : { contaminantCodeId: codeWebId }),
      ...(container === undefined ? {} : { containerId: container.webId }),
      ...(place === undefined ? {} : { [place.key]: place.webId }),
      origin: pickup.origin,
      service,
      wasteFractionId: fraction.webId,
      position: String(pickup.position),
      ...(pickup.sequence === undefined ? {} : { sequence: String(pickup.sequence) }),
      ...onRoute("schemeId"),
      ...onRoute("serviceDate"),
      ...onRoute("operatingDate"),
      status: pickup.status,
      ...(pickup.reason === null ? {} : { reason: pickup.reason }),
    },
  }
}

/** A command posted to its path on the stop, which answers the stop with its proofs. A stop removed or corrected moves its route's progress, on the Routes table and the Live board, and a bulky booking's stop where the booking stands (O11 of #290). */
const onPickup = (path: string, verb: string, toBody: NonNullable<RecordCommand<Pickup>["toBody"]>): RecordCommand<Pickup> => ({
  toBody,
  run: (client, serverId, body) => command<PickupDetail>(client, `/pickups/${serverId}/${path}`, body),
  refused: (record) => `${record.name} was not ${verb}`,
  touches: [moduleKeyOf(ROUTES_MODULE.workspaceId, ROUTES_MODULE.moduleId), moduleKeyOf(LIVE_MODULE.workspaceId, LIVE_MODULE.moduleId), moduleKeyOf("operate", "bulky-bookings")],
})

const isOneOf = <T extends string>(words: readonly T[], value: string): value is T => (words as readonly string[]).includes(value)

export const PICKUP_COMMANDS = {
  [REMOVE_PICKUP]: onPickup("remove", "removed", (input) => {
    const reason = said(input, "reason")
    return reason === undefined ? refusal("reason", "Say why the stop is removed") : { reason }
  }),
  [CORRECT_PICKUP]: onPickup("correct-outcome", "corrected", (input, _record, context) => {
    const outcome = said(input, "outcome")
    if (outcome === undefined || !isOneOf(PICKUP_OUTCOMES, outcome)) return refusal("outcome", "Pick the outcome: completed, skipped or failed")
    const reason = said(input, "reason")
    if ((outcome === "completed") !== (reason === undefined)) return refusal("reason", REASON_WITH_A_MISS)
    if (reason !== undefined && !isOneOf(PICKUP_REASONS, reason)) return refusal("reason", "Pick a reason the API knows")
    const note = said(input, "note")
    if (note === undefined) return refusal("note", "Say why the outcome is corrected")
    // The code (M5 of #293): absent keeps the stop's where the outcome still takes one, None untags, a code is named by its server id.
    const codeWebId = said(input, "contaminantCodeId")
    let contaminantCodeId: string | null | undefined
    if (codeWebId === NO_ONE) contaminantCodeId = null
    else if (codeWebId !== undefined) {
      const row = context.resolve.byServerId(context.resolve.serverIdOf(codeWebId) ?? "")
      const serverId = row !== undefined && masterDataKindOf(row) === "contaminant-code" ? context.resolve.serverIdOf(codeWebId) : undefined
      if (serverId === undefined) return refusal("contaminantCodeId", "Pick a contaminant code the API holds")
      if (outcome !== "completed" && reason !== "contamination") return refusal("contaminantCodeId", CODE_WITH_CONTAMINATION)
      contaminantCodeId = serverId
    }
    // A completion names no reason at all: the contract takes the key's absence, never a null.
    return { outcome, ...(reason === undefined ? {} : { reason }), note, ...(contaminantCodeId === undefined ? {} : { contaminantCodeId }) }
  }),
} satisfies Record<string, RecordCommand<Pickup>>

/** A stop's proofs, in recording order: its own read. */
export async function pickupProofs(client: Client, serverId: string): Promise<ProofOfService[]> {
  return (await get<PickupDetail>(client, `/pickups/${serverId}`)).proofs
}

/** Read URLs for the stop's photos and signatures (O1 of #290), one per proof naming an object, each lasting minutes: the bucket is private, and the API signs. */
export async function pickupProofObjects(client: Client, serverId: string): Promise<ProofObjectLink[]> {
  return (await get<ProofObjectLinks>(client, `/pickups/${serverId}/proof-objects`)).items
}

export function proofObjectNoun(proof: Pick<ProofOfService, "kind">): string {
  return proof.kind === "photo" ? "photo" : proof.kind === "signature" ? "signature" : "file"
}

export function proofLine(proof: ProofOfService, timezone: string | undefined): string {
  const parts = [shownOn(proof.occurredAt, timezone), statusLabel(proof.kind), statusLabel(proof.source)]
  if (proof.outcome) parts.push(statusLabel(proof.outcome))
  if (proof.weightKg !== null) parts.push(`${proof.weightKg} kg`)
  if (proof.note) parts.push(proof.note)
  return parts.join(" · ")
}

const CHANGED_BY_COMMANDS = "A pickup is changed by its commands: remove it from a route that has not started, or correct its outcome"

export const pickupAdapter: ResourceAdapter<WireStop> = {
  prefix: PICKUP_PREFIX,
  owns: ofKind(PICKUP_PREFIX, ["Pickup"]),
  // Planned, completed, skipped and failed move by the driver's device and the dispatcher's commands alone.
  statuses: undefined,
  // The routes' window (routes.ts): a stop is read with its route.
  list: (client) => listAll<PickupListItem>(client, "/pickups", { from: routesWindowFrom() }),
  toRecord: toPickupRecord,
  kept: { path: "", message: CHANGED_BY_COMMANDS },
  commands: PICKUP_COMMANDS,
}

/** Route Studio › Pickups: every route's stops, after the routes and the containers they name. */
export const pickupsModule = {
  ...PICKUPS_MODULE,
  resources: [pickupAdapter],
} satisfies ServerModule

export type { Client }
