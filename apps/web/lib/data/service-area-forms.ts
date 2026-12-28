// The service areas' forms on the Pilot (Issue #186, slice 11 of #81, for
// #148): the award with its planning areas, fractions and first assignment,
// and an assignment and its end — for the command surface
// (components/waste/commands/service-area-surfaces.tsx) and, for the award,
// the map's and the provider page's doors (`schemaOverride` in
// business-workspace.tsx).
//
// Every field id is a key the adapter reads (lib/api/records/
// service-areas.ts); lib/data/__tests__/service-area-forms.test.ts holds the
// two together through the adapter itself. The award's fields keep the ids the
// map's seed lands in (`SERVICE_AREA_SEED_FIELDS`: projectId, zoneIds,
// boundary), so a selection opens the form with its planning areas picked; the
// drawn polygon the seed carries beside them is dropped, never persisted
// (#127).
import type { ServiceAreaSeed } from "@/lib/prototype/map-planning/service-areas"

import type { BusinessFormField, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord, WorkspaceId } from "./business-modules"
import { mintedRecord, ORGANISATION_MODULE } from "./containers"
import { blankNone, editableOnly, editedRecord, text } from "./form-values"
import { MASTER_DATA_MODULE } from "./master-data"
import { masterDataKindOf } from "./master-data-kinds"
import { isPlanningAreaRecord, PLANNING_AREAS_MODULE } from "./planning-areas"
import { ASSIGNMENT_RECORD_KIND, isServiceAreaRecord, providerTakesNewWork, SERVICE_AREA_RECORD_KIND, SERVICE_AREAS_MODULE, SERVICE_PROVIDERS_MODULE } from "./provider-records"
import { serviceAreaFormValues } from "./service-areas"

const lastDayIn = (label: string, description: string): BusinessFormField => ({ id: "validTo", label, type: "date", description })

export const SERVICE_AREA_FORM: BusinessFormSchema = {
  key: "service-providers.service-areas",
  mode: "create",
  recordKind: SERVICE_AREA_RECORD_KIND,
  title: "Create service area",
  description: "Award a service area: the planning areas it covers and the waste fractions it is for, over a period, to a provider now or later. A drawn selection only picks the planning areas; the award is them.",
  submitLabel: "Create service area",
  nameField: "areaName",
  sections: [
    {
      id: "award",
      title: "Service area",
      fields: [
        { id: "areaName", label: "Service area name", type: "text", required: true },
        { id: "areaCode", label: "Area code", type: "text", required: true, placeholder: "CA-Ø-2", description: "As the contract spells it; set once." },
        { id: "projectId", label: "Project", type: "select", required: true, relation: ORGANISATION_MODULE },
        { id: "serviceProviderId", label: "Service provider", type: "select", relation: SERVICE_PROVIDERS_MODULE, description: "The first assignment, holding the award over its period. Blank awards it later." },
      ],
    },
    {
      id: "scope",
      title: "Scope and period",
      fields: [
        { id: "boundary", label: "Geographic boundary", type: "textarea", required: true, description: "The contract's own words for the boundary." },
        { id: "zoneIds", label: "Planning areas", type: "multiselect", required: true, relation: PLANNING_AREAS_MODULE, description: "What the award covers: the routes in them are the provider's." },
        { id: "wasteFractionIds", label: "Waste fractions", type: "multiselect", relation: MASTER_DATA_MODULE, description: "What the award is for." },
        { id: "notes", label: "Notes", type: "textarea" },
        { id: "validFrom", label: "Starts", type: "date", required: true },
        lastDayIn("Ends", "The last day in force; open when blank."),
      ],
    },
  ],
  validationRules: [{ type: "date-order", startField: "validFrom", endField: "validTo", message: "The award ends on or after the day it starts", allowSame: true }],
  execution: { kind: "create-record", completionMessage: "The service area was created." },
}

export const NO_PLANNING_AREA_SELECTED = "The selection touches no planning area, and a service area is the planning areas it covers: select containers inside one"

/** The map's door on the Pilot: the award's form on the selection's planning areas and boundary, the drawn polygon dropped (#127); a selection of none refused. */
export function pilotServiceAreaCreate(seed: ServiceAreaSeed): { refused: string } | { initialValues: BusinessFormValues; schemaOverride: BusinessFormSchema } {
  if (seed.planningAreaIds.length === 0) return { refused: NO_PLANNING_AREA_SELECTED }
  return { initialValues: serviceAreaFormValues(seed).initialValues, schemaOverride: SERVICE_AREA_FORM }
}

/** The provider page's door on the Pilot: an award to the provider. */
export function pilotProviderCreate(serviceProviderId: string, today: string): { workspaceId: WorkspaceId; moduleId: string; initialValues: BusinessFormValues; schemaOverride: BusinessFormSchema } {
  return { workspaceId: SERVICE_AREAS_MODULE.workspaceId, moduleId: SERVICE_AREAS_MODULE.moduleId, initialValues: { serviceProviderId, validFrom: today }, schemaOverride: SERVICE_AREA_FORM }
}

export const serviceAreaEditForm = (record: BusinessRecord): BusinessFormSchema => {
  const editable = editableOnly(SERVICE_AREA_FORM, ["areaName", "boundary", "zoneIds", "wasteFractionIds", "notes", "validFrom", "validTo"], {
    title: "Edit service area",
    description: `Correct ${record.name}. Its code and project stay; who holds it is its assignments'.`,
    submitLabel: "Save service area",
  })
  return { ...editable, sections: editable.sections.map((section) => ({ ...section, fields: section.fields.filter((field) => field.id !== "serviceProviderId") })) }
}

export const createServiceAreaRecord = (values: BusinessFormValues, now: number): BusinessRecord =>
  mintedRecord({ id: `service-areas-service-area-${now}`, name: text(values, "areaName"), status: "Active", recordKind: SERVICE_AREA_RECORD_KIND, values: blankNone(values) })

export const updateServiceAreaRecord = (record: BusinessRecord, values: BusinessFormValues): BusinessRecord => editedRecord(record, values, { name: text(values, "areaName") || record.name })

export const ASSIGNMENT_FORM: BusinessFormSchema = {
  key: "service-providers.service-areas",
  mode: "create",
  recordKind: ASSIGNMENT_RECORD_KIND,
  title: "Assign the service area",
  description: "Who holds the award over a period inside its own. A transfer is the current assignment ended and this one added.",
  submitLabel: "Add assignment",
  sections: [
    {
      id: "assignment",
      title: "Assignment",
      fields: [
        { id: "serviceAreaId", label: "Service area", type: "select", required: true, readOnly: true, relation: SERVICE_AREAS_MODULE },
        { id: "serviceProviderId", label: "Service provider", type: "select", required: true, relation: SERVICE_PROVIDERS_MODULE },
        { id: "notes", label: "Notes", type: "textarea" },
        { id: "validFrom", label: "Holds from", type: "date", required: true },
        lastDayIn("Holds until", "The last day it holds the area. Leave blank to end with the service area."),
      ],
    },
  ],
  execution: { kind: "create-record", completionMessage: "The area was assigned." },
}

export const assignmentEndForm = (record: BusinessRecord): BusinessFormSchema =>
  editableOnly(ASSIGNMENT_FORM, ["notes", "validTo"], { title: "End or note the assignment", description: `${record.name}: give the last day it holds the area, or correct its notes.`, submitLabel: "Save assignment" })

export const createAssignmentRecord = (values: BusinessFormValues, now: number): BusinessRecord =>
  mintedRecord({ id: `service-areas-assignment-${now}`, name: "New assignment", status: "Active", recordKind: ASSIGNMENT_RECORD_KIND, values: blankNone(values) })

/** The modules an award's fields pick from, as the store holds their live rows. */
export type ServiceAreaPickerRows = Readonly<Record<"areas" | "providers" | "master" | "serviceAreas", readonly BusinessRecord[]>>

/** The rows an award's or an assignment's field offers, or undefined for a field the command surfaces' own pickers answer: a planning area and a service area only of the project the dialog names. */
export function serviceAreaRowsFor(fieldId: string, values: BusinessFormValues, rows: ServiceAreaPickerRows, projectId?: string): readonly BusinessRecord[] | undefined {
  const project = text(values, "projectId") || projectId
  const ofProject = (record: BusinessRecord) => project === undefined || !record.projectIds?.length || record.projectIds.includes(project)
  switch (fieldId) {
    case "zoneIds":
      return rows.areas.filter(isPlanningAreaRecord).filter(ofProject)
    case "serviceProviderId":
      // An award goes to a provider the company still works with (#739); the one a dialog opens with stays offered (`keptOptions`).
      return rows.providers.filter(providerTakesNewWork)
    case "wasteFractionIds":
      return rows.master.filter((record) => masterDataKindOf(record) === "waste-fraction")
    case "serviceAreaId":
      return rows.serviceAreas.filter(isServiceAreaRecord).filter(ofProject)
    default:
      return undefined
  }
}
