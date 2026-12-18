import { DRIVER_PICKUP_REASONS, type DriverPickupReason } from "@waste/domain/execution/vocabulary"

import { moduleAt } from "@/lib/modules/keys"
import {
  commercialImproveBusinessFormSchemas,
} from "@/lib/data/business-form-schemas-commercial-improve"
import {
  customerResourceBusinessFormSchemas,
} from "@/lib/data/business-form-schemas-customers-resources"
import {
  operationsBusinessFormSchemas,
} from "@/lib/data/business-form-schemas-operations"
import type {
  BusinessFieldCondition,
  BusinessFormExecution,
  BusinessFormField,
  BusinessFormSchema,
  BusinessFormValidationRule,
} from "@/lib/data/business-form-types"
import {
  businessWorkspaces,
  type WorkspaceId,
} from "@/lib/data/business-modules"

/** The driver's reasons in the words the fixture driver-app form gives them. */
const DRIVER_REASON_OPTION_LABELS: Readonly<Record<DriverPickupReason, string>> = {
  inaccessible: "Access unavailable",
  contamination: "Contamination",
  "not-presented": "Container not presented",
  capacity: "Capacity or weight limit",
  safety: "Safety issue",
  other: "Other governed reason",
}

const actionExecutions: Record<string, BusinessFormExecution> = {
  "route-studio.routes": {
    kind: "create-record",
    initialStatus: "Planned",
    resultValue: "Stops pending generation",
    completionMessage: "The route was created and linked to its selected resources.",
  },
  "route-studio.weights": {
    kind: "append-event",
    sourceField: "sourceWeightId",
    reviewBeforeSubmit: true,
    completionMessage: "The weight event was appended without rewriting its source evidence.",
  },
  "operate.driver-app": {
    kind: "append-event",
    sourceField: "sessionId",
    completionMessage: "The driver action was recorded against the assigned route and session.",
  },
  // A new ticket's headline value is its response target, which the type SLA
  // supplies later — not the form's submit label.
  "operate.tickets": {
    kind: "create-record",
    resultValue: "Response target pending",
    completionMessage:
      "The ticket was created; its response target follows the type SLA.",
  },
  "fleet.vehicle-planning": {
    kind: "append-event",
    sourceField: "existingAllocationId",
    reviewBeforeSubmit: true,
    completionMessage: "The planned allocation was recorded without changing execution facts.",
  },
  "customers.citizen-portal": {
    kind: "preview",
    sourceField: "propertyId",
    completionMessage: "The scoped portal preview is ready.",
  },
  "resources.inventory": {
    kind: "append-event",
    sourceField: "stockItemId",
    completionMessage: "The stock movement was appended to the inventory ledger.",
  },
  "commercial.billing": {
    kind: "start-workflow",
    reviewBeforeSubmit: true,
    completionMessage: "The reviewed billing run was started with a reproducible selection snapshot.",
  },
  "commercial.products": {
    kind: "create-record",
    reviewBeforeSubmit: true,
    completionMessage: "Product created — add its price in Price Engine with Add price.",
  },
  "commercial.price-rows": {
    kind: "create-record",
    reviewBeforeSubmit: true,
    completionMessage: "Price added — resolution follows the most-conditions rule.",
  },
  "commercial.service-provider-prices": {
    kind: "create-record",
    reviewBeforeSubmit: true,
    completionMessage:
      "Service provider price created — the bid is locked; Apply index moves the current fee from here.",
  },
}

const conditionalFields: Record<
  string,
  { condition: BusinessFieldCondition; required?: boolean }
> = {
  "customers.properties.registryId": {
    condition: { fieldId: "source", equals: "property-registry" },
    required: true,
  },
  "customers.groups.agreementId": {
    condition: { fieldId: "serviceEffect", equals: "agreement" },
    required: true,
  },
  "customers.groups.effectiveFrom": {
    condition: {
      fieldId: "serviceEffect",
      oneOf: ["frequency", "pricing", "agreement"],
    },
    required: true,
  },
  "customers.shared.responsibleCompanyId": {
    condition: { fieldId: "billingMode", equals: "single-payer" },
    required: true,
  },
  "customers.contacts.projectId": {
    condition: { fieldId: "projectScope", equals: "project" },
    required: true,
  },
  "customers.contacts.organizationId": {
    condition: { fieldId: "partyType", equals: "company" },
    required: true,
  },
  "customers.contacts.connectedCompanyId": {
    condition: { fieldId: "partyType", equals: "person" },
  },
  "resources.depots.serviceProviderId": {
    condition: { fieldId: "ownership", equals: "service-provider" },
    required: true,
  },
  // Asked of an unloading station and not required: the API registers a station before it accepts anything (#180).
  "resources.depots.acceptedFractionIds": {
    condition: { fieldId: "locationType", equals: "unloading" },
  },
  // The projects a station serves (#759), none being every project: a station's alone, and never required.
  "resources.depots.servedProjectIds": {
    condition: { fieldId: "locationType", equals: "unloading" },
  },
  "resources.depots.vehicleCapacity": {
    condition: { fieldId: "locationType", equals: "depot" },
  },
  "resources.inventory.originWarehouseId": {
    condition: {
      fieldId: "movementType",
      oneOf: [
        "issue",
        "return",
        "transfer",
        "adjustment",
        "reservation-release",
        "decommission",
      ],
    },
    required: true,
  },
  "resources.inventory.destinationWarehouseId": {
    condition: {
      fieldId: "movementType",
      oneOf: ["receipt", "transfer"],
    },
    required: true,
  },
  "commercial.events.overrideReason": {
    condition: { fieldId: "manualAmount", hasValue: true },
    required: true,
  },
  "commercial.events.blockReason": {
    condition: { fieldId: "eventState", equals: "blocked" },
    required: true,
  },
  "commercial.billing.scheduleId": {
    condition: { fieldId: "runMode", equals: "schedule" },
    required: true,
  },
  "commercial.billing.periodStart": {
    condition: { fieldId: "runMode", equals: "date-range" },
    required: true,
  },
  "improve.performance.serviceProviderId": {
    condition: {
      fieldId: "subjectType",
      oneOf: ["service-provider", "service-area"],
    },
    required: true,
  },
  "improve.performance.serviceAreaId": {
    condition: { fieldId: "subjectType", equals: "service-area" },
    required: true,
  },
  "operate.driver-app.stopReference": {
    condition: {
      fieldId: "actionType",
      oneOf: [
        "complete-stop",
        "skip-stop",
        "fail-stop",
        "reschedule-stop",
        "report-problem",
      ],
    },
    required: true,
  },
  "operate.driver-app.reasonCode": {
    condition: {
      fieldId: "actionType",
      oneOf: [
        "skip-stop",
        "fail-stop",
        "reschedule-stop",
        "report-problem",
      ],
    },
    required: true,
  },
  "operate.driver-app.rescheduleAt": {
    condition: { fieldId: "actionType", equals: "reschedule-stop" },
    required: true,
  },
  "fleet.vehicle-planning.existingAllocationId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["change", "release", "confirm"],
    },
    required: true,
  },
  "fleet.vehicle-planning.changeReason": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["change", "release"],
    },
    required: true,
  },
  "fleet.vehicle-planning.routeId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
  },
  "fleet.vehicle-planning.schemeId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
  },
  "fleet.vehicle-planning.plannedStart": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.plannedEnd": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.vehicleId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.driverId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.trailerId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
  },
  "fleet.vehicle-planning.depotId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.plannedFraction": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.requiredCapacity": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.serviceProviderId": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
  },
  "fleet.vehicle-planning.compatibilitySummary": {
    condition: {
      fieldId: "allocationAction",
      oneOf: ["allocate", "change"],
    },
    required: true,
  },
  "fleet.vehicle-planning.overrideReason": {
    condition: { fieldId: "compatibilitySummary", hasValue: true },
  },
  "fleet.drivers.serviceProviderId": {
    condition: { fieldId: "employmentType", equals: "service-provider" },
    required: true,
  },
  "fleet.drivers.linkedUserId": {
    condition: { fieldId: "driverAppAccess", equals: true },
    required: true,
  },
}

const datePairs = [
  ["validFrom", "validTo"],
  ["periodStart", "periodEnd"],
  ["plannedStart", "plannedEnd"],
  ["effectiveFrom", "effectiveUntil"],
  ["effectiveFrom", "effectiveTo"],
  ["startDate", "endDate"],
  ["analysisFrom", "analysisTo"],
] as const

function enhanceField(
  schema: BusinessFormSchema,
  field: BusinessFormField,
  hasScopeField: boolean,
): BusinessFormField {
  const fieldKey = `${schema.key}.${field.id}`
  const conditional = conditionalFields[fieldKey]
  let enhanced: BusinessFormField = { ...field }

  if (/email/i.test(field.id) && field.type === "text") {
    enhanced = { ...enhanced, type: "email" }
  }

  if (
    field.id === "projectId" &&
    !field.required &&
    hasScopeField &&
    !field.visibleWhen
  ) {
    const projectScopeCondition: BusinessFieldCondition = {
      fieldId: "scope",
      hasValue: true,
      notIn: ["company", "all", "company-wide", "global"],
    }
    enhanced = {
      ...enhanced,
      visibleWhen: projectScopeCondition,
      requiredWhen: projectScopeCondition,
    }
  }

  if (conditional) {
    enhanced = {
      ...enhanced,
      visibleWhen: conditional.condition,
      ...(conditional.required
        ? { requiredWhen: conditional.condition }
        : {}),
    }
  }

  if (fieldKey === "commercial.events.customerId") {
    enhanced = {
      ...enhanced,
      relation: moduleAt("customers.contacts"),
    }
  }

  // A single select at the master module for a fraction stands in with
  // static keys, since fixture mode has no master rows of that kind; a
  // multiselect (a vehicle's compartments, a station's accepted set, #180)
  // keeps the module, so on the Pilot it offers the API's fractions by id.
  if (
    enhanced.relation?.moduleId === "master" &&
    /fraction/i.test(field.id) &&
    field.type !== "multiselect"
  ) {
    enhanced = {
      ...enhanced,
      relation: undefined,
      options: [
        { value: "residual", label: "Residual waste" },
        { value: "organic", label: "Organic waste" },
        { value: "cardboard", label: "Cardboard" },
        { value: "mixed-recycling", label: "Mixed recycling" },
      ],
    }
  }

  if (fieldKey === "operate.driver-app.reasonCode") {
    enhanced = {
      ...enhanced,
      relation: undefined,
      options: DRIVER_PICKUP_REASONS.map((value) => ({ value, label: DRIVER_REASON_OPTION_LABELS[value] })),
    }
  }

  return enhanced
}

function enhanceSchema(schema: BusinessFormSchema): BusinessFormSchema {
  const allFields = schema.sections.flatMap((section) => section.fields)
  const fieldIds = new Set(allFields.map((field) => field.id))
  const hasScopeField = fieldIds.has("scope")
  const sections = schema.sections.map((section) => ({
    ...section,
    fields: section.fields
      .filter(
        (field) =>
          !(
            schema.key === "commercial.billing" &&
            field.id === "resultRoutingConfirmed"
          ),
      )
      .map((field) => enhanceField(schema, field, hasScopeField)),
  }))
  const validationRules = [
    ...(schema.validationRules ?? []),
    ...datePairs
      .filter(([startField, endField]) =>
        fieldIds.has(startField) && fieldIds.has(endField),
      )
      // A one-day scheme window (from == to, a single service date) is valid,
      // so schemes get their own allowSame rule below.
      .filter(
        ([, endField]) =>
          !(schema.key === "route-studio.schemes" && endField === "effectiveTo"),
      )
      // A pair of dates ends on its last day in force (an effective-dated
      // form spells the end inclusive; the wire's exclusive `validTo` is the
      // adapter's), so a one-day period may end on the day it starts. A pair
      // with a time in it is an instant and must end after it starts.
      .map(([startField, endField]) => {
        const start = allFields.find((field) => field.id === startField)
        const end = allFields.find((field) => field.id === endField)
        return start?.type === "date" && end?.type === "date"
          ? {
              type: "date-order" as const,
              startField,
              endField,
              allowSame: true,
              message: `${end.label} must be on or after ${start.label}.`,
            }
          : {
              type: "date-order" as const,
              startField,
              endField,
              message: "The end date or time must be after the start.",
            }
      }),
    ...(schema.key === "route-studio.schemes"
      ? [
          {
            type: "date-order" as const,
            startField: "effectiveFrom",
            endField: "effectiveTo",
            allowSame: true,
            message: "Effective to must be on or after Effective from.",
          },
        ]
      : []),
    ...(schema.key === "resources.inventory"
      ? [
          {
            type: "different-values" as const,
            firstField: "originWarehouseId",
            secondField: "destinationWarehouseId",
            message: "Origin and destination warehouses must be different.",
          },
        ]
      : []),
    ...(schema.key === "route-studio.routes" && fieldIds.has("periodEnd")
      ? [
          {
            type: "date-order" as const,
            startField: "operatingDate",
            endField: "periodEnd",
            allowSame: true,
            message: "Generate through must be on or after the operating date.",
          },
        ]
      : []),
    ...(schema.key === "commercial.service-provider-prices"
      ? [
          {
            type: "date-order" as const,
            startField: "validFrom",
            endField: "validUntil",
            allowSame: true,
            message: "Valid until must be on or after Valid from.",
          },
        ]
      : []),
  ]

  const execution =
    schema.mode === "disabled"
      ? undefined
      : actionExecutions[schema.key] ?? {
          kind: "create-record",
          // The form's own sentence and starting status where it says them
          // (an inspection's "Inspection recorded."); none otherwise: the
          // toast names the row made (#728), never a sentence that says nothing.
          completionMessage: schema.execution?.completionMessage ?? "",
          ...(schema.execution?.initialStatus ? { initialStatus: schema.execution.initialStatus } : {}),
        }

  return {
    ...schema,
    sections,
    validationRules,
    execution,
  }
}

/**
 * A form built outside the registry — a workspace's override of one — with
 * the rules the registry gives every form (`enhanceSchema`): its fields,
 * sections and execution as written, and a rule added only where it rules
 * nothing the form already rules, so a date pair the form orders itself
 * keeps its own words and its own `allowSame`.
 */
export function withFormRules(schema: BusinessFormSchema): BusinessFormSchema {
  const own = schema.validationRules ?? []
  const rules = (rule: BusinessFormValidationRule) =>
    rule.type === "date-order" ? `date-order ${rule.startField} ${rule.endField}` : JSON.stringify(rule)
  const ruled = new Set(own.map(rules))
  const added = (enhanceSchema(schema).validationRules ?? []).filter((rule) => !ruled.has(rules(rule)))
  return added.length === 0 ? schema : { ...schema, validationRules: [...own, ...added] }
}

export const businessFormSchemas: readonly BusinessFormSchema[] = [
  ...operationsBusinessFormSchemas,
  ...customerResourceBusinessFormSchemas,
  ...commercialImproveBusinessFormSchemas,
].map(enhanceSchema)

const duplicateKeys = businessFormSchemas
  .map((schema) => schema.key)
  .filter((key, index, keys) => keys.indexOf(key) !== index)

if (duplicateKeys.length > 0) {
  throw new Error(`Duplicate business form schemas: ${duplicateKeys.join(", ")}`)
}

// Every module of the manifest but those it says hold no registry form: a
// Settings pane's own forms, or a surface's.
const expectedKeys: string[] = Object.values(businessWorkspaces).flatMap((workspace) =>
  workspace.modules.flatMap((module) => (module.form === false ? [] : [`${workspace.id}.${module.id}`])),
)
const actualKeys = new Set<string>(
  businessFormSchemas.map((schema) => schema.key),
)
const missingKeys = expectedKeys.filter((key) => !actualKeys.has(key))
const unexpectedKeys = [...actualKeys].filter(
  (key) => !expectedKeys.includes(key),
)

if (missingKeys.length > 0 || unexpectedKeys.length > 0) {
  throw new Error(
    [
      missingKeys.length > 0
        ? `Missing business form schemas: ${missingKeys.join(", ")}`
        : "",
      unexpectedKeys.length > 0
        ? `Unexpected business form schemas: ${unexpectedKeys.join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join(". "),
  )
}

const schemaIntegrityIssues = businessFormSchemas.flatMap((schema) => {
  const fields = schema.sections.flatMap((section) => section.fields)
  const fieldIds = fields.map((field) => field.id)
  const fieldIdSet = new Set(fieldIds)
  const duplicateFieldIds = fieldIds.filter(
    (fieldId, index) => fieldIds.indexOf(fieldId) !== index,
  )
  const issues: string[] = duplicateFieldIds.map(
    (fieldId) => `${schema.key}: duplicate field ${fieldId}`,
  )

  for (const field of fields) {
    if (
      (field.type === "select" || field.type === "multiselect") &&
      !field.relation &&
      (!field.options || field.options.length === 0)
    ) {
      issues.push(`${schema.key}: select ${field.id} has no source`)
    }
    for (const condition of [field.visibleWhen, field.requiredWhen]) {
      if (condition && !fieldIdSet.has(condition.fieldId)) {
        issues.push(
          `${schema.key}: ${field.id} depends on missing field ${condition.fieldId}`,
        )
      }
    }
    if (field.relation) {
      const directModule = businessWorkspaces[
        field.relation.workspaceId
      ].modules.find((module) => module.id === field.relation?.moduleId)
      if (!directModule) {
        issues.push(
          `${schema.key}: ${field.id} targets missing module ${field.relation.workspaceId}.${field.relation.moduleId}`,
        )
      }
    }
  }

  for (const fieldId of [
    schema.nameField,
    ...(schema.contextFieldIds ?? []),
    schema.execution?.sourceField,
  ]) {
    if (fieldId && !fieldIdSet.has(fieldId)) {
      issues.push(`${schema.key}: references missing field ${fieldId}`)
    }
  }

  if (schema.mode !== "disabled" && !schema.execution) {
    issues.push(`${schema.key}: enabled schema has no execution policy`)
  }
  if (schema.mode === "disabled" && schema.execution) {
    issues.push(`${schema.key}: disabled schema has an execution policy`)
  }

  return issues
})

if (schemaIntegrityIssues.length > 0) {
  throw new Error(schemaIntegrityIssues.join(". "))
}

const schemaByKey = new Map(
  businessFormSchemas.map((schema) => [schema.key, schema]),
)

export function getBusinessFormSchema(
  workspaceId: WorkspaceId,
  moduleId: string,
): BusinessFormSchema | undefined {
  return schemaByKey.get(`${workspaceId}.${moduleId}`)
}
