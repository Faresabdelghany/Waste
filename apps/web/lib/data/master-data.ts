// The operational master data as the web keeps it (Issue #176, slice 2 of
// #81): the `configure.master` module — the prototype's "Operational Master
// Data", whose two fixture records are coarse master-data sets that only the
// fixture pickers point at — becomes, on the API, the company's own
// catalogue vocabulary in six kinds: waste fractions, container types,
// service frequencies, vehicle types (`@waste/contracts/catalogue`,
// `vehicle-types`), since M5 of #293 contaminant codes
// (`@waste/contracts/pickup-exceptions`) — the company's names for the wrong
// waste in a bin, each for every fraction or the ones it names, retired by its
// status rather than deleted — and, since O30 of #290, decommission reasons
// (`@waste/contracts/stock`), retired the same way. Settings › Operations › Master data reads and writes the
// module through the record store (components/settings/master-data-settings.tsx),
// and the adapters that speak to the API are lib/api/records/master-data.ts.
//
// One rule says which kind a record is, and every side reads it:
// `masterDataKindOf` (master-data-kinds.ts) — the id's prefix first
// (`fraction-…`, `container-type-…`, `frequency-…`, `vehicle-type-…`: what
// the adapters mint from the server's id and the pane mints for a new row),
// then the typed `kind` the pane's forms write. The adapters' `owns` is that
// rule, and so is the filter the generic workspace applies to a picker that
// points at the module: a renamed row stays in its list.
//
// The rules a write is held to are spelled here once — a key's shape, a
// count, the contract's one cadence rule in the contract's own sentence — and
// read twice: by the pane's form, inline at the field before a submit, and by
// the adapter, which refuses the same body by name before the API sees it.
//
// A waste fraction carries its waste code (#291 slice 29), the European List
// of Waste entry the national waste-data system keys it by: typed as the list
// prints it (`20 03 01`), kept compact (`wasteCodeOf`), held to the domain's
// shape (`@waste/domain/registry/waste-code`, the one the contracts and the
// database read), and cleared by leaving the field blank. Since M13 of #293
// it carries its treatment too — reuse, recycling, energy recovery or
// disposal — or "Not recorded".
//
// The forms are the pane's own, not the generic registry's: the
// registry's `configure.master` schema stays disabled, since the prototype
// never had a create button for the module and fixture mode gains none. A
// key (a fraction's, a vehicle type's) is set once and a frequency stays in
// its project, so the edit forms hold those read-only; what a person may
// change is what the wire patches.
import { DENSITY_KG_PER_CUBIC_METRE, SERVICE_SECONDS } from "@waste/domain/execution/workload"
import { serviceFrequencyShape } from "@waste/domain/registry/catalogue"
import { WASTE_TREATMENTS, type WasteTreatment } from "@waste/domain/registry/vocabulary"
import { isWasteCode, WASTE_CODE_SHAPE, wasteCodeOf } from "@waste/domain/registry/waste-code"
import { KEY_MAX, SLUG_PATTERN } from "@waste/domain/text"

import { moduleAt } from "@/lib/modules/keys"
import { splitList } from "@/lib/prototype/record-values"

import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import { type BusinessRecord } from "./business-modules"
import { MASTER_DATA_KIND_DETAILS, MASTER_DATA_KIND_KEY, masterDataKindOf, type MasterDataKind } from "./master-data-kinds"

export {
  MASTER_DATA_KINDS,
  MASTER_DATA_KIND_KEY,
  MASTER_DATA_KIND_DETAILS,
  isMasterDataKind,
  masterDataKindOf,
  masterDataKindForField,
  type MasterDataKind,
  type MasterDataKindDetails,
} from "./master-data-kinds"

type SubmittedValues = NonNullable<BusinessRecord["submittedValues"]>

/** Where the master data lives — the one seam callers resolve the module through, never the pair spelled by hand. */
export const MASTER_DATA_MODULE = moduleAt("configure.master")

export const KEY_REFUSAL = "A key is a lowercase slug of letters, digits and single hyphens, such as hard-plastic"
/** The same rule where the form labels the key "Code": a contaminant code, a decommission reason and a commodity grade. */
export const CODE_REFUSAL = "A code is a lowercase slug of letters, digits and single hyphens, such as plastic-in-organic"
/** A key as the wire takes it (`@waste/domain/text`): a lowercase slug of at most `KEY_MAX` characters. */
export const isKey = (value: string | undefined): value is string => value !== undefined && value.length <= KEY_MAX && new RegExp(SLUG_PATTERN).test(value)

export const VOLUME_REFUSAL = "A volume is a whole number of litres"

export const WASTE_CODE_REFUSAL = WASTE_CODE_SHAPE

export const COUNT_LABELS = { collectionsPerWeek: "Collections per week", weeksBetween: "Weeks between", daysBetween: "Days between" } as const
export type CountKey = keyof typeof COUNT_LABELS
const COUNT_KEYS = Object.keys(COUNT_LABELS) as CountKey[]
export const countRefusal = (key: CountKey) => `${COUNT_LABELS[key]} is a whole number, 1 or more`

/** The domain's one cadence rule (`ONE_CADENCE`) in the form's own labels, since a person reads the fields, never the wire's members (#749). */
export const CADENCE_REFUSAL = `Give ${COUNT_LABELS.collectionsPerWeek} with at most one of ${COUNT_LABELS.weeksBetween} and ${COUNT_LABELS.daysBetween}, or leave all three blank for on demand`

/** What a grade naming no fraction is told (M25 of #293). */
export const GRADE_FRACTION_REFUSAL = "Pick the waste fraction the grade is sorted from"

export const nameRefusal = (kind: MasterDataKind) => `A ${MASTER_DATA_KIND_DETAILS[kind].label.toLowerCase()} needs a name`

export const keyMovedRefusal = (kind: MasterDataKind) => {
  const lower = MASTER_DATA_KIND_DETAILS[kind].label.toLowerCase()
  return `The key is set once: a ${lower} that needs another key is another ${lower}`
}

export const cadenceHolds = ({ collectionsPerWeek, weeksBetween, daysBetween }: Pick<MasterDataFields, "collectionsPerWeek" | "weeksBetween" | "daysBetween">): boolean =>
  serviceFrequencyShape({ collectionsPerWeek: collectionsPerWeek ?? null, weeksBetween: weeksBetween ?? null, daysBetween: daysBetween ?? null })

/** What a row of any kind carries, typed; a field another kind has no use for is absent. A count that is no count is NaN, refused by name. */
export type MasterDataFields = {
  kind: MasterDataKind
  name: string
  key?: string
  /** A fraction's waste code, compact (`200301`); null where it has none. */
  wasteCode?: string | null
  /** A fraction's treatment (M13 of #293); null where nobody recorded one. */
  treatment?: WasteTreatment | null
  /** A fraction's density, kg per cubic metre (O10 of #290); null where nobody set one, NaN where the form's is no whole number. */
  densityKgPerCubicMetre?: number | null
  /** Whether a fraction is hazardous waste (O18 of #290), what its transfer note prints. */
  hazardous?: boolean
  /** A container type's volume; null where nobody recorded one. */
  volumeLitres?: number | null
  /** A container type's seconds at the kerb (O10 of #290); null where nobody set them. */
  serviceSeconds?: number | null
  /** A frequency's project, by web id. */
  projectId?: string
  description?: string | null
  collectionsPerWeek?: number | null
  weeksBetween?: number | null
  daysBetween?: number | null
  /** A vehicle type's container types, by web id. */
  containerTypeIds?: string[]
  /** A contaminant code's or a decommission reason's state: in use, or retired from new tags or decommissions. */
  status?: "active" | "inactive"
  /** A contaminant code's fractions, by web id; none is every fraction. */
  wasteFractionIds?: string[]
  /** A grade's fraction, the one it is sorted from, by web id (M25 of #293). */
  wasteFractionId?: string
}

export type MasterDataLookups = {
  projectName: (projectId: string) => string | undefined
  containerTypeName: (containerTypeId: string) => string | undefined
  /** A contaminant code's fractions by name; absent where the caller has none to name. */
  wasteFractionName?: (wasteFractionId: string) => string | undefined
}

/** The records a pane's relation fields offer, each kind's live rows. */
export type MasterDataRelations = {
  projects: readonly Pick<BusinessRecord, "id" | "name">[]
  containerTypes: readonly Pick<BusinessRecord, "id" | "name">[]
  wasteFractions: readonly Pick<BusinessRecord, "id" | "name">[]
}

/** What a master-data form's field offers: a relation field its kind's rows, by web id and name; any other field its own options. */
export function masterDataRelationOptions(field: Pick<BusinessFormField, "id" | "options">, relations: MasterDataRelations): readonly BusinessFormOption[] {
  const named = (records: readonly Pick<BusinessRecord, "id" | "name">[]) => records.map((record) => ({ value: record.id, label: record.name }))
  if (field.id === "projectId") return named(relations.projects)
  if (field.id === "containerTypeIds") return named(relations.containerTypes)
  // A contaminant code's fractions and a grade's one fraction.
  if (field.id === "wasteFractionIds" || field.id === "wasteFractionId") return named(relations.wasteFractions)
  return field.options ?? []
}

const KIND_FIELD_IDS: Readonly<Record<MasterDataKind, readonly string[]>> = {
  "waste-fraction": ["name", "key", "wasteCode", "treatment", "densityKgPerCubicMetre"],
  "container-type": ["name", "volumeLitres", "serviceSeconds"],
  "service-frequency": ["name", "projectId", "description", "collectionsPerWeek", "weeksBetween", "daysBetween"],
  "vehicle-type": ["name", "key", "description", "containerTypeIds"],
  "contaminant-code": ["name", "key", "status", "wasteFractionIds"],
  "decommission-reason": ["name", "key", "status"],
  "commodity-grade": ["name", "key", "status", "wasteFractionId"],
}

export const TREATMENT_LABELS: Readonly<Record<WasteTreatment, string>> = { reuse: "Reuse", recycling: "Recycling", "energy-recovery": "Energy recovery", disposal: "Disposal" }

/** The form's value for a fraction with no treatment recorded: a select holds no empty value. */
export const NO_TREATMENT = "none"

const treatmentOf = (value: string | undefined): WasteTreatment | null => WASTE_TREATMENTS.find((treatment) => treatment === value) ?? null

const text = (values: BusinessFormValues | SubmittedValues | undefined, key: string): string | undefined => {
  const value = values?.[key]
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined
}

const flag = (values: BusinessFormValues | SubmittedValues | undefined, key: string): boolean => values?.[key] === true || values?.[key] === "true"

/** A form's number: null for blank, the number for a whole positive one (`240`, `240.0`), NaN for anything else. */
const count = (values: BusinessFormValues | SubmittedValues | undefined, key: string): number | null => {
  const value = text(values, key)
  if (value === undefined) return null
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : Number.NaN
}

export function masterDataFieldsOf(kind: MasterDataKind, values: BusinessFormValues | SubmittedValues | undefined): MasterDataFields {
  const name = text(values, "name") ?? ""
  switch (kind) {
    case "waste-fraction": {
      const code = text(values, "wasteCode")
      return {
        kind,
        name,
        key: text(values, "key") ?? "",
        wasteCode: code === undefined ? null : wasteCodeOf(code),
        treatment: treatmentOf(text(values, "treatment")),
        densityKgPerCubicMetre: count(values, "densityKgPerCubicMetre"),
        hazardous: flag(values, "hazardous"),
      }
    }
    case "container-type":
      return { kind, name, volumeLitres: count(values, "volumeLitres"), serviceSeconds: count(values, "serviceSeconds") }
    case "service-frequency":
      return {
        kind,
        name,
        projectId: text(values, "projectId") ?? "",
        description: text(values, "description") ?? null,
        collectionsPerWeek: count(values, "collectionsPerWeek"),
        weeksBetween: count(values, "weeksBetween"),
        daysBetween: count(values, "daysBetween"),
      }
    case "vehicle-type": {
      const ids = text(values, "containerTypeIds")
      return {
        kind,
        name,
        key: text(values, "key") ?? "",
        description: text(values, "description") ?? null,
        containerTypeIds: ids === undefined ? [] : splitList(ids),
      }
    }
    case "contaminant-code": {
      const ids = text(values, "wasteFractionIds")
      return { kind, name, key: text(values, "key") ?? "", status: text(values, "status") === "inactive" ? "inactive" : "active", wasteFractionIds: ids === undefined ? [] : splitList(ids) }
    }
    case "decommission-reason":
      return { kind, name, key: text(values, "key") ?? "", status: text(values, "status") === "inactive" ? "inactive" : "active" }
    case "commodity-grade":
      return { kind, name, key: text(values, "key") ?? "", status: text(values, "status") === "inactive" ? "inactive" : "active", wasteFractionId: text(values, "wasteFractionId") ?? "" }
  }
}

/** What a fraction's density outside the domain's bounds is told (O10 of #290). */
export const DENSITY_REFUSAL = `A density is a whole number of kilograms a cubic metre, ${DENSITY_KG_PER_CUBIC_METRE.min} to ${DENSITY_KG_PER_CUBIC_METRE.max.toLocaleString("en")}`
/** What a container type's seconds at the kerb outside the domain's bounds are told (O10 of #290). */
export const SERVICE_SECONDS_REFUSAL = `Seconds at the kerb are a whole number, ${SERVICE_SECONDS.min} to ${SERVICE_SECONDS.max.toLocaleString("en")}`

const within = (value: number | null | undefined, bounds: { min: number; max: number }) => value == null || (!Number.isNaN(value) && value >= bounds.min && value <= bounds.max)

export function masterDataTypedValues(kind: MasterDataKind, values: BusinessFormValues | SubmittedValues | undefined): SubmittedValues {
  const typed: SubmittedValues = { [MASTER_DATA_KIND_KEY]: kind }
  for (const key of KIND_FIELD_IDS[kind]) {
    const value = text(values, key)
    // A fraction's treatment not recorded is no value, as a cleared waste code is.
    if (value !== undefined && !(key === "treatment" && value === NO_TREATMENT)) typed[key] = value
  }
  if (kind === "waste-fraction" && flag(values, "hazardous")) typed.hazardous = true
  return typed
}

/**
 * What the form's values break, by field, in the words the adapter refuses
 * the same body with — the pane shows them at the field before a submit.
 * The project's existence and a container type's are the store's to judge.
 */
export function masterDataFieldErrors(kind: MasterDataKind, values: BusinessFormValues | SubmittedValues | undefined): Record<string, string> {
  const fields = masterDataFieldsOf(kind, values)
  const errors: Record<string, string> = {}
  if (!fields.name) errors.name = nameRefusal(kind)
  if ((kind === "waste-fraction" || kind === "vehicle-type") && !isKey(fields.key)) errors.key = KEY_REFUSAL
  if ((kind === "contaminant-code" || kind === "decommission-reason" || kind === "commodity-grade") && !isKey(fields.key)) errors.key = CODE_REFUSAL
  if (kind === "commodity-grade" && !fields.wasteFractionId) errors.wasteFractionId = GRADE_FRACTION_REFUSAL
  if (kind === "waste-fraction" && fields.wasteCode != null && !isWasteCode(fields.wasteCode)) errors.wasteCode = WASTE_CODE_REFUSAL
  if (kind === "waste-fraction" && !within(fields.densityKgPerCubicMetre, DENSITY_KG_PER_CUBIC_METRE)) errors.densityKgPerCubicMetre = DENSITY_REFUSAL
  if (kind === "container-type" && Number.isNaN(fields.volumeLitres)) errors.volumeLitres = VOLUME_REFUSAL
  if (kind === "container-type" && !within(fields.serviceSeconds, SERVICE_SECONDS)) errors.serviceSeconds = SERVICE_SECONDS_REFUSAL
  if (kind === "service-frequency") {
    if (!fields.projectId) errors.projectId = "Pick a project"
    for (const key of COUNT_KEYS) if (Number.isNaN(fields[key])) errors[key] = countRefusal(key)
    if (!COUNT_KEYS.some((key) => key in errors) && !cadenceHolds(fields)) errors.collectionsPerWeek = CADENCE_REFUSAL
  }
  return errors
}

const litres = new Intl.NumberFormat("en-GB")

/** `240 L`, the way the registry's container type names spell a volume. */
export const volumeLabel = (volumeLitres: number) => `${litres.format(volumeLitres)} L`

/**
 * The cadence three numbers spell, the way the contract explains them: no
 * rate is on demand; one every n weeks is every week or every n weeks, and
 * more than one so many collections a week or every n weeks; a rate with
 * neither interval is once a month at one, else so many a week; a days
 * interval says how far apart they fall.
 */
export function cadenceLabel({ collectionsPerWeek, weeksBetween, daysBetween }: Pick<MasterDataFields, "collectionsPerWeek" | "weeksBetween" | "daysBetween">): string {
  const rate = collectionsPerWeek ?? null
  if (rate === null || Number.isNaN(rate)) return "On demand"
  const perWeek = rate === 1 ? undefined : `${rate} collections`
  if (weeksBetween != null) {
    if (weeksBetween === 1) return perWeek ? `${perWeek} a week` : "Every week"
    return perWeek ? `${perWeek} every ${weeksBetween} weeks` : `Every ${weeksBetween} weeks`
  }
  if (daysBetween != null) return perWeek ? `${perWeek} a week, every ${daysBetween} days` : `Every ${daysBetween} days`
  return perWeek ? `${perWeek} a week` : "Once a month"
}

export function presentMasterData(fields: MasterDataFields, lookups: MasterDataLookups): Pick<BusinessRecord, "context" | "value" | "facts" | "projectIds" | "recordKind"> {
  const details = MASTER_DATA_KIND_DETAILS[fields.kind]
  const base = { recordKind: details.recordKind, projectIds: [] as string[] }
  switch (fields.kind) {
    case "waste-fraction": {
      const key = fields.key ?? ""
      const code = fields.wasteCode ?? null
      const treatment = fields.treatment ?? null
      const density = fields.densityKgPerCubicMetre ?? null
      return {
        ...base,
        context: `${details.label} · ${key}`,
        value: key,
        facts: {
          Kind: details.label,
          Key: key,
          ...(code === null ? {} : { "Waste code": code }),
          ...(treatment === null ? {} : { Treatment: TREATMENT_LABELS[treatment] }),
          ...(density === null || Number.isNaN(density) ? {} : { Density: `${density.toLocaleString("en")} kg/m³` }),
          ...(fields.hazardous === true ? { Hazardous: "Yes" } : {}),
        },
      }
    }
    case "container-type": {
      const volume = fields.volumeLitres ?? null
      const shown = volume === null || Number.isNaN(volume) ? undefined : volumeLabel(volume)
      const seconds = fields.serviceSeconds ?? null
      return {
        ...base,
        context: `${details.label} · ${shown ?? "volume not recorded"}`,
        value: shown ?? "—",
        facts: { Kind: details.label, ...(shown === undefined ? {} : { Volume: shown }), ...(seconds === null || Number.isNaN(seconds) ? {} : { "Service time": `${seconds} s` }) },
      }
    }
    case "service-frequency": {
      const projectId = fields.projectId ?? ""
      const project = (projectId && lookups.projectName(projectId)) || "Project"
      const cadence = cadenceLabel(fields)
      return {
        ...base,
        projectIds: projectId ? [projectId] : [],
        context: `${details.label} · ${project}`,
        value: cadence,
        facts: { Kind: details.label, Project: project, Cadence: cadence, ...(fields.description ? { Description: fields.description } : {}) },
      }
    }
    case "vehicle-type": {
      const key = fields.key ?? ""
      const ids = fields.containerTypeIds ?? []
      const names = ids.map((id) => lookups.containerTypeName(id) ?? id)
      return {
        ...base,
        context: `${details.label} · ${key}`,
        value: ids.length === 0 ? "No container types" : `${ids.length} container type${ids.length === 1 ? "" : "s"}`,
        facts: {
          Kind: details.label,
          Key: key,
          ...(fields.description ? { Description: fields.description } : {}),
          ...(names.length === 0 ? {} : { "Container types": names.join(", ") }),
        },
      }
    }
    case "contaminant-code": {
      const key = fields.key ?? ""
      const ids = fields.wasteFractionIds ?? []
      const fractions = ids.length === 0 ? "Every fraction" : ids.map((id) => lookups.wasteFractionName?.(id) ?? id).join(", ")
      const state = fields.status === "inactive" ? "Retired" : "Active"
      return {
        ...base,
        context: `${details.label} · ${key}`,
        value: fields.status === "inactive" ? "Retired" : fractions,
        facts: { Kind: details.label, Code: key, Status: state, Fractions: fractions },
      }
    }
    case "decommission-reason": {
      const key = fields.key ?? ""
      const state = fields.status === "inactive" ? "Retired" : "Active"
      return { ...base, context: `${details.label} · ${key}`, value: state, facts: { Kind: details.label, Code: key, Status: state } }
    }
    case "commodity-grade": {
      const key = fields.key ?? ""
      const fraction = fields.wasteFractionId ? (lookups.wasteFractionName?.(fields.wasteFractionId) ?? fields.wasteFractionId) : "—"
      const state = fields.status === "inactive" ? "Retired" : "Active"
      return { ...base, context: `${details.label} · ${key}`, value: fields.status === "inactive" ? "Retired" : fraction, facts: { Kind: details.label, Code: key, Status: state, "Sorted from": fraction } }
    }
  }
}

/** The create form of one kind: the pane's own, keyed to the module. The dialog shows no field guidance on a create form, so the rules speak inline through `masterDataFieldErrors`. */
export function masterDataSchema(kind: MasterDataKind): BusinessFormSchema {
  const details = MASTER_DATA_KIND_DETAILS[kind]
  const lower = details.label.toLowerCase()
  const fields: BusinessFormSchema["sections"][number]["fields"] = [
    { id: "name", label: "Name", type: "text", required: true },
    ...(kind === "waste-fraction" || kind === "vehicle-type" ? [{ id: "key", label: "Key", type: "text" as const, required: true, placeholder: kind === "waste-fraction" ? "hard-plastic" : "rear-loader" }] : []),
    ...(kind === "waste-fraction"
      ? [
          { id: "wasteCode", label: "Waste code", type: "text" as const, placeholder: "20 03 01" },
          {
            id: "hazardous",
            label: "Hazardous waste",
            type: "checkbox" as const,
            defaultValue: false,
            description: "What its waste transfer notes say. A code with an asterisk is a hazardous entry, and makes the fraction hazardous.",
          },
          {
            id: "treatment",
            label: "Treatment",
            type: "select" as const,
            defaultValue: NO_TREATMENT,
            options: [{ value: NO_TREATMENT, label: "Not recorded" }, ...WASTE_TREATMENTS.map((treatment) => ({ value: treatment, label: TREATMENT_LABELS[treatment] }))],
            description: "How the fraction is handled once collected.",
          },
          {
            id: "densityKgPerCubicMetre",
            label: "Density",
            type: "number" as const,
            min: DENSITY_KG_PER_CUBIC_METRE.min,
            max: DENSITY_KG_PER_CUBIC_METRE.max,
            unit: "kg/m³",
            description: "Typical figures are seeded; set your own. A stop's expected weight is its container's litres times this.",
          },
        ]
      : []),
    ...(kind === "contaminant-code"
      ? [
          { id: "key", label: "Code", type: "text" as const, required: true, placeholder: "plastic-in-organic" },
          {
            id: "status",
            label: "Status",
            type: "select" as const,
            defaultValue: "active",
            options: [
              { value: "active", label: "Active" },
              { value: "inactive", label: "Retired: tags nothing new" },
            ],
          },
          { id: "wasteFractionIds", label: "Waste fractions", type: "multiselect" as const, relation: MASTER_DATA_MODULE, description: "The fractions it is found in; none is every fraction." },
        ]
      : []),
    ...(kind === "decommission-reason"
      ? [
          { id: "key", label: "Code", type: "text" as const, required: true, placeholder: "worn-out" },
          {
            id: "status",
            label: "Status",
            type: "select" as const,
            defaultValue: "active",
            options: [
              { value: "active", label: "Active" },
              { value: "inactive", label: "Retired: offered for no new decommission" },
            ],
          },
        ]
      : []),
    ...(kind === "commodity-grade"
      ? [
          { id: "key", label: "Code", type: "text" as const, required: true, placeholder: "occ-11" },
          {
            id: "wasteFractionId",
            label: "Sorted from",
            type: "select" as const,
            required: true,
            relation: MASTER_DATA_MODULE,
            description: "The waste fraction the grade is sorted out of: a bale of it leaves the station's loose stock of that fraction. Set once.",
          },
          {
            id: "status",
            label: "Status",
            type: "select" as const,
            defaultValue: "active",
            options: [
              { value: "active", label: "Active" },
              { value: "inactive", label: "Retired: no new bale or contract" },
            ],
          },
        ]
      : []),
    ...(kind === "container-type"
      ? [
          { id: "volumeLitres", label: "Volume", type: "number" as const, min: 1, unit: "L" },
          {
            id: "serviceSeconds",
            label: "Service time",
            type: "number" as const,
            min: SERVICE_SECONDS.min,
            max: SERVICE_SECONDS.max,
            unit: "s",
            description: "Typical figures are seeded; set your own. The seconds an emptying takes at the kerb, which a route's duration adds to the drive.",
          },
        ]
      : []),
    ...(kind === "service-frequency"
      ? [
          { id: "projectId", label: "Project", type: "select" as const, required: true, relation: moduleAt("configure.organization") },
          { id: "description", label: "Description", type: "textarea" as const },
          { id: "collectionsPerWeek", label: "Collections per week", type: "number" as const, min: 1, placeholder: "Blank is on demand" },
          { id: "weeksBetween", label: "Weeks between", type: "number" as const, min: 1, placeholder: "Once a week or less often" },
          { id: "daysBetween", label: "Days between", type: "number" as const, min: 1, placeholder: "More often than once a week" },
        ]
      : []),
    ...(kind === "vehicle-type"
      ? [
          { id: "description", label: "Description", type: "textarea" as const },
          { id: "containerTypeIds", label: "Container types", type: "multiselect" as const, relation: MASTER_DATA_MODULE },
        ]
      : []),
  ]
  return {
    key: `${MASTER_DATA_MODULE.workspaceId}.${MASTER_DATA_MODULE.moduleId}`,
    mode: "create",
    recordKind: details.recordKind,
    title: `Create ${lower}`,
    description:
      kind === "contaminant-code"
        ? "A name for the wrong waste in a bin, which a stop is tagged with. Retire it rather than delete it: the stops tagged with it keep it."
        : kind === "decommission-reason"
          ? "Why a container is scrapped, which a decommission names. Retire it rather than delete it: the decommissions given it keep it."
          : kind === "commodity-grade"
            ? "A sorted material the company sells, such as OCC 11 or PET clear, sorted from one waste fraction. Retire it rather than delete it: its bales and contracts keep it."
            : `A ${lower} of the company's own vocabulary${kind === "service-frequency" ? ", offered on one project" : ""}.`,
    submitLabel: `Create ${lower}`,
    nameField: "name",
    contextFieldIds: kind === "service-frequency" ? ["projectId"] : kind === "container-type" ? ["volumeLitres"] : ["key"],
    sections: [{ id: "identity", title: details.label, fields }],
    execution: { kind: "create-record", initialStatus: "Effective", completionMessage: `${details.label} created.` },
  }
}

/** The edit form of one kind: the create form, with what the wire never patches held read-only. */
export function masterDataEditSchema(kind: MasterDataKind): BusinessFormSchema {
  const schema = masterDataSchema(kind)
  const lower = MASTER_DATA_KIND_DETAILS[kind].label.toLowerCase()
  return {
    ...schema,
    title: `Edit ${lower}`,
    description: `Update this ${lower}. Its key and its project do not move.`,
    submitLabel: `Save ${lower}`,
    sections: schema.sections.map((section) => ({
      ...section,
      // A grade's fraction is set once too (M25 of #293): every bale of it was counted out of that fraction.
      fields: section.fields.map((field) => (field.id === "key" || field.id === "projectId" || (kind === "commodity-grade" && field.id === "wasteFractionId") ? { ...field, readOnly: true } : field)),
    })),
  }
}

/** The values the edit form opens with: the record's typed values, the kind left out since the tab is the kind. */
export function masterDataFormValues(record: BusinessRecord): BusinessFormValues {
  const values: BusinessFormValues = {}
  for (const [key, value] of Object.entries(record.submittedValues ?? {})) {
    if (key === MASTER_DATA_KIND_KEY) continue
    if (typeof value === "string" && value.trim() !== "") values[key] = value
    if (typeof value === "boolean") values[key] = value
  }
  if (masterDataKindOf(record) === "waste-fraction" && values.treatment === undefined) values.treatment = NO_TREATMENT
  return values
}

export type MasterDataWriteContext = {
  actorName: string
  /** Milliseconds since the epoch — the id suffix. */
  now: number
  lookups: MasterDataLookups
}

export function createMasterDataRecord(kind: MasterDataKind, values: BusinessFormValues, context: MasterDataWriteContext): BusinessRecord {
  const details = MASTER_DATA_KIND_DETAILS[kind]
  const fields = masterDataFieldsOf(kind, values)
  const shown = presentMasterData(fields, context.lookups)
  return {
    id: `${details.prefix}-${context.now}`,
    name: fields.name || `${details.label} · ${context.now}`,
    context: shown.context,
    status: "Effective",
    owner: context.actorName,
    value: shown.value,
    updated: "Now",
    description: `${details.label} of the company's master data.`,
    facts: { "Record kind": details.recordKind, "Submitted by": context.actorName, ...shown.facts },
    related: [],
    source: "Settings",
    freshness: "Now",
    projectIds: shown.projectIds,
    recordKind: shown.recordKind,
    submittedValues: masterDataTypedValues(kind, values),
  }
}

export function updateMasterDataRecord(existing: BusinessRecord, values: BusinessFormValues, lookups: MasterDataLookups): BusinessRecord {
  const kind = masterDataKindOf(existing)
  if (kind === null) return existing
  const merged = { ...existing.submittedValues, ...values }
  const fields = masterDataFieldsOf(kind, merged)
  const shown = presentMasterData(fields, lookups)
  const facts = { ...existing.facts }
  for (const key of ["Key", "Waste code", "Treatment", "Volume", "Project", "Cadence", "Description", "Container types", "Code", "Status", "Fractions"]) delete facts[key]
  return {
    ...existing,
    name: fields.name || existing.name,
    context: shown.context,
    value: shown.value,
    updated: "Now",
    freshness: "Now",
    facts: { ...facts, ...shown.facts },
    projectIds: shown.projectIds,
    recordKind: shown.recordKind,
    submittedValues: masterDataTypedValues(kind, merged),
  }
}
