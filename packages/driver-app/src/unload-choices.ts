// What Record unload offers and starts on (#759). The door lists the
// company's stations that receive loads, a station being the company's and
// no project's, so the list is the door's; the route's own station — the one
// its Planned Assignment names — comes first and is picked from the start,
// and on a route that names none, or names one the door no longer lists,
// nothing is picked, so a driver who only types the weights is asked where
// they tipped rather than told the first station in the list. The fraction
// starts on the one the route's stops collect most, the first in stop order
// on a tie, where the station takes it.
import type { DriverPickup, DriverUnloadingStation } from "@waste/contracts/driver-commands"
import type { Route } from "@waste/contracts/routes"

import { SAY_WHY_REFUSED } from "@waste/domain/execution/unloads"

import { wholeKilograms } from "./commands"

type Planned = Pick<Route, "planned">

/** The stations in the door's order, the route's own first. */
export function unloadStations(stations: readonly DriverUnloadingStation[], route: Planned): DriverUnloadingStation[] {
  const own = route.planned.unloadingStationId
  return [...stations.filter((station) => station.id === own), ...stations.filter((station) => station.id !== own)]
}

/** The station picked from the start: the route's own where the door lists it, else none (""). */
export function plannedStation(stations: readonly DriverUnloadingStation[], route: Planned): string {
  const own = route.planned.unloadingStationId
  return own !== null && stations.some((station) => station.id === own) ? own : ""
}

/** The fraction the route's stops collect most, the first in stop order on a tie; undefined on a route with no stops. */
export function routeFraction(pickups: readonly Pick<DriverPickup, "wasteFractionId">[]): string | undefined {
  const counts = new Map<string, number>()
  for (const { wasteFractionId } of pickups) counts.set(wasteFractionId, (counts.get(wasteFractionId) ?? 0) + 1)
  let most: string | undefined
  for (const [id, stops] of counts) if (most === undefined || stops > counts.get(most)!) most = id
  return most
}

/** The weighbridge's figures as typed: a gross and a tare together, or a net alone where that is all the station gives. */
export type UnloadWeights = { gross: string; tare: string; net: string }

/** What a load weighs: the pair's difference, or the net typed; undefined until it is a kilogram or more. */
export function netOf({ gross, tare, net }: UnloadWeights): number | undefined {
  const paired = gross !== "" || tare !== ""
  const [full, empty] = [wholeKilograms(gross), wholeKilograms(tare)]
  const kilograms = !paired ? wholeKilograms(net) : full === undefined || empty === undefined || empty < 1 ? undefined : full - empty
  return kilograms !== undefined && kilograms >= 1 ? kilograms : undefined
}

/** Beneath the tare's title: the net it leaves, or that it leaves none. */
export function tareLine(gross: string, tare: string): string | undefined {
  if (tare === "") return undefined
  const net = netOf({ gross, tare, net: "" })
  return net === undefined ? "Tare must be less than gross" : `Net is ${net} kg`
}

/** What the form still asks for, or null once it holds. */
export function unloadMissing({ station, weighed, refusal }: { station: boolean; weighed: boolean; refusal: "unpicked" | "wordless" | null }): string | null {
  if (!station) return weighed ? "Pick the station." : "Pick the station and fill in the weights."
  if (!weighed) return "Fill in the weights."
  return refusal === "unpicked" ? "Pick why it was refused." : refusal === "wordless" ? `${SAY_WHY_REFUSED}.` : null
}
