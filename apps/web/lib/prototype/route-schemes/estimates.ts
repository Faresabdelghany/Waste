// Route estimates for the guided setup (2026-09-16 redesign): stops,
// distance, duration, load, and the capacity / shift verdicts the group
// table and the review show. Pure data logic — no UI or store
// dependencies.
//
// Every number says what it is. Generation produces stop lists only, so
// distance and duration are heuristics here, the prototype's coefficients
// with their own flat allowance; a generated Route's are its Plan's
// (ADR-0002).
// Container weights come from the asset catalogue where it weighs the type
// for the fraction — every fixture container type since Issue #39 — and from
// the fallback table below otherwise; each weight says which it was, so a
// group whose containers use any fallback weight is flagged per row
// ("Fallback weight") instead of qualifying the whole column. The UI reads
// all of it through routeEstimateAdapter. The verdicts never gate Next or
// Create.

import type { FixtureContainerType } from "@waste/fixtures/taxonomy"
import type { ContainerMatchProfile } from "./matching"

export const SHIFT_HOURS = 8

/** kg per emptied container by display container type (fallback when the catalogue has no entry). */
export const FALLBACK_CONTAINER_KG: Readonly<Record<string, number>> = {
  "Two-wheel bin · 140 L": 6,
  "Two-wheel bin · 240 L": 10,
  "Four-wheel bin · 660 L": 30,
  "Four-wheel bin · 1,100 L": 55,
  "Igloo · 2,500 L": 400,
  "Underground · 5,000 L": 650,
  "Wastewater tank · 3,000 L": 3000,
} satisfies Record<FixtureContainerType, number>

/** Density factor per fraction relative to residual waste. */
export const FALLBACK_FRACTION_FACTOR: Readonly<Record<string, number>> = {
  residual: 1,
  organic: 1.2,
  paper: 0.6,
  cardboard: 0.5,
  glass: 1.5,
  plastic: 0.3,
  metal: 0.8,
  mixed: 1,
  wastewater: 1,
}

const DEFAULT_CONTAINER_KG = 20

export function fallbackContainerWeightKg(
  containerType: string | undefined,
  fraction: string | undefined,
): number {
  const base = (containerType && FALLBACK_CONTAINER_KG[containerType]) || DEFAULT_CONTAINER_KG
  const factor = (fraction && FALLBACK_FRACTION_FACTOR[fraction.toLowerCase()]) || 1
  return base * factor
}

export type ContainerWeight = {
  kg: number
  /** True when the fallback table supplied the weight, not the asset catalogue. */
  fallback: boolean
}

export function fallbackContainerWeight(
  containerType: string | undefined,
  fraction: string | undefined,
): ContainerWeight {
  return { kg: fallbackContainerWeightKg(containerType, fraction), fallback: true }
}

/** Resolves the weight for (container type, fraction); the UI layer wraps the catalogue around the fallback. */
export type ContainerWeightResolver = (
  containerType: string | undefined,
  fraction: string | undefined,
) => ContainerWeight

export type LoadEstimate = {
  /** Total load in tonnes (one decimal) for emptying every container once. */
  loadT: number
  /** True when any container's weight came from the fallback table. */
  fallbackWeight: boolean
}

export function estimateLoad(
  containers: readonly Pick<ContainerMatchProfile, "containerType" | "fractions">[],
  weight: ContainerWeightResolver = fallbackContainerWeight,
): LoadEstimate {
  let kg = 0
  let fallbackWeight = false
  for (const container of containers) {
    const resolved = weight(container.containerType, container.fractions[0])
    kg += resolved.kg
    fallbackWeight ||= resolved.fallback
  }
  return { loadT: Math.round(kg / 100) / 10, fallbackWeight }
}

/** The prototype's allowance for one stop, in minutes. */
const STOP_MINUTES = 0.85

export type RouteEstimateStatus = "within" | "tight" | "over-capacity" | "over-shift"

export type RouteEstimate = {
  stops: number
  loadT: number
  km: number
  mins: number
  capacityT: number
  /** Load as a percentage of capacity; 0 when the capacity is unknown. */
  pct: number
  overCapacity: boolean
  overShift: boolean
  status: RouteEstimateStatus
}

export const ROUTE_ESTIMATE_STATUS_LABELS: Record<RouteEstimateStatus, string> = {
  within: "Within limits",
  tight: "Tight",
  "over-capacity": "Over capacity",
  "over-shift": `Over ${SHIFT_HOURS} h shift`,
}

export type RouteEstimateInput = {
  stops: number
  loadT: number
  capacityT: number | null | undefined
}

/** Distance, duration, and verdicts for one route, from the prototype's coefficients over its stop count. */
export function estimateRoute(input: RouteEstimateInput): RouteEstimate {
  const stops = Math.max(0, input.stops)
  const km = Math.round(11 + stops * 0.085)
  const mins = Math.round(stops * STOP_MINUTES + (km / 24) * 60 + 30)
  const capacityT = input.capacityT ?? 0
  const pct = capacityT > 0 ? Math.round((input.loadT / capacityT) * 100) : 0
  const overCapacity = pct > 100
  const overShift = mins > SHIFT_HOURS * 60
  const status: RouteEstimateStatus = overCapacity
    ? "over-capacity"
    : overShift
      ? "over-shift"
      : pct >= 90
        ? "tight"
        : "within"
  return {
    stops,
    loadT: input.loadT,
    km,
    mins,
    capacityT,
    pct,
    overCapacity,
    overShift,
    status,
  }
}

/** The one seam between the wizard and the route numbers it shows: its model and group editor call these and nothing else here. */
export type RouteEstimateAdapter = {
  /** Per group: its load and whether any of its container weights is a fallback. */
  load: (
    containers: readonly Pick<ContainerMatchProfile, "containerType" | "fractions">[],
    weight: ContainerWeightResolver,
  ) => LoadEstimate
  route: (input: RouteEstimateInput) => RouteEstimate
}

export const routeEstimateAdapter: RouteEstimateAdapter = {
  load: estimateLoad,
  route: estimateRoute,
}
