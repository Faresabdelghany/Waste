import type { SchemeCalendar } from "@waste/domain/planning/occurrences"
import type { HolidayPolicy } from "@waste/domain/planning/vocabulary"
import type { WorkspaceId } from "@/lib/data/business-modules"
import type { FieldFormat } from "@/lib/data/field-formats"

export type BusinessFormMode = "create" | "action" | "disabled"

export type BusinessFormFieldType =
  | "text"
  | "email"
  | "textarea"
  | "number"
  | "date"
  | "datetime"
  | "time"
  | "select"
  | "multiselect"
  | "checkbox"
  | "file"
  /** A search of the address register on the API (#291 C13): the value is the register's id of the address picked, and a pick fills the fields `addressLookup` names. */
  | "address-lookup"

export type BusinessFormOption = {
  value: string
  label: string
  /** Listed but not selectable — the label carries the reason. */
  disabled?: boolean
}

export type BusinessRelationTarget = {
  workspaceId: WorkspaceId
  moduleId: string
  /**
   * When supplied, only the named record IDs are available to a restricted
   * form. Normal office forms leave this undefined and use the scoped module.
   */
  allowedRecordIds?: readonly string[]
  allowedStatuses?: readonly string[]
}

export type BusinessFieldCondition = {
  fieldId: string
  equals?: BusinessFormValue
  oneOf?: readonly BusinessFormValue[]
  notIn?: readonly BusinessFormValue[]
  hasValue?: boolean
}

export type BusinessFormField = {
  id: string
  label: string
  type: BusinessFormFieldType
  required?: boolean
  readOnly?: boolean
  description?: string
  placeholder?: string
  /** What a picker says when none of its module's rows is offered; "No permitted options" otherwise. */
  emptyLabel?: string
  defaultValue?: string | boolean
  options?: readonly BusinessFormOption[]
  /**
   * Options that follow another field: the list under that field's current
   * value, or `options` when its value has no entry (issue #43: the quick
   * scheme form's container types follow its service type through
   * allowedContainerTypes). A stored value outside the list is refused the
   * way any option no longer offered is.
   */
  optionsBy?: {
    fieldId: string
    options: Readonly<Record<string, readonly BusinessFormOption[]>>
  }
  relation?: BusinessRelationTarget
  visibleWhen?: BusinessFieldCondition
  requiredWhen?: BusinessFieldCondition
  min?: number
  max?: number
  /** A number's most decimals (money in a two-digit currency: 2), told at the field (#728). */
  decimals?: number
  /** A text's format, told at the field as the write would refuse it (#728): lib/data/field-formats.ts. */
  format?: FieldFormat
  unit?: string
  /** An `address-lookup` field's fields: what a pick fills, and the typed address whose change lets the pick go (lib/data/address-lookup.ts). */
  addressLookup?: AddressLookupFields
}

export type AddressLookupFields = {
  address: string
  registryId: string
  latitude: string
  longitude: string
}

export type BusinessFormSection = {
  id: string
  title: string
  description?: string
  fields: readonly BusinessFormField[]
}

export type BusinessFormValidationRule =
  | {
      type: "date-order"
      startField: string
      endField: string
      message: string
      allowSame?: boolean
    }
  | {
      /**
       * Of `fields`, at least one holds a value — exactly one with `exactly` —
       * where the `when` field holds one of its values, or always without
       * one: told at each of `at`.
       */
      type: "filled"
      fields: readonly string[]
      exactly?: true
      when?: { fieldId: string; oneOf: readonly string[] }
      at: readonly string[]
      message: string
    }
  | {
      type: "different-values"
      firstField: string
      secondField: string
      message: string
    }

export type BusinessFormExecutionKind =
  | "create-record"
  | "append-event"
  | "generate-record"
  | "send-message"
  | "preview"
  | "start-workflow"

export type BusinessFormExecution = {
  kind: BusinessFormExecutionKind
  target?: BusinessRelationTarget
  sourceField?: string
  initialStatus?: string
  resultValue?: string
  reviewBeforeSubmit?: boolean
  completionMessage: string
}

/**
 * Live "Next dates" preview rendered under one form section: the dialog feeds
 * the named fields into the recurrence engine and shows the upcoming service
 * dates as the planner edits.
 */
/** What the "Next dates" preview holds the recurrence's dates to: the project's holidays under the scheme's policy, as generation decides them. */
export type RecurrenceCalendar = { calendar: SchemeCalendar; holidayPolicy: HolidayPolicy }

export type BusinessFormRecurrencePreview = {
  sectionId: string
  count: number
  fieldIds: {
    frequency: string
    serviceDays: string
    weekRotation: string
    effectiveFrom: string
    effectiveTo: string
  }
}

export type BusinessFormSchema = {
  key: `${WorkspaceId}.${string}`
  mode: BusinessFormMode
  recordKind: string
  title: string
  /** What the form is for. Kept for the record and never shown: a form says no instructions. */
  description: string
  /**
   * What a command does that cannot be undone, or what it ends, cancels or
   * closes: the one sentence an action's form shows above its fields, since
   * an action has no review step to warn on.
   */
  warning?: string
  submitLabel: string
  /**
   * Disabled modules explain which upstream workflow owns creation instead of
   * presenting a misleading generic form.
   */
  disabledReason?: string
  /** What the module's table says beneath "No records yet" when it has no rows at all: why a list may stay empty, and what fills it. */
  emptyHint?: string
  nameField?: string
  /** A new row's name while its name field is blank and the server has not numbered it ("The new bale"), told in a refusal's toast; else the kind and the minute. */
  pendingName?: string
  contextFieldIds?: readonly string[]
  execution?: BusinessFormExecution
  validationRules?: readonly BusinessFormValidationRule[]
  recurrencePreview?: BusinessFormRecurrencePreview
  sections: readonly BusinessFormSection[]
}

export type BusinessFormValue = string | boolean

export type BusinessFormValues = Record<string, BusinessFormValue>
