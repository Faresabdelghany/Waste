// What the position task makes of a delivery (ADR-0014).
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { appVersionOf } from "../app-version"
import { createPositionDeliveries, fixesOf } from "../position-feed"

const fix = (timestamp: number, latitude = 55.7) => ({ coords: { latitude, longitude: 12.58, accuracy: 8, speed: null, heading: null }, timestamp })

describe("the system's position deliveries", () => {
  test("each fix of a delivery is handed on, oldest first, to whoever listens, and to nobody after they leave", () => {
    const { feed, deliver } = createPositionDeliveries()
    const heard: number[] = []
    const leave = feed.subscribe((got) => heard.push(got.timestamp))
    deliver({ locations: [fix(3_000), fix(1_000), fix(2_000)] }, null)
    assert.deepEqual(heard, [1_000, 2_000, 3_000])
    leave()
    deliver({ locations: [fix(4_000)] }, null)
    assert.deepEqual(heard, [1_000, 2_000, 3_000])
  })

  test("a delivery that failed or carries nothing readable is dropped", () => {
    const { feed, deliver } = createPositionDeliveries()
    const heard: number[] = []
    feed.subscribe((got) => heard.push(got.timestamp))
    deliver({ locations: [fix(1_000)] }, { code: 1, message: "denied" })
    deliver(null, null)
    deliver({ locations: "none" }, undefined)
    assert.deepEqual(heard, [])
    assert.deepEqual(fixesOf({ locations: [fix(1_000), { timestamp: "soon" }, { coords: {}, timestamp: 5 }, null] }), [fix(1_000)])
  })
})

test("the build a start-route carries: the version and build number, the version alone, or nothing", () => {
  assert.equal(appVersionOf("1.2.0", "7"), "1.2.0 (7)")
  assert.equal(appVersionOf("1.2.0", null), "1.2.0")
  assert.equal(appVersionOf(" 1.2.0 ", " "), "1.2.0")
  assert.equal(appVersionOf(null, "7"), null)
  assert.equal(appVersionOf("", "7"), null)
})
