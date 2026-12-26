"use client"

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowLeft, CaretDown, CheckCircle, Paperclip, UploadSimple, X } from "@phosphor-icons/react/dist/ssr"

import type {
  BusinessFieldCondition,
  BusinessFormField,
  BusinessFormOption,
  BusinessFormRecurrencePreview,
  BusinessFormSchema,
  BusinessFormValue,
  BusinessFormValues,
  RecurrenceCalendar,
} from "@/lib/data/business-form-types"
import { picksLetGoBy } from "@/lib/data/address-lookup"
import { dateOrderBreaks, filledRuleBreaks, firstFieldInError } from "@/lib/data/business-form-records"
import { decimalsRefusal, formatRefusal } from "@/lib/data/field-formats"
import { formReseeds, type FormSeedEdge } from "@/lib/data/business-form-seed"
import { collectionDatesOf } from "@/lib/prototype/route-schemes/project-calendar"
import { splitList } from "@/lib/prototype/record-values"
import { nextServiceDates, recurrenceSentence } from "@waste/domain/planning/recurrence"
import { formatShortDay } from "@waste/domain/days"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Parts } from "@/components/ui/parts"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { AddressLookupField } from "@/components/platform/address-lookup-field"
import { recurrenceFromValues } from "@/lib/prototype/route-schemes/recurrence-values"

// A field the form shows but does not let change: read-only (still focusable, still submitted) and drawn as a disabled one is.
const LOCKED_FIELD = "cursor-not-allowed opacity-50 focus-visible:ring-0"

type ReviewItem = {
  label: string
  value: string
}

const emptyInitialValues: BusinessFormValues = {}

type BusinessRecordFormDialogProps = {
  schema: BusinessFormSchema
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (values: BusinessFormValues) => void
  relationOptions: (
    field: BusinessFormField,
    values: BusinessFormValues,
  ) => readonly BusinessFormOption[]
  initialValueOverrides?: BusinessFormValues
  validateValues?: (values: BusinessFormValues) => Record<string, string>
  /** What a field's new value fills in elsewhere in the form (an invoice's payer), merged after the change. */
  fills?: (fieldId: string, values: BusinessFormValues) => BusinessFormValues
  reviewSummary?: (values: BusinessFormValues) => readonly ReviewItem[]
  /** The project's calendar and the holiday policy the "Next dates" preview applies, as generation does; absent, the recurrence's own dates are shown. */
  recurrenceCalendar?: (values: BusinessFormValues) => RecurrenceCalendar | undefined
  /** A write of this dialog's is out to the API (#239): its submit is held, and the dialog waits, open, for the answer. */
  submitting?: boolean
  /**
   * Why the form cannot be sent yet: its module not read from the API (#650).
   * Its submit is disabled and the sentence shown beside it, and both go once
   * the module is read; what was typed stays.
   */
  heldBecause?: string
  /**
   * Why the last save of this dialog failed (#727): the API's sentence for a
   * refusal, or that the server could not be reached. Shown beside the
   * submit while the dialog stays open on what was typed, for another try.
   */
  failedBecause?: string
  /**
   * What a field's value is worth a word about without refusing it (the
   * feature round's warnings): a name another record already carries, a
   * vehicle in maintenance. Shown under the field while it is not in error;
   * Save still goes. A link opens in a new tab, so what was typed stays.
   */
  fieldNotices?: (values: BusinessFormValues) => Readonly<Record<string, FieldNotice>>
}

/** A field's non-blocking notice: its sentence, and where it links to (the record it names), if anywhere. */
export type FieldNotice = { text: string; href?: string; linkLabel?: string }

function initialValues(
  schema: BusinessFormSchema,
  overrides: BusinessFormValues,
): BusinessFormValues {
  const defaults = Object.fromEntries(
    schema.sections.flatMap((section) =>
      section.fields.map((field) => [
        field.id,
        field.defaultValue ?? (field.type === "checkbox" ? false : ""),
      ]),
    ),
  )
  const fieldIds = new Set(
    schema.sections.flatMap((section) =>
      section.fields.map((field) => field.id),
    ),
  )
  const permittedOverrides = Object.fromEntries(
    Object.entries(overrides).filter(([fieldId]) => fieldIds.has(fieldId)),
  )
  return { ...defaults, ...permittedOverrides }
}

function FieldNoticeLine({ fieldId, notice }: { fieldId: string; notice: FieldNotice }) {
  return (
    <p role="status" data-testid={`business-form-${fieldId}-notice`} className="rounded-md border border-warning/30 bg-warning/10 px-2 py-1 text-xs text-warning-foreground">
      {notice.text}
      {notice.href !== undefined && (
        <>
          {" "}
          <a href={notice.href} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
            {notice.linkLabel ?? "Open it"}
          </a>
        </>
      )}
    </p>
  )
}

function hasValue(value: BusinessFormValue | undefined) {
  return value === true || (typeof value === "string" && value.trim().length > 0)
}

// The domain's list reader: a comma inside a number ("Igloo · 2,500 L") is
// not a separator (issue #43), and the picks are joined back with ", ".
function splitMultiValue(value: BusinessFormValue | undefined): string[] {
  return typeof value === "string" ? splitList(value) : []
}

function conditionMatches(
  condition: BusinessFieldCondition | undefined,
  values: BusinessFormValues,
) {
  if (!condition) return true
  const value = values[condition.fieldId]

  if (condition.hasValue !== undefined) {
    if (hasValue(value) !== condition.hasValue) return false
  }
  if (condition.equals !== undefined && value !== condition.equals) return false
  if (condition.oneOf && !condition.oneOf.includes(value)) return false
  if (condition.notIn?.includes(value)) return false

  return true
}

function isFieldVisible(field: BusinessFormField, values: BusinessFormValues) {
  return conditionMatches(field.visibleWhen, values)
}

function isFieldRequired(field: BusinessFormField, values: BusinessFormValues) {
  return (
    Boolean(field.required) ||
    Boolean(field.requiredWhen && conditionMatches(field.requiredWhen, values))
  )
}

/**
 * A field's options: its relation's records, else the list that follows
 * another field's current value (optionsBy), else its own static list. A
 * value outside the list is then refused by the "no longer permitted" check
 * below, which is how a container type outside the picked service type is
 * refused on the quick scheme form (issue #43).
 */
function fieldOptions(
  field: BusinessFormField,
  values: BusinessFormValues,
  relationOptions: BusinessRecordFormDialogProps["relationOptions"],
): readonly BusinessFormOption[] {
  if (field.relation) return relationOptions(field, values)
  const controlling = field.optionsBy ? values[field.optionsBy.fieldId] : undefined
  if (typeof controlling === "string") {
    const dependent = field.optionsBy?.options[controlling]
    if (dependent) return dependent
  }
  return field.options ?? []
}

function displayValue(
  field: BusinessFormField,
  value: BusinessFormValue | undefined,
  options: readonly BusinessFormOption[],
): ReactNode {
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (!value) return "Not provided"
  if (field.type === "multiselect") {
    return (
      <OptionLabels
        labels={splitMultiValue(value).map(
          (item) =>
            options.find((option) => option.value === item)?.label ?? item,
        )}
      />
    )
  }
  const label = options.find((option) => option.value === value)?.label
  return label === undefined ? value : <Parts value={label} />
}

// Picked options' labels, ", " between two, each label's values set apart by space.
function OptionLabels({ labels }: { labels: readonly string[] }) {
  return (
    <>
      {labels.map((label, index) => (
        <Fragment key={index}>
          {index > 0 && ", "}
          <Parts value={label} />
        </Fragment>
      ))}
    </>
  )
}

function MultiSelectField({
  field,
  options,
  value,
  error,
  onChange,
}: {
  field: BusinessFormField
  options: readonly BusinessFormOption[]
  value: BusinessFormValue | undefined
  error?: string
  onChange: (next: string) => void
}) {
  const [open, setOpen] = useState(false)
  const selected = splitMultiValue(value)

  const toggle = (optionValue: string) => {
    const next = selected.includes(optionValue)
      ? selected.filter((item) => item !== optionValue)
      : [...selected, optionValue]
    onChange(next.join(", "))
  }

  const summary = selected.map(
    (item) => options.find((option) => option.value === item)?.label ?? item,
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          id={`business-form-${field.id}`}
          aria-invalid={Boolean(error)}
          disabled={field.readOnly}
          className="h-9 w-full min-w-0 justify-between px-3 font-normal hover:bg-transparent"
        >
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-left",
              selected.length === 0 && "text-muted-foreground",
            )}
          >
            {selected.length > 0
              ? <OptionLabels labels={summary} />
              : options.length > 0
                ? field.placeholder ?? `Select ${field.label.toLowerCase()}`
                : field.emptyLabel ?? "No permitted options"}
          </span>
          <CaretDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] p-0"
      >
        <Command>
          <CommandInput placeholder={`Search ${field.label.toLowerCase()}`} />
          <CommandList>
            <CommandEmpty>No matching options.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.label}
                  onSelect={() => toggle(option.value)}
                >
                  <Checkbox
                    checked={selected.includes(option.value)}
                    className="pointer-events-none"
                  />
                  <Parts value={option.label} className="truncate" />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

// UI-only prototype: the selected file names are kept as the field's value;
// no bytes are stored.
function FileUploadField({
  field,
  value,
  error,
  onChange,
}: {
  field: BusinessFormField
  value: BusinessFormValue | undefined
  error?: string
  onChange: (next: string) => void
}) {
  const fileNames = splitMultiValue(value)

  return (
    <div className="grid gap-2">
      <label
        htmlFor={`business-form-${field.id}`}
        className={cn(
          "flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground",
          error && "border-destructive",
        )}
      >
        <UploadSimple className="h-4 w-4" />
        Upload attachment
        <input
          id={`business-form-${field.id}`}
          type="file"
          multiple
          disabled={field.readOnly}
          className="sr-only"
          onChange={(event) => {
            const names = Array.from(event.target.files ?? []).map(
              (file) => file.name,
            )
            if (names.length > 0) {
              onChange(Array.from(new Set([...fileNames, ...names])).join(", "))
            }
            event.target.value = ""
          }}
        />
      </label>
      {fileNames.length > 0 && (
        <ul className="space-y-1">
          {fileNames.map((name) => (
            <li
              key={name}
              className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-1.5 text-xs"
            >
              <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{name}</span>
              <Button
                variant="unstyled"
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() =>
                  onChange(
                    fileNames
                      .filter((candidate) => candidate !== name)
                      .join(", "),
                  )
                }
                className="rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function toLocalIsoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

/** How many of the recurrence's dates a preview asks for before the holidays drop some: enough that a skipped one still leaves the count. */
const PREVIEW_HEADROOM = 2

function RecurrenceDatesPreview({
  preview,
  values,
  calendar,
}: {
  preview: BusinessFormRecurrencePreview
  values: BusinessFormValues
  calendar?: RecurrenceCalendar
}) {
  const recurrence = recurrenceFromValues({
    frequency: values[preview.fieldIds.frequency],
    serviceDays: values[preview.fieldIds.serviceDays],
    weekRotation: values[preview.fieldIds.weekRotation],
    effectiveFrom: values[preview.fieldIds.effectiveFrom],
    effectiveTo: values[preview.fieldIds.effectiveTo],
  })
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const recurring = recurrence
    ? nextServiceDates(recurrence, { from: toLocalIsoDate(tomorrow), count: calendar === undefined ? preview.count : preview.count * PREVIEW_HEADROOM })
    : []
  const dates = calendar === undefined ? recurring : collectionDatesOf(recurring, calendar.calendar, calendar.holidayPolicy, preview.count)

  return (
    <div className="mt-5 rounded-lg border border-border/70 bg-muted/30 px-4 py-3">
      <p className="text-sm font-semibold text-foreground">
        Next dates
      </p>
      {recurrence ? (
        <>
          <p className="mt-1 text-sm font-medium">{recurrenceSentence(recurrence)}</p>
          {dates.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {dates.map((date) => (
                <span
                  key={date}
                  className="rounded-md border border-border/60 bg-background px-2 py-1 text-xs font-medium"
                >
                  {formatShortDay(date)}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              No upcoming service dates fall inside the effective window.
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">
          Pick a frequency, at least one service day, and the effective dates to
          preview the upcoming service dates.
        </p>
      )}
    </div>
  )
}

function completionLabel(schema: BusinessFormSchema) {
  if (schema.execution?.kind === "start-workflow") return "Start workflow"
  if (schema.execution?.kind === "generate-record") return "Confirm generation"
  if (schema.execution?.kind === "send-message") return "Confirm and send"
  if (schema.execution?.kind === "preview") return "Open preview"
  if (schema.execution?.kind === "append-event") return "Confirm action"
  return schema.submitLabel
}

export function BusinessRecordFormDialog({
  schema,
  open,
  onOpenChange,
  onSubmit,
  relationOptions,
  initialValueOverrides = emptyInitialValues,
  validateValues,
  fills,
  reviewSummary,
  submitting = false,
  heldBecause,
  failedBecause,
  recurrenceCalendar,
  fieldNotices,
}: BusinessRecordFormDialogProps) {
  const held = submitting || heldBecause !== undefined
  const [values, setValues] = useState<BusinessFormValues>(() =>
    initialValues(schema, initialValueOverrides),
  )
  const [attempted, setAttempted] = useState(false)
  const [step, setStep] = useState<"form" | "review">("form")
  const [reviewConfirmed, setReviewConfirmed] = useState(false)

  // Filled as it opens and when it becomes a form of another kind, never on
  // a new seed of the same form (lib/data/business-form-seed.ts): the schema
  // and the overrides are read at that edge, through a ref, and not watched.
  const seed = useRef({ schema, overrides: initialValueOverrides })
  useEffect(() => {
    seed.current = { schema, overrides: initialValueOverrides }
  })
  const lastEdge = useRef<FormSeedEdge | undefined>(undefined)
  useEffect(() => {
    const edge = { open, schemaKey: schema.key }
    const reseeds = formReseeds(lastEdge.current, edge)
    lastEdge.current = edge
    if (!reseeds) return
    setValues(initialValues(seed.current.schema, seed.current.overrides))
    setAttempted(false)
    setStep("form")
    setReviewConfirmed(false)
  }, [open, schema.key])

  const fields = useMemo(
    () => schema.sections.flatMap((section) => section.fields),
    [schema],
  )
  const visibleFields = fields.filter((field) => isFieldVisible(field, values))
  const visibleFieldIds = new Set(visibleFields.map((field) => field.id))
  const submittedValues = Object.fromEntries(
    Object.entries(values).filter(([fieldId]) => visibleFieldIds.has(fieldId)),
  )

  const fieldErrors = useMemo(() => {
    const errors: Record<string, string> = {}

    for (const field of visibleFields) {
      const value = values[field.id]
      const options = fieldOptions(field, values, relationOptions)

      if (isFieldRequired(field, values) && !hasValue(value)) {
        errors[field.id] =
          field.relation && options.length === 0
            ? field.emptyLabel ?? "No permitted records are available in the selected scope."
            : `${field.label} is required.`
        continue
      }

      if (!hasValue(value)) continue

      if (field.type === "email" && typeof value === "string") {
        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
        if (!emailPattern.test(value)) {
          errors[field.id] = "Enter a valid email address."
        }
      }

      if (field.type === "number" && typeof value === "string") {
        const numberValue = Number(value)
        if (!Number.isFinite(numberValue)) {
          errors[field.id] = "Enter a valid number."
        } else if (field.min !== undefined && numberValue < field.min) {
          errors[field.id] = `Value must be at least ${field.min}.`
        } else if (field.max !== undefined && numberValue > field.max) {
          errors[field.id] = `Value must be no more than ${field.max}.`
        } else if (field.decimals !== undefined) {
          const tooFine = decimalsRefusal(value, field.decimals)
          if (tooFine !== undefined) errors[field.id] = tooFine
        }
      }

      // A format the write would refuse after Submit, told at the field instead (#728).
      if (field.format !== undefined && typeof value === "string") {
        const broken = formatRefusal(field.format, value)
        if (broken !== undefined) errors[field.id] = broken
      }

      if (
        field.type === "select" &&
        typeof value === "string" &&
        options.length > 0 &&
        !options.some((option) => option.value === value)
      ) {
        errors[field.id] = "The selected record is no longer permitted."
      }

      if (
        field.type === "multiselect" &&
        options.length > 0 &&
        splitMultiValue(value).some(
          (item) => !options.some((option) => option.value === item),
        )
      ) {
        errors[field.id] = "A selected record is no longer permitted."
      }
    }

    for (const rule of schema.validationRules ?? []) {
      if (rule.type === "date-order" && dateOrderBreaks(rule, values)) {
        errors[rule.endField] = rule.message
      }

      if (rule.type === "different-values") {
        const first = values[rule.firstField]
        const second = values[rule.secondField]
        if (hasValue(first) && first === second) {
          errors[rule.secondField] = rule.message
        }
      }

      // Read on the fields shown, as the workspace's own checks are.
      if (rule.type === "filled") {
        for (const fieldId of filledRuleBreaks(rule, submittedValues)) errors[fieldId] = rule.message
      }
    }

    return {
      ...errors,
      ...(validateValues?.(submittedValues) ?? {}),
    }
  }, [
    relationOptions,
    schema.validationRules,
    submittedValues,
    validateValues,
    values,
    visibleFields,
  ])

  if (schema.mode === "disabled" || !schema.execution) return null

  const updateValue = (fieldId: string, value: string | boolean) => {
    // An address typed over is the office's own again: the register's pick goes with it (#291 C13).
    const letGo = Object.fromEntries(picksLetGoBy(fields, fieldId).map((lookupId) => [lookupId, ""]))
    setValues((current) => {
      const next = { ...current, ...letGo, [fieldId]: value }
      return fills === undefined ? next : { ...next, ...fills(fieldId, next) }
    })
  }
  const updateValues = (picked: BusinessFormValues) => {
    setValues((current) => ({ ...current, ...picked }))
  }

  const advance = () => {
    if (held) return
    setAttempted(true)
    if (Object.keys(fieldErrors).length > 0) {
      showFieldInError(firstFieldInError(schema, fieldErrors))
      return
    }
    if (schema.execution?.reviewBeforeSubmit) {
      setStep("review")
      setAttempted(false)
      return
    }
    onSubmit(submittedValues)
  }

  // A field in error may sit below the fold of a long form: brought into view, or the submit looks like it did nothing.
  const showFieldInError = (fieldId: string | undefined) => {
    if (fieldId === undefined) return
    const id = `business-form-${fieldId}`
    const control = document.getElementById(id) ?? document.querySelector(`label[for="${id}"]`)
    control?.scrollIntoView({ block: "center", behavior: "smooth" })
    if (control instanceof HTMLElement && control.tagName !== "LABEL") control.focus({ preventScroll: true })
  }

  const confirm = () => {
    if (!reviewConfirmed || held) return
    onSubmit(submittedValues)
  }

  const reviewItems = step === "review"
    ? schema.sections.flatMap((section) =>
        section.fields
          .filter((field) => visibleFieldIds.has(field.id))
          .filter((field) => hasValue(values[field.id]))
          .map((field) => ({
            label: field.label,
            value: displayValue(
              field,
              values[field.id],
              fieldOptions(field, values, relationOptions),
            ),
          })),
      )
    : []
  const calculatedReviewItems =
    step === "review" ? reviewSummary?.(submittedValues) ?? [] : []
  // Asked only while the dialog is open: closing after a save animates out with the store already holding the row just made, which is no namesake of itself.
  const notices = open && step === "form" && !submitting ? fieldNotices?.(submittedValues) ?? {} : {}

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        // A form says no instructions — no subtitle, no section or field descriptions, in any mode — only the review step its confirmation and an action its warning.
        {...(step !== "review" && schema.warning === undefined ? { "aria-describedby": undefined } : {})}
      >
        <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-12">
          <DialogTitle>
            {step === "review" ? `Review ${schema.recordKind.toLowerCase()}` : schema.title}
          </DialogTitle>
          {step === "review" ? (
            <DialogDescription>Confirm the resolved scope, linked records, and calculated outcome before applying this action.</DialogDescription>
          ) : schema.warning !== undefined ? (
            <DialogDescription className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-warning-foreground">{schema.warning}</DialogDescription>
          ) : null}
        </DialogHeader>

        {step === "form" ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-6">
            {schema.sections.map((section, sectionIndex) => {
              const visibleSectionFields = section.fields.filter((field) =>
                isFieldVisible(field, values),
              )
              if (visibleSectionFields.length === 0) return null

              return (
                <section
                  key={section.id}
                  className={cn(
                    "py-5",
                    sectionIndex > 0 && "border-t border-border/70",
                  )}
                >
                  <div className="mb-4">
                    <h3 className="text-sm font-semibold">{section.title}</h3>
                  </div>

                  <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
                    {visibleSectionFields.map((field) => {
                      const options = fieldOptions(field, values, relationOptions)
                      const value = values[field.id]
                      const isWide =
                        field.type === "address-lookup" ||
                        field.type === "textarea" ||
                        field.type === "checkbox" ||
                        field.type === "file"
                      const required = isFieldRequired(field, values)
                      const error = attempted ? fieldErrors[field.id] : undefined

                      if (field.type === "checkbox") {
                        return (
                          <div
                            key={field.id}
                            className={cn(
                              "flex items-start gap-3",
                              isWide && "sm:col-span-2",
                            )}
                          >
                            <Checkbox
                              id={`business-form-${field.id}`}
                              checked={value === true}
                              disabled={field.readOnly}
                              aria-invalid={Boolean(error)}
                              onCheckedChange={(checked) =>
                                updateValue(field.id, checked === true)
                              }
                            />
                            <div className="grid gap-1">
                              <Label
                                htmlFor={`business-form-${field.id}`}
                                className="leading-5"
                              >
                                {field.label}
                                {required && (
                                  <span className="ml-1 text-destructive-foreground">*</span>
                                )}
                              </Label>
                              {error && (
                                <p className="text-xs text-destructive-foreground">{error}</p>
                              )}
                            </div>
                          </div>
                        )
                      }

                      return (
                        <div
                          key={field.id}
                          className={cn(
                            "grid content-start gap-2",
                            isWide && "sm:col-span-2",
                          )}
                        >
                          <Label htmlFor={`business-form-${field.id}`}>
                            {field.label}
                            {required && (
                              <span className="ml-1 text-destructive-foreground">*</span>
                            )}
                          </Label>

                          {field.type === "select" ? (
                            <>
                            <Select
                              value={typeof value === "string" ? value : ""}
                              disabled={field.readOnly}
                              onValueChange={(nextValue) =>
                                updateValue(field.id, nextValue)
                              }
                            >
                              <SelectTrigger
                                id={`business-form-${field.id}`}
                                aria-invalid={Boolean(error)}
                              >
                                <SelectValue
                                  placeholder={
                                    options.length > 0
                                      ? field.placeholder ??
                                        `Select ${field.label.toLowerCase()}`
                                      : field.emptyLabel ?? "No permitted options"
                                  }
                                />
                              </SelectTrigger>
                              <SelectContent>
                                {options.map((option) => (
                                  <SelectItem
                                    key={option.value}
                                    value={option.value}
                                    disabled={option.disabled}
                                  >
                                    <Parts value={option.label} />
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {/* The select box cuts a long sentence short: why nothing is offered, and what to do, is said in full beneath it, unless the field's error already says it. */}
                            {options.length === 0 && field.emptyLabel && error !== field.emptyLabel && (
                              <p className="text-xs text-muted-foreground">{field.emptyLabel}</p>
                            )}
                            </>
                          ) : field.type === "multiselect" ? (
                            <MultiSelectField
                              field={field}
                              options={options}
                              value={value}
                              error={error}
                              onChange={(nextValue) =>
                                updateValue(field.id, nextValue)
                              }
                            />
                          ) : field.type === "address-lookup" ? (
                            <AddressLookupField
                              field={field}
                              values={values}
                              onPick={updateValues}
                              onLetGo={() => updateValue(field.id, "")}
                            />
                          ) : field.type === "file" ? (
                            <FileUploadField
                              field={field}
                              value={value}
                              error={error}
                              onChange={(nextValue) =>
                                updateValue(field.id, nextValue)
                              }
                            />
                          ) : field.type === "textarea" ? (
                            <Textarea
                              id={`business-form-${field.id}`}
                              value={typeof value === "string" ? value : ""}
                              readOnly={field.readOnly}
                              onChange={(event) =>
                                updateValue(field.id, event.target.value)
                              }
                              placeholder={field.placeholder}
                              aria-invalid={Boolean(error)}
                              className={cn("min-h-24 resize-none", field.readOnly && LOCKED_FIELD)}
                            />
                          ) : (
                            <div className="relative">
                              <Input
                                id={`business-form-${field.id}`}
                                type={
                                  field.type === "datetime"
                                    ? "datetime-local"
                                    : field.type
                                }
                                value={typeof value === "string" ? value : ""}
                                readOnly={field.readOnly}
                                onChange={(event) =>
                                  updateValue(field.id, event.target.value)
                                }
                                placeholder={field.placeholder}
                                min={field.min}
                                max={field.max}
                                aria-invalid={Boolean(error)}
                                className={cn(field.unit && "pr-14", field.readOnly && LOCKED_FIELD)}
                              />
                              {field.unit && (
                                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
                                  {field.unit}
                                </span>
                              )}
                            </div>
                          )}

                          {error && (
                            <p className="text-xs text-destructive-foreground">{error}</p>
                          )}
                          {!error && notices[field.id] && (
                            <FieldNoticeLine fieldId={field.id} notice={notices[field.id]} />
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {schema.recurrencePreview?.sectionId === section.id && (
                    <RecurrenceDatesPreview
                      preview={schema.recurrencePreview}
                      values={values}
                      calendar={recurrenceCalendar?.(values)}
                    />
                  )}
                </section>
              )
            })}

          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {calculatedReviewItems.length > 0 && (
              <section className="mb-6">
                <h3 className="text-sm font-semibold">Calculated outcome</h3>
                <div className="mt-3 divide-y divide-border/70 border-y border-border/70">
                  {calculatedReviewItems.map((item) => (
                    <div
                      key={item.label}
                      className="flex items-start justify-between gap-6 py-3 text-sm"
                    >
                      <span className="text-muted-foreground">{item.label}</span>
                      <span className="text-right font-medium">{item.value}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section>
              <h3 className="text-sm font-semibold">Submitted business context</h3>
              <div className="mt-3 divide-y divide-border/70 border-y border-border/70">
                {reviewItems.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-start justify-between gap-6 py-3 text-sm"
                  >
                    <span className="text-muted-foreground">{item.label}</span>
                    <span className="max-w-[60%] text-right font-medium">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <div className="mt-5 flex items-start gap-3 border-t border-border/70 pt-5">
              <Checkbox
                id="business-form-review-confirmation"
                checked={reviewConfirmed}
                onCheckedChange={(checked) =>
                  setReviewConfirmed(checked === true)
                }
              />
              <Label
                htmlFor="business-form-review-confirmation"
                className="leading-5"
              >
                I reviewed the scope, linked records, and outcome. Apply this
                controlled action and retain the audit evidence.
              </Label>
            </div>
          </div>
        )}

        <DialogFooter className="shrink-0 border-t border-border px-6 py-4">
          {heldBecause !== undefined ? (
            <p role="status" className="mr-auto self-center text-xs text-muted-foreground">
              {heldBecause}
            </p>
          ) : failedBecause !== undefined && !submitting ? (
            <p role="alert" className="mr-auto self-center text-xs text-destructive-foreground">
              {failedBecause}
            </p>
          ) : null}
          {step === "review" ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setStep("form")
                  setReviewConfirmed(false)
                }}
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button onClick={confirm} disabled={!reviewConfirmed || held}>
                <CheckCircle className="h-4 w-4" />
                {completionLabel(schema)}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {/* Beside a command that itself cancels (Cancel route), the way out says Back, never a second Cancel. */}
                {/^Cancel\b/.test(schema.submitLabel) ? "Back" : "Cancel"}
              </Button>
              <Button onClick={advance} disabled={held}>
                {schema.submitLabel}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
