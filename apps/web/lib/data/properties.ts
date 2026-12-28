// Properties as the web keeps them on the Pilot (Issue #184, slice 9b of #81):
// the Registry module `customers.properties` reads the API and is operated
// through its command surfaces (components/waste/commands/place-surfaces.tsx)
// with the forms here — a create form and an edit form, whose field ids are the
// keys the adapter reads (lib/api/records/properties.ts). A standard-view
// module offers no generic Edit, and the registry's own form asks for what the
// wire has no home for, so fixture mode keeps that form and the Pilot has these.
//
// A property's location is the wire's point, both numbers or neither: blank
// until the address is geocoded, and then its containers have no place on the
// map. Its address may be found in the address register (#291 C13): the picker
// searches it through the API and fills the address, and the BFE number and the
// point where they are blank, so a property is geocoded as it is created;
// without the register the address is typed and the point placed by hand.
import { PROPERTY_KINDS, type PropertyKind } from "@waste/domain/registry/vocabulary"

import { moduleAt } from "@/lib/modules/keys"
import { ofKind } from "@/lib/records/fields"

import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { mintedRecord, ORGANISATION_MODULE } from "./containers"

/** Where the module lives — the one seam callers resolve it through. */
export const PROPERTIES_MODULE = moduleAt("customers.properties")

/** The id prefix: the fixtures' own, so a fixture's id and the adapter's `<prefix>-<uuid>` read alike. */
export const PROPERTY_PREFIX = "property"

/** What the form stamps on a row (`recordKind`), and what a new row is recognised by until the API has answered. */
export const PROPERTY_RECORD_KIND = "Property"

/** Whether a record is a property: its id's prefix, else the kind the form stamped on it (`ofKind`). */
export const isPropertyRecord: (record: Pick<BusinessRecord, "id" | "recordKind">) => boolean = ofKind(PROPERTY_PREFIX, [PROPERTY_RECORD_KIND])

export const PROPERTY_KIND_LABELS: Readonly<Record<PropertyKind, string>> = {
  residential: "Residential",
  commercial: "Commercial",
  public: "Public body or institution",
  mixed: "Mixed use",
  other: "Other",
}
const optionsOf = <Token extends string>(tokens: readonly Token[], labels: Readonly<Record<Token, string>>): BusinessFormOption[] => tokens.map((value) => ({ value, label: labels[value] }))

const project: BusinessFormField = { id: "projectId", label: "Operating project", type: "select", required: true, relation: ORGANISATION_MODULE }
const heldProject: BusinessFormField = { ...project, readOnly: true }
const latitude: BusinessFormField = { id: "latitude", label: "Latitude", type: "number", required: false, min: -90, max: 90 }
const longitude: BusinessFormField = { id: "longitude", label: "Longitude", type: "number", required: false, min: -180, max: 180 }
const DRIVER_INSTRUCTIONS: BusinessFormField = {
  id: "driverInstructions",
  label: "Driver instructions",
  type: "textarea",
  placeholder: "Gate code 4711; the bins stand behind the garage",
  description: "Shown to the driver at the stop.",
}
/** The address register's search (#291 C13): its value is the register's id of the address picked. */
export const ADDRESS_LOOKUP_FIELD: BusinessFormField = {
  id: "addressId",
  label: "Find in the address register",
  type: "address-lookup",
  description: "Picks the address from the national register and places it on the map. Without it, type the address and place the point by hand.",
  addressLookup: { address: "serviceAddress", registryId: "registryId", latitude: "latitude", longitude: "longitude" },
}

const propertyFields = (projectField: BusinessFormField): BusinessFormSchema["sections"] => [
  {
    id: "identity-address",
    title: "Property identity and service address",
    fields: [
      projectField,
      { id: "displayName", label: "Property name", type: "text", required: true, placeholder: "Parkvej 18" },
      ADDRESS_LOOKUP_FIELD,
      { id: "serviceAddress", label: "Service address", type: "textarea", required: true, placeholder: "Street and number, postal code and city" },
      { id: "registryId", label: "Property registry identifier", type: "text", description: "The property registry's number, a BFE number in Denmark; unique across the company." },
      { id: "propertyType", label: "Property type", type: "select", required: true, options: optionsOf(PROPERTY_KINDS, PROPERTY_KIND_LABELS) },
    ],
  },
  {
    id: "location",
    title: "Location",
    description: "Where the property's containers stand on the map: both numbers, or neither until the address is geocoded.",
    fields: [latitude, longitude],
  },
  {
    id: "operating-context",
    title: "Operating context",
    fields: [
      { id: "specialConditions", label: "Special service conditions", type: "textarea", description: "The office's own; never shown to a driver." },
      DRIVER_INSTRUCTIONS,
      { id: "serviceWindowStart", label: "Access from", type: "time", description: "When in the day a stop here may be served. Blank both for any time." },
      { id: "serviceWindowEnd", label: "Access until", type: "time", description: "Route optimisation keeps the stop inside these hours." },
    ],
  },
]

/** Create property on the Pilot: what the wire carries. */
export const PROPERTY_FORM: BusinessFormSchema = {
  key: "customers.properties",
  mode: "create",
  recordKind: PROPERTY_RECORD_KIND,
  title: "Create property",
  description: "Register a service address in a project.",
  submitLabel: "Create property",
  nameField: "displayName",
  contextFieldIds: ["projectId", "serviceAddress"],
  sections: propertyFields(project),
  execution: { kind: "create-record", completionMessage: "The property was registered." },
}

/** The edit: the same fields, the project held; the status moves by the lifecycle's actions. */
export const PROPERTY_EDIT_FORM: BusinessFormSchema = {
  ...PROPERTY_FORM,
  title: "Edit property",
  description: "Correct the property. Its project does not move.",
  submitLabel: "Save property",
  sections: propertyFields(heldProject),
}

export function formValuesOf(schema: BusinessFormSchema, record: BusinessRecord): BusinessFormValues {
  const fieldIds = new Set(schema.sections.flatMap((section) => section.fields.map((field) => field.id)))
  return Object.fromEntries(Object.entries(record.submittedValues ?? {}).filter(([key, value]) => fieldIds.has(key) && typeof value === "string"))
}

const said = (values: BusinessFormValues, key: string) => (typeof values[key] === "string" ? (values[key] as string).trim() : "")

/** A property the create form made: the generic create path's id and kind, so the adapter owns it until the API's answer replaces it. */
export function createPropertyRecord(values: BusinessFormValues, { now }: { now: number }): BusinessRecord {
  return mintedRecord({ id: `properties-property-${now}`, name: said(values, "displayName"), status: "Active", recordKind: PROPERTY_RECORD_KIND, values })
}

export function updatedRecord(record: BusinessRecord, values: BusinessFormValues, nameField: string): BusinessRecord {
  const name = said(values, nameField)
  return { ...record, name: name === "" ? record.name : name, submittedValues: { ...record.submittedValues, ...values } }
}
