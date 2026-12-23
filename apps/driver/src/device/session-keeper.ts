// Where the phone keeps who is signed in (ADR-0014): the system's keystore —
// the Keychain on iOS, the Keystore-backed store on Android — through
// expo-secure-store, never a file the app's backup or another app could read.
// The access token and the rest are kept under two keys, since a token is a
// kilobyte or more and the Keychain takes a value of about two; the rest
// names the access token it goes with, so a write cut short between the two
// reads as no session rather than as one token under another's refresh.
import type { ApiSession } from "@waste/client/auth"

import type { SessionKeeper } from "../session"

/** What this asks of expo-secure-store. */
export type SecureStore = {
  getItemAsync: (key: string) => Promise<string | null>
  setItemAsync: (key: string, value: string) => Promise<void>
  deleteItemAsync: (key: string) => Promise<void>
}

export const SESSION_KEYS = { access: "waste.driver.session.access", rest: "waste.driver.session.rest" } as const

type Rest = Omit<ApiSession, "accessToken"> & { accessTail: string }

/** The token's last characters: enough to tell which token the rest was written beside, and nothing a reader could use. */
const tailOf = (token: string): string => token.slice(-16)

function restOf(text: string | null): Rest | null {
  if (text === null) return null
  try {
    const value = JSON.parse(text) as Partial<Rest> | null
    if (typeof value !== "object" || value === null) return null
    const { refreshToken, expiresAt, email, userId, accessTail } = value
    if (typeof expiresAt !== "number" || typeof accessTail !== "string") return null
    if (refreshToken !== null && typeof refreshToken !== "string") return null
    if ((email !== null && typeof email !== "string") || (userId !== null && typeof userId !== "string")) return null
    return { refreshToken, expiresAt, email, userId, accessTail }
  } catch {
    return null
  }
}

export function createSessionKeeper(store: SecureStore): SessionKeeper {
  return {
    read: async () => {
      const [accessToken, rest] = [await store.getItemAsync(SESSION_KEYS.access), restOf(await store.getItemAsync(SESSION_KEYS.rest))]
      if (accessToken === null || rest === null || rest.accessTail !== tailOf(accessToken)) return null
      const { accessTail: _tail, ...session } = rest
      return { accessToken, ...session }
    },
    write: async (session) => {
      // The rest goes first either way: gone, nothing is read; written for a token not yet there, nothing is read until it is.
      if (session === null) {
        await store.deleteItemAsync(SESSION_KEYS.rest)
        await store.deleteItemAsync(SESSION_KEYS.access)
        return
      }
      const { accessToken, ...rest } = session
      await store.setItemAsync(SESSION_KEYS.rest, JSON.stringify({ ...rest, accessTail: tailOf(accessToken) } satisfies Rest))
      await store.setItemAsync(SESSION_KEYS.access, accessToken)
    },
  }
}
