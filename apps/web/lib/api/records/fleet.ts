// The fleet on the prototype's records (Issue #180, slice 5a of #81): the
// Vehicle with its compartments as `fleet.vehicles`, the Driver as
// `fleet.drivers`. The wire shapes are the contracts' (`@waste/contracts/
// fleet`), imported as types so no zod reaches the bundle; the routes are
// apps/api/src/routes/{vehicles,drivers}.ts. The places' helpers
// (records/places.ts) name the project, the provider and the home depot the
// same way a place does.
//
// A vehicle record spells what the fixtures spelled and what the wizard's
// fleet readers read (lib/prototype/route-schemes/fleet-profiles): the name
// is `callsign · plate`, the context `type tonnage · depot` ("Rear loader 18
// t · Nordhavn Depot", the canonical type first so `vehicleTypeOfRecord`
// finds it), the Capacity fact "18 t", the typed `requiredLicenceClass` in
// the display spelling (`C`) and `resourceKind` for a trailer. The generic
// form's fields carry the rest: its "Asset reference" is the yard's callsign
// on the wire, its rated capacity the payload in kilograms, its licence
// class is turned into the vocabulary's token on the way out and back into
// the card's spelling on the way in. The fuel is a select over the wire's
// six, the vehicle type a picker at the master module, by web id through
// the resolver.
//
// Compartments travel with the vehicle, replaced whole through
// `PUT /vehicles/:id/compartments`. The generic form has one multiselect of
// waste fractions, so a create makes one compartment carrying them (with the
// form's volume as its litres), and an edit that moves the fractions or the
// volume re-puts that one compartment, keeping its name and capacities. The
// compartments one by one — each its name, its payload, its litres and its
// fractions — are the vehicle's details' editor (O7 of #290,
// commands/compartment-surfaces.tsx), sent as the `SET_COMPARTMENTS`
// command, which puts the whole list; a vehicle of several compartments is
// not re-cut from the generic form's one slot, and that edit is refused by
// name, pointing there. The list the vehicle had is kept on the record under
// `COMPARTMENTS_KEY`, as a role keeps its grants, so a patch can rebuild the
// whole list from it, and as the editor's drafts under
// `COMPARTMENT_DRAFTS_KEY`, its fractions by web id.
//
// A driver's licence is read literally — the class and the last day it holds
// — and judged here only by the domain's rule for whether it has run out on
// the project's day, which the Licence fact says; any other judgement is the
// API's, and the wizard's readers ask it. The form's "Enable Driver App access" and
// "Linked user account" are the wire's `userAccountId`: on with an account,
// off is null. Statuses are the wire's, the lifecycle's Invited and Absent
// being an account's word and a dated window — the window a driver's absence
// (records/availability.ts, O6 of #290), recorded from the driver's details;
// a create under the form's default Invited says no status, so the API's
// default stands.
import type { Driver, Vehicle, VehicleCompartment } from "@waste/contracts/fleet"
import { A_POWERED_VEHICLE_HAS_A_COMPARTMENT, PROVIDER_WITH_PROVIDER_EMPLOYMENT } from "@waste/domain/resources/fleet"
import { displayLicenceClass, isLicenceClassToken, licenceRefusal } from "@waste/domain/resources/licence"
import { PROVIDER_WITH_PROVIDER_OWNERSHIP } from "@waste/domain/resources/places"
import { DRIVER_STATUSES, EMPLOYMENT_TYPES, FUEL_TYPES, LICENCE_CLASSES, VEHICLE_KINDS, VEHICLE_OWNERSHIPS, VEHICLE_STATUSES } from "@waste/domain/resources/vocabulary"
import { isIsoDate } from "@waste/domain/days"
import { DRIVER_LIFECYCLE, VEHICLE_LIFECYCLE } from "@waste/domain/resources/lifecycles"

import { moduleAt } from "@/lib/modules/keys"
import { type BusinessRecord } from "@/lib/data/business-modules"
import { MASTER_DATA_KIND_DETAILS, masterDataKindOf } from "@/lib/data/master-data-kinds"
import { fuelLabel } from "@/lib/data/resources-vocabulary"

import { create, get, listAll, patch, put } from "../client"
import { patchOf, type Client, type CommandInput, type MappingContext, type ResourceAdapter, type ServerModule } from "./adapter"
import { hasPrefix, isLocalRefusal, ofKind, statusLabel, typed, typedFlag, type LocalRefusal } from "@/lib/records/fields"
import { DRIVER_AVAILABILITY_ACTIONS, VEHICLE_AVAILABILITY_ACTIONS } from "./availability"
import { VEHICLE_MAINTENANCE_ACTIONS } from "./maintenance"
import { userAdapter } from "./organisation"
import { shiftFact, shiftOf, shiftValues } from "./time-windows"
import { todayIn } from "./clock"
import {
  createStatusOf,
  depotServerIdOf,
  fractionServerIdsOf,
  patchStatusOf,
  namedBy,
  namesOf,
  projectMoved,
  projectServerIdOf,
  providerFitsOwner,
  providerServerIdOf,
  referenced,
  refusal,
  requiredText,
  sameSet,
  tokenOf,
  unheldServerId,
  withStatus,
} from "./places"

/** The typed key the vehicle record keeps its compartments under, as the API listed them, for the patch to rebuild the whole list. */
export const COMPARTMENTS_KEY = "compartmentSet"

const A_LICENCE_CLASS = `A licence class is ${LICENCE_CLASSES.map(displayLicenceClass).join(", ").replace(/, ([^,]*)$/, " or $1")}`

/** The typed key the vehicle record keeps its compartments under as the editor's drafts, each one's fractions by web id. */
export const COMPARTMENT_DRAFTS_KEY = "compartmentDrafts"

/**
 * The typed key a vehicle record keeps its fractions' names under, by web id,
 * as the read names them (#700): a Service Provider's account reads no master
 * data, so its surfaces name a fraction from here, never by its web id.
 */
export const COMPARTMENT_FRACTION_NAMES_KEY = "compartmentFractionNames"

/** The names a vehicle record carries for its fractions, by web id; none for a record that carries none. */
export function compartmentFractionNamesOf(record: Pick<BusinessRecord, "submittedValues">): Readonly<Record<string, string>> {
  const raw = typed(record, COMPARTMENT_FRACTION_NAMES_KEY)
  if (raw === undefined) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

/** The command that puts a vehicle's compartments whole (O7 of #290). */
export const SET_COMPARTMENTS = "set-compartments"

/** One compartment as the editor holds it: its name and figures as typed, blank for none, and its fractions by web id. */
export type CompartmentDraft = { name: string; capacityKg: string; volumeLitres: string; wasteFractionIds: string[] }

/** The vehicle's compartments as the editor starts from them; none for a record that carries none. */
export function compartmentDraftsOf(record: Pick<BusinessRecord, "submittedValues">): CompartmentDraft[] {
  const raw = typed(record, COMPARTMENT_DRAFTS_KEY)
  if (raw === undefined) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CompartmentDraft[]) : []
  } catch {
    return []
  }
}

function figureOf(text: string, path: string, message: string): number | undefined | LocalRefusal {
  const trimmed = text.trim()
  if (trimmed === "") return undefined
  return /^\d+$/.test(trimmed) && Number(trimmed) >= 1 ? Number(trimmed) : refusal(path, message)
}

/** The editor's drafts as the PUT's body, or a refusal at the compartment and field the API would refuse. */
function compartmentsSetBody(input: CommandInput, record: BusinessRecord, context: MappingContext): { compartments: CompartmentBody[] } | LocalRefusal {
  const drafts = Array.isArray(input.compartments) ? (input.compartments as CompartmentDraft[]) : []
  if (drafts.length === 0 && typed(record, "resourceKind") !== "trailer") return refusal("compartments", A_POWERED_VEHICLE_HAS_A_COMPARTMENT)
  const compartments: CompartmentBody[] = []
  for (const [index, draft] of drafts.entries()) {
    const at = (field: string) => `compartments.${index}.${field}`
    if (draft.wasteFractionIds.length === 0) return refusal(at("wasteFractionIds"), `Pick the fractions compartment ${index + 1} carries`)
    const capacityKg = figureOf(draft.capacityKg, at("capacityKg"), "A compartment's capacity is a whole number of kilograms, 1 or more")
    if (isLocalRefusal(capacityKg)) return capacityKg
    const volumeLitres = figureOf(draft.volumeLitres, at("volumeLitres"), "A compartment's volume is a whole number of litres, 1 or more")
    if (isLocalRefusal(volumeLitres)) return volumeLitres
    const fractionIds = draft.wasteFractionIds.map((webId) => {
      const serverId = context.resolve.serverIdOf(webId)
      const named = serverId === undefined ? undefined : context.resolve.byServerId(serverId)
      return named !== undefined && masterDataKindOf(named) === "waste-fraction" ? serverId : undefined
    })
    if (fractionIds.some((id) => id === undefined)) return refusal(at("wasteFractionIds"), "Pick fractions the API holds")
    const name = draft.name.trim()
    compartments.push(compartmentBody({ name: name === "" ? null : name, capacityKg: capacityKg ?? null, volumeLitres: volumeLitres ?? null }, fractionIds as string[]))
  }
  return { compartments }
}

/** One compartment as the record keeps it and a body gives it: without the position, which is the list's order. */
type CompartmentBody = { name?: string | null; capacityKg?: number | null; volumeLitres?: number | null; wasteFractionIds: string[] }

/** The compartments a vehicle record carries, as the API listed them (no position: the list's order is it); none for a record that carries none. */
export function compartmentsOfRecord(record: Pick<BusinessRecord, "submittedValues">): CompartmentBody[] {
  const raw = typed(record, COMPARTMENTS_KEY)
  if (raw === undefined) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CompartmentBody[]) : []
  } catch {
    return []
  }
}

const kept = (compartment: VehicleCompartment): CompartmentBody => ({ name: compartment.name, capacityKg: compartment.capacityKg, volumeLitres: compartment.volumeLitres, wasteFractionIds: compartment.wasteFractionIds })

/** A compartment body saying only what it has: the contract's optional members are left out where null. */
function compartmentBody(compartment: Partial<CompartmentBody>, wasteFractionIds: string[]): CompartmentBody {
  return {
    ...(compartment.name == null ? {} : { name: compartment.name }),
    ...(compartment.capacityKg == null ? {} : { capacityKg: compartment.capacityKg }),
    ...(compartment.volumeLitres == null ? {} : { volumeLitres: compartment.volumeLitres }),
    wasteFractionIds,
  }
}

/** The form's licence class (`CE`) as the vocabulary's token, or a refusal; undefined for blank. */
function licenceTokenOf(record: BusinessRecord, key: string): string | undefined | LocalRefusal {
  const text = typed(record, key)
  if (text === undefined) return undefined
  const token = text.toLowerCase()
  return isLicenceClassToken(token) ? token : refusal(key, A_LICENCE_CLASS)
}

/** `18 t` from 18 000 kg; a payload no fixture spelled is left as the number says. */
const tonnes = (capacityKg: number) => `${Number((capacityKg / 1000).toFixed(2))} t`

/** The rated payload the form typed, in whole kilograms; undefined for blank. */
function payloadOf(record: BusinessRecord): number | undefined | LocalRefusal {
  const text = typed(record, "capacity")
  if (text === undefined) return undefined
  return /^\d+$/.test(text) && Number(text) >= 1 ? Number(text) : refusal("capacity", "A rated capacity is a whole number of kilograms, 1 or more")
}

/** The form's volume in cubic metres as whole litres for the one compartment; undefined for blank. */
function litresOf(record: BusinessRecord): number | undefined | LocalRefusal {
  const text = typed(record, "volumeCapacity")
  if (text === undefined) return undefined
  const cubicMetres = Number(text)
  const litres = Math.round(cubicMetres * 1000)
  return Number.isFinite(cubicMetres) && cubicMetres > 0 && litres >= 1 ? litres : refusal("volumeCapacity", "A volume capacity is cubic metres, above zero")
}

function vehicleTypeServerIdOf(record: BusinessRecord, context: MappingContext): string | LocalRefusal {
  const webId = typed(record, "vehicleType")
  const serverId = webId === undefined ? undefined : context.resolve.serverIdOf(webId)
  // A type the store does not hold, picked by name from the fleet options (a provider's form, which reads no master data), is its id.
  const unheld = webId !== undefined && serverId === undefined ? unheldServerId(webId, MASTER_DATA_KIND_DETAILS["vehicle-type"].prefix) : undefined
  if (unheld !== undefined) return unheld
  const named = serverId === undefined ? undefined : context.resolve.byServerId(serverId)
  if (serverId === undefined || named === undefined || masterDataKindOf(named) !== "vehicle-type") return refusal("vehicleType", "Pick a vehicle type the API holds")
  return serverId
}

/** The telematics device the form typed; undefined for blank. */
const telematicsOf = (record: BusinessRecord) => typed(record, "gpsDeviceId")

const FRACTIONS_KEY = "wasteFractionIds"

/** The most compartments a refusal is labelled for; a path past it is told in words. */
const LABELLED_COMPARTMENTS = 32

/** "Compartment 3 payload (kg)": each compartment's paths, wire and editor alike, by the compartments editor's own words. */
const COMPARTMENT_LABELS: Readonly<Record<string, string>> = {
  compartments: "Compartments",
  ...Object.fromEntries(
    Array.from({ length: LABELLED_COMPARTMENTS }, (_, index) =>
      Object.entries({ name: "name", capacityKg: "payload (kg)", volumeLitres: "volume (L)", wasteFractionIds: "waste fractions" }).map(([field, words]) => [`compartments.${index}.${field}`, `Compartment ${index + 1} ${words}`]),
    ).flat(),
  ),
}

/** A vehicle's paths a refusal may name, the form's field ids and the wire's members, by the vehicle form's labels. */
const VEHICLE_LABELS: Readonly<Record<string, string>> = {
  registrationNumber: "Registration or fleet number",
  registration: "Registration or fleet number",
  assetReference: "Asset reference",
  callsign: "Asset reference",
  resourceKind: "Resource kind",
  kind: "Resource kind",
  vehicleType: "Vehicle or trailer type",
  vehicleTypeId: "Vehicle or trailer type",
  ownershipType: "Ownership",
  ownership: "Ownership",
  serviceProviderId: "Owning service provider",
  status: "Status",
  capacity: "Rated capacity",
  capacityKg: "Rated capacity",
  requiredLicenceClass: "Required licence class",
  volumeCapacity: "Volume capacity",
  [FRACTIONS_KEY]: "Compatible waste fractions",
  projectId: "Project access",
  homeDepotId: "Home depot",
  gpsDeviceId: "Telematics device reference",
  telematicsDeviceId: "Telematics device reference",
  fuelOrEnergyType: "Fuel or energy type",
  fuel: "Fuel or energy type",
  ...COMPARTMENT_LABELS,
}

/** A driver's paths a refusal may name, the form's field ids and the wire's members, by the driver form's labels. */
const DRIVER_LABELS: Readonly<Record<string, string>> = {
  driverName: "Driver name",
  name: "Driver name",
  workforceReference: "Workforce reference",
  employmentType: "Employment type",
  employment: "Employment type",
  serviceProviderId: "Owning service provider",
  projectId: "Project access",
  homeDepotId: "Home depot",
  licenceNumber: "Driving licence reference",
  licenceClass: "Licence class",
  licenceExpiry: "Licence expiry",
  linkedUserId: "Linked user account",
  userAccountId: "Linked user account",
  status: "Status",
  shiftStart: "Shift starts",
  "shift.from": "Shift starts",
  shiftEnd: "Shift ends",
  "shift.to": "Shift ends",
  breakMinutes: "Break (minutes)",
  "shift.breakMinutes": "Break (minutes)",
  breakWindowStart: "Break from",
  "shift.breakWindow.from": "Break from",
  breakWindowEnd: "Break until",
  "shift.breakWindow.to": "Break until",
  "shift.breakWindow": "Break from",
}

/**
 * The compartments an edit puts, or nothing when neither the fractions nor
 * the volume moved. A vehicle of one compartment (or none) re-puts that one
 * with the new fractions and volume, keeping its name and payload; one of
 * several is not re-cut from a one-slot form.
 */
function compartmentsPut(before: BusinessRecord, after: BusinessRecord, fractionIds: string[], context: MappingContext): CompartmentBody[] | undefined | LocalRefusal {
  const stored = compartmentsOfRecord(before)
  const was = fractionServerIdsOf(before, FRACTIONS_KEY, context)
  const fractionsMoved = isLocalRefusal(was) || !sameSet(was, fractionIds)
  const volume = litresOf(after)
  if (isLocalRefusal(volume)) return volume
  const volumeMoved = typed(after, "volumeCapacity") !== typed(before, "volumeCapacity")
  if (!fractionsMoved && !volumeMoved) return undefined
  if (stored.length > 1) {
    const label = typed(before, "assetReference") ?? before.name
    return refusal(FRACTIONS_KEY, `${label} has ${stored.length} compartments: set their fractions under Compartments in its details`)
  }
  const kind = typed(after, "resourceKind") ?? typed(before, "resourceKind")
  if (fractionIds.length === 0) return kind === "trailer" ? [] : refusal(FRACTIONS_KEY, A_POWERED_VEHICLE_HAS_A_COMPARTMENT)
  const [first] = stored
  return [compartmentBody({ ...first, ...(volumeMoved ? { volumeLitres: volume ?? null } : {}) }, fractionIds)]
}

/** What a vehicle's update carries: a patch of the vehicle, the whole list of compartments, or both, each to its own route. */
type VehicleWrite = {
  vehicle?: object
  compartments?: CompartmentBody[]
}

export const vehicleAdapter: ResourceAdapter<Vehicle, unknown, VehicleWrite> = {
  prefix: "vehicle",
  labels: VEHICLE_LABELS,
  auditTable: "vehicle",
  // A fixture trailer's id carries `trailer-`; a server row is `vehicle-<uuid>` whatever its kind, its kind on the typed `resourceKind`.
  owns: (record) => ofKind("vehicle", ["Vehicle or trailer"])(record) || hasPrefix("trailer")(record),
  statuses: VEHICLE_STATUSES,
  lifecycle: VEHICLE_LIFECYCLE,
  list: (client) => listAll<Vehicle>(client, "/vehicles"),
  toRecord: (vehicle, context) => {
    const project = referenced(context, "project", vehicle.projectId)
    const provider = vehicle.serviceProviderId === null ? undefined : referenced(context, "service-provider", vehicle.serviceProviderId)
    // The type's and the depot's names ride on the read for an account that reads neither (a Service Provider's).
    const type = namedBy(referenced(context, MASTER_DATA_KIND_DETAILS["vehicle-type"].prefix, vehicle.vehicleTypeId), vehicle.vehicleTypeName)
    const depot = vehicle.homeDepotId === null ? undefined : namedBy(referenced(context, "depot", vehicle.homeDepotId), vehicle.homeDepotName)
    const fractionIds = [...new Set(vehicle.compartments.flatMap((compartment) => compartment.wasteFractionIds))]
    // The read names each fraction beside its id (#700): what the store does not hold — a Service Provider's account reads no master data — is named by it, never by an id chip.
    const wireNames = new Map(vehicle.compartments.flatMap((compartment) => compartment.wasteFractionIds.map((id, index) => [id, compartment.wasteFractionNames?.[index]] as const)))
    const fractions = fractionIds.map((id) => namedBy(referenced(context, MASTER_DATA_KIND_DETAILS["waste-fraction"].prefix, id), wireNames.get(id)))
    const fractionNames = new Map(fractionIds.map((id, index) => [id, fractions[index].label]))
    const fractionName = (id: string) => fractionNames.get(id) ?? "—"
    const fractionList = namesOf(fractions)
    const capacity = vehicle.capacityKg === null ? undefined : tonnes(vehicle.capacityKg)
    const typeName = type.name ?? "Vehicle"
    const volumeLitres = vehicle.compartments.reduce((total, compartment) => total + (compartment.volumeLitres ?? 0), 0)
    const facts: Record<string, string> = {
      Registration: vehicle.registration,
      ...(vehicle.callsign === null ? {} : { Callsign: vehicle.callsign }),
      Kind: statusLabel(vehicle.kind),
      Type: typeName,
      Ownership: provider?.name ?? statusLabel(vehicle.ownership),
      ...(capacity === undefined ? {} : { Capacity: capacity }),
      ...(fractionList === undefined ? {} : { Fractions: fractionList }),
      ...(vehicle.compartments.length === 0 ? {} : { Compartments: String(vehicle.compartments.length) }),
      ...(vehicle.fuel === null ? {} : { Fuel: fuelLabel(vehicle.fuel) }),
      "Required licence class": displayLicenceClass(vehicle.requiredLicenceClass),
      ...(depot === undefined ? {} : { "Home depot": depot.label }),
      ...(vehicle.telematicsDeviceId === null ? {} : { Telematics: vehicle.telematicsDeviceId }),
      ...(project.name === undefined ? {} : { Project: project.name }),
    }
    return {
      name: vehicle.callsign === null ? vehicle.registration : `${vehicle.callsign} · ${vehicle.registration}`,
      context: [`${typeName}${capacity === undefined ? "" : ` ${capacity}`}`, depot?.name].filter(Boolean).join(" · "),
      status: statusLabel(vehicle.status),
      owner: provider?.name ?? "",
      description: vehicle.notes ?? "",
      facts,
      projectIds: [project.webId],
      serviceProviderId: provider?.webId,
      recordKind: "Vehicle or trailer",
      submittedValues: {
        registrationNumber: vehicle.registration,
        assetReference: vehicle.callsign ?? "",
        resourceKind: vehicle.kind,
        vehicleType: type.webId,
        ownershipType: vehicle.ownership,
        serviceProviderId: provider?.webId ?? "",
        status: vehicle.status,
        capacity: vehicle.capacityKg === null ? "" : String(vehicle.capacityKg),
        requiredLicenceClass: displayLicenceClass(vehicle.requiredLicenceClass),
        volumeCapacity: volumeLitres === 0 ? "" : String(volumeLitres / 1000),
        [FRACTIONS_KEY]: fractions.map((fraction) => fraction.webId).join(","),
        compartments: vehicle.compartments.map((compartment) => `${compartment.name ?? `Compartment ${compartment.position}`}: ${compartment.wasteFractionIds.map(fractionName).join(", ")}`).join("; "),
        projectId: project.webId,
        homeDepotId: depot?.webId ?? "",
        gpsDeviceId: vehicle.telematicsDeviceId ?? "",
        fuelOrEnergyType: vehicle.fuel ?? "",
        [COMPARTMENTS_KEY]: JSON.stringify(vehicle.compartments.map(kept)),
        [COMPARTMENT_FRACTION_NAMES_KEY]: JSON.stringify(Object.fromEntries(fractions.flatMap((fraction) => (fraction.name === undefined ? [] : [[fraction.webId, fraction.name]])))),
        [COMPARTMENT_DRAFTS_KEY]: JSON.stringify(
          vehicle.compartments.map(
            (compartment): CompartmentDraft => ({
              name: compartment.name ?? "",
              capacityKg: compartment.capacityKg === null ? "" : String(compartment.capacityKg),
              volumeLitres: compartment.volumeLitres === null ? "" : String(compartment.volumeLitres),
              wasteFractionIds: compartment.wasteFractionIds.map((id) => referenced(context, MASTER_DATA_KIND_DETAILS["waste-fraction"].prefix, id).webId),
            }),
          ),
        ),
      },
    }
  },
  toCreateBody: (record, context) => {
    const projectId = projectServerIdOf(record, context)
    if (isLocalRefusal(projectId)) return projectId
    const registration = requiredText(record, "registrationNumber", "A vehicle", "a registration")
    if (isLocalRefusal(registration)) return registration
    const kind = tokenOf(record, "resourceKind", VEHICLE_KINDS, "kind", "a vehicle") ?? refusal("resourceKind", "Say whether this is a powered vehicle or a trailer")
    if (isLocalRefusal(kind)) return kind
    const vehicleTypeId = vehicleTypeServerIdOf(record, context)
    if (isLocalRefusal(vehicleTypeId)) return vehicleTypeId
    const ownership = tokenOf(record, "ownershipType", VEHICLE_OWNERSHIPS, "ownership", "a vehicle") ?? "company"
    if (isLocalRefusal(ownership)) return ownership
    const serviceProviderId = providerServerIdOf(record, context)
    if (isLocalRefusal(serviceProviderId)) return serviceProviderId
    if (!providerFitsOwner(ownership, serviceProviderId)) return refusal("serviceProviderId", PROVIDER_WITH_PROVIDER_OWNERSHIP)
    const status = createStatusOf(record, VEHICLE_STATUSES, "a vehicle")
    if (isLocalRefusal(status)) return status
    const capacityKg = payloadOf(record)
    if (isLocalRefusal(capacityKg)) return capacityKg
    const requiredLicenceClass = licenceTokenOf(record, "requiredLicenceClass") ?? refusal("requiredLicenceClass", A_LICENCE_CLASS)
    if (isLocalRefusal(requiredLicenceClass)) return requiredLicenceClass
    const homeDepotId = depotServerIdOf(record, "homeDepotId", context)
    if (isLocalRefusal(homeDepotId)) return homeDepotId
    const fuel = tokenOf(record, "fuelOrEnergyType", FUEL_TYPES, "fuel", "a vehicle")
    if (isLocalRefusal(fuel)) return fuel
    const wasteFractionIds = fractionServerIdsOf(record, FRACTIONS_KEY, context)
    if (isLocalRefusal(wasteFractionIds)) return wasteFractionIds
    if (wasteFractionIds.length === 0 && kind !== "trailer") return refusal(FRACTIONS_KEY, A_POWERED_VEHICLE_HAS_A_COMPARTMENT)
    const volumeLitres = litresOf(record)
    if (isLocalRefusal(volumeLitres)) return volumeLitres
    const callsign = typed(record, "assetReference")
    const telematicsDeviceId = telematicsOf(record)
    return {
      projectId,
      registration,
      ...(callsign === undefined ? {} : { callsign }),
      kind,
      vehicleTypeId,
      ownership,
      ...(serviceProviderId === null ? {} : { serviceProviderId }),
      ...(status === undefined ? {} : { status }),
      ...(capacityKg === undefined ? {} : { capacityKg }),
      requiredLicenceClass,
      ...(homeDepotId === null ? {} : { homeDepotId }),
      ...(fuel === undefined ? {} : { fuel }),
      ...(telematicsDeviceId === undefined ? {} : { telematicsDeviceId }),
      compartments: wasteFractionIds.length === 0 ? [] : [compartmentBody({ volumeLitres }, wasteFractionIds)],
    }
  },
  toPatchBody: (before, after, context) => {
    if (typed(after, "resourceKind") !== typed(before, "resourceKind")) return refusal("resourceKind", "A vehicle keeps its kind: a powered vehicle does not become a trailer")
    if (projectMoved(before, after)) return refusal("projectId", "A vehicle stays in its project")
    const vehicleTypeId = typed(after, "vehicleType") === typed(before, "vehicleType") ? undefined : vehicleTypeServerIdOf(after, context)
    if (isLocalRefusal(vehicleTypeId)) return vehicleTypeId
    const ownership = tokenOf(after, "ownershipType", VEHICLE_OWNERSHIPS, "ownership", "a vehicle")
    if (isLocalRefusal(ownership)) return ownership
    const serviceProviderId = providerServerIdOf(after, context)
    if (isLocalRefusal(serviceProviderId)) return serviceProviderId
    if (!providerFitsOwner(ownership ?? typed(before, "ownershipType") ?? "company", serviceProviderId)) return refusal("serviceProviderId", PROVIDER_WITH_PROVIDER_OWNERSHIP)
    const status = patchStatusOf(before, after, VEHICLE_STATUSES, "a vehicle")
    if (isLocalRefusal(status)) return status
    const capacityKg = payloadOf(after)
    if (isLocalRefusal(capacityKg)) return capacityKg
    const requiredLicenceClass = licenceTokenOf(after, "requiredLicenceClass")
    if (isLocalRefusal(requiredLicenceClass)) return requiredLicenceClass
    const homeDepotId = depotServerIdOf(after, "homeDepotId", context)
    if (isLocalRefusal(homeDepotId)) return homeDepotId
    const fuel = tokenOf(after, "fuelOrEnergyType", FUEL_TYPES, "fuel", "a vehicle")
    if (isLocalRefusal(fuel)) return fuel
    const wasteFractionIds = fractionServerIdsOf(after, FRACTIONS_KEY, context)
    if (isLocalRefusal(wasteFractionIds)) return wasteFractionIds
    const compartments = compartmentsPut(before, after, wasteFractionIds, context)
    if (isLocalRefusal(compartments)) return compartments
    const vehicle = withStatus(
      patchOf(before, after, (record) => {
        const provider = providerServerIdOf(record, context)
        const depot = depotServerIdOf(record, "homeDepotId", context)
        const licence = licenceTokenOf(record, "requiredLicenceClass")
        const payload = payloadOf(record)
        return {
          registration: typed(record, "registrationNumber"),
          callsign: typed(record, "assetReference") ?? null,
          // Resolved once above, for the row the edit leaves behind; the row before says nothing, so a changed type is a change.
          vehicleTypeId: record === after ? vehicleTypeId : undefined,
          ownership: typed(record, "ownershipType"),
          serviceProviderId: isLocalRefusal(provider) ? undefined : provider,
          capacityKg: isLocalRefusal(payload) ? undefined : (payload ?? null),
          requiredLicenceClass: isLocalRefusal(licence) ? undefined : licence,
          homeDepotId: isLocalRefusal(depot) ? undefined : depot,
          fuel: typed(record, "fuelOrEnergyType") ?? null,
          telematicsDeviceId: telematicsOf(record) ?? null,
        }
      }),
      before,
      status,
      VEHICLE_STATUSES,
    )
    if (vehicle === null && compartments === undefined) return null
    const write: VehicleWrite = { ...(vehicle === null ? {} : { vehicle }), ...(compartments === undefined ? {} : { compartments }) }
    return write
  },
  create: (client, body) => create<Vehicle>(client, "/vehicles", body).then((created) => created.body),
  // The vehicle first, then the whole list through its own route; the answer
  // is the vehicle as it now stands. Two requests are two, as the vehicle
  // types' update says.
  update: async (client, serverId, write) => {
    let vehicle: Vehicle | undefined
    if (write.vehicle !== undefined) vehicle = await patch<Vehicle>(client, `/vehicles/${serverId}`, write.vehicle)
    if (write.compartments !== undefined) vehicle = await put<Vehicle>(client, `/vehicles/${serverId}/compartments`, { compartments: write.compartments })
    return vehicle ?? (await get<Vehicle>(client, `/vehicles/${serverId}`))
  },
  // Its compartments one by one, from its details (O7 of #290): the whole list put, the vehicle answered.
  commands: {
    [SET_COMPARTMENTS]: {
      toBody: compartmentsSetBody,
      run: (client, serverId, body) => put<Vehicle>(client, `/vehicles/${serverId}/compartments`, body),
      refused: (record) => `The compartments of ${record.name} were not saved`,
      labels: COMPARTMENT_LABELS,
    },
  },
  // When it is out of use (O6 of #290): periods of its own, recorded and removed from its details; and its maintenance plans and orders (O20 of #290).
  actions: { ...VEHICLE_AVAILABILITY_ACTIONS, ...VEHICLE_MAINTENANCE_ACTIONS },
}

/** The project's own day, on its clock: what a licence's last day is read against. */
function projectToday(projectServerId: string, context: MappingContext): string {
  const project = context.resolve.byServerId(projectServerId)
  return todayIn(context, project === undefined ? undefined : typed(project, "timezone"))
}

/** `C · valid to 2026-09-05`: the class and the last day it holds, and `Expired` after that day on the project's clock, by the domain's licence rule. */
function licenceFact(driver: Driver, today: string): string {
  if (driver.licenceClass === null) return "Not on record"
  const held = displayLicenceClass(driver.licenceClass)
  if (driver.licenceExpiry === null) return held
  const expired = licenceRefusal(driver, driver.licenceClass, today)?.reason === "expired"
  return `${held} · ${expired ? "Expired · " : ""}valid to ${driver.licenceExpiry}`
}

/**
 * The user account the form links — on with an account, off is none — as a
 * server id, null or a refusal. The picker is over `configure.access`,
 * which lists roles beside users, so a row that is no user is refused here
 * as a station is where a depot is asked for.
 */
function accountServerIdOf(record: BusinessRecord, context: MappingContext): string | null | undefined | LocalRefusal {
  const access = typedFlag(record, "driverAppAccess")
  if (access === undefined) return undefined
  if (!access) return null
  const webId = typed(record, "linkedUserId")
  if (webId === undefined) return refusal("linkedUserId", "Pick the driver's user account")
  const serverId = context.resolve.serverIdOf(webId)
  const named = serverId === undefined ? undefined : context.resolve.byServerId(serverId)
  if (serverId === undefined || named === undefined || !userAdapter.owns(named)) return refusal("linkedUserId", "Pick a user account the API holds")
  return serverId
}

/** The licence expiry the form typed as a day, null for blank, a refusal for anything else. */
function expiryOf(record: BusinessRecord): string | null | LocalRefusal {
  const text = typed(record, "licenceExpiry")
  if (text === undefined) return null
  return isIsoDate(text) ? text : refusal("licenceExpiry", "A licence expiry is a day, YYYY-MM-DD")
}

export const driverAdapter: ResourceAdapter<Driver> = {
  prefix: "driver",
  labels: DRIVER_LABELS,
  auditTable: "driver",
  owns: ofKind("driver", ["Driver workforce profile"]),
  statuses: DRIVER_STATUSES,
  lifecycle: DRIVER_LIFECYCLE,
  list: (client) => listAll<Driver>(client, "/drivers"),
  toRecord: (driver, context) => {
    const project = referenced(context, "project", driver.projectId)
    const provider = driver.serviceProviderId === null ? undefined : referenced(context, "service-provider", driver.serviceProviderId)
    const depot = driver.homeDepotId === null ? undefined : namedBy(referenced(context, "depot", driver.homeDepotId), driver.homeDepotName)
    const account = driver.userAccountId === null ? undefined : referenced(context, "user", driver.userAccountId)
    const employer = provider?.name ?? "Company"
    const facts: Record<string, string> = {
      Licence: licenceFact(driver, projectToday(driver.projectId, context)),
      Employer: employer,
      Employment: statusLabel(driver.employment),
      ...(driver.workforceReference === null ? {} : { "Workforce reference": driver.workforceReference }),
      ...(driver.licenceNumber === null ? {} : { "Licence number": driver.licenceNumber }),
      ...(depot === undefined ? {} : { "Home depot": depot.label }),
      Shift: driver.shift === null ? "None on record" : shiftFact(driver.shift),
      "App access": account === undefined ? "None" : (account.label),
      ...(project.name === undefined ? {} : { Project: project.name }),
    }
    return {
      name: driver.name,
      context: `${employer} · ${statusLabel(driver.employment).toLowerCase()}`,
      status: statusLabel(driver.status),
      owner: provider?.name ?? "",
      description: driver.notes ?? "",
      facts,
      projectIds: [project.webId],
      serviceProviderId: provider?.webId,
      recordKind: "Driver workforce profile",
      submittedValues: {
        driverName: driver.name,
        workforceReference: driver.workforceReference ?? "",
        employmentType: driver.employment,
        serviceProviderId: provider?.webId ?? "",
        projectId: project.webId,
        homeDepotId: depot?.webId ?? "",
        licenceNumber: driver.licenceNumber ?? "",
        licenceClass: driver.licenceClass === null ? "" : displayLicenceClass(driver.licenceClass),
        licenceExpiry: driver.licenceExpiry ?? "",
        driverAppAccess: account !== undefined,
        linkedUserId: account?.webId ?? "",
        ...shiftValues(driver.shift),
      },
    }
  },
  toCreateBody: (record, context) => {
    const projectId = projectServerIdOf(record, context)
    if (isLocalRefusal(projectId)) return projectId
    const name = requiredText(record, "driverName", "A driver", "a name")
    if (isLocalRefusal(name)) return name
    const employment = tokenOf(record, "employmentType", EMPLOYMENT_TYPES, "employment", "a driver") ?? refusal("employmentType", "Say how the driver is employed")
    if (isLocalRefusal(employment)) return employment
    const serviceProviderId = providerServerIdOf(record, context)
    if (isLocalRefusal(serviceProviderId)) return serviceProviderId
    if (!providerFitsOwner(employment, serviceProviderId)) return refusal("serviceProviderId", PROVIDER_WITH_PROVIDER_EMPLOYMENT)
    const homeDepotId = depotServerIdOf(record, "homeDepotId", context)
    if (isLocalRefusal(homeDepotId)) return homeDepotId
    const licenceClass = licenceTokenOf(record, "licenceClass")
    if (isLocalRefusal(licenceClass)) return licenceClass
    const licenceExpiry = expiryOf(record)
    if (isLocalRefusal(licenceExpiry)) return licenceExpiry
    const userAccountId = accountServerIdOf(record, context)
    if (isLocalRefusal(userAccountId)) return userAccountId
    const status = createStatusOf(record, DRIVER_STATUSES, "a driver")
    if (isLocalRefusal(status)) return status
    const shift = shiftOf(record)
    if (isLocalRefusal(shift)) return shift
    const workforceReference = typed(record, "workforceReference")
    const licenceNumber = typed(record, "licenceNumber")
    return {
      projectId,
      name,
      ...(workforceReference === undefined ? {} : { workforceReference }),
      employment,
      ...(serviceProviderId === null ? {} : { serviceProviderId }),
      ...(homeDepotId === null ? {} : { homeDepotId }),
      ...(licenceClass === undefined ? {} : { licenceClass }),
      ...(licenceNumber === undefined ? {} : { licenceNumber }),
      ...(licenceExpiry === null ? {} : { licenceExpiry }),
      ...(userAccountId == null ? {} : { userAccountId }),
      ...(status === undefined ? {} : { status }),
      ...(shift === null ? {} : { shift }),
    }
  },
  toPatchBody: (before, after, context) => {
    if (projectMoved(before, after)) return refusal("projectId", "A driver stays in its project")
    const employment = tokenOf(after, "employmentType", EMPLOYMENT_TYPES, "employment", "a driver")
    if (isLocalRefusal(employment)) return employment
    const serviceProviderId = providerServerIdOf(after, context)
    if (isLocalRefusal(serviceProviderId)) return serviceProviderId
    if (!providerFitsOwner(employment ?? typed(before, "employmentType") ?? "employee", serviceProviderId)) return refusal("serviceProviderId", PROVIDER_WITH_PROVIDER_EMPLOYMENT)
    const homeDepotId = depotServerIdOf(after, "homeDepotId", context)
    if (isLocalRefusal(homeDepotId)) return homeDepotId
    const licenceClass = licenceTokenOf(after, "licenceClass")
    if (isLocalRefusal(licenceClass)) return licenceClass
    const licenceExpiry = expiryOf(after)
    if (isLocalRefusal(licenceExpiry)) return licenceExpiry
    const userAccountId = accountServerIdOf(after, context)
    if (isLocalRefusal(userAccountId)) return userAccountId
    const status = patchStatusOf(before, after, DRIVER_STATUSES, "a driver")
    if (isLocalRefusal(status)) return status
    const shift = shiftOf(after)
    if (isLocalRefusal(shift)) return shift
    const body = patchOf(before, after, (record) => {
      const provider = providerServerIdOf(record, context)
      const depot = depotServerIdOf(record, "homeDepotId", context)
      const licence = licenceTokenOf(record, "licenceClass")
      const expiry = expiryOf(record)
      const account = accountServerIdOf(record, context)
      const shifted = shiftOf(record)
      return {
        name: typed(record, "driverName") ?? record.name,
        workforceReference: typed(record, "workforceReference") ?? null,
        employment: typed(record, "employmentType"),
        serviceProviderId: isLocalRefusal(provider) ? undefined : provider,
        homeDepotId: isLocalRefusal(depot) ? undefined : depot,
        licenceClass: isLocalRefusal(licence) ? undefined : (licence ?? null),
        licenceNumber: typed(record, "licenceNumber") ?? null,
        licenceExpiry: isLocalRefusal(expiry) ? undefined : expiry,
        userAccountId: isLocalRefusal(account) ? undefined : account,
        // Whole, the break with it, whenever any of its fields moved.
        shift: isLocalRefusal(shifted) ? undefined : shifted,
      }
    })
    return withStatus(body, before, status, DRIVER_STATUSES)
  },
  create: (client, body) => create<Driver>(client, "/drivers", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Driver>(client, `/drivers/${serverId}`, body),
  // When the driver is away (O6 of #290): absences of their own, recorded and removed from the driver's details.
  actions: DRIVER_AVAILABILITY_ACTIONS,
}

/** Fleet → Vehicles, after the master data (its type), the providers and the depots (its base). */
export const fleetVehiclesModule = {
  ...moduleAt("fleet.vehicles"),
  resources: [vehicleAdapter],
} satisfies ServerModule

/** Fleet → Drivers, after the access module (its login), the providers and the depots. */
export const fleetDriversModule = {
  ...moduleAt("fleet.drivers"),
  resources: [driverAdapter],
} satisfies ServerModule

export type { Client }
