// The Filters menu over a route's stops (components/waste/commands/route-surfaces.tsx):
// a stop is shown when its status is one of the ticked statuses and its
// service one of the ticked services, and a group with nothing ticked narrows
// nothing. The menu offers every stop status, so it reads the same on every
// route, and the services this route's stops are for.

export type StopFilter = { statuses: readonly string[]; services: readonly string[] }

export const NO_STOP_FILTER: StopFilter = { statuses: [], services: [] }

/** How many values are ticked: what the Filters button counts, none meaning every stop is shown. */
export const stopFilterCount = (filter: StopFilter): number => filter.statuses.length + filter.services.length

export const stopFilterMatches = (filter: StopFilter, stop: { status: string; service: string }): boolean =>
  (filter.statuses.length === 0 || filter.statuses.includes(stop.status)) && (filter.services.length === 0 || filter.services.includes(stop.service))

/** The filter with one value of a group ticked, or unticked when it was. */
export const stopFilterToggled = (filter: StopFilter, group: keyof StopFilter, value: string): StopFilter => ({
  ...filter,
  [group]: filter[group].includes(value) ? filter[group].filter((ticked) => ticked !== value) : [...filter[group], value],
})

/**
 * A group's options in the vocabulary's order, each with how many of the
 * route's stops carry it. `every` offers a value no stop carries (a status,
 * so the menu is the same on every route); without it only what the stops
 * carry is offered (a service).
 */
export function stopFilterOptions<Value extends string>(values: readonly Value[], carried: readonly string[], every: boolean): { value: Value; count: number }[] {
  return values.map((value) => ({ value, count: carried.filter((one) => one === value).length })).filter((option) => every || option.count > 0)
}
