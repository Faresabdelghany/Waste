// The fixes the system delivers while a route records, handed on to whoever
// listens (ADR-0014): the phone's geolocation (geolocation.ts), and through
// it the controller's recorder, which decides what is kept. With nobody
// listening — the system delivered a fix to an app whose screens are gone —
// the fix is dropped: nothing is recorded that no open session asked for.
// The task that receives the deliveries is position-task.ts.
import type { PhoneFix, PositionFeed } from "./geolocation"

/** The fixes of one delivery, oldest first: the system may hand over several at once after a pause. */
export function fixesOf(data: unknown): PhoneFix[] {
  const locations = (data as { locations?: unknown } | null | undefined)?.locations
  if (!Array.isArray(locations)) return []
  return (locations as Array<PhoneFix | null | undefined>)
    .filter((fix): fix is PhoneFix => typeof fix?.timestamp === "number" && typeof fix.coords?.latitude === "number" && typeof fix.coords.longitude === "number")
    .sort((a, b) => a.timestamp - b.timestamp)
}

export type PositionDeliveries = {
  feed: PositionFeed
  /** One delivery from the system: its data, and its error where it failed. */
  deliver: (data: unknown, error: unknown) => void
}

export function createPositionDeliveries(): PositionDeliveries {
  const listeners = new Set<(fix: PhoneFix) => void>()
  return {
    feed: {
      subscribe: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    },
    deliver: (data, error) => {
      if (error != null) return
      for (const fix of fixesOf(data)) for (const listener of [...listeners]) listener(fix)
    },
  }
}
