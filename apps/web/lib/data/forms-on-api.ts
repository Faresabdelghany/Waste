/**
 * The fleet, service provider, warehouse and depot forms as the API takes
 * them (#725). The registry's forms ask what the prototype kept in the
 * browser — a vehicle's planning cost rate, availability rule and effective
 * dates, a provider's first project and relationship dates, a warehouse's
 * zones and stock rules, a depot's record source and effective dates —
 * which the wire has no place for: on the Pilot they were asked, some of
 * them required, never sent, and the save still said it succeeded. On the
 * API path each form asks only what its adapter sends (lib/api/records/
 * fleet.ts, organisation.ts, places.ts) and its read shows back; the
 * fixtures keep the whole form.
 */
import type { BusinessFieldCondition, BusinessFormField, BusinessFormSchema, BusinessFormValidationRule } from "./business-form-types"

type FormOnApi = {
  /** The form's fields the adapter sends and its read gives back, in no particular order: the registry's order stands. */
  fields: ReadonlySet<string>
  /** A field as the API path asks it, laid over the registry's. */
  fieldOverrides?: Readonly<Record<string, Partial<BusinessFormField>>>
  /** A section's title once some of its fields are gone, where the registry's names what is no longer asked. */
  sectionTitles?: Readonly<Record<string, string>>
}

const A_DEPOT: BusinessFieldCondition = { fieldId: "locationType", equals: "depot" }
const A_STATION: BusinessFieldCondition = { fieldId: "locationType", equals: "unloading" }

/** The forms trimmed on the API path, by their module key. */
export const FORMS_ON_API: Readonly<Record<string, FormOnApi>> = {
  // A vehicle on the wire (`VehicleCreate`): no body type, trailer compatibility, effective dates, availability rule or cost rate; its compartments one by one are its details' editor.
  "fleet.vehicles": {
    fields: new Set([
      "registrationNumber",
      "assetReference",
      "resourceKind",
      "vehicleType",
      "ownershipType",
      "serviceProviderId",
      "status",
      "capacity",
      "requiredLicenceClass",
      "volumeCapacity",
      "wasteFractionIds",
      "projectId",
      "homeDepotId",
      "gpsDeviceId",
      "fuelOrEnergyType",
    ]),
    sectionTitles: { "capacity-compatibility": "Capacity", "scope-availability": "Project, depot and telematics" },
  },
  // A provider on the wire (`ServiceProviderCreate`) is the company alone: its projects, areas and documents are records of their own.
  "service-providers.service-providers": {
    fields: new Set(["legalName", "registrationNumber", "country", "contactName", "contactEmail"]),
  },
  // A warehouse on the wire (`WarehouseCreate`): no record source, effective date, zones or stock rules; its stock minimums are its details'.
  "resources.warehouses": {
    fields: new Set(["projectId", "name", "code", "status", "address", "latitude", "longitude", "colocatedDepotId"]),
    sectionTitles: { "scope-source": "Project", "operating-settings": "Colocated depot" },
  },
  // A depot and an unloading station on the wire (`DepotCreate`, `UnloadingStationCreate`): no record source or effective dates, and a colocated warehouse is the warehouse's to name.
  // A station is the company's, so it asks no project, only the projects it serves (#759); a weighbridge and a transfer station are a station's alone.
  "resources.depots": {
    fields: new Set([
      "projectId",
      "servedProjectIds",
      "locationType",
      "name",
      "code",
      "address",
      "latitude",
      "longitude",
      "ownership",
      "serviceProviderId",
      "operatingHours",
      "acceptedFractionIds",
      "vehicleCapacity",
      "weighbridgeAvailable",
      "transferStation",
    ]),
    fieldOverrides: {
      projectId: { required: false, visibleWhen: A_DEPOT, requiredWhen: A_DEPOT },
      // A station is the company's and serves the projects it names, or every one (#759).
      servedProjectIds: { visibleWhen: A_STATION },
      operatingHours: { placeholder: "05:00–22:00", description: "One opening and one closing time, the same every day, or none." },
      weighbridgeAvailable: { visibleWhen: A_STATION },
      transferStation: { visibleWhen: A_STATION },
    },
    sectionTitles: { "scope-source": "Project" },
  },
}

const ruleFields = (rule: BusinessFormValidationRule): readonly string[] => {
  if (rule.type === "date-order") return [rule.startField, rule.endField]
  if (rule.type === "different-values") return [rule.firstField, rule.secondField]
  return [...rule.fields, ...rule.at, ...(rule.when === undefined ? [] : [rule.when.fieldId])]
}

/** The form as the API path asks it: the fields the wire has no place for gone, with the rules and the context that named them; a form not listed stays as it is. */
export function formSchemaOnApi(schema: BusinessFormSchema): BusinessFormSchema {
  const onApi = FORMS_ON_API[schema.key]
  if (onApi === undefined) return schema
  const kept = (fieldId: string) => onApi.fields.has(fieldId)
  return {
    ...schema,
    contextFieldIds: schema.contextFieldIds?.filter(kept),
    validationRules: schema.validationRules?.filter((rule) => ruleFields(rule).every(kept)),
    sections: schema.sections.flatMap((section) => {
      const fields = section.fields.filter((field) => kept(field.id)).map((field) => ({ ...field, ...onApi.fieldOverrides?.[field.id] }))
      if (fields.length === 0) return []
      const title = fields.length === section.fields.length ? section.title : (onApi.sectionTitles?.[section.id] ?? section.title)
      return [{ ...section, title, fields }]
    }),
  }
}
