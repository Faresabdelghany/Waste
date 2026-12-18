// A name typed that another record of the same kind already carries (the
// feature round's "warnings" item). On the API the create form leaves
// uniqueness to the server's keys (`SERVER_KEYS`, ./form-uniqueness), which is
// right: two customers may share a name. But the person may simply be making a
// record that already exists, so the form says so under the name — "A customer
// named Hansen ApS already exists." — with a link that opens the one there,
// and the save still goes. Only kinds a person knows by their name and whose
// whole list the browser holds (the store reads every page, `listAll`) are
// judged; a field the database keeps unique keeps its refusal instead.
import type { BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { serverHoldsUnique } from "./form-uniqueness"

/** The kinds judged, by their form's module key: the word the notice names them by and the scope their names are compared in. */
export const NAMED_KINDS: Readonly<Record<string, { kind: string; scope: "company" | "project" }>> = {
  "customers.contacts": { kind: "customer", scope: "company" },
  "fleet.drivers": { kind: "driver", scope: "project" },
  "service-providers.service-providers": { kind: "service provider", scope: "company" },
  // A lead entered twice for one prospect is the classic duplicate; its New lead and Edit lead forms. An agreement is known by its number, and one customer rightly has several: never judged.
  "customers.sales.lead": { kind: "lead", scope: "project" },
  "customers.sales.lead.edit": { kind: "lead", scope: "project" },
}

/** Two names are the same ignoring case and the spaces around them. */
export const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export type NameNotice = { fieldId: string; text: string; recordId: string }

/**
 * The notice a form's name field carries, or nothing: another record of the
 * form's kind (`recordKind`) in the same scope whose name is the one typed.
 * `except` are the rows that are not another — the one being edited, so its
 * own name is never a duplicate, and the one this form's own write put in the
 * store while its request is out. `hidden` are rows the list does not show (a
 * soft-deleted one), never named; a row of any status the list shows — an
 * inactive customer — is, since it exists and may be taken up again. Only on
 * the API: the prototype refuses every unique field itself.
 */
export function duplicateNameNotice(
  schema: Pick<BusinessFormSchema, "key" | "nameField" | "recordKind">,
  values: BusinessFormValues,
  records: readonly BusinessRecord[],
  options: { except: readonly (string | null | undefined)[]; hidden?: (record: BusinessRecord) => boolean; onApi: boolean; projectId?: string },
): NameNotice | undefined {
  const named = NAMED_KINDS[schema.key]
  const fieldId = schema.nameField
  if (!options.onApi || named === undefined || fieldId === undefined || serverHoldsUnique(schema.key, fieldId)) return undefined
  const typed = values[fieldId]
  if (typeof typed !== "string" || typed.trim() === "") return undefined
  // The form's project, else the one the caller names (an edit that asks none: a lead's).
  const projectId = typeof values.projectId === "string" && values.projectId !== "" ? values.projectId : options.projectId
  const except = new Set(options.except.filter((id): id is string => Boolean(id)))
  const namesake = records.find((record) => {
    if (except.has(record.id) || options.hidden?.(record)) return false
    if (record.recordKind !== schema.recordKind) return false
    if (named.scope === "project" && projectId !== undefined && !(record.projectIds ?? []).includes(projectId)) return false
    const given = record.submittedValues?.[fieldId]
    return sameName(record.name, typed) || (typeof given === "string" && sameName(given, typed))
  })
  if (namesake === undefined) return undefined
  const article = /^[aeiou]/i.test(named.kind) ? "An" : "A"
  // Named as its name field holds it, where the record's own name carries more (a lead's "L-0012 · Hansen ApS").
  const given = namesake.submittedValues?.[fieldId]
  const name = typeof given === "string" && given.trim() !== "" ? given.trim() : namesake.name
  return { fieldId, text: `${article} ${named.kind} named ${name} already exists.`, recordId: namesake.id }
}
