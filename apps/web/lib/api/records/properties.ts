// Properties on the prototype's records (Issue #184, slice 9b of #81): the
// Registry's places (`@waste/contracts/properties`, imported as types so no
// zod reaches the bundle; the routes are apps/api/src/routes/properties.ts) as
// the rows of `customers.properties`. The forms they write through are
// lib/data/properties.ts's, whose field ids the mappings here speak.
//
// A property resolves its project through the organisation: by web id on the
// record, the server's id on a write, refused where the store holds no such
// row. What it is served with is read off the containers module: the
// containers whose placement stands there today.
//
// Statuses are the wire's, on the patch: a property active or inactive, listed
// as the adapter's `statuses`, so the lifecycle's other labels (Prospect, On
// hold, Archived) are refused before the API sees them. What a status gates is
// the API's (#79): a placement at an inactive property is its 409, whose
// sentence the store's toast shows.
//
// Ids, rule (b) of the plan on #81: no fixture lends its id. Nothing on
// fixtures names a property by id, and a property's address — its natural
// handle, which the seed spells as the fixtures do — is no key on the wire, so
// every row is `<prefix>-<uuid>` from the start.
import type { Property } from "@waste/contracts/properties"
import { PROPERTY_KINDS, PROPERTY_STATUSES } from "@waste/domain/registry/vocabulary"

import { formLabels } from "@/lib/data/business-form-records"
import { type BusinessRecord } from "@/lib/data/business-modules"
import { CONTAINERS_MODULE } from "@/lib/data/containers"
import { SERVES_AT_KEY, servicesSummary } from "@/lib/data/place-services"
import { isPropertyRecord, PROPERTIES_MODULE, PROPERTY_FORM, PROPERTY_KIND_LABELS, PROPERTY_PREFIX, PROPERTY_RECORD_KIND } from "@/lib/data/properties"
import { moduleKeyOf } from "@/lib/modules/keys"
import { isLocalRefusal, statusLabel, typed } from "@/lib/records/fields"

import { create, listAll, patch } from "../client"
import { patchOf, type MappingContext, type Resolver, type ResourceAdapter, type ServerModule } from "./adapter"
import { coordinatesFact, coordinatesOf, createStatusOf, patchStatusOf, pointOf, projectMoved, projectServerIdOf, referenced, refusal, requiredText, tokenOf, withStatus } from "./places"
import { referencedServerId } from "./references"
import { windowFact, windowOf, windowValues, type WindowKeys } from "./time-windows"

/** The form's access hours (O14 of #290). */
const SERVICE_WINDOW_KEYS: WindowKeys = { from: "serviceWindowStart", to: "serviceWindowEnd" }

/** A patch that picks an address from the register names it by its id alone: its designation is the API's to write, and the two together are refused (#291 C13). */
function registersAddress<Patch extends { address?: unknown; addressId?: unknown }>(patch: Patch): Patch {
  if (typeof patch.addressId !== "string") return patch
  const rest = { ...patch }
  delete rest.address
  return rest
}

const BOTH_OR_NEITHER = "Give both the latitude and the longitude, or neither"

/**
 * The form's label of each path a refusal may name: the form's own field ids,
 * which the local refusals use, and the wire's paths where the two differ. A
 * status moves by the details' lifecycle actions, so it is the record's Status,
 * never the create form's "Initial state".
 */
const PROPERTY_LABELS = formLabels(PROPERTY_FORM, {
  name: "displayName",
  address: "serviceAddress",
  kind: "propertyType",
  notes: "specialConditions",
  "serviceWindow.from": SERVICE_WINDOW_KEYS.from,
  "serviceWindow.to": SERVICE_WINDOW_KEYS.to,
})
const transitionsFrom = (statuses: readonly string[], status: string) => statuses.filter((candidate) => candidate !== status).map(statusLabel)

/** The containers module, whose rows name the property each stands at today. */
const CONTAINERS_KEY = moduleKeyOf(CONTAINERS_MODULE.workspaceId, CONTAINERS_MODULE.moduleId)

/** The containers a mapping pass reads, by the server id of the property each stands at today: once per resolver, not once per property. */
const containersUnder = new WeakMap<Resolver, ReadonlyMap<string, readonly BusinessRecord[]>>()

/**
 * The containers standing at a property today (#753), as the containers module
 * holds them: the Containers column's reading. The module is scanned, so the
 * properties are read again once its rows move; none where it is not read.
 */
function containersAtProperty(propertyId: string, context: MappingContext): readonly BusinessRecord[] {
  let byProperty = containersUnder.get(context.resolve)
  if (byProperty === undefined) {
    const grouped = new Map<string, BusinessRecord[]>()
    for (const container of context.resolve.filter(CONTAINERS_KEY, (record) => typed(record, SERVES_AT_KEY) !== undefined)) {
      const webId = typed(container, SERVES_AT_KEY)
      const serverId = webId === undefined ? undefined : referencedServerId(webId, PROPERTY_PREFIX, context)
      if (serverId !== undefined) grouped.set(serverId, [...(grouped.get(serverId) ?? []), container])
    }
    byProperty = grouped
    containersUnder.set(context.resolve, byProperty)
  }
  return byProperty.get(propertyId) ?? []
}

const propertyKind = (record: BusinessRecord) => tokenOf(record, "propertyType", PROPERTY_KINDS, "kind", "a property")

export const propertyAdapter: ResourceAdapter<Property> = {
  prefix: PROPERTY_PREFIX,
  labels: PROPERTY_LABELS,
  auditTable: "property",
  owns: isPropertyRecord,
  statuses: PROPERTY_STATUSES,
  list: (client) => listAll<Property>(client, "/properties"),
  toRecord: (property, context) => {
    const project = referenced(context, "project", property.projectId)
    return {
      name: property.name,
      context: `${property.address} · ${PROPERTY_KIND_LABELS[property.kind]}`,
      status: statusLabel(property.status),
      // What it is served with today: the containers standing there (#753).
      value: servicesSummary(containersAtProperty(property.id, context)),
      description: property.notes ?? "",
      facts: {
        "Property type": PROPERTY_KIND_LABELS[property.kind],
        Address: property.address,
        ...(property.addressId === null ? {} : { "Address register": "Found in the register" }),
        ...(property.registryId === null ? {} : { "Registry identifier": property.registryId }),
        ...(property.location === null ? {} : { Coordinates: coordinatesFact(property.location) }),
        ...(property.driverInstructions ? { "Driver instructions": property.driverInstructions } : {}),
        ...(property.serviceWindow === null ? {} : { "Access hours": windowFact(property.serviceWindow) }),
        ...(project.name === undefined ? {} : { Project: project.name }),
      },
      related: [],
      allowedTransitions: transitionsFrom(PROPERTY_STATUSES, property.status),
      projectIds: [project.webId],
      recordKind: PROPERTY_RECORD_KIND,
      submittedValues: {
        projectId: project.webId,
        displayName: property.name,
        serviceAddress: property.address,
        addressId: property.addressId ?? "",
        registryId: property.registryId ?? "",
        propertyType: property.kind,
        ...coordinatesOf(property.location),
        specialConditions: property.notes ?? "",
        driverInstructions: property.driverInstructions ?? "",
        ...windowValues(property.serviceWindow, SERVICE_WINDOW_KEYS),
      },
    }
  },
  toCreateBody: (record, context) => {
    const projectId = projectServerIdOf(record, context)
    if (isLocalRefusal(projectId)) return projectId
    const name = requiredText(record, "displayName", "A property", "a name")
    if (isLocalRefusal(name)) return name
    // An address found in the register goes as its id, whose designation the API stores (#291 C13); a typed one as its text.
    const addressId = typed(record, "addressId")
    const address = requiredText(record, "serviceAddress", "A property", "an address")
    if (isLocalRefusal(address)) return address
    const kind = propertyKind(record) ?? refusal("propertyType", "A property needs a property type")
    if (isLocalRefusal(kind)) return kind
    const location = pointOf(record, BOTH_OR_NEITHER)
    if (isLocalRefusal(location)) return location
    const status = createStatusOf(record, PROPERTY_STATUSES, "a property")
    if (isLocalRefusal(status)) return status
    const serviceWindow = windowOf(record, SERVICE_WINDOW_KEYS)
    if (isLocalRefusal(serviceWindow)) return serviceWindow
    const registryId = typed(record, "registryId")
    const notes = typed(record, "specialConditions")
    const driverInstructions = typed(record, "driverInstructions")
    return {
      projectId,
      name,
      ...(addressId === undefined ? { address } : { addressId }),
      ...(registryId === undefined ? {} : { registryId }),
      kind,
      ...(location === null ? {} : { location }),
      ...(notes === undefined ? {} : { notes }),
      ...(driverInstructions === undefined ? {} : { driverInstructions }),
      ...(serviceWindow === null ? {} : { serviceWindow }),
      ...(status === undefined ? {} : { status }),
    }
  },
  toPatchBody: (before, after) => {
    if (projectMoved(before, after)) return refusal("projectId", "A property stays in its project")
    const kind = propertyKind(after)
    if (isLocalRefusal(kind)) return kind
    const location = pointOf(after, BOTH_OR_NEITHER)
    if (isLocalRefusal(location)) return location
    const status = patchStatusOf(before, after, PROPERTY_STATUSES, "a property")
    if (isLocalRefusal(status)) return status
    const serviceWindow = windowOf(after, SERVICE_WINDOW_KEYS)
    if (isLocalRefusal(serviceWindow)) return serviceWindow
    const property = withStatus(
      patchOf(before, after, (record) => {
        const point = pointOf(record, "")
        const window = windowOf(record, SERVICE_WINDOW_KEYS)
        return {
          name: typed(record, "displayName") ?? record.name,
          address: typed(record, "serviceAddress"),
          addressId: typed(record, "addressId") ?? null,
          registryId: typed(record, "registryId") ?? null,
          kind: typed(record, "propertyType"),
          location: isLocalRefusal(point) ? undefined : point,
          notes: typed(record, "specialConditions") ?? null,
          driverInstructions: typed(record, "driverInstructions") ?? null,
          serviceWindow: isLocalRefusal(window) ? undefined : window,
        }
      }),
      before,
      status,
      PROPERTY_STATUSES,
    )
    return property === null ? null : registersAddress(property)
  },
  create: (client, body) => create<Property>(client, "/properties", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Property>(client, `/properties/${serverId}`, body),
}

/** Properties: the service addresses, each with the containers standing there. */
export const propertiesModule = { ...PROPERTIES_MODULE, resources: [propertyAdapter] } satisfies ServerModule
