// Master data on the prototype's records (Issue #176, slice 2 of #81): the
// seven catalogue resources — waste fractions, container types, service
// frequencies, vehicle types, since M5 of #293 contaminant codes and, since
// O30 of #290, decommission reasons and, since M25 of #293, the Grades a
// sorting facility sells — as the rows of one module,
// `configure.master`, which Settings › Operations › Master data reads and
// writes and the fixture pickers point at. The wire shapes are the
// contracts' (`@waste/contracts/catalogue`, `vehicle-types`,
// `pickup-exceptions`, `stock`), imported as types so no zod reaches the
// bundle; the routes are
// apps/api/src/routes/catalogue.ts, vehicle-types.ts, contaminant-codes.ts and
// decommission-reasons.ts.
//
// Each kind is its own adapter; the module lists the container types before
// the vehicle types, so a vehicle type names its container types by the
// rows loaded just before it — through the store's resolver, so a container
// type made this session keeps the id the workspace minted. Which adapter
// owns a record is `masterDataKindOf` (lib/data/master-data-kinds.ts): the
// id's prefix, then the typed kind — the one rule the pane's pickers filter
// by too. No status is on the wire, so every move the module's lifecycle
// offers is refused, and a row reads "Effective", the module's word for a
// row in force. Nothing here lends a fixture's id: the module's fixtures are
// coarse master-data sets, not rows of these kinds, so a server row is
// `<prefix>-<uuid>` from the start.
//
// What the wire sets once, the adapter refuses to move: a fraction's or a
// vehicle type's key, a frequency's project, a row's kind. The rules a body
// is held to — a key's shape, a count, the contract's one cadence rule in
// the contract's own sentence — are lib/data/master-data.ts's, the same the
// pane shows at the field before a submit; the adapter reads them again
// here, so a body reaches the API only when it can be accepted.
import type { ContainerType, ContainerTypeCreate, ContainerTypePatch, ServiceFrequency, ServiceFrequencyCreate, ServiceFrequencyPatch, WasteFraction } from "@waste/contracts/catalogue"
import type { CommodityGrade } from "@waste/contracts/commodities"
import type { ContaminantCode } from "@waste/contracts/pickup-exceptions"
import type { DecommissionReason } from "@waste/contracts/stock"
import type { VehicleType, VehicleTypeCreate } from "@waste/contracts/vehicle-types"

import { type BusinessRecord } from "@/lib/data/business-modules"
import type { BusinessFormValues } from "@/lib/data/business-form-types"
import {
  keyMovedRefusal,
  MASTER_DATA_KIND_DETAILS,
  MASTER_DATA_MODULE,
  masterDataFieldErrors,
  masterDataFieldsOf,
  masterDataKindOf,
  masterDataTypedValues,
  presentMasterData,
  type MasterDataKind,
  type MasterDataLookups,
} from "@/lib/data/master-data"

import { create, get, listAll, patch, put } from "../client"
import { patchOf, type Client, type MappingContext, type RecordFields, type ResourceAdapter, type ServerModule } from "./adapter"
import { typed, webIdOf, type LocalRefusal } from "@/lib/records/fields"

const refusal = (path: string, message: string): LocalRefusal => ({ path, message })

const CONTAINER_TYPE_PREFIX = MASTER_DATA_KIND_DETAILS["container-type"].prefix
const WASTE_FRACTION_PREFIX = MASTER_DATA_KIND_DETAILS["waste-fraction"].prefix

function firstRefusal(kind: MasterDataKind, record: BusinessRecord): LocalRefusal | undefined {
  const [first] = Object.entries(masterDataFieldErrors(kind, record.submittedValues))
  return first === undefined ? undefined : refusal(first[0], first[1])
}

const lower = (kind: MasterDataKind) => MASTER_DATA_KIND_DETAILS[kind].label.toLowerCase()

function lookupsOver(context: MappingContext): MasterDataLookups {
  return {
    projectName: (projectWebId) => context.resolve.byServerId(context.resolve.serverIdOf(projectWebId) ?? "")?.name,
    containerTypeName: (webId) => {
      const serverId = context.resolve.serverIdOf(webId) ?? webId.slice(`${CONTAINER_TYPE_PREFIX}-`.length)
      return context.resolve.byServerId(serverId)?.name
    },
    wasteFractionName: (webId) => {
      const serverId = context.resolve.serverIdOf(webId) ?? webId.slice(`${WASTE_FRACTION_PREFIX}-`.length)
      return context.resolve.byServerId(serverId)?.name
    },
  }
}

function recordOf(kind: MasterDataKind, values: BusinessFormValues, context: MappingContext): RecordFields {
  const details = MASTER_DATA_KIND_DETAILS[kind]
  const fields = masterDataFieldsOf(kind, values)
  const shown = presentMasterData(fields, lookupsOver(context))
  return {
    name: fields.name,
    context: shown.context,
    // No status on the wire: a row the API holds is in force, in the module's own word.
    status: "Effective",
    value: shown.value,
    description: `${details.label} of the company's master data.`,
    facts: shown.facts,
    projectIds: shown.projectIds,
    recordKind: shown.recordKind,
    submittedValues: masterDataTypedValues(kind, values),
  }
}

const spelled = (value: number | null) => (value === null ? "" : String(value))

const fieldsOf = (kind: MasterDataKind, record: BusinessRecord) => masterDataFieldsOf(kind, record.submittedValues)

const rekinded = (kind: MasterDataKind, after: BusinessRecord) => {
  const typedKind = typed(after, "kind")
  return typedKind !== undefined && typedKind !== kind
}

export const wasteFractionAdapter: ResourceAdapter<WasteFraction> = {
  prefix: MASTER_DATA_KIND_DETAILS["waste-fraction"].prefix,
  auditTable: "waste_fraction",
  owns: (record) => masterDataKindOf(record) === "waste-fraction",
  statuses: undefined,
  list: (client) => listAll<WasteFraction>(client, "/waste-fractions"),
  toRecord: (fraction, context) =>
    recordOf("waste-fraction", { name: fraction.name, key: fraction.key, wasteCode: fraction.wasteCode ?? "", treatment: fraction.treatment ?? "", densityKgPerCubicMetre: spelled(fraction.densityKgPerCubicMetre), hazardous: fraction.hazardous }, context),
  toCreateBody: (record) => {
    const refused = firstRefusal("waste-fraction", record)
    if (refused) return refused
    const fields = fieldsOf("waste-fraction", record)
    return {
      key: fields.key,
      name: fields.name,
      ...(fields.wasteCode == null ? {} : { wasteCode: fields.wasteCode }),
      ...(fields.treatment == null ? {} : { treatment: fields.treatment }),
      ...(fields.densityKgPerCubicMetre == null ? {} : { densityKgPerCubicMetre: fields.densityKgPerCubicMetre }),
      // Left out unless ticked: the API reads a starred code as hazardous itself.
      ...(fields.hazardous === true ? { hazardous: true } : {}),
    }
  },
  toPatchBody: (before, after) => {
    if (rekinded("waste-fraction", after)) return refusal("kind", "A row keeps its kind")
    if (fieldsOf("waste-fraction", before).key !== fieldsOf("waste-fraction", after).key) return refusal("key", keyMovedRefusal("waste-fraction"))
    const refused = firstRefusal("waste-fraction", after)
    if (refused) return refused
    return patchOf(before, after, (record) => {
      const read = fieldsOf("waste-fraction", record)
      return { name: read.name || record.name, wasteCode: read.wasteCode ?? null, treatment: read.treatment ?? null, densityKgPerCubicMetre: read.densityKgPerCubicMetre ?? null, hazardous: read.hazardous === true }
    })
  },
  create: (client, body) => create<WasteFraction>(client, "/waste-fractions", body).then((created) => created.body),
  update: (client, serverId, body) => patch<WasteFraction>(client, `/waste-fractions/${serverId}`, body),
}

export const containerTypeAdapter: ResourceAdapter<ContainerType, ContainerTypeCreate, ContainerTypePatch> = {
  prefix: CONTAINER_TYPE_PREFIX,
  auditTable: "container_type",
  owns: (record) => masterDataKindOf(record) === "container-type",
  statuses: undefined,
  list: (client) => listAll<ContainerType>(client, "/container-types"),
  toRecord: (type, context) => recordOf("container-type", { name: type.name, volumeLitres: spelled(type.volumeLitres), serviceSeconds: spelled(type.serviceSeconds) }, context),
  toCreateBody: (record) => {
    const refused = firstRefusal("container-type", record)
    if (refused) return refused
    const fields = fieldsOf("container-type", record)
    return { name: fields.name, ...(fields.volumeLitres == null ? {} : { volumeLitres: fields.volumeLitres }), ...(fields.serviceSeconds == null ? {} : { serviceSeconds: fields.serviceSeconds }) }
  },
  toPatchBody: (before, after) => {
    if (rekinded("container-type", after)) return refusal("kind", "A row keeps its kind")
    const refused = firstRefusal("container-type", after)
    if (refused) return refused
    return patchOf(before, after, (record) => {
      const read = fieldsOf("container-type", record)
      return { name: read.name || record.name, volumeLitres: read.volumeLitres ?? null, serviceSeconds: read.serviceSeconds ?? null }
    })
  },
  create: (client, body) => create<ContainerType>(client, "/container-types", body).then((created) => created.body),
  update: (client, serverId, body) => patch<ContainerType>(client, `/container-types/${serverId}`, body),
}

export const serviceFrequencyAdapter: ResourceAdapter<ServiceFrequency, ServiceFrequencyCreate, ServiceFrequencyPatch> = {
  prefix: MASTER_DATA_KIND_DETAILS["service-frequency"].prefix,
  auditTable: "service_frequency",
  owns: (record) => masterDataKindOf(record) === "service-frequency",
  statuses: undefined,
  list: (client) => listAll<ServiceFrequency>(client, "/service-frequencies"),
  toRecord: (frequency, context) => {
    const project = context.resolve.byServerId(frequency.projectId)
    return recordOf(
      "service-frequency",
      {
        name: frequency.name,
        projectId: project?.id ?? webIdOf("project", frequency.projectId),
        description: frequency.description ?? "",
        collectionsPerWeek: spelled(frequency.collectionsPerWeek),
        weeksBetween: spelled(frequency.weeksBetween),
        daysBetween: spelled(frequency.daysBetween),
      },
      context,
    )
  },
  toCreateBody: (record, context) => {
    const fields = fieldsOf("service-frequency", record)
    const projectWebId = fields.projectId || record.projectIds?.[0]
    const projectId = projectWebId ? context.resolve.serverIdOf(projectWebId) : undefined
    if (projectId === undefined) return refusal("projectId", "Pick a project")
    const refused = firstRefusal("service-frequency", record)
    if (refused) return refused
    return {
      projectId,
      name: fields.name,
      ...(fields.description ? { description: fields.description } : {}),
      ...(fields.collectionsPerWeek == null ? {} : { collectionsPerWeek: fields.collectionsPerWeek }),
      ...(fields.weeksBetween == null ? {} : { weeksBetween: fields.weeksBetween }),
      ...(fields.daysBetween == null ? {} : { daysBetween: fields.daysBetween }),
    }
  },
  toPatchBody: (before, after) => {
    if (rekinded("service-frequency", after)) return refusal("kind", "A row keeps its kind")
    const was = fieldsOf("service-frequency", before)
    const is = fieldsOf("service-frequency", after)
    if ((is.projectId || after.projectIds?.[0]) !== (was.projectId || before.projectIds?.[0])) return refusal("projectId", `A ${lower("service-frequency")} stays in its project`)
    const refused = firstRefusal("service-frequency", after)
    if (refused) return refused
    return patchOf(before, after, (record) => {
      const read = fieldsOf("service-frequency", record)
      return {
        name: read.name || record.name,
        description: read.description ?? null,
        collectionsPerWeek: read.collectionsPerWeek ?? null,
        weeksBetween: read.weeksBetween ?? null,
        daysBetween: read.daysBetween ?? null,
      }
    })
  },
  create: (client, body) => create<ServiceFrequency>(client, "/service-frequencies", body).then((created) => created.body),
  update: (client, serverId, body) => patch<ServiceFrequency>(client, `/service-frequencies/${serverId}`, body),
}

/** What a vehicle type's update carries: a patch of the type, the whole set of container types, or both, each to its own route. */
type VehicleTypeWrite = {
  type?: { name?: string; description?: string | null }
  containerTypeIds?: string[]
}

function containerTypeServerIds(webIds: readonly string[], context: MappingContext): string[] | LocalRefusal {
  const ids: string[] = []
  for (const webId of webIds) {
    const serverId = context.resolve.serverIdOf(webId)
    if (serverId === undefined) return refusal("containerTypeIds", "Pick container types the API holds")
    ids.push(serverId)
  }
  return ids
}

/** Whether two sets of container types differ as sets: the form's order is the order they were ticked in, not a change. */
const sameSet = (a: readonly string[], b: readonly string[]) => [...a].sort().join(",") === [...b].sort().join(",")

export const vehicleTypeAdapter: ResourceAdapter<VehicleType, unknown, VehicleTypeWrite> = {
  prefix: MASTER_DATA_KIND_DETAILS["vehicle-type"].prefix,
  auditTable: "vehicle_type",
  owns: (record) => masterDataKindOf(record) === "vehicle-type",
  statuses: undefined,
  list: (client) => listAll<VehicleType>(client, "/vehicle-types"),
  toRecord: (type, context) =>
    recordOf(
      "vehicle-type",
      {
        name: type.name,
        key: type.key,
        description: type.description ?? "",
        // By the web id the store knows each container type under: a row made this session keeps its minted one.
        containerTypeIds: type.containerTypeIds.map((id) => context.resolve.byServerId(id)?.id ?? webIdOf(CONTAINER_TYPE_PREFIX, id)).join(","),
      },
      context,
    ),
  toCreateBody: (record, context) => {
    const refused = firstRefusal("vehicle-type", record)
    if (refused) return refused
    const fields = fieldsOf("vehicle-type", record)
    const containerTypeIds = containerTypeServerIds(fields.containerTypeIds ?? [], context)
    if ("path" in containerTypeIds) return containerTypeIds
    const body: VehicleTypeCreate = { key: fields.key ?? "", name: fields.name, ...(fields.description ? { description: fields.description } : {}), containerTypeIds }
    return body
  },
  toPatchBody: (before, after, context) => {
    if (rekinded("vehicle-type", after)) return refusal("kind", "A row keeps its kind")
    const was = fieldsOf("vehicle-type", before)
    const is = fieldsOf("vehicle-type", after)
    if (was.key !== is.key) return refusal("key", keyMovedRefusal("vehicle-type"))
    const refused = firstRefusal("vehicle-type", after)
    if (refused) return refused
    const type = patchOf(before, after, (record) => {
      const read = fieldsOf("vehicle-type", record)
      return { name: read.name || record.name, description: read.description ?? null }
    })
    let containerTypeIds: string[] | undefined
    if (!sameSet(was.containerTypeIds ?? [], is.containerTypeIds ?? [])) {
      const ids = containerTypeServerIds(is.containerTypeIds ?? [], context)
      if ("path" in ids) return ids
      containerTypeIds = ids
    }
    if (type === null && containerTypeIds === undefined) return null
    const write: VehicleTypeWrite = { ...(type === null ? {} : { type }), ...(containerTypeIds === undefined ? {} : { containerTypeIds }) }
    return write
  },
  create: (client, body) => create<VehicleType>(client, "/vehicle-types", body).then((created) => created.body),
  // The type first, then the whole set through its own route; the answer is
  // the type as it now stands. Two requests are still two: a type patched
  // before a set the transport loses stays patched, and the store says it was
  // saved only in part, keeps the row as typed and reads the module again
  // (#263) — as for the planning adapters.
  update: async (client, serverId, write) => {
    let type: VehicleType | undefined
    if (write.type !== undefined) type = await patch<VehicleType>(client, `/vehicle-types/${serverId}`, write.type)
    if (write.containerTypeIds !== undefined) type = await put<VehicleType>(client, `/vehicle-types/${serverId}/container-types`, { containerTypeIds: write.containerTypeIds })
    return type ?? (await get<VehicleType>(client, `/vehicle-types/${serverId}`))
  },
}

/** What a code's update carries: a patch of its name or status, the whole set of fractions, or both, each to its own route. */
type ContaminantCodeWrite = {
  code?: { name?: string; status?: "active" | "inactive" }
  wasteFractionIds?: string[]
}

function fractionServerIds(webIds: readonly string[], context: MappingContext): string[] | LocalRefusal {
  const ids: string[] = []
  for (const webId of webIds) {
    const serverId = context.resolve.serverIdOf(webId)
    if (serverId === undefined) return refusal("wasteFractionIds", "Pick waste fractions the API holds")
    ids.push(serverId)
  }
  return ids
}

export const contaminantCodeAdapter: ResourceAdapter<ContaminantCode, unknown, ContaminantCodeWrite> = {
  prefix: MASTER_DATA_KIND_DETAILS["contaminant-code"].prefix,
  auditTable: "contaminant_code",
  owns: (record) => masterDataKindOf(record) === "contaminant-code",
  // The status is a field of the form, not a lifecycle move: retiring a code is an edit.
  statuses: undefined,
  list: (client) => listAll<ContaminantCode>(client, "/contaminant-codes"),
  toRecord: (code, context) =>
    recordOf(
      "contaminant-code",
      {
        name: code.name,
        key: code.code,
        status: code.status,
        // By the web id the store knows each fraction under: one made this session keeps its minted one.
        wasteFractionIds: code.wasteFractionIds.map((id) => context.resolve.byServerId(id)?.id ?? webIdOf(WASTE_FRACTION_PREFIX, id)).join(","),
      },
      context,
    ),
  toCreateBody: (record, context) => {
    const refused = firstRefusal("contaminant-code", record)
    if (refused) return refused
    const fields = fieldsOf("contaminant-code", record)
    const wasteFractionIds = fractionServerIds(fields.wasteFractionIds ?? [], context)
    if ("path" in wasteFractionIds) return wasteFractionIds
    return { code: fields.key, name: fields.name, status: fields.status ?? "active", wasteFractionIds }
  },
  toPatchBody: (before, after, context) => {
    if (rekinded("contaminant-code", after)) return refusal("kind", "A row keeps its kind")
    const was = fieldsOf("contaminant-code", before)
    const is = fieldsOf("contaminant-code", after)
    if (was.key !== is.key) return refusal("key", "The code is set once: a contaminant code that needs another code is another contaminant code")
    const refused = firstRefusal("contaminant-code", after)
    if (refused) return refused
    const code = patchOf(before, after, (record) => {
      const read = fieldsOf("contaminant-code", record)
      return { name: read.name || record.name, status: read.status ?? "active" }
    })
    let wasteFractionIds: string[] | undefined
    if (!sameSet(was.wasteFractionIds ?? [], is.wasteFractionIds ?? [])) {
      const ids = fractionServerIds(is.wasteFractionIds ?? [], context)
      if ("path" in ids) return ids
      wasteFractionIds = ids
    }
    if (code === null && wasteFractionIds === undefined) return null
    const write: ContaminantCodeWrite = { ...(code === null ? {} : { code }), ...(wasteFractionIds === undefined ? {} : { wasteFractionIds }) }
    return write
  },
  create: (client, body) => create<ContaminantCode>(client, "/contaminant-codes", body).then((created) => created.body),
  // The code first, then the whole set through its own route, as a vehicle type's; two requests are two (#263).
  update: async (client, serverId, write) => {
    let code: ContaminantCode | undefined
    if (write.code !== undefined) code = await patch<ContaminantCode>(client, `/contaminant-codes/${serverId}`, write.code)
    if (write.wasteFractionIds !== undefined) code = await put<ContaminantCode>(client, `/contaminant-codes/${serverId}/fractions`, { wasteFractionIds: write.wasteFractionIds })
    return code ?? (await get<ContaminantCode>(client, `/contaminant-codes/${serverId}`))
  },
}

/** Why a container is scrapped (O30 of #290): a code set once, a name, and a status that retires it from new decommissions. */
export const decommissionReasonAdapter: ResourceAdapter<DecommissionReason> = {
  prefix: MASTER_DATA_KIND_DETAILS["decommission-reason"].prefix,
  auditTable: "decommission_reason",
  owns: (record) => masterDataKindOf(record) === "decommission-reason",
  // The status is a field of the form, not a lifecycle move: retiring a reason is an edit.
  statuses: undefined,
  list: (client) => listAll<DecommissionReason>(client, "/decommission-reasons"),
  toRecord: (reason, context) => recordOf("decommission-reason", { name: reason.name, key: reason.code, status: reason.status }, context),
  toCreateBody: (record) => {
    const refused = firstRefusal("decommission-reason", record)
    if (refused) return refused
    const fields = fieldsOf("decommission-reason", record)
    return { code: fields.key, name: fields.name, status: fields.status ?? "active" }
  },
  toPatchBody: (before, after) => {
    if (rekinded("decommission-reason", after)) return refusal("kind", "A row keeps its kind")
    if (fieldsOf("decommission-reason", before).key !== fieldsOf("decommission-reason", after).key) return refusal("key", "The code is set once: a decommission reason that needs another code is another reason")
    const refused = firstRefusal("decommission-reason", after)
    if (refused) return refused
    return patchOf(before, after, (record) => {
      const read = fieldsOf("decommission-reason", record)
      return { name: read.name || record.name, status: read.status ?? "active" }
    })
  },
  create: (client, body) => create<DecommissionReason>(client, "/decommission-reasons", body).then((created) => created.body),
  update: (client, serverId, body) => patch<DecommissionReason>(client, `/decommission-reasons/${serverId}`, body),
}

/**
 * The Grades a sorting facility sells (M25 of #293): a code and the fraction
 * it is sorted from, both set once, a name, and a status that retires it from
 * new bales and contracts. The fraction is named by the web id the store
 * knows it under, so the fractions load before.
 */
export const commodityGradeAdapter: ResourceAdapter<CommodityGrade> = {
  prefix: MASTER_DATA_KIND_DETAILS["commodity-grade"].prefix,
  auditTable: "commodity_grade",
  owns: (record) => masterDataKindOf(record) === "commodity-grade",
  // The status is a field of the form, not a lifecycle move: retiring a grade is an edit.
  statuses: undefined,
  list: (client) => listAll<CommodityGrade>(client, "/commodity-grades"),
  toRecord: (grade, context) =>
    recordOf(
      "commodity-grade",
      { name: grade.name, key: grade.code, status: grade.status, wasteFractionId: context.resolve.byServerId(grade.wasteFractionId)?.id ?? webIdOf(WASTE_FRACTION_PREFIX, grade.wasteFractionId) },
      context,
    ),
  toCreateBody: (record, context) => {
    const refused = firstRefusal("commodity-grade", record)
    if (refused) return refused
    const fields = fieldsOf("commodity-grade", record)
    const wasteFractionId = context.resolve.serverIdOf(fields.wasteFractionId ?? "")
    if (wasteFractionId === undefined) return refusal("wasteFractionId", "Pick a waste fraction the API holds")
    return { code: fields.key, name: fields.name, wasteFractionId, status: fields.status ?? "active" }
  },
  toPatchBody: (before, after) => {
    if (rekinded("commodity-grade", after)) return refusal("kind", "A row keeps its kind")
    const was = fieldsOf("commodity-grade", before)
    const is = fieldsOf("commodity-grade", after)
    if (was.key !== is.key) return refusal("key", "The code is set once: a grade that needs another code is another grade")
    if (was.wasteFractionId !== is.wasteFractionId) return refusal("wasteFractionId", "The fraction is set once: every bale of the grade was counted out of it")
    const refused = firstRefusal("commodity-grade", after)
    if (refused) return refused
    return patchOf(before, after, (record) => {
      const read = fieldsOf("commodity-grade", record)
      return { name: read.name || record.name, status: read.status ?? "active" }
    })
  },
  create: (client, body) => create<CommodityGrade>(client, "/commodity-grades", body).then((created) => created.body),
  update: (client, serverId, body) => patch<CommodityGrade>(client, `/commodity-grades/${serverId}`, body),
}

/** Settings → Operations → Master data, and the module the fixture pickers point at: the container types before the vehicle types that name them, the fractions before the contaminant codes that name them, the decommission reasons (O30 of #290), and the grades after the fractions they are sorted from (M25 of #293). */
export const masterDataModule = {
  ...MASTER_DATA_MODULE,
  resources: [wasteFractionAdapter, containerTypeAdapter, serviceFrequencyAdapter, vehicleTypeAdapter, contaminantCodeAdapter, decommissionReasonAdapter, commodityGradeAdapter],
} satisfies ServerModule

export type { Client }
