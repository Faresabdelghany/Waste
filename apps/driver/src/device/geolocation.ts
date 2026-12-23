// The phone's position as the controller reads it (ADR-0014): the browser's
// `Geolocation` in shape — `getCurrentPosition`, `watchPosition`,
// `clearWatch`, which is all @waste/driver-app asks of a surface — over the
// phone's own location service (expo-location). What a fix is worth is still
// the controller's and the domain's to say (location.ts, position-recorder.ts,
// `keepsFix`); this only fetches them.
//
// A tap's lookup answers from the fix the phone last had where it is recent
// and good enough, else asks for one; the controller bounds the wait.
//
// The watch is why the app is native. While a route records, the phone's
// updates come through a task the system keeps alive with the screen off or
// the app behind another (position-task.ts): on Android a foreground service
// under a notification the driver sees, on iOS the location background mode
// under the system's own indicator. Both run on the "while using the app"
// permission, since the driver started the route with the app open; "all the
// time" is never asked for. Where the system will not start it — the app was
// behind another when the recording began, or the build lacks the background
// mode — the watch runs in the foreground alone, as the web's does, and
// `resume` tries the task again when the app comes back to the front.
//
// Nothing is recorded without the permission: a refusal leaves the recording
// empty, and the office's stale-position rule says so.

/** A fix as expo-location gives it. */
export type PhoneFix = {
  coords: { latitude: number; longitude: number; accuracy: number | null; speed: number | null; heading: number | null }
  /** Epoch milliseconds. */
  timestamp: number
}

type Permission = { granted: boolean; canAskAgain: boolean }

/** What this asks of expo-location, so a test hands it a phone of its own. */
export type PhoneLocation = {
  getForegroundPermissionsAsync: () => Promise<Permission>
  requestForegroundPermissionsAsync: () => Promise<Permission>
  getLastKnownPositionAsync: (options: { maxAge?: number; requiredAccuracy?: number }) => Promise<PhoneFix | null>
  getCurrentPositionAsync: (options: { accuracy: number }) => Promise<PhoneFix>
  watchPositionAsync: (options: WatchOptions, callback: (fix: PhoneFix) => void) => Promise<{ remove: () => void }>
  startLocationUpdatesAsync: (taskName: string, options: TaskOptions) => Promise<void>
  stopLocationUpdatesAsync: (taskName: string) => Promise<void>
  hasStartedLocationUpdatesAsync: (taskName: string) => Promise<boolean>
}

type WatchOptions = { accuracy: number; timeInterval: number; distanceInterval: number }

type TaskOptions = WatchOptions & {
  showsBackgroundLocationIndicator: boolean
  pausesUpdatesAutomatically: boolean
  activityType: number
  foregroundService: { notificationTitle: string; notificationBody: string; notificationColor: string; killServiceOnDestroy: boolean }
}

/** The fixes the background task hands on (position-task.ts). */
export type PositionFeed = { subscribe: (listener: (fix: PhoneFix) => void) => () => void }

/** expo-location's `Accuracy.High`: within ten metres, the kerb a stop is at. */
const HIGH_ACCURACY = 4
/** expo-location's `ActivityType.AutomotiveNavigation`: a vehicle on a road. */
const AUTOMOTIVE = 2

/**
 * How often the phone is asked. Every ten seconds and wherever it is: the
 * recorder keeps one fix in thirty seconds and a standing vehicle's every two
 * minutes (`POSITION_RULES`), so no distance filter may withhold the fix that
 * says the vehicle is still there.
 */
export const WATCH_OPTIONS: WatchOptions = { accuracy: HIGH_ACCURACY, timeInterval: 10_000, distanceInterval: 0 }

export const RECORDING_NOTICE = { title: "Waste Driver", body: "Sharing this route's position with the office." } as const

export type PhoneGeolocationOptions = {
  location: PhoneLocation
  feed: PositionFeed
  /** The background task's name, as position-task.ts defined it. */
  taskName: string
  /** The notification's colour on Android: the theme's accent. */
  notificationColor: string
  now?: () => number
  log?: (message: string, cause?: unknown) => void
}

export type PhoneGeolocation = Pick<Geolocation, "getCurrentPosition" | "watchPosition" | "clearWatch"> & {
  /** The app is in front again: a watch the system would only run in the foreground is tried as the background task once more. */
  resume: () => void
  /** Whether the driver has refused the app their position for good: only the phone's settings change it now. */
  refused: () => Promise<boolean>
  /** Settles once the watch stands as its watchers want it: a test's seam. */
  settled: () => Promise<void>
}

/** A phone's fix as the browser's `GeolocationPosition`; an accuracy the phone did not give is no accuracy at all, never a perfect one. */
export function positionOf({ coords, timestamp }: PhoneFix): GeolocationPosition {
  return {
    coords: { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy ?? Number.POSITIVE_INFINITY, speed: coords.speed, heading: coords.heading, altitude: null, altitudeAccuracy: null },
    timestamp,
  } as GeolocationPosition
}

const refusal = (message: string): GeolocationPositionError => ({ code: 1, message, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }) as GeolocationPositionError

/** The oldest fix a lookup answers from without asking the phone again: the bound a command's own position takes (`LOCATION_RULES.maximumAgeMs`). */
const RECENT_MS = 60_000

export function createPhoneGeolocation({ location, feed, taskName, notificationColor, now = Date.now, log = console.warn }: PhoneGeolocationOptions): PhoneGeolocation {
  const watches = new Map<number, PositionCallback>()
  let nextWatch = 1
  /** How the phone is watched now: by the background task, in the foreground alone, or not at all. */
  let mode: "task" | "foreground" | "off" = "off"
  let unsubscribe: (() => void) | null = null
  let foreground: { remove: () => void } | null = null
  /** The last fix any watch heard, which a tap's lookup may answer from. */
  let latest: PhoneFix | null = null
  /** The starts and stops, one after another: the system's calls are asynchronous and must not overtake each other. */
  let working: Promise<void> = Promise.resolve()

  /** Whether the phone may be asked, asking the driver once where they have not answered yet. */
  const permitted = async (): Promise<boolean> => {
    const held = await location.getForegroundPermissionsAsync()
    if (held.granted) return true
    if (!held.canAskAgain) return false
    return (await location.requestForegroundPermissionsAsync()).granted
  }

  /**
   * A fix as of this phone's clock. A satellite's time can run a second ahead
   * of a phone's own, and a reading from ahead of the clock is one the
   * recorder drops and the door refuses: taken it was, and no later than now.
   */
  const timed = (fix: PhoneFix): PhoneFix => (fix.timestamp > now() ? { ...fix, timestamp: now() } : fix)

  const heard = (reading: PhoneFix) => {
    const fix = timed(reading)
    latest = fix
    const position = positionOf(fix)
    for (const success of [...watches.values()]) success(position)
  }

  const stopTask = async () => {
    unsubscribe?.()
    unsubscribe = null
    try {
      if (await location.hasStartedLocationUpdatesAsync(taskName)) await location.stopLocationUpdatesAsync(taskName)
    } catch (error) {
      log("the position task could not be stopped", error)
    }
  }

  const stopForeground = () => {
    foreground?.remove()
    foreground = null
  }

  const startTask = async (): Promise<boolean> => {
    try {
      await location.startLocationUpdatesAsync(taskName, {
        ...WATCH_OPTIONS,
        showsBackgroundLocationIndicator: true,
        pausesUpdatesAutomatically: false,
        activityType: AUTOMOTIVE,
        // The service ends with the app: a fix heard with no app to queue it would go nowhere.
        foregroundService: { notificationTitle: RECORDING_NOTICE.title, notificationBody: RECORDING_NOTICE.body, notificationColor, killServiceOnDestroy: true },
      })
      unsubscribe = feed.subscribe(heard)
      return true
    } catch (error) {
      log("the position task could not be started; positions are recorded while the app is open", error)
      return false
    }
  }

  /** Makes the watch stand as its watchers want it: the task where the system starts it, else the foreground's, or nothing with no watcher or no permission. */
  const reconcile = (retryTask = false): Promise<void> => {
    working = working.then(async () => {
      const wanted = watches.size > 0
      if (!wanted) {
        if (mode === "task") await stopTask()
        stopForeground()
        mode = "off"
        return
      }
      if (mode === "task" || (mode === "foreground" && !retryTask)) return
      let granted = false
      try {
        granted = await permitted()
      } catch (error) {
        log("the location permission could not be read", error)
      }
      if (!granted || watches.size === 0) return
      if (await startTask()) {
        stopForeground()
        mode = "task"
      } else if (mode === "off") {
        try {
          foreground = await location.watchPositionAsync(WATCH_OPTIONS, heard)
          mode = "foreground"
        } catch (error) {
          log("the phone's position could not be watched", error)
        }
      }
      // The last watcher left while the system was starting: nothing is left running.
      if (watches.size === 0) {
        if (mode === "task") await stopTask()
        stopForeground()
        mode = "off"
      }
    })
    return working
  }

  // A task the last run left behind — the app was closed, or updated, with a route recording — is started again by the
  // system with the process, notice and all, and nothing here would be following it: it is stopped before anything else,
  // and a session still open starts it again as its route is read.
  working = working.then(async () => {
    if (watches.size === 0) await stopTask()
  })

  return {
    getCurrentPosition: (success, error) => {
      void (async () => {
        try {
          if (!(await permitted())) {
            error?.(refusal("The location permission is not granted"))
            return
          }
          // The fix the recording just heard is the phone's newest; the controller judges its accuracy.
          const heardLately = latest !== null && now() - latest.timestamp <= RECENT_MS ? latest : null
          const fix = heardLately ?? (await location.getLastKnownPositionAsync({ maxAge: RECENT_MS, requiredAccuracy: 100 })) ?? (await location.getCurrentPositionAsync({ accuracy: HIGH_ACCURACY }))
          success(positionOf(timed(fix)))
        } catch (cause) {
          error?.({ ...refusal(cause instanceof Error ? cause.message : "The phone gave no position"), code: 2 } as GeolocationPositionError)
        }
      })()
    },
    watchPosition: (success) => {
      const id = nextWatch++
      watches.set(id, success)
      void reconcile()
      return id
    },
    clearWatch: (id) => {
      if (!watches.delete(id)) return
      if (watches.size === 0) latest = null
      void reconcile()
    },
    resume: () => {
      if (watches.size > 0 && mode !== "task") void reconcile(true)
    },
    refused: async () => {
      try {
        const held = await location.getForegroundPermissionsAsync()
        return !held.granted && !held.canAskAgain
      } catch {
        return false
      }
    },
    settled: () => working,
  }
}
