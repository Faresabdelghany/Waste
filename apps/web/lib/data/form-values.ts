// A form's values as a record holds them: the dialogs' values are strings and
// ticks by field id, a record's are the same under `submittedValues`. A select
// is never emptied once picked, so an optional one offers None (`NO_ONE`),
// which the record reads as blank (`blankNone`).
import type { BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"

/** What an optional select offers for no pick, since it cannot be emptied once picked. */
export const NO_ONE = "none"

export function blankNone(values: BusinessFormValues): BusinessFormValues {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === NO_ONE ? "" : value]))
}

export const text = (values: BusinessFormValues, key: string) => (typeof values[key] === "string" ? (values[key] as string).trim() : "")

/** A schema's fields read-only but those named: an edit of what the wire keys on. */
export function editableOnly(schema: BusinessFormSchema, editable: readonly string[], overrides: Partial<BusinessFormSchema>): BusinessFormSchema {
  return {
    ...schema,
    ...overrides,
    sections: schema.sections.map((section) => ({ ...section, fields: section.fields.map((field) => (editable.includes(field.id) ? field : { ...field, readOnly: true })) })),
  }
}

export function formValuesOf(schema: BusinessFormSchema, record: BusinessRecord): BusinessFormValues {
  const fieldIds = new Set(schema.sections.flatMap((section) => section.fields.map((field) => field.id)))
  return Object.fromEntries(Object.entries(record.submittedValues ?? {}).filter(([key, value]) => fieldIds.has(key) && (typeof value === "string" || typeof value === "boolean")))
}

export function editedRecord(record: BusinessRecord, values: BusinessFormValues, changes: Partial<BusinessRecord> = {}): BusinessRecord {
  return { ...record, ...changes, submittedValues: { ...record.submittedValues, ...blankNone(values) } }
}
