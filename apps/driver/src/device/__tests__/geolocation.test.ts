// The phone's position as the controller reads it (ADR-0014), over a phone a
// test scripts: a tap's lookup, the watch as the background task where the
// system starts it and in the foreground where it does not, and nothing at
// all without the permission.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { createPhoneGeolocation, positionOf, RECORDING_NOTICE, WATCH_OPTIONS, type PhoneFix, type PhoneLocation } from "../geolocation"

const NOW = Date.parse("2027-01-15T08:00:00.000Z")
const TASK = "positions"

const fix = (overrides: Partial<PhoneFix["coords"]> = {}, timestamp = NOW): PhoneFix => ({ coords: { latitude: 55.7, longitude: 12.58, accuracy: 8, speed: null, heading: null, ...overrides }, timestamp })

function phone({ granted = true, canAskAgain = true, grantsWhenAsked = true, taskStarts = true, leftRunning = false }: { granted?: boolean; canAskAgain?: boolean; grantsWhenAsked?: boolean; taskStarts?: boolean; leftRunning?: boolean } = {}) {
  const calls: string[] = []
  const listeners = new Set<(fix: PhoneFix) => void>()
  const state = { granted, taskStarts, taskRunning: leftRunning, lastKnown: null as PhoneFix | null, current: fix(), currentFails: null as string | null, foreground: null as ((fix: PhoneFix) => void) | null, taskOptions: null as unknown }
  const location: PhoneLocation = {
    getForegroundPermissionsAsync: async () => ({ granted: state.granted, canAskAgain }),
    requestForegroundPermissionsAsync: async () => {
      calls.push("ask")
      state.granted = grantsWhenAsked
      return { granted: state.granted, canAskAgain }
    },
    getLastKnownPositionAsync: async () => {
      calls.push("last-known")
      return state.lastKnown
    },
    getCurrentPositionAsync: async () => {
      calls.push("current")
      if (state.currentFails !== null) throw new Error(state.currentFails)
      return state.current
    },
    watchPositionAsync: async (_options, callback) => {
      calls.push("watch")
      state.foreground = callback
      return {
        remove: () => {
          calls.push("unwatch")
          state.foreground = null
        },
      }
    },
    startLocationUpdatesAsync: async (_task, options) => {
      calls.push("start-task")
      if (!state.taskStarts) throw new Error("Foreground service cannot be started when the application is in the background")
      state.taskRunning = true
      state.taskOptions = options
    },
    stopLocationUpdatesAsync: async () => {
      calls.push("stop-task")
      state.taskRunning = false
    },
    hasStartedLocationUpdatesAsync: async () => state.taskRunning,
  }
  let now = NOW
  const geolocation = createPhoneGeolocation({ location, feed: { subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) }, taskName: TASK, notificationColor: "#0044c0", now: () => now, log: () => undefined })
  return {
    geolocation,
    calls,
    state,
    /** The background task hands on a fix. */
    task: (heard: PhoneFix) => {
      for (const listener of [...listeners]) listener(heard)
    },
    listeners,
    tick: (ms: number) => {
      now += ms
    },
  }
}

const lookup = (geolocation: Pick<Geolocation, "getCurrentPosition">) =>
  new Promise<GeolocationPosition | GeolocationPositionError>((resolve) => geolocation.getCurrentPosition(resolve, resolve))

describe("a fix as the controller reads it", () => {
  test("carries the phone's reading, and an accuracy the phone did not give is none at all, never a perfect one", () => {
    assert.deepEqual(positionOf(fix({ speed: 12.5, heading: 271 })).coords, { latitude: 55.7, longitude: 12.58, accuracy: 8, speed: 12.5, heading: 271, altitude: null, altitudeAccuracy: null })
    assert.equal(positionOf(fix({ accuracy: null })).coords.accuracy, Number.POSITIVE_INFINITY)
    assert.equal(positionOf(fix()).timestamp, NOW)
  })
})

describe("a tap's lookup", () => {
  test("answers from the fix the phone last had, and asks for a new one only when it has none", async () => {
    const device = phone()
    device.state.lastKnown = fix({ latitude: 55.1 })
    const first = (await lookup(device.geolocation)) as GeolocationPosition
    assert.equal(first.coords.latitude, 55.1)
    assert.deepEqual(device.calls, ["last-known"])

    device.state.lastKnown = null
    device.state.current = fix({ latitude: 55.2 })
    const second = (await lookup(device.geolocation)) as GeolocationPosition
    assert.equal(second.coords.latitude, 55.2)
    assert.deepEqual(device.calls, ["last-known", "last-known", "current"])
  })

  test("asks the driver for the permission once, and answers a refusal as no position", async () => {
    const device = phone({ granted: false, grantsWhenAsked: false })
    const refused = (await lookup(device.geolocation)) as GeolocationPositionError
    assert.equal(refused.code, 1)
    assert.deepEqual(device.calls, ["ask"])

    const settled = phone({ granted: false, canAskAgain: false })
    assert.equal(((await lookup(settled.geolocation)) as GeolocationPositionError).code, 1)
    assert.deepEqual(settled.calls, [])
  })

  test("says the position is refused only where the phone will not ask again", async () => {
    const refused = (options: Parameters<typeof phone>[0]) => phone(options).geolocation.refused()
    assert.equal(await refused({ granted: false, canAskAgain: false }), true)
    assert.equal(await refused({ granted: false }), false)
    assert.equal(await refused({ canAskAgain: false }), false)
  })

  test("answers a phone that fails as no position rather than throwing", async () => {
    const device = phone()
    device.state.currentFails = "Location services are off"
    const answer = (await lookup(device.geolocation)) as GeolocationPositionError
    assert.equal(answer.code, 2)
    assert.equal(answer.message, "Location services are off")
  })

  test("answers from the fix the recording just heard, but not from one gone stale", async () => {
    const device = phone()
    const id = device.geolocation.watchPosition(() => undefined)
    await device.geolocation.settled()
    device.task(fix({ latitude: 55.3 }))
    assert.equal(((await lookup(device.geolocation)) as GeolocationPosition).coords.latitude, 55.3)
    assert.equal(device.calls.includes("last-known"), false)

    device.tick(60_001)
    device.state.lastKnown = fix({ latitude: 55.4 }, NOW + 60_000)
    assert.equal(((await lookup(device.geolocation)) as GeolocationPosition).coords.latitude, 55.4)
    device.geolocation.clearWatch(id)
    await device.geolocation.settled()
  })
})

describe("the watch", () => {
  test("runs as the background task, under the notice the driver sees, and hands every fix on to each watcher", async () => {
    const device = phone()
    const heard: number[] = []
    const id = device.geolocation.watchPosition((position) => heard.push(position.coords.latitude))
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task"])
    assert.deepEqual(device.state.taskOptions, {
      ...WATCH_OPTIONS,
      showsBackgroundLocationIndicator: true,
      pausesUpdatesAutomatically: false,
      activityType: 2,
      foregroundService: { notificationTitle: RECORDING_NOTICE.title, notificationBody: RECORDING_NOTICE.body, notificationColor: "#0044c0", killServiceOnDestroy: true },
    })
    device.task(fix({ latitude: 55.1 }))
    device.task(fix({ latitude: 55.2 }))
    assert.deepEqual(heard, [55.1, 55.2])

    device.geolocation.clearWatch(id)
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task", "stop-task"])
    assert.equal(device.listeners.size, 0)
    device.task(fix({ latitude: 55.3 }))
    assert.deepEqual(heard, [55.1, 55.2])
  })

  test("a fix stamped ahead of the phone's own clock — a satellite's second — is heard as of now, never dropped as one from the future", async () => {
    const device = phone()
    const heard: GeolocationPosition[] = []
    device.geolocation.watchPosition((position) => heard.push(position))
    await device.geolocation.settled()
    device.task(fix({}, NOW + 1_800))
    device.task(fix({}, NOW - 5_000))
    assert.deepEqual(heard.map((position) => position.timestamp), [NOW, NOW - 5_000])
    device.state.current = fix({}, NOW + 900)
    device.tick(120_000)
    device.state.current = fix({}, NOW + 120_000 + 900)
    const looked = await lookup(device.geolocation)
    assert.equal("coords" in looked && looked.timestamp, NOW + 120_000)
  })

  test("asks nothing every ten seconds apart may withhold: no distance filter, so a standing vehicle is still heard of", () => {
    assert.deepEqual(WATCH_OPTIONS, { accuracy: 4, timeInterval: 10_000, distanceInterval: 0 })
  })

  test("runs in the foreground alone where the system will not start the task, and as the task once the app is in front again", async () => {
    const device = phone({ taskStarts: false })
    const heard: number[] = []
    device.geolocation.watchPosition((position) => heard.push(position.coords.latitude))
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task", "watch"])
    device.state.foreground?.(fix({ latitude: 55.1 }))
    assert.deepEqual(heard, [55.1])

    // Still not startable: the foreground watch stands, and is not started twice.
    device.geolocation.resume()
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task", "watch", "start-task"])

    device.state.taskStarts = true
    device.geolocation.resume()
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task", "watch", "start-task", "start-task", "unwatch"])
    device.task(fix({ latitude: 55.2 }))
    assert.deepEqual(heard, [55.1, 55.2])
  })

  test("records nothing without the permission, and starts once the driver has granted it and the app is in front again", async () => {
    const device = phone({ granted: false, canAskAgain: false })
    device.geolocation.watchPosition(() => undefined)
    await device.geolocation.settled()
    assert.deepEqual(device.calls, [])

    device.state.granted = true
    device.geolocation.resume()
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task"])
  })

  test("is one watch of the phone however many watchers, and stops with the last of them", async () => {
    const device = phone()
    const first = device.geolocation.watchPosition(() => undefined)
    const second = device.geolocation.watchPosition(() => undefined)
    await device.geolocation.settled()
    device.geolocation.clearWatch(first)
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task"])
    device.geolocation.clearWatch(second)
    device.geolocation.clearWatch(second)
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task", "stop-task"])
  })

  test("a watcher that leaves while the system is still starting leaves nothing running", async () => {
    const device = phone()
    const id = device.geolocation.watchPosition(() => undefined)
    device.geolocation.clearWatch(id)
    await device.geolocation.settled()
    assert.equal(device.state.taskRunning, false)
    assert.equal(device.listeners.size, 0)
  })

  test("a task the last run left behind is stopped before anything else, and a session still open starts it again", async () => {
    // The app was closed with a route recording: the system starts the task again with the process, and nothing follows it.
    const device = phone({ leftRunning: true })
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["stop-task"])
    assert.equal(device.state.taskRunning, false)
    device.geolocation.watchPosition(() => undefined)
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["stop-task", "start-task"])
    assert.equal(device.state.taskRunning, true)
  })

  test("a watcher there from the first moment keeps the task the last run left, started again under this run's notice", async () => {
    const device = phone({ leftRunning: true })
    device.geolocation.watchPosition(() => undefined)
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task"])
    assert.equal(device.state.taskRunning, true)
    assert.equal(device.listeners.size, 1)
  })

  test("resume does nothing with no watcher, and nothing while the task already runs", async () => {
    const device = phone()
    device.geolocation.resume()
    await device.geolocation.settled()
    assert.deepEqual(device.calls, [])
    device.geolocation.watchPosition(() => undefined)
    await device.geolocation.settled()
    device.geolocation.resume()
    await device.geolocation.settled()
    assert.deepEqual(device.calls, ["start-task"])
  })
})
