import type { BusinessRecord } from "./business-modules"
import type { BusinessFormSchema, BusinessFormValues } from "./business-form-types"

/**
 * The fields of a form whose value names one record of its module: the name
 * field, a barcode, and any code, reference, registration number or external id.
 */
export function uniqueFieldsOf(schema: BusinessFormSchema) {
  return schema.sections
    .flatMap((section) => section.fields)
    .filter(
      (field) =>
        field.id === schema.nameField ||
        field.id === "barcode" ||
        /(code|reference|registrationNumber|externalId)$/i.test(field.id),
    )
}

/**
 * The unique fields of each switched module's form as the database holds
 * them (packages/db's schema), each with the other fields of the form that
 * complete its key: none for a key unique in the company, `projectId` for one
 * unique inside its project, `country` for a provider's registration number.
 * On the API the server is the authority: a field it does not hold unique —
 * a customer's name, a ticket's subject — or holds unique only among the
 * records in force at one time — a route scheme's name, an agreement's or a
 * sales contract's number, a service area's code (ADR-0005) — is not listed,
 * and a clash the form cannot be sure of is the API's 409 to answer in its
 * own sentence.
 */
const SERVER_KEYS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "configure.areas": { areaName: ["projectId"], areaCode: ["projectId"] },
  "configure.calendars": { calendarName: ["projectId"] },
  "fleet.vehicles": { registrationNumber: [], assetReference: [] },
  "fleet.drivers": { workforceReference: [] },
  "customers.properties": { displayName: ["projectId"] },
  "customers.groups": { name: ["projectId"] },
  "customers.shared": { name: ["projectId"] },
  "resources.containers": { containerId: [] },
  "resources.depots": { name: ["projectId"], code: ["projectId"] },
  "resources.warehouses": { name: ["projectId"], code: ["projectId"] },
  "resources.drop-off-points": { name: ["projectId"], code: ["projectId"] },
  "resources.sensors": { identifier: [] },
  "commercial.products": { productName: ["projectId"] },
  "service-providers.service-providers": { registrationNumber: ["country"] },
}

/** Whether the database holds a form's field unique (`SERVER_KEYS`): its clash is the form's refusal, never a notice. */
export const serverHoldsUnique = (moduleKey: string, fieldId: string): boolean => SERVER_KEYS[moduleKey]?.[fieldId] !== undefined

/** A record's value of a field completing a key: what its form gave, and for the project the one project it is scoped to. */
function keyValueOf(record: BusinessRecord, fieldId: string): unknown {
  const given = record.submittedValues?.[fieldId]
  if (given !== undefined && given !== "") return given
  return fieldId === "projectId" && record.projectIds?.length === 1 ? record.projectIds[0] : undefined
}

/**
 * "<Label> is already used in this project." (or "in this company.") for
 * each unique field another row of the module already holds. `except` are
 * the rows that are not another: the one being edited, and the one this
 * form's own write put in the store, which is there while its request is out
 * (#651). In the prototype every unique field is checked across the module;
 * `onApi` checks only what the server would certainly refuse (`SERVER_KEYS`):
 * a field it holds unique, against the rows that share each field completing
 * its key — a key the form leaves empty, or a row whose value of it is not
 * known, checks nothing.
 */
export function duplicateFieldErrors(
  schema: BusinessFormSchema,
  values: BusinessFormValues,
  records: readonly BusinessRecord[],
  options: { except: readonly (string | null | undefined)[]; skip?: (fieldId: string) => boolean; onApi?: boolean },
): Record<string, string> {
  const except = new Set(options.except.filter((id): id is string => Boolean(id)))
  const serverKeys = options.onApi ? (SERVER_KEYS[schema.key] ?? {}) : undefined
  const errors: Record<string, string> = {}
  for (const field of uniqueFieldsOf(schema)) {
    if (options.skip?.(field.id)) continue
    const alongside = serverKeys ? serverKeys[field.id] : []
    if (alongside === undefined) continue
    const keyValues = alongside.map((id) => values[id])
    if (keyValues.some((value) => typeof value !== "string" || !value.trim())) continue
    const value = values[field.id]
    if (typeof value !== "string" || !value.trim()) continue
    const normalized = value.trim().toLowerCase()
    const same = (candidate: unknown) => typeof candidate === "string" && candidate.trim().toLowerCase() === normalized
    const duplicate = records.some(
      (record) =>
        !except.has(record.id) &&
        alongside.every((id, index) => keyValueOf(record, id) === keyValues[index]) &&
        (same(record.submittedValues?.[field.id]) ||
          same(record.facts[field.label]) ||
          (field.id === schema.nameField && same(record.name))),
    )
    if (duplicate) errors[field.id] = `${field.label} is already used in this ${alongside.includes("projectId") ? "project" : "company"}.`
  }
  return errors
}
