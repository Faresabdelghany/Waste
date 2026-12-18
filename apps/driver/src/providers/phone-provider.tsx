// The Driver App's provider (ADR-0014): the phone's session and controller
// for every screen under it, as the web's two providers hand theirs
// (apps/web/components/waste/driver/driver-app-provider.tsx). Nothing here
// decides anything: the session and the controller hold the rules, the
// wiring (wiring.ts) keeps them in step, and a screen reads their state
// through `useSyncExternalStore`. The app hands it the phone it runs on
// (phone.ts); a test hands it one of its own.
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react"
import { AppState } from "react-native"
import { addNetworkStateListener } from "expo-network"

import type { DriverAppController, DriverAppState } from "@waste/driver-app/driver-app"

import type { DriverSessionController, SessionState } from "../session"
import type { Phone, PhoneWiring } from "../wiring"

export type ProvidedPhone = Phone & { wiring: PhoneWiring }

const PhoneContext = createContext<ProvidedPhone | null>(null)

export function PhoneProvider({ phone, children }: { phone: ProvidedPhone; children: ReactNode }) {
  useEffect(() => {
    const stop = phone.wiring.start()
    const state = AppState.addEventListener("change", (next) => {
      if (next === "active") void phone.wiring.woke()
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

/** The session, and the sign-out that forgets the driver's day first. */
export function useSession(): DriverSessionController & { signOutOfPhone: () => Promise<void> } {
  const { session, wiring } = usePhone()
  return { ...session, signOutOfPhone: wiring.signOut }
}

export function useSessionState(): SessionState {
  const { store } = usePhone().session
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot)
}
