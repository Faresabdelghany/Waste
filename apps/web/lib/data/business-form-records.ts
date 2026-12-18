/**
 * The generic derivation every form-backed business record shares: facts
 * keyed by field label that show an option's label or a linked record's name
 * (never the raw id), typed relation refs for relation fields, the context
 * line joined from the schema's context fields, and the record name from the
 * schema's name field.
 *
 * BusinessWorkspace's generic create/edit path and the Settings panes that
 * write business records (lib/data/planning-areas.ts) call this instead of
 * re-deriving it, so a record reads the same wherever it was created. Callers
 * supply resolvers for what only they know — how to name a linked record, the
 * live option labels, where a relation target actually lives.
 */

import { splitList } from "@/lib/prototype/record-values"

import type {
  BusinessFormField,
  BusinessFormSchema,
  BusinessFormValidationRule,
  BusinessFormValue,
  BusinessFormValues,
  BusinessRelationTarget,
} from "./business-form-types"
import type { BusinessRecord, ModuleLocation } from "./business-modules"

/** The field a refused submit is shown at: the first in error in the form's own order, so one below the fold is scrolled to rather than left unseen. */
export function firstFieldInError(schema: Pick<BusinessFormSchema, "sections">, errors: Readonly<Record<string, string>>): string | undefined {
  return schema.sections.flatMap((section) => section.fields).find((field) => errors[field.id] !== undefined)?.id
}

/**
 * The label a refusal of a form's body names each field by: every field's
 * label under its id, as a local refusal names it, and under each wire path
 * `wire` maps to a field, as the API's refusal names it (`validTo` for the
 * field the form spells as its last day). What an adapter gives as `labels`.
 */
export function formLabels(schema: Pick<BusinessFormSchema, "sections">, wire: Readonly<Record<string, string>> = {}): Readonly<Record<string, string>> {
  const byId = Object.fromEntries(schema.sections.flatMap((section) => section.fields).map((field) => [field.id, field.label]))
  const byWire = Object.entries(wire).flatMap(([path, fieldId]) => (byId[fieldId] === undefined ? [] : [[path, byId[fieldId]] as const]))
  return { ...byId, ...Object.fromEntries(byWire) }
}

/** A create form's field as its edit shows it: the status a row starts in ("Initial status", "Initial state") is, once it exists, the status it has (#728). */
export function asEditField(field: BusinessFormField): BusinessFormField {
  return /^Initial (status|state)$/i.test(field.label) ? { ...field, label: "Status" } : field
}

/** Whether a date-order rule is broken: both ends given, the end before the start — or on it, unless `allowSame`. */
export function dateOrderBreaks(rule: Extract<BusinessFormValidationRule, { type: "date-order" }>, values: BusinessFormValues): boolean {
  const start = values[rule.startField]
  const end = values[rule.endField]
  if (typeof start !== "string" || typeof end !== "string" || !start || !end) return false
  const [from, to] = [new Date(start).getTime(), new Date(end).getTime()]
  return rule.allowSame ? to < from : to <= from
}

export function filledRuleBreaks(rule: Extract<BusinessFormValidationRule, { type: "filled" }>, shown: BusinessFormValues): readonly string[] {
  if (rule.when !== undefined) {
    const condition = shown[rule.when.fieldId]
    if (typeof condition !== "string" || !rule.when.oneOf.includes(condition)) return []
  }
  const filled = rule.fields.filter((fieldId) => Boolean(shown[fieldId])).length
  return (rule.exactly ? filled !== 1 : filled === 0) ? rule.at : []
}

export type FormRecordResolvers = {
  /** Display name of a linked record — facts and relation labels show it instead of the id. */
  relationRecordName?: (
    field: BusinessFormField,
    recordId: string,
  ) => string | undefined
  /**
   * Label of a select value that is not resolved as a linked record. Defaults
   * to the field's static options; a workspace passes its live, scoped
   * relation options here.
   */
  optionLabel?: (field: BusinessFormField, value: string) => string | undefined
  /**
   * Where a relation target actually lives when a workspace hosts the module
   * under a fallback. Defaults to the declared target.
   */
  resolveRelationTarget?: (
    relation: BusinessRelationTarget,
  ) => ModuleLocation | undefined
}

export type FormRecordDerivation = {
  facts: Record<string, string>
  relationRefs: NonNullable<BusinessRecord["relationRefs"]>
  contextValues: string[]
  /** Display value of the schema's name field; "" when the form has none. */
  nameValue: string
}

export function displayFormValue(
  field: BusinessFormField,
  value: BusinessFormValue,
  resolvers: FormRecordResolvers = {},
): string {
  if (typeof value === "boolean") return value ? "Yes" : "No"
  const label = (item: string) =>
    resolvers.relationRecordName?.(field, item) ??
    resolvers.optionLabel?.(field, item) ??
    field.options?.find((option) => option.value === item)?.label ??
    item
  return field.type === "multiselect"
    ? splitList(value).map(label).join(" · ")
    : label(value)
}

const shownValue = (value: BusinessFormValue | undefined) =>
  typeof value === "string" && value.trim().length > 0

/**
 * The facts a deliberate clearing removes on edit (issue #22). deriveFormRecord
 * writes no fact for an empty value and the edit path merges the derived facts
 * over the record's, so a field a person emptied would otherwise keep its old
 * fact — a condition, an Effective to or a scheduled change could never be
 * cancelled through Edit. A fact is cleared only when the form opened the
 * field with a value (`initial`, the seed the dialog showed) and received it
 * back empty; a field that is not on this form, one hidden by a condition
 * (the dialog submits visible fields only, so it is absent from `values`) and
 * one the seed could not prefill are not clearings, so "not on this form"
 * never becomes a delete. A checkbox is never cleared: false is a value.
 */
export function clearedFactKeys(
  schema: BusinessFormSchema,
  values: BusinessFormValues,
  initial: BusinessFormValues,
): string[] {
  return schema.sections
    .flatMap((section) => section.fields)
    .filter(
      (field) =>
        field.id in values &&
        shownValue(initial[field.id]) &&
        !shownValue(values[field.id]),
    )
    .map((field) => field.label)
}

export function deriveFormRecord(
  schema: BusinessFormSchema,
  values: BusinessFormValues,
  resolvers: FormRecordResolvers = {},
): FormRecordDerivation {
  const fields = schema.sections.flatMap((section) => section.fields)
  const fieldById = new Map(fields.map((field) => [field.id, field]))
  const facts: Record<string, string> = {}
  const relationRefs: FormRecordDerivation["relationRefs"] = []

  for (const field of fields) {
    const value = values[field.id]
    if (value === undefined || value === "") continue
    facts[field.label] = displayFormValue(field, value, resolvers)

    if (field.relation && typeof value === "string") {
      const target = resolvers.resolveRelationTarget?.(field.relation) ?? field.relation
      const recordIds = field.type === "multiselect" ? splitList(value) : [value]
      for (const recordId of recordIds) {
        relationRefs.push({
          fieldId: field.id,
          workspaceId: target.workspaceId,
          moduleId: target.moduleId,
          recordId,
          label:
            resolvers.relationRecordName?.(field, recordId) ??
            resolvers.optionLabel?.(field, recordId) ??
            recordId,
        })
      }
    }
  }

  const contextValues = (schema.contextFieldIds ?? [])
    .map((fieldId) => {
      const field = fieldById.get(fieldId)
      const value = values[fieldId]
      if (!field || value === undefined || value === "") return ""
      return displayFormValue(field, value, resolvers)
    })
    .filter(Boolean)

  const nameField = schema.nameField ? fieldById.get(schema.nameField) : undefined
  const nameValue =
    nameField && values[nameField.id] !== undefined
      ? displayFormValue(nameField, values[nameField.id], resolvers)
      : ""

  return { facts, relationRefs, contextValues, nameValue }
}
/**
 * A created row's name where its form named none: the schema's pending name,
 * else "The new <kind>" — words a person reads in the toast and the list,
 * never the clock the row was made at.
 */
export const unnamedRecordName = (schema: Pick<BusinessFormSchema, "recordKind" | "pendingName">): string =>
  schema.pendingName ?? `The new ${/^[A-Z][a-z]/.test(schema.recordKind) ? schema.recordKind[0]!.toLowerCase() + schema.recordKind.slice(1) : schema.recordKind}`

