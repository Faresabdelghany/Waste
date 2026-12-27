// Derived presentation for the Route Schemes list (issue #30).
//
// Pure data logic, following the calendar-list.ts seam: records plus current
// related records in, display strings out. The recurrence summary derives
// from the scheme's structured `submittedValues` at render time — never from
// a stored display string — so editing a scheme's recurrence changes the
// list immediately. Row context and calendar resolve live related records
// first; a stored display fact is consulted only when the record has no
// structured value at all (the D28i legacy tolerance) — a structured id that
// no longer resolves means the target was deleted, and its frozen display
// copy must not impersonate it. Per D15 the context always names the actual
// stored planning area (or project scope) — the design artifact's truncated
// "Copenhagen Central · By Operations" was a copy bug, not a layout to
// reproduce.

import type { BusinessRecord } from "../prototype-record"
import { EMPTY_FACT, cleanFact } from "../record-values"
import { formatWorkingDays } from "./calendar-list"
import { matchPlansFromValues } from "./matching"
import { recurrenceCadenceLabel } from "@waste/domain/planning/recurrence"
import { stringValue } from "./validation"
import { recurrenceFromValues, serviceDaysFromValues } from "./recurrence-values"

const factOf = (record: BusinessRecord, label: string): string | undefined => cleanFact(record.facts?.[label])

/**
 * The scheme's planning-area name: the live area record when the structured
 * id resolves, the legacy display fact only when there is no structured id
 * (D28i), and undefined when the id points at a deleted area — the caller
 * decides the honest fallback then. Shared with the scheme detail page so
 * the fallback policy lives once.
 */
export function schemeAreaName(
  record: BusinessRecord,
  areas: readonly BusinessRecord[],
): string | undefined {
  const areaId = stringValue(record.submittedValues ?? {}, "planningAreaId")
  if (areaId) return areas.find((area) => area.id === areaId)?.name
  return factOf(record, "Planning area")
}

/**
 * The derived "Project · area · service days" row context: the caller's
 * project-scope label, then the planning-area name where the scheme has one
 * (#254: every row starts with its project, so the column holds one kind),
 * joined with the structured service days ("Mon–Fri", "Tue/Thu"). Falls back
 * segment-by-segment so a legacy record without structured days still names
 * its scope, and a record without a stored project names its area alone.
 */
export function schemeListContext(
  record: BusinessRecord,
  areas: readonly BusinessRecord[],
  projectLabel: string,
): string {
  const scope = [projectLabel, schemeAreaName(record, areas)].filter(Boolean).join(" · ")
  const days = serviceDaysFromValues(record.submittedValues ?? {})
  if (days.length === 0) return scope || EMPTY_FACT
  const daysLabel = formatWorkingDays(days)
  return scope ? `${scope} · ${daysLabel}` : daysLabel
}

/**
 * Display seam for the row context: replaces the stored `context` copy with
 * the derived one, so every surface (table, list/board views, detail header)
 * renders real stored area/project names. Returns the input unchanged when
 * the value already matches, keeping mapped lists referentially stable.
 */
export function withDerivedSchemeContext(
  record: BusinessRecord,
  areas: readonly BusinessRecord[],
  projectLabel: string,
): BusinessRecord {
  const context = schemeListContext(record, areas, projectLabel)
  return record.context === context ? record : { ...record, context }
}

/**
 * The compact derived recurrence summary for the Recurrence column: cadence
 * plus fortnight rotation — service days already live in the row context, so
 * they are not repeated here. "—" while the stored configuration is too
 * incomplete to derive from (D15: never fall back to a stored display
 * string).
 */
export function schemeRecurrenceSummary(record: BusinessRecord): string {
  const recurrence = recurrenceFromValues(record.submittedValues ?? {})
  return recurrence ? recurrenceCadenceLabel(recurrence) : EMPTY_FACT
}

/**
 * The Waste fraction column (round 3 — the project already implies the
 * holiday list; the fraction is what a planner scans for): the typed
 * scheme-level fraction, else the display fact, else the fractions the
 * stored stop rule names (a quick-created record), else "—". Only the
 * scheme's own declared configuration — a manual legacy scheme that declares
 * no fraction shows "—" rather than the incidental mix of its picked
 * containers.
 */
export function schemeWasteFractionLabel(record: BusinessRecord): string {
  const values = record.submittedValues ?? {}
  const typed = stringValue(values, "wasteFraction")
  if (typed) return typed
  const fact = factOf(record, "Waste fraction")
  if (fact) return fact
  const rule = matchPlansFromValues(values).sharedRule.fractions
  return rule.length > 0 ? rule.join(", ") : EMPTY_FACT
}

export type SchemeRowSummary = {
  /** "—" where the scheme has no planning area, or its area is gone. */
  area: string
  serviceDays: string
  recurrence: string
  wasteFraction: string
}

/** The derived table cells for one scheme row (D15): the parts of its row context the table draws a column each for, and its rule. */
export function schemeRowSummary(record: BusinessRecord, areas: readonly BusinessRecord[]): SchemeRowSummary {
  const days = serviceDaysFromValues(record.submittedValues ?? {})
  return {
    area: schemeAreaName(record, areas) ?? EMPTY_FACT,
    serviceDays: days.length === 0 ? EMPTY_FACT : formatWorkingDays(days),
    recurrence: schemeRecurrenceSummary(record),
    wasteFraction: schemeWasteFractionLabel(record),
  }
}
