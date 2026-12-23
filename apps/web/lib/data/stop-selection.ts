// The stops ticked on a route's page (components/waste/commands/route-surfaces.tsx)
// and what its commands say about its open stops. A ticked stop stays ticked
// while the search or the Filters hide it, and is counted as not shown; the
// header's box ticks or clears the stops shown. A command over the ticked
// stops sends only the ones it applies to, an open stop (`planned`) for a
// move, a split and a removal alike, and says so where the ticked stops mix.

type Stop = { id: string; status: string }

/** A stop still to collect: the one a move, a split, a removal or a new order takes. */
export const isOpenStop = (stop: Pick<Stop, "status">): boolean => stop.status === "planned"

/** The header's box over the stops shown: ticked when every one is, a dash when some are. */
export function selectAllState(shownIds: readonly string[], ticked: ReadonlySet<string>): boolean | "indeterminate" {
  const on = shownIds.filter((id) => ticked.has(id)).length
  if (on === 0) return false
  return on === shownIds.length ? true : "indeterminate"
}

/** The header's box pressed: every stop shown cleared where all were ticked, else every stop shown ticked; a stop not shown keeps its tick. */
export function toggledAllShown(shownIds: readonly string[], ticked: ReadonlySet<string>): ReadonlySet<string> {
  const next = new Set(ticked)
  if (selectAllState(shownIds, ticked) === true) for (const id of shownIds) next.delete(id)
  else for (const id of shownIds) next.add(id)
  return next
}

export function toggledStop(ticked: ReadonlySet<string>, id: string, checked: boolean): ReadonlySet<string> {
  const next = new Set(ticked)
  if (checked) next.add(id)
  else next.delete(id)
  return next
}

/** The ticks still naming a stop of the route: a stop the route no longer carries is dropped. */
export function stillTicked(ticked: ReadonlySet<string>, stops: readonly Pick<Stop, "id">[]): ReadonlySet<string> {
  const kept = stops.filter((stop) => ticked.has(stop.id)).map((stop) => stop.id)
  return kept.length === ticked.size ? ticked : new Set(kept)
}

const stopsCount = (count: number) => `${count} ${count === 1 ? "stop" : "stops"}`

/** "3 stops selected", and how many of them the search or the Filters hide: "3 stops selected, 1 not shown". */
export function selectionSentence(ticked: ReadonlySet<string>, shownIds: readonly string[]): string {
  const hidden = ticked.size - shownIds.filter((id) => ticked.has(id)).length
  return `${stopsCount(ticked.size)} selected${hidden > 0 ? `, ${hidden} not shown` : ""}`
}

/** The ticked stops a command applies to, in the route's order. */
export function tickedThatApply(stops: readonly Stop[], ticked: ReadonlySet<string>, applies: (stop: Stop) => boolean = isOpenStop): string[] {
  return stops.filter((stop) => ticked.has(stop.id) && applies(stop)).map((stop) => stop.id)
}

/** Where the ticked stops mix, how many a command takes, said before it runs: "2 of 5 selected stops can be moved"; undefined where it takes every one. */
export function selectionApplies(applying: number, ticked: number, verb: string): string | undefined {
  if (applying === ticked) return undefined
  return `${applying} of ${ticked} selected stops can be ${verb}: ${applying === 0 ? "none is" : ticked - applying === 1 ? "the other is not" : "the others are not"} open`
}

/** The commands over a route's open stops that want some, by the Actions menu's names. */
export type OpenStopsCommand = "Move stops" | "Split route" | "Reorder stops" | "Optimise"

/**
 * Why a command over a route's open stops is not to be sent, or undefined
 * where it may be: a move and an optimisation want an open stop, a new order
 * two, and a split leaves at least one behind, as the API refuses a split of
 * every open stop. The Actions menu shows it under the item it holds back.
 */
export function openStopsWait(command: OpenStopsCommand, route: string, openStops: number): string | undefined {
  switch (command) {
    case "Move stops":
      return openStops === 0 ? `${route} has no open stop to move` : undefined
    case "Optimise":
      return openStops === 0 ? `${route} has no open stop to optimise` : undefined
    case "Reorder stops":
      return openStops < 2 ? `${route} has ${openStops === 0 ? "no open stop" : "one open stop"}: there is no order to change` : undefined
    case "Split route":
      return openStops < 2 ? `${route} has ${openStops === 0 ? "no open stop" : "one open stop"}: a split takes some and leaves at least one` : undefined
  }
}

/** Why a split of the ticked stops is not to be sent, or undefined where it may be: one takes some open stops and leaves at least one on the route. */
export function splitOfTickedWaits(route: string, applying: number, openStops: number): string | undefined {
  if (applying === 0) return undefined
  return applying >= openStops ? `A split leaves ${route} at least one open stop: tick fewer` : undefined
}
