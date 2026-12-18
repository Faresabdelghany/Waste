// A stop opened from its route's page returns there when it closes: the
// stop's address carries the route page's own query under `from`, so a
// reload in between still knows where it came from. The route page's tab,
// stop search, stop filter and the stop it opened ride in that query and are
// read back when the page mounts, from the address it returns to or a
// reload of it. A stop opened from the Stops list has
// no `from` and closes onto the list, as every record does.
import { NO_STOP_FILTER, type StopFilter } from "./stop-filter"

/** The parameter a record's address names the page it was opened from by: that page's query, on the same path. */
export const RETURN_PARAM = "from"

/** What the route page holds that a return gives back: the tab shown, the stop search, the stop filter and the stop that was opened. */
export type RoutePageState = { tab: string; search: string; filter: StopFilter; stop: string | null }

export const ROUTE_PAGE_OPENED: RoutePageState = { tab: "overview", search: "", filter: NO_STOP_FILTER, stop: null }

const STATE_PARAMS = ["tab", "stops", "status", "service", "stop"] as const

const listOf = (value: string | null): string[] => (value === null || value === "" ? [] : value.split(","))

/** The route page's state as its address names it, the page as it opens where the address names none. */
export function routePageStateOf(params: URLSearchParams): RoutePageState {
  return {
    tab: params.get("tab") || ROUTE_PAGE_OPENED.tab,
    search: params.get("stops") ?? "",
    filter: { statuses: listOf(params.get("status")), services: listOf(params.get("service")) },
    stop: params.get("stop") || null,
  }
}

function withoutRoutePageState(params: URLSearchParams): URLSearchParams {
  const kept = new URLSearchParams(params)
  for (const name of STATE_PARAMS) kept.delete(name)
  return kept
}

/**
 * The route page's query naming its state, a state at rest left out: what its
 * own history entry is given as a stop opens, so Back finds the page as it
 * was, and what the stop's `from` carries. Never a `from` inside it: a page
 * opened from a page opened from another returns one step.
 */
export function routePageQuery(route: URLSearchParams, state: RoutePageState): URLSearchParams {
  const back = withoutRoutePageState(route)
  back.delete(RETURN_PARAM)
  if (state.tab !== ROUTE_PAGE_OPENED.tab) back.set("tab", state.tab)
  if (state.search !== "") back.set("stops", state.search)
  if (state.filter.statuses.length > 0) back.set("status", state.filter.statuses.join(","))
  if (state.filter.services.length > 0) back.set("service", state.filter.services.join(","))
  if (state.stop !== null) back.set("stop", state.stop)
  return back
}

/** The query of a stop opened from the route page whose query is `route`: the route page's own parameters, the module and the record named for the stop, and the route page's query under `from`. */
export function stopOpenedFrom(route: URLSearchParams, stop: { moduleId: string; recordId: string }, state: RoutePageState): URLSearchParams {
  const back = routePageQuery(route, state)
  const opened = withoutRoutePageState(route)
  opened.delete(RETURN_PARAM)
  opened.set("module", stop.moduleId)
  opened.set("record", stop.recordId)
  opened.set(RETURN_PARAM, back.toString())
  return opened
}

/** The query a record's close returns to: its `from`, where that names a module and a record; else null, and the record closes onto its module. */
export function returnQueryOf(params: URLSearchParams): string | null {
  const from = params.get(RETURN_PARAM)
  if (from === null || from === "") return null
  const back = new URLSearchParams(from)
  if (!back.get("module") || !back.get("record")) return null
  back.delete(RETURN_PARAM)
  return back.toString()
}
