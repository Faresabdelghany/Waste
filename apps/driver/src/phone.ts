// The phone the app runs on (ADR-0014): the one place the native modules are
// named and handed to the rules that are tested without them — the session
// over the system's keystore, the controller (@waste/driver-app/driver-app)
// and the messages over their SQLite stores, the system's location service and its
// randomness. One of each for the app's life, made on first use: a phone has
// one app, one queue and one drain.
import { nativeApplicationVersion, nativeBuildVersion } from "expo-application"
import * as Location from "expo-location"
import * as SecureStore from "expo-secure-store"
import { PermissionsAndroid, Platform } from "react-native"

import { BROWSER_TIMERS } from "@waste/client/timers"
import { createDriverApp } from "@waste/driver-app/driver-app"
import { createMessageOutbox } from "@waste/driver-app/message-outbox"

import { API_CONFIG, AUTH_CONFIG } from "./config"
import { appVersionOf } from "./device/app-version"
import { createPhoneGeolocation, type PhoneLocation } from "./device/geolocation"
import { POSITION_TASK, positionFeed } from "./device/position-task"
import { mintDeviceId, phoneRandom } from "./device/random"
import { createSessionKeeper } from "./device/session-keeper"
import { createDriverSession } from "./session"
import { COMMAND_QUEUE_FILE, openCommandQueue } from "./storage/command-queue"
import { MESSAGE_OUTBOX_FILE, openMessageOutbox } from "./storage/message-outbox"
import { openSql } from "./storage/open"
import { openReadSnapshot, READ_SNAPSHOT_FILE } from "./storage/read-snapshot"
import { ACCENT } from "./ui/theme"
import { wirePhone, type Phone, type PhoneWiring } from "./wiring"

/**
 * Android shows a foreground service's notice only to an app allowed to post
 * notifications (13 and later), so the driver is asked once, before the first
 * recording; the recording runs whatever they answer.
 */
const location: PhoneLocation = {
  getForegroundPermissionsAsync: Location.getForegroundPermissionsAsync,
  requestForegroundPermissionsAsync: Location.requestForegroundPermissionsAsync,
  getLastKnownPositionAsync: Location.getLastKnownPositionAsync,
  getCurrentPositionAsync: Location.getCurrentPositionAsync,
  watchPositionAsync: Location.watchPositionAsync,
  startLocationUpdatesAsync: async (taskName, options) => {
    if (Platform.OS === "android" && Number(Platform.Version) >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => undefined)
    }
    await Location.startLocationUpdatesAsync(taskName, options)
  },
  stopLocationUpdatesAsync: Location.stopLocationUpdatesAsync,
  hasStartedLocationUpdatesAsync: Location.hasStartedLocationUpdatesAsync,
}

/**
 * The keystore as the session is kept in it. On iOS it is readable and
 * writable once the phone has been unlocked since it was turned on, and never
 * leaves this phone: a route records with the screen locked, the token is
 * renewed there, and under the default ("while unlocked") the renewed session
 * could not be written — the next launch would spend a refresh token Auth has
 * already seen, and the driver would be signed out mid-route. Android's
 * keystore has no such state.
 */
const KEPT = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY } as const
const keystore = {
  getItemAsync: (key: string) => SecureStore.getItemAsync(key, KEPT),
  setItemAsync: (key: string, value: string) => SecureStore.setItemAsync(key, value, KEPT),
  deleteItemAsync: (key: string) => SecureStore.deleteItemAsync(key, KEPT),
}

export type ThisPhone = Phone & { wiring: PhoneWiring }

let made: ThisPhone | null = null

export function thisPhone(): ThisPhone {
  if (made !== null) return made
  const geolocation = createPhoneGeolocation({ location, feed: positionFeed, taskName: POSITION_TASK, notificationColor: ACCENT })
  const session = createDriverSession({ api: API_CONFIG, auth: AUTH_CONFIG, keeper: createSessionKeeper(keystore) })
  const app = createDriverApp({
    openQueue: async () => openCommandQueue(await openSql(COMMAND_QUEUE_FILE), { mintDeviceId }),
    openSnapshot: async () => openReadSnapshot(await openSql(READ_SNAPSHOT_FILE)),
    geolocation,
    fill: phoneRandom,
    mintDeviceId,
    appVersion: appVersionOf(nativeApplicationVersion, nativeBuildVersion),
  })
  const messages = createMessageOutbox({ openStore: async () => openMessageOutbox(await openSql(MESSAGE_OUTBOX_FILE)), fill: phoneRandom })
  const phone: Phone = { session, app, messages, resumePositions: geolocation.resume, positionRefused: geolocation.refused }
  made = { ...phone, wiring: wirePhone(phone, BROWSER_TIMERS) }
  return made
}
