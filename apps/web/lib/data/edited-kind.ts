import type { BusinessRecord } from "@/lib/data/business-modules"

/**
 * The kind an edit's toast names: where the form serves several kinds
 * ("Depot or Unloading Station") and the saved row says which it is by its
 * `Kind` fact, that kind in the form's words ("Depot"); else the form's own.
 */
export function editedKindOf(formKind: string, record: Pick<BusinessRecord, "facts">): string {
  const kinds = formKind.split(/,\s*(?:or\s+)?|\s+or\s+/)
  const own = record.facts.Kind?.toLowerCase()
  if (kinds.length < 2 || own === undefined) return formKind
  return kinds.find((kind) => kind.toLowerCase() === own) ?? formKind
}
