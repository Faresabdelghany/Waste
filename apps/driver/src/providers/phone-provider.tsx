// The Driver App's provider (ADR-0014): the phone's session and controller
// for every screen under it, as the web's two providers hand theirs.
// Nothing here
// decides anything: the session and the controller hold the rules, the
// wiring (wiring.ts) keeps them in step, and a screen reads their state
// through `useSyncExternalStore`. The app hands it the phone it runs on
// (phone.ts); a test hands it one of its own.
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react"
import { AppState } from "react-native"
import { addNetworkStateListener } from "expo-network"

import type { DriverAppController, DriverAppState, VehicleAt } from "@waste/driver-app/driver-app"
import type { MessageOutbox, MessageOutboxState } from "@waste/driver-app/message-outbox"

import { buzzRefused } from "../device/haptics"
import type { DriverSessionController, SessionState } from "../session"
import type { Phone, PhoneWiring } from "../wiring"

export type ProvidedPhone = Phone & { wiring: PhoneWiring }

const PhoneContext = createContext<ProvidedPhone | null>(null)

export function PhoneProvider({ phone, children }: { phone: ProvidedPhone; children: ReactNode }) {
  useEffect(() => {
    const stop = phone.wiring.start()
    const state = AppState.addEventListener("change", (next) => {
      if (next === "active") void phone.wiring.woke()
      // The driver left the app, for the maps or a locked phone: a Complete held for its Undo goes now, since the phone may stop the app's clock. Not on "inactive", which a glance at the notifications is on iOS.
      if (next === "background") phone.app.sendHeld()
    })
    // The network back is the phone's `online` event: only its coming, never its going, which the next request finds out.
    let reachable: boolean | null = null
    const network = addNetworkStateListener(({ isConnected, isInternetReachable }) => {
      const now = isConnected === true && isInternetReachable !== false
      if (now && reachable === false) void phone.wiring.woke()
      reachable = now
    })
    return () => {
      state.remove()
      network.remove()
      stop()
    }
  }, [phone])
  // A refusal is felt whatever screen it finds the driver on.
  useEffect(() => {
    let before = phone.app.store.getSnapshot()
    return phone.app.store.subscribe(() => {
      const now = phone.app.store.getSnapshot()
      const known = new Set(before.rejections.map((rejection) => rejection.commandId))
      if (now.rejections.some((rejection) => !known.has(rejection.commandId)) || (now.refused !== null && before.refused === null)) buzzRefused()
      before = now
    })
  }, [phone])
  return <PhoneContext.Provider value={phone}>{children}</PhoneContext.Provider>
}

function usePhone(): ProvidedPhone {
  const phone = useContext(PhoneContext)
  if (phone === null) throw new Error("usePhone must be used within PhoneProvider")
  return phone
}

/** The controller: reads, taps and the drain. */
export function useDriverApp(): DriverAppController {
  return usePhone().app
}

export function useDriverAppState(): DriverAppState {
  const { store } = usePhone().app
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot)
}

/** The driver's words to the office that the server has not taken yet. */
export function useMessageOutbox(): MessageOutbox & { state: MessageOutboxState } {
  const { messages } = usePhone()
  const { store } = messages
  return { ...messages, state: useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot) }
}

/** Retry, as a button does it: the reads, the taps and the messages. */
export function useRetry(): () => Promise<void> {
  const { app, messages } = usePhone()
  return async () => {
    await Promise.all([app.retry(), messages.drain()])
  }
}

/** The session, and the sign-out that forgets the driver's day first. */
export function useSession(): DriverSessionController & { signOutOfPhone: () => Promise<void> } {
  const { session, wiring } = usePhone()
  return { ...session, signOutOfPhone: wiring.signOut }
}

export function useSessionState(): SessionState {
  const { store } = usePhone().session
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot)
}

/** Where the vehicle is while a route records; null while nothing does. It moves by the second: only the map reads it. */
export function useVehicle(): VehicleAt | null {
  const { vehicle } = usePhone().app
  return useSyncExternalStore(vehicle.subscribe, vehicle.getSnapshot, vehicle.getServerSnapshot)
}

/** Whether the phone's settings keep the position from the app, asked at the moment it matters. */
export function usePositionRefused(): () => Promise<boolean> {
  const { positionRefused } = usePhone()
  return () => (positionRefused === null ? Promise.resolve(false) : positionRefused())
}
