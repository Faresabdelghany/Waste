// A route's live readings (O8 of #290): its track and its estimates, read
// from the route itself, and the cadence a watched route is read again on.
// The Live Operations board that once listed the running routes as the
// records of `route-studio.live` is gone; the key is the grant alone.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { LIVE_REFRESH_MS, routeEtas, routeTrack, trackPath, whileWatched } from "../records/live"
import { isServerBacked } from "../records/modules"
import { clientOver, json, scripted } from "./scripted-fetch"

const NOW = new Date("2026-10-01T07:20:00Z")
const routeId = "01a0d2a4-a280-7030-8000-000000000001"
const sessionId = "01a0d2a4-a280-7035-8000-000000000001"

describe("a route's live readings", () => {
  test("no module reads a board of live routes any more: the key is a grant alone", () => {
    assert.equal(isServerBacked("route-studio", "live"), false)
  })

  test("while a route is watched it is read again every 30 s, on one interval, and no more once it is left", (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] })
    let reads = 0
    const stop = whileWatched(() => {
      reads += 1
    })
    t.mock.timers.tick(LIVE_REFRESH_MS - 1)
    assert.equal(reads, 0, "the load that showed the page is its first read")
    t.mock.timers.tick(1)
    assert.equal(reads, 1)
    t.mock.timers.tick(LIVE_REFRESH_MS * 2)
    assert.equal(reads, 3)
    stop()
    t.mock.timers.tick(LIVE_REFRESH_MS * 2)
    assert.equal(reads, 3, "cleared on unmount")
    assert.equal(LIVE_REFRESH_MS, 30_000)
  })

  test("a route's track and its estimates are read from the route, one row each", async () => {
    const track = { routeId, sessionId, points: [], thinned: false }
    const eta = { routeId, planId: null, computedAt: NOW.toISOString(), stops: [], finishAt: null }
    const { fetch, calls } = scripted([() => json(track), () => json(eta)])
    assert.deepEqual(await routeTrack(clientOver(fetch), routeId), [track])
    assert.deepEqual(await routeEtas(clientOver(fetch), routeId), [eta])
    assert.deepEqual(
      calls.map((call) => call.url),
      [`http://api.test/routes/${routeId}/positions`, `http://api.test/routes/${routeId}/eta`],
    )
  })

  test("a track is drawn north up in its box, scaled to its extent, and needs two points", () => {
    const point = (lon: number, lat: number) => ({ location: { coordinates: [lon, lat] as [number, number] } })
    assert.equal(trackPath([], 100, 100), null)
    assert.equal(trackPath([point(12.5, 55.7)], 100, 100), null)
    assert.equal(trackPath([point(12.5, 55.7), point(12.5, 55.71)], 100, 100), "M50.0 100.0 L50.0 0.0")
    const path = trackPath([point(12.5, 55.7), point(12.52, 55.7), point(12.52, 55.71)], 200, 100) ?? ""
    assert.match(path, /^M\S+ \S+ L\S+ \S+ L\S+ \S+$/)
  })
})
