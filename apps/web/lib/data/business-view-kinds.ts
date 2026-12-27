/**
 * How `BusinessWorkspace` renders a module's list, read off the module's
 * `view` in the manifest (lib/modules): the triage queue (task rows), the rich
 * record view (table with configurable fact columns and grouping,
 * list/board/timeline layouts, row-level edit/delete actions), or the
 * standard list — and how each rich module's table behaves.
 *
 * These rules depend on the module alone, never on the viewing persona:
 * since 2026-09-03 the operator's Tickets page and the service provider
 * workspace's Tickets page render the same rich record table. Persona
 * scoping (which records, which grants) stays in the workspace component.
 */
import type { ModuleSpec, RichModuleTable, TimelineFacts } from "@/lib/modules/manifest"

import type { BusinessRecord } from "./business-modules"
import { factsOfColumn } from "./context-columns"

export type BusinessModuleViewKind = "queue" | "rich" | "standard"

type Viewed = Pick<ModuleSpec, "view" | "contextColumns">

/** Governance facts are shown in record details, never offered as table columns. */
const GOVERNANCE_COLUMN_FACTS: ReadonlySet<string> = new Set([
  "Scope",
  "Record kind",
  "Execution policy",
  "Submitted by",
  "Last controlled action",
  "Action reason",
  "Action actor",
  "Effective date",
  "Registry visibility",
  "Deletion reason",
  "Deleted by",
])

function richTable({ view }: Viewed): RichModuleTable | undefined {
  return view === undefined || view === "queue" ? undefined : view
}

/** The facts the module's Timeline is drawn from, where it names them. */
export const timelineFactsOf = (module: Viewed): TimelineFacts | undefined => richTable(module)?.timeline

export function resolveModuleViewKind(module: Viewed): BusinessModuleViewKind {
  if (module.view === "queue") return "queue"
  return richTable(module) === undefined ? "standard" : "rich"
}

/**
 * The fact columns seeded into view options when the module opens; `fallback`
 * applies to a module that is not rich. Always a fresh array so callers can
 * mutate view state without touching the manifest.
 */
export function defaultFactColumns(module: Viewed, fallback: readonly string[]): string[] {
  return [...(richTable(module)?.seededFactColumns ?? fallback)]
}

export function collectFactColumnOptions(
  module: Viewed,
  records: readonly Pick<BusinessRecord, "facts">[],
): string[] {
  const table = richTable(module)
  if (!table || table.offersFactColumns === false) return []
  // What a column of the context already says is not offered as a second one.
  const drawn = new Set((module.contextColumns ?? []).flatMap(factsOfColumn))
  const labels: string[] = []
  for (const record of records) {
    for (const label of Object.keys(record.facts)) {
      if (GOVERNANCE_COLUMN_FACTS.has(label)) continue
      if (table.excludedColumnFacts?.has(label) || drawn.has(label)) continue
      if (!labels.includes(label)) labels.push(label)
    }
  }
  return labels
}

/**
 * Whether a module's records expose generic row Edit/Delete (subject to the
 * viewer's grants and the module's form execution policy, resolved by the
 * workspace component).
 */
export function moduleOffersRowActions(module: Viewed): boolean {
  const table = richTable(module)
  return table !== undefined && table.rowActions !== false
}

/**
 * Whether a record's details offer the generic Edit. A rich module's rows
 * keep it while no row surface changes them instead (#179); a row surface
 * that keeps it for the row (`genericEdit`, judged by `keptBySurface`) keeps
 * it whatever the list's layout, so a customer, a warehouse or an undecided
 * Application on the standard list is edited from its details too. Never
 * without the form's execution or the edit grant.
 */
export function detailsEditOffered(
  module: Viewed,
  { formExecutes, editGranted, rowSurface, keptBySurface }: { formExecutes: boolean; editGranted: boolean; rowSurface: boolean; keptBySurface: boolean },
): boolean {
  if (!formExecutes || !editGranted) return false
  if (keptBySurface) return true
  return !rowSurface && moduleOffersRowActions(module)
}
