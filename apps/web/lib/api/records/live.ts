// A route's live readings (O8 of #290), as its page shows them under the
// grant `route-studio.live`: the track its open session's Driver App
// recorded and the times its stops are expected at, read from the route
// itself (`GET /routes/:id/positions` and `/eta`, apps/api/src/routes/
// positions.ts), and the cadence a route not yet done is read again on while
// its page is watched. The Live Operations board that once listed the
// running routes is gone from Route Studio; a route's page is where they are
// watched.
import type { RouteEta, RouteTrack } from "@waste/contracts/positions"

import { get } from "../client"
import type { Client } from "./adapter"

export const LIVE_REFRESH_MS = 30_000

/**
 * Reads again every 30 s while a route is watched — the store's
 * `refreshRecord` and the page's own reads, #213's re-read exposed — on one
 * interval; the stop it answers clears it when the page is left. The load
 * that showed the page is its first read.
 */
export function whileWatched(read: () => void, every = LIVE_REFRESH_MS): () => void {
  const timer = setInterval(read, every)
  return () => clearInterval(timer)
}

/** A route's track: its open session's positions in order, else its latest session's, as one row for the details' read. */
export function routeTrack(client: Client, routeServerId: string): Promise<RouteTrack[]> {
  return get<RouteTrack>(client, `/routes/${routeServerId}/positions`).then((track) => [track])
}

/** A route's estimates: each stop of its active Plan with when the vehicle is expected there, as one row for the details' read. */
export function routeEtas(client: Client, routeServerId: string): Promise<RouteEta[]> {
  return get<RouteEta>(client, `/routes/${routeServerId}/eta`).then((eta) => [eta])
}

/** A track drawn in a box of `width` by `height`: the points as an SVG path, north up, scaled to their extent at the track's latitude; null for fewer than two. */
export function trackPath(points: readonly { location: { coordinates: readonly [number, number] } }[], width: number, height: number): string | null {
  if (points.length < 2) return null
  const lons = points.map((point) => point.location.coordinates[0])
  const lats = points.map((point) => point.location.coordinates[1])
  const [west, east, south, north] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)]
  // A degree of longitude is shorter than one of latitude away from the equator.
  const scaleX = Math.cos((((south + north) / 2) * Math.PI) / 180)
  const spanX = Math.max((east - west) * scaleX, 1e-9)
  const spanY = Math.max(north - south, 1e-9)
  const scale = Math.min(width / spanX, height / spanY)
  const offsetX = (width - spanX * scale) / 2
  const offsetY = (height - spanY * scale) / 2
  return points
    .map((point, index) => {
      const x = offsetX + (point.location.coordinates[0] - west) * scaleX * scale
      const y = offsetY + (north - point.location.coordinates[1]) * scale
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(" ")
}
