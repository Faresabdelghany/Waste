// Properties and property groups on the prototype's records (Issue #184,
// slice 9b of #81): the Registry's places and their sets
// (`@waste/contracts/customers`, imported as types so no zod reaches the
// bundle; the routes are apps/api/src/routes/{properties,property-groups}.ts)
// as the rows of `customers.properties` and `customers.groups`. The forms
// they write through are lib/data/properties.ts's, whose field ids the
// mappings here speak.
//
// A property names its parties — a customer and what it is to the property —
// through the switched contacts module, a group its member properties through
// the properties loaded just before it, and each resolves its project through
// the organisation: by web id on the record, the server's id on a write,
// refused where the store holds no such row of the kind, an id chip
// (`customer-<uuid>`) where the row is not loaded. A set is replaced whole
// through its own route (`PUT /properties/:id/parties`, `PUT …/members`), never
// on a patch: an edit is the record's `PATCH` for the fields that moved, then
// the set's `PUT` when the set did, two requests as a station's fractions are.
// A member already in a group keeps the role it holds; a new one joins in the
// form's role for new members. A party holds its role over a period (#374), and
// a record names those in force on the project's today, the set its `PUT`
// replaces.
//
// Statuses are the wire's, on the patch: a property active or inactive, a group
// draft, active or inactive, each listed as the adapter's `statuses`, so the
// lifecycle's other labels (Prospect, On hold, Archived) are refused before the
// API sees them. What a status gates is the API's (#79): a subscription or a
// placement at an inactive property is its 409, whose sentence the store's
// toast shows.
//
// Ids, rule (b) of the plan on #81: no fixture lends its id. Nothing on
// fixtures names a property or a group by id, and a property's address — its
// natural handle, which the seed spells as the fixtures do — is no key on the
// wire, so every row is `<prefix>-<uuid>` from the start.
import type { Property, PropertyGroup, PropertyGroupMember, PropertyParty, PropertyPartyHeld } from "@waste/contracts/customers"
import { splitList } from "@/lib/prototype/record-values"
import { periodOn } from "@waste/domain/periods"
import { SET_MAX } from "@waste/domain/requests"
import {
  PROPERTY_GROUP_MEMBER_ROLES,
  PROPERTY_GROUP_PURPOSES,
  PROPERTY_GROUP_STATUSES,
  PROPERTY_KINDS,
  PROPERTY_PARTY_ROLES,
  PROPERTY_STATUSES,
} from "@waste/domain/registry/vocabulary"

import { type BusinessRecord } from "@/lib/data/business-modules"
import {
  GROUP_MEMBER_FACTS,
  GROUP_PREFIX,
  GROUP_PURPOSE_LABELS,
  isPropertyGroupRecord,
  isPropertyRecord,
  MEMBER_ROLE_KEY,
  MEMBER_ROLES_KEY,
  MEMBERS_KEY,
  NO_ONE,
  PARTY_FIELDS,
  PARTY_ROLE_LABELS,
  PROPERTIES_MODULE,
  PROPERTY_FORM,
  PROPERTY_GROUP_FORM,
  PROPERTY_GROUP_RECORD_KIND,
  PROPERTY_GROUPS_MODULE,
  PROPERTY_KIND_LABELS,
  PROPERTY_PREFIX,
  PROPERTY_RECORD_KIND,
} from "@/lib/data/properties"

import { AGREEMENTS_MODULE, isSubscriptionRecord } from "@/lib/data/agreements"
import { formLabels } from "@/lib/data/business-form-records"
import { servicesSummary } from "@/lib/data/place-services"
import { moduleKeyOf } from "@/lib/modules/keys"

import { create, get, listAll, patch, put } from "../client"
import { PartialWrite, patchOf, type Client, type MappingContext, type Resolver, type Resource, type ResourceAdapter, type ServerModule } from "./adapter"
import { isLocalRefusal, statusLabel, typed, type LocalRefusal } from "@/lib/records/fields"
import { isCompanyRecord } from "./organisation"
import { coordinatesFact, coordinatesOf, createStatusOf, patchStatusOf, pointOf, projectMoved, projectServerIdOf, referenced, refusal, requiredText, sameSet, tokenOf, withStatus } from "./places"
import { todayIn } from "./clock"
import { referencedServerId } from "./references"
import { customerAdapter } from "./registry"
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

/** The chip a customer the store has not loaded is named by: the one prefix of either kind. */
const CUSTOMER_CHIP = "customer"

/** A customer of the contacts module — a person or an organisation — and never the tenant's own company, which carries `company-` too. */
const isCustomer = (record: BusinessRecord) => customerAdapter.owns(record) && !isCompanyRecord(record)

const PICK_CUSTOMERS = "Pick customers"
const PICK_CUSTOMER = "Pick a customer"
const PICK_PROPERTIES = "Pick properties"
const BOTH_OR_NEITHER = "Give both the latitude and the longitude, or neither"

const SET_TOO_LONG = `A form names at most ${SET_MAX} of a set; a longer one arrives through an import`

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
const GROUP_LABELS = { ...formLabels(PROPERTY_GROUP_FORM, { members: MEMBERS_KEY }), status: "Status" }

/**
 * The record's patch, then its set's whole replacement: the answer is the row
 * as the last request left it. A set the API refuses after the patch landed
 * is a `PartialWrite` carrying the row the patch left — the set as it was,
 * since the refused request changed nothing — which the store shows under
 * the refusal rather than the row as it stood before the edit.
 */
async function patchThenReplace<R extends Resource>(client: Client, path: string, fields: object | undefined, setPath: string, set: object | undefined): Promise<R> {
  let row: R | undefined
  if (fields !== undefined) row = await patch<R>(client, path, fields)
  if (set !== undefined) {
    try {
      row = await put<R>(client, setPath, set)
    } catch (error) {
      if (row !== undefined) throw new PartialWrite(error, row)
      throw error
    }
  }
  return row ?? (await get<R>(client, path))
}

const transitionsFrom = (statuses: readonly string[], status: string) => statuses.filter((candidate) => candidate !== status).map(statusLabel)

const distinct = (names: readonly string[]) => [...new Set(names)]

const countLabel = (count: number, one: string, many: string) => (count === 0 ? "No members" : `${count} ${count === 1 ? one : many}`)

/** The customer a record names under `key`, as a server id: null for none — blank, or None picked (`NO_ONE`) — a refusal for one the store does not hold as a customer. */
function customerServerIdOf(record: BusinessRecord, key: string, context: MappingContext): string | null | LocalRefusal {
  const webId = typed(record, key)
  if (webId === undefined || webId === NO_ONE) return null
  return referencedServerId(webId, CUSTOMER_CHIP, context, { owns: isCustomer }) ?? refusal(key, PICK_CUSTOMER)
}

/** Each entry of a set as the store knows the row it names — its web id, its name where loaded — with the role it holds. */
function entriesOf<Role extends string>(entries: readonly { id: string; role: Role }[], prefix: string, context: MappingContext) {
  return entries.map((entry) => ({ ...referenced(context, prefix, entry.id), role: entry.role }))
}

const withFact = (label: string, value: string | undefined): Record<string, string> => (value === undefined ? {} : { [label]: value })

const ROLE_WORDS: Readonly<Record<PropertyParty["role"], string>> = { owner: "owner", payer: "payer", tenant: "tenant", administrator: "administrator", "service-contact": "service contact" }

/**
 * What a move booked ahead changes (#374), as one fact: a party in force today
 * whose role ends on a later day leaves then, and a party from a later day
 * joins then, each by name and role, in day order. Nothing when nothing is
 * booked.
 */
function bookedAhead(parties: readonly PropertyPartyHeld[], today: string, context: MappingContext): string | undefined {
  const changes = parties.flatMap((party) => [
    ...(periodOn(party, today) === "upcoming" ? [{ day: party.validFrom, party, verb: "joins" }] : []),
    ...(periodOn(party, today) !== "upcoming" && party.validTo !== null ? [{ day: party.validTo, party, verb: "leaves" }] : []),
  ])
  if (changes.length === 0) return undefined
  changes.sort((left, right) => (left.day === right.day ? (left.verb < right.verb ? 1 : -1) : left.day < right.day ? -1 : 1))
  const named = entriesOf(changes.map((change) => ({ id: change.party.customerId, role: change.party.role })), CUSTOMER_CHIP, context)
  return changes.map((change, index) => `${named[index].label} ${change.verb} as ${ROLE_WORDS[change.party.role]} on ${change.day}`).join(" · ")
}

function roleFacts<Role extends string>(entries: readonly { webId: string; label: string; role: Role }[], roles: readonly Role[], labels: Readonly<Record<Role, string>>): Record<string, string> {
  const facts: Record<string, string> = {}
  for (const role of roles) {
    const holders = entries.filter((entry) => entry.role === role).map((entry) => entry.label)
    if (holders.length > 0) facts[labels[role]] = holders.join(" · ")
  }
  return facts
}

const pairKey = (id: string, role: string) => `${id} ${role}`

/** What a property's update carries: a patch of the property, the whole set of parties, or both, each to its own route. */
type PropertyWrite = { property?: object; parties?: PropertyParty[] }

/** The parties a record names, one field per role in the wire's role order, as server ids; a refusal at the field naming one the store does not hold as a customer. */
function partiesOf(record: BusinessRecord, context: MappingContext): PropertyParty[] | LocalRefusal {
  const parties: PropertyParty[] = []
  const named = new Set<string>()
  for (const role of PROPERTY_PARTY_ROLES) {
    const key = PARTY_FIELDS[role]
    for (const webId of splitList(typed(record, key))) {
      const customerId = referencedServerId(webId, CUSTOMER_CHIP, context, { owns: isCustomer })
      if (customerId === undefined) return refusal(key, PICK_CUSTOMERS)
      // The contract names each pair once; a pick made twice is one party.
      if (named.has(pairKey(customerId, role))) continue
      named.add(pairKey(customerId, role))
      parties.push({ customerId, role })
      if (parties.length > SET_MAX) return refusal(key, SET_TOO_LONG)
    }
  }
  return parties
}

/** The agreements module, whose subscriptions name the property each is delivered at. */
const AGREEMENTS_KEY = moduleKeyOf(AGREEMENTS_MODULE.workspaceId, AGREEMENTS_MODULE.moduleId)

/** The subscriptions a mapping pass reads, by the server id of the property each is delivered at: once per resolver, not once per property. */
const subscriptionsUnder = new WeakMap<Resolver, ReadonlyMap<string, readonly BusinessRecord[]>>()

/**
 * The subscriptions delivered at a property (#753), as the agreements module
 * holds them: the Services column's reading. The module is scanned, so the
 * properties are read again once its rows move; none where it is not read.
 */
function subscriptionsAtProperty(propertyId: string, context: MappingContext): readonly BusinessRecord[] {
  let byProperty = subscriptionsUnder.get(context.resolve)
  if (byProperty === undefined) {
    const grouped = new Map<string, BusinessRecord[]>()
    for (const subscription of context.resolve.filter(AGREEMENTS_KEY, isSubscriptionRecord)) {
      const webId = typed(subscription, "propertyId")
      const serverId = webId === undefined ? undefined : referencedServerId(webId, PROPERTY_PREFIX, context)
      if (serverId !== undefined) grouped.set(serverId, [...(grouped.get(serverId) ?? []), subscription])
    }
    byProperty = grouped
    subscriptionsUnder.set(context.resolve, byProperty)
  }
  return byProperty.get(propertyId) ?? []
}

const propertyKind = (record: BusinessRecord) => tokenOf(record, "propertyType", PROPERTY_KINDS, "kind", "a property")

export const propertyAdapter: ResourceAdapter<Property, unknown, PropertyWrite> = {
  prefix: PROPERTY_PREFIX,
  labels: PROPERTY_LABELS,
  auditTable: "property",
  owns: isPropertyRecord,
  statuses: PROPERTY_STATUSES,
  list: (client) => listAll<Property>(client, "/properties"),
  toRecord: (property, context) => {
    const project = referenced(context, "project", property.projectId)
    // The record's parties are today's on the project's clock (#374): a move booked ahead is not yet the set a form edits, nor what `PUT …/parties` sends back.
    const projectRow = context.resolve.byServerId(property.projectId)
    const today = todayIn(context, projectRow === undefined ? undefined : typed(projectRow, "timezone"))
    const parties = entriesOf(property.parties.filter((party) => periodOn(party, today) !== "upcoming").map((party) => ({ id: party.customerId, role: party.role })), CUSTOMER_CHIP, context)
    const holders = (role: PropertyParty["role"]) => parties.filter((party) => party.role === role).map((party) => party.label)
    const owners = holders("owner").join(", ")
    const payers = holders("payer").join(", ")
    return {
      name: property.name,
      context: `${owners || "No owner"} · ${payers ? `Payer ${payers}` : "No payer"}`,
      status: statusLabel(property.status),
      // What it is served with today: each subscription in force there (#753).
      value: servicesSummary(subscriptionsAtProperty(property.id, context)),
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
        ...roleFacts(parties, PROPERTY_PARTY_ROLES, PARTY_ROLE_LABELS),
        ...withFact("Booked ahead", bookedAhead(property.parties, today, context)),
      },
      related: distinct(parties.map((party) => party.label)),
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
        ...Object.fromEntries(PROPERTY_PARTY_ROLES.map((role) => [PARTY_FIELDS[role], parties.filter((party) => party.role === role).map((party) => party.webId).join(",")])),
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
    const parties = partiesOf(record, context)
    if (isLocalRefusal(parties)) return parties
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
      parties,
    }
  },
  toPatchBody: (before, after, context) => {
    if (projectMoved(before, after)) return refusal("projectId", "A property stays in its project")
    const kind = propertyKind(after)
    if (isLocalRefusal(kind)) return kind
    const location = pointOf(after, BOTH_OR_NEITHER)
    if (isLocalRefusal(location)) return location
    const parties = partiesOf(after, context)
    if (isLocalRefusal(parties)) return parties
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
    // A set the store could not read before (a party of a customer not loaded) is replaced only when the form changed it.
    const was = partiesOf(before, context)
    const partiesMoved = isLocalRefusal(was) || !sameSet(was.map((party) => pairKey(party.customerId, party.role)), parties.map((party) => pairKey(party.customerId, party.role)))
    if (property === null && !partiesMoved) return null
    const write: PropertyWrite = { ...(property === null ? {} : { property: registersAddress(property) }), ...(partiesMoved ? { parties } : {}) }
    return write
  },
  create: (client, body) => create<Property>(client, "/properties", body).then((created) => created.body),
  update: (client, serverId, write) => {
    return patchThenReplace<Property>(client, `/properties/${serverId}`, write.property, `/properties/${serverId}/parties`, write.parties === undefined ? undefined : { parties: write.parties })
  },
}

type Member<Role extends string> = { propertyId: string; role: Role }

/** The roles the record's members already hold, by web id: what the load wrote under `MEMBER_ROLES_KEY`, nothing for a row not yet on the API. */
function rolesHeld(record: BusinessRecord | undefined): Readonly<Record<string, string>> {
  const text = record === undefined ? undefined : typed(record, MEMBER_ROLES_KEY)
  if (text === undefined) return {}
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed !== null && typeof parsed === "object" ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

/**
 * The members a record names, as server ids with their roles: each property
 * picked, in the role it already holds in `held`'s record, else the form's
 * role for new members; a refusal at the field for a property the store does
 * not hold, or a role the wire lacks.
 */
function membersOf<Role extends string>(record: BusinessRecord, held: BusinessRecord | undefined, roles: readonly Role[], noun: string, context: MappingContext): Member<Role>[] | LocalRefusal {
  const newRole = tokenOf(record, MEMBER_ROLE_KEY, roles, "role", noun) ?? roles[0]
  if (isLocalRefusal(newRole)) return newRole
  const holding = rolesHeld(held)
  const members: Member<Role>[] = []
  for (const webId of splitList(typed(record, MEMBERS_KEY))) {
    const propertyId = referencedServerId(webId, PROPERTY_PREFIX, context, { owns: isPropertyRecord })
    if (propertyId === undefined) return refusal(MEMBERS_KEY, PICK_PROPERTIES)
    // A property is a member or it is not: the contract names each once.
    if (members.some((member) => member.propertyId === propertyId)) continue
    const kept = holding[webId]
    members.push({ propertyId, role: kept !== undefined && (roles as readonly string[]).includes(kept) ? (kept as Role) : (newRole as Role) })
    if (members.length > SET_MAX) return refusal(MEMBERS_KEY, SET_TOO_LONG)
  }
  return members
}

/** Whether the members moved, as a set of pairs: an order is how they were ticked, not a change. */
function membersMoved<Role extends string>(before: BusinessRecord, members: readonly Member<Role>[], roles: readonly Role[], noun: string, context: MappingContext): boolean {
  const was = membersOf(before, before, roles, noun, context)
  return isLocalRefusal(was) || !sameSet(was.map((member) => pairKey(member.propertyId, member.role)), members.map((member) => pairKey(member.propertyId, member.role)))
}

/** The member values a record carries: the properties picked, the role new members join as, and the roles held (MEMBER_ROLES_KEY). */
function memberValues<Role extends string>(members: readonly { webId: string; role: Role }[], defaultRole: Role) {
  return {
    [MEMBERS_KEY]: members.map((member) => member.webId).join(","),
    [MEMBER_ROLE_KEY]: defaultRole,
    [MEMBER_ROLES_KEY]: JSON.stringify(Object.fromEntries(members.map((member) => [member.webId, member.role]))),
  }
}

/** What a group's update carries: a patch of the group, the whole membership, or both, each to its own route. */
type GroupWrite = { group?: object; members?: PropertyGroupMember[] }

const GROUP_NOUN = "a property group"
const GROUP_MEMBER = "a group member"

export const propertyGroupAdapter: ResourceAdapter<PropertyGroup, unknown, GroupWrite> = {
  prefix: GROUP_PREFIX,
  labels: GROUP_LABELS,
  auditTable: "property_group",
  owns: isPropertyGroupRecord,
  statuses: PROPERTY_GROUP_STATUSES,
  list: (client) => listAll<PropertyGroup>(client, "/property-groups"),
  toRecord: (group, context) => {
    const project = referenced(context, "project", group.projectId)
    const responsible = group.responsibleCustomerId === null ? undefined : referenced(context, CUSTOMER_CHIP, group.responsibleCustomerId)
    const members = entriesOf(group.members.map((member) => ({ id: member.propertyId, role: member.role })), PROPERTY_PREFIX, context)
    const purpose = GROUP_PURPOSE_LABELS[group.purpose]
    return {
      name: group.name,
      context: responsible === undefined ? purpose : `${purpose} · ${responsible.label}`,
      status: statusLabel(group.status),
      value: countLabel(members.length, "property", "properties"),
      facts: {
        Purpose: purpose,
        ...(responsible === undefined ? {} : { "Responsible customer": responsible.label }),
        ...(project.name === undefined ? {} : { Project: project.name }),
        ...roleFacts(members, PROPERTY_GROUP_MEMBER_ROLES, GROUP_MEMBER_FACTS),
      },
      // No related chips: a chip links through the fixtures' index to a fixture id no server property carries (rule (b)); the facts name the members.
      related: [],
      allowedTransitions: transitionsFrom(PROPERTY_GROUP_STATUSES, group.status),
      projectIds: [project.webId],
      recordKind: PROPERTY_GROUP_RECORD_KIND,
      submittedValues: {
        projectId: project.webId,
        name: group.name,
        purpose: group.purpose,
        responsibleCustomerId: responsible?.webId ?? "",
        ...memberValues(members, PROPERTY_GROUP_MEMBER_ROLES[0]),
      },
    }
  },
  toCreateBody: (record, context) => {
    const projectId = projectServerIdOf(record, context)
    if (isLocalRefusal(projectId)) return projectId
    const name = requiredText(record, "name", "A property group", "a name")
    if (isLocalRefusal(name)) return name
    const purpose = tokenOf(record, "purpose", PROPERTY_GROUP_PURPOSES, "purpose", GROUP_NOUN) ?? refusal("purpose", "A property group needs a purpose")
    if (isLocalRefusal(purpose)) return purpose
    const status = createStatusOf(record, PROPERTY_GROUP_STATUSES, GROUP_NOUN)
    if (isLocalRefusal(status)) return status
    const responsibleCustomerId = customerServerIdOf(record, "responsibleCustomerId", context)
    if (isLocalRefusal(responsibleCustomerId)) return responsibleCustomerId
    const members = membersOf(record, undefined, PROPERTY_GROUP_MEMBER_ROLES, GROUP_MEMBER, context)
    if (isLocalRefusal(members)) return members
    return {
      projectId,
      name,
      purpose,
      ...(responsibleCustomerId === null ? {} : { responsibleCustomerId }),
      ...(status === undefined ? {} : { status }),
      members,
    }
  },
  toPatchBody: (before, after, context) => {
    if (projectMoved(before, after)) return refusal("projectId", "A property group stays in its project")
    const purpose = tokenOf(after, "purpose", PROPERTY_GROUP_PURPOSES, "purpose", GROUP_NOUN)
    if (isLocalRefusal(purpose)) return purpose
    const responsible = customerServerIdOf(after, "responsibleCustomerId", context)
    if (isLocalRefusal(responsible)) return responsible
    const members = membersOf(after, before, PROPERTY_GROUP_MEMBER_ROLES, GROUP_MEMBER, context)
    if (isLocalRefusal(members)) return members
    const status = patchStatusOf(before, after, PROPERTY_GROUP_STATUSES, GROUP_NOUN)
    if (isLocalRefusal(status)) return status
    const group = withStatus(
      patchOf(before, after, (record) => {
        const customer = customerServerIdOf(record, "responsibleCustomerId", context)
        return {
          name: typed(record, "name") ?? record.name,
          purpose: typed(record, "purpose"),
          responsibleCustomerId: isLocalRefusal(customer) ? undefined : customer,
        }
      }),
      before,
      status,
      PROPERTY_GROUP_STATUSES,
    )
    const moved = membersMoved(before, members, PROPERTY_GROUP_MEMBER_ROLES, GROUP_MEMBER, context)
    if (group === null && !moved) return null
    const write: GroupWrite = { ...(group === null ? {} : { group }), ...(moved ? { members } : {}) }
    return write
  },
  create: (client, body) => create<PropertyGroup>(client, "/property-groups", body).then((created) => created.body),
  update: (client, serverId, write) => {
    return patchThenReplace<PropertyGroup>(client, `/property-groups/${serverId}`, write.group, `/property-groups/${serverId}/members`, write.members === undefined ? undefined : { members: write.members })
  },
}

/** Customers › Properties: the service addresses and who their customers are. */
export const propertiesModule = { ...PROPERTIES_MODULE, resources: [propertyAdapter] } satisfies ServerModule

/** Customers › Property Groups, after the properties they gather. */
export const propertyGroupsModule = { ...PROPERTY_GROUPS_MODULE, resources: [propertyGroupAdapter] } satisfies ServerModule

export type { Client }
