// The vehicle allocation's forms on the Pilot (Issue #181, slice 5b of #81):
// what Fleet › Vehicle Planning offers once it reads the API — allocate, the
// change a planner makes with its reason, and the release's reason — for the
// command surfaces (components/waste/commands/allocation-surfaces.tsx) to
// render.
//
// Every field id is a key the adapter reads (lib/api/records/allocations.ts);
// lib/data/__tests__/allocation-forms.test.ts holds the two together through
// the adapter itself. The window is a wall-clock time on the project's clock,
// the shape the scheme-save conflict check reads. A status is never a field of
// a change: confirm and release are the row's commands.
import { ACTIVE_DRIVER_STATUSES, PLANNABLE_VEHICLE_STATUSES } from "@waste/domain/resources/vocabulary"

import { moduleAt } from "@/lib/modules/keys"

import type { BusinessRecord } from "./business-modules"
import type { BusinessFormField, BusinessFormSchema, BusinessFormValues, BusinessRelationTarget } from "./business-form-types"
import { mintedRecord, ORGANISATION_MODULE } from "./containers"
import { MASTER_DATA_MODULE } from "./master-data"

export const VEHICLES_MODULE = moduleAt("fleet.vehicles")
export const DRIVERS_MODULE = moduleAt("fleet.drivers")
export const DEPOTS_MODULE = moduleAt("resources.depots")

/** A vehicle or a trailer an allocation names afresh: one not retired, which the API refuses; one in maintenance or unavailable passes, as the domain plans it. */
const PLANNABLE_VEHICLES: BusinessRelationTarget = { ...VEHICLES_MODULE, allowedStatuses: PLANNABLE_VEHICLE_STATUSES }
/** A driver an allocation names afresh: an active one; the API refuses an inactive or a suspended driver. */
const ACTIVE_DRIVERS: BusinessRelationTarget = { ...DRIVERS_MODULE, allowedStatuses: ACTIVE_DRIVER_STATUSES }

const RESERVATION_FIELDS: readonly BusinessFormField[] = [
  { id: "projectId", label: "Project", type: "select", required: true, relation: ORGANISATION_MODULE },
  { id: "vehicleId", label: "Vehicle", type: "select", required: true, relation: PLANNABLE_VEHICLES },
  { id: "driverId", label: "Driver", type: "select", relation: ACTIVE_DRIVERS },
  { id: "trailerId", label: "Trailer", type: "select", relation: PLANNABLE_VEHICLES },
  { id: "depotId", label: "Depot", type: "select", relation: DEPOTS_MODULE },
  { id: "plannedFraction", label: "Waste fraction", type: "select", relation: MASTER_DATA_MODULE },
  { id: "requiredCapacity", label: "Required capacity", type: "number", min: 1, unit: "kg" },
  { id: "plannedStart", label: "Planned start", type: "datetime", required: true, description: "On the project's clock." },
  { id: "plannedEnd", label: "Planned end", type: "datetime", required: true },
]
const NOTE: BusinessFormField = { id: "note", label: "Note", type: "textarea", description: "What it is for: an allocation names no route." }

export const ALLOCATE_FORM: BusinessFormSchema = {
  key: "fleet.vehicle-planning",
  mode: "create",
  recordKind: "Vehicle allocation",
  title: "Allocate a vehicle",
  description: "Reserve a vehicle, and where it applies a driver, over a window. The API refuses a vehicle or a driver already reserved then.",
  submitLabel: "Allocate",
  nameField: "vehicleId",
  sections: [
    {
      id: "reservation",
      title: "Reservation",
      fields: [
        ...RESERVATION_FIELDS,
        {
          id: "allocationStatus",
          label: "Status",
          type: "select",
          defaultValue: "planned",
          options: [
            { value: "planned", label: "Planned" },
            { value: "confirmed", label: "Confirmed" },
          ],
          description: "A confirmed allocation blocks another planner's check; a planned one warns.",
        },
        NOTE,
      ],
    },
  ],
  execution: { kind: "create-record", completionMessage: "The vehicle was allocated." },
}

export function allocationChangeForm(record: BusinessRecord): BusinessFormSchema {
  return {
    ...ALLOCATE_FORM,
    mode: "action",
    title: "Change allocation",
    description: `Change what ${record.name} reserves. The reason goes on its history.`,
    submitLabel: "Change",
    // The change command appends an event to the allocation's history, as the release does.
    execution: { kind: "append-event", completionMessage: "The allocation was changed." },
    sections: [
      {
        id: "reservation",
        title: "Reservation",
        fields: [
          ...RESERVATION_FIELDS.map((field) => (field.id === "projectId" ? { ...field, readOnly: true } : field)),
          NOTE,
          { id: "changeReason", label: "Reason", type: "textarea", required: true },
        ],
      },
    ],
  }
}

export const RELEASE_FORM: BusinessFormSchema = {
  key: "fleet.vehicle-planning",
  mode: "action",
  recordKind: "Vehicle allocation",
  title: "Release allocation",
  description: "Free the window: the vehicle and the driver may be allocated over it again. A released allocation does not change.",
  submitLabel: "Release",
  sections: [{ id: "release", title: "Release", fields: [{ id: "reason", label: "Reason", type: "textarea", required: true }] }],
  execution: { kind: "append-event", completionMessage: "The allocation was released." },
}

export function allocationFormValues(record: BusinessRecord): BusinessFormValues {
  const fieldIds = new Set(allocationChangeForm(record).sections.flatMap((section) => section.fields.map((field) => field.id)))
  return { ...Object.fromEntries(Object.entries(record.submittedValues ?? {}).filter(([key, value]) => fieldIds.has(key) && typeof value === "string")), changeReason: "" }
}

/** An allocation the allocate form made: the generic create path's id and kind, so the adapter owns it until the API's answer replaces it. */
export function createAllocationRecord(values: BusinessFormValues, { now }: { now: number }): BusinessRecord {
  return mintedRecord({ id: `vehicle-planning-vehicle-allocation-${now}`, name: "New allocation", status: values.allocationStatus === "confirmed" ? "Confirmed" : "Planned", recordKind: "Vehicle allocation", values })
}

export function changedAllocationRecord(record: BusinessRecord, values: BusinessFormValues): BusinessRecord {
  return { ...record, submittedValues: { ...record.submittedValues, ...values } }
}
