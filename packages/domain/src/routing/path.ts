// Where each leg of an active Plan leads (the Driver App's map): a Plan keeps
// its stops and its legs apart, and the driver's map draws a leg by the stop
// it leads to — driven, being driven, still to come. The providers answer one
// leg per consecutive pair of distinct points, so two visits at one place
// span none between them, and a count over the visits alone would put every
// leg after them at the wrong stop.
import { type Position2D, samePosition } from "../geo"
import type { PlanTrip } from "./vocabulary"

/** A visit of the Plan in its order, where it stands; null for a place with no point, which no Plan was measured to. */
export type PathVisit = { at: Position2D | null }

/** The visit a leg leads to, by its index among the Plan's; or `home`, the station and the depot a full trip ends at. */
export type LegEnd = number | "home"

/**
 * One end per leg, in driving order; null where the legs do not fit the
 * visits as they stand — a place moved since the Plan was measured — and no
 * leg can be said to lead anywhere.
 */
export function legEnds(trip: PlanTrip, visits: readonly PathVisit[], legs: number): LegEnd[] | null {
  const ends: LegEnd[] = []
  for (const [index, { at }] of visits.entries()) {
    if (at === null) return null
    const before = index === 0 ? null : visits[index - 1].at
    // The first visit is led to from the depot, which only a full trip drives.
    if (before === null ? trip === "full" : !samePosition(before, at)) ends.push(index)
  }
  if (trip === "full" && visits.length > 0) ends.push("home", "home")
  return ends.length === legs ? ends : null
}
