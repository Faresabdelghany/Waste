// What ties the phone's session to the Driver App's controller (ADR-0014),
// apart from React: the web's provider does this in effects over the office's
// session store;
// a phone has one app and one session, so it is said once, here, and tested
// without a screen.
//
//   the session  — the controller, and the messages beside it, are handed
//                  the signed-in person and the client for their token whenever either changes: a sign-in,
//                  a refresh, a token run out with no signal to refresh it
//                  (who is known, no client: taps are kept, nothing is sent);
//   the clock    — the token is looked at every half minute and refreshed
//                  when it is about to run out, since a route outlasts it;
//   waking       — the app in front again, or the network back: the token is
//                  refreshed if due, the controller told the server may be in
//                  reach, and the positions' background task tried again;
//   the route    — the route this driver's session is open on is watched for
//                  as long as it is open, whatever screen shows, so its
//                  positions are recorded from the start screen and with the
//                  app behind another, not only on the route's own screen;
//   signing out  — the phone forgets the last driver's day before the
//                  session goes (O25 of #290).
import { whoOf } from "@waste/client/auth"
import type { Timers } from "@waste/client/timers"
import type { DriverAppController } from "@waste/driver-app/driver-app"
import type { MessageOutbox } from "@waste/driver-app/message-outbox"

import type { DriverSessionController } from "./session"

export type Phone = {
  session: DriverSessionController
  app: DriverAppController
  /** The driver's words to the office, kept until the server takes them. */
  messages: MessageOutbox
  /** The app is in front again: what the phone's geolocation makes of it (geolocation.ts). Null where the phone gives no position. */
  resumePositions: (() => void) | null
  /** Whether the phone's settings keep the position from the app (geolocation.ts). Null where the phone gives no position. */
  positionRefused: (() => Promise<boolean>) | null
}

export type PhoneWiring = {
  /** Opens the kept session, loads the controller and keeps the two in step; a second call is the first. Answers what stops it. */
  start: () => () => void
  /** The app came to the front, or the network came back. Settles once the controller has been told. */
  woke: () => Promise<void>
  /** Forgets the driver's day on this phone, then signs out. */
  signOut: () => Promise<void>
}

/** How often the token is looked at: well inside the minute before its end at which it is refreshed. */
export const TOKEN_CHECK_MS = 30_000

/** How long the first read waits on a token being renewed before it goes ahead on the kept copy. */
export const LOAD_WAIT_MS = 3_000

export function wirePhone({ session, app, messages, resumePositions }: Phone, timers: Timers): PhoneWiring {
  /** What the controller was last handed, so it is handed a session only when one changed. */
  let handed: string | null | undefined
  let stop: (() => void) | null = null
  let following: { routeId: string; release: () => void } | null = null

  const hand = () => {
    const { session: open, opened } = session.store.getSnapshot()
    if (!opened) return
    const client = open === null ? null : session.client()
    const key = open === null ? null : `${whoOf(open)}\n${open.accessToken}\n${client === null ? "no client" : "client"}`
    if (key === handed) return
    handed = key
    const driver = open === null ? null : { who: whoOf(open), client }
    app.setSession(driver)
    messages.setSession(driver)
  }

  const check = async () => {
    await session.refreshIfDue()
    hand()
  }

  /** Watches the route the driver's own session is open on, and no other. */
  const follow = () => {
    const open = app.store.getSnapshot().me?.openSession ?? null
    const routeId = open !== null && open.endedAt === null ? open.routeId : null
    if (routeId === (following?.routeId ?? null)) return
    following?.release()
    following = routeId === null ? null : { routeId, release: app.watchRoute(routeId) }
  }

  return {
    start: () => {
      if (stop !== null) return stop
      let stopped = false
      let timer: unknown = null
      const tick = () => {
        timer = timers.set(() => {
          void check().finally(() => {
            if (!stopped) tick()
          })
        }, TOKEN_CHECK_MS)
      }
      const unsubscribeSession = session.store.subscribe(hand)
      const unsubscribeApp = app.store.subscribe(follow)
      void session
        .open()
        .then(() => {
          hand()
          // The day is read once the token has been looked at, or after a moment where Auth is slow to answer: the kept copy needs no token, and a new one is handed over when it comes.
          return new Promise<void>((resolve) => {
            const waited = timers.set(resolve, LOAD_WAIT_MS)
            void check().finally(() => {
              timers.clear(waited)
              resolve()
            })
          })
        })
        .then(() => Promise.all([app.load(), messages.load()]))
      tick()
      stop = () => {
        stopped = true
        timers.clear(timer)
        unsubscribeSession()
        unsubscribeApp()
        following?.release()
        following = null
        stop = null
      }
      return stop
    },
    woke: async () => {
      await check()
      resumePositions?.()
      app.online()
      void messages.drain()
    },
    signOut: async () => {
      // The day is forgotten first: once the session is gone the controller no longer knows whose it was.
      await app.forgetReads().catch(() => undefined)
      await session.signOut()
    },
  }
}
