// The driver's words to the office that the server has not taken yet (O24 of
// #290): written to the phone's disk as Send is pressed, kept there through
// the app being closed, and sent from whatever screen shows, in the order
// they were written, each under the id it was first given, so one whose
// answer was lost is the same message and never a second.
//
// It goes by the Command Queue's rules (driver-app.ts) and is apart from it:
// a message is no command, and one refused holds no stop back. Out of reach,
// it is tried again every `DRAIN_RETRY_MS`, on the network's return and on a
// new token. A message the server would not take stays too, with the
// server's sentence, until the driver sends something in its place or
// dismisses it. Each is its login's alone: a phone handed to another driver
// neither shows nor sends the last one's.
import type { RouteMessage } from "@waste/contracts/route-messages"

import { createExternalStore, type ExternalStore } from "@waste/client/external-store"
import { problemOfError, problemSentence } from "@waste/client/problem"
import { BROWSER_TIMERS, type Timers } from "@waste/client/timers"

import { createCommandIds } from "./commands"
import { DRAIN_RETRY_MS, REQUEST_TIMEOUT_MS, type DriverSession } from "./driver-app"
import { callWithin, outOfReach } from "./reads"
import { sendDriverRouteMessage } from "./route-messages"

export type UnsentMessage = {
  id: string
  /** Whose words they are: the login that wrote them. */
  owner: string
  routeId: string
  /** The route's code, to name it by once the door no longer answers for it. */
  route: string
  text: string
  /** Why the server would not take it; null while it is still to be sent. */
  refused: string | null
}

export type MessageOutboxStore = {
  /** Every message kept, in the order of their ids, which is the order they were written in. */
  list: () => Promise<UnsentMessage[]>
  /** Writes a message, or rewrites the one with its id. */
  put: (message: UnsentMessage) => Promise<void>
  remove: (id: string) => Promise<void>
  close: () => void
}

export type MessageOutboxState = {
  /** The signed-in login's messages the server has not taken, oldest first. */
  unsent: readonly UnsentMessage[]
  /** The last try met no server, or there is no token to try with. */
  unreachable: boolean
  /** Each route's message last taken, as the server answered it: the thread has it before it is next read. */
  sent: Readonly<Record<string, RouteMessage>>
}

const EMPTY: MessageOutboxState = { unsent: [], unreachable: false, sent: {} }

export type MessageOutboxOptions = {
  /** The messages' storage; a failure to open it leaves them in this run's memory. */
  openStore: () => Promise<MessageOutboxStore>
  now?: () => number
  fill?: (bytes: Uint8Array) => Uint8Array
  timers?: Timers
  log?: (message: string, cause?: unknown) => void
}

export type MessageOutbox = {
  readonly store: ExternalStore<MessageOutboxState>
  setSession: (session: DriverSession | null) => void
  /** Reads what the last run left and sends it. */
  load: () => Promise<void>
  /** Keeps the words and sends them, in place of the route's refused ones; the same words again are the same message. Settles once they are kept. */
  send: (route: { id: string; label: string }, text: string) => Promise<void>
  /** Tries again now. */
  drain: () => Promise<void>
  /** Lets a refused message go. */
  dismiss: (id: string) => Promise<void>
  dispose: () => void
}

export function createMessageOutbox({ openStore, now = Date.now, fill, timers = BROWSER_TIMERS, log = console.warn }: MessageOutboxOptions): MessageOutbox {
  const store = createExternalStore<MessageOutboxState>(EMPTY)
  let session: DriverSession | null = null
  let kept: MessageOutboxStore | null = null
  let opening: Promise<void> | null = null
  let nextId: () => string = () => {
    throw new Error("the messages are not open")
  }
  /** Every login's, in the order they were written. */
  let messages: UnsentMessage[] = []
  let draining = false
  let again = false
  let retryTimer: unknown = null
  let disposed = false

  const mine = () => messages.filter((message) => message.owner === session?.who)
  const nextToSend = () => mine().find((message) => message.refused === null)
  const publish = (change: Partial<MessageOutboxState> = {}) => store.set((state) => ({ ...state, ...change, unsent: mine() }))

  const persist = async (message: UnsentMessage) => {
    try {
      await kept?.put(message)
    } catch (error) {
      log("a message could not be written to the phone; it stays in this run's memory", error)
    }
  }
  const forget = async (id: string) => {
    try {
      await kept?.remove(id)
    } catch (error) {
      log("a message could not be removed from the phone; the server knows it by its id", error)
    }
  }

  const open = (): Promise<void> =>
    (opening ??= (async () => {
      try {
        kept = await openStore()
        messages = await kept.list()
      } catch (error) {
        log("the unsent messages could not be read; this run keeps its own in memory", error)
      }
      nextId = createCommandIds({ now, ...(fill === undefined ? {} : { fill }), after: messages.at(-1)?.id })
      // What the last run left had met no server: it is not on its way until one answers.
      publish({ unreachable: nextToSend() !== undefined })
    })())

  /** Sends the oldest message still to go; whether the next may follow it. */
  const sendNext = async (): Promise<boolean> => {
    const message = nextToSend()
    if (message === undefined) return false
    const client = session?.client
    if (!client) {
      publish({ unreachable: true })
      return false
    }
    let sent: RouteMessage
    try {
      sent = await callWithin(timers, client, (under) => sendDriverRouteMessage(under, message.routeId, { id: message.id, body: message.text }), REQUEST_TIMEOUT_MS)
    } catch (error) {
      const problem = problemOfError(error)
      // Another driver's phone by now: the message waits for the one who wrote it.
      if (session?.who !== message.owner) return true
      // A 401 waits for the session's new token, as a tap does.
      if (outOfReach(problem.status) || problem.status === 401) {
        publish({ unreachable: true })
        return false
      }
      const refused: UnsentMessage = { ...message, refused: problemSentence(problem) }
      messages = messages.map((candidate) => (candidate.id === message.id ? refused : candidate))
      publish({ unreachable: false })
      await persist(refused)
      return true
    }
    messages = messages.filter((candidate) => candidate.id !== message.id)
    if (session?.who === message.owner) publish({ unreachable: false, sent: { ...store.getSnapshot().sent, [message.routeId]: sent } })
    await forget(message.id)
    return true
  }

  const scheduleRetry = () => {
    if (retryTimer !== null) timers.clear(retryTimer)
    retryTimer = null
    if (disposed || nextToSend() === undefined) return
    retryTimer = timers.set(() => {
      retryTimer = null
      void drain()
    }, DRAIN_RETRY_MS)
  }

  const drain = async (): Promise<void> => {
    if (disposed) return
    if (draining) {
      again = true
      return
    }
    draining = true
    try {
      await open()
      do {
        again = false
        while (!disposed && (await sendNext())) continue
      } while (again && !disposed)
    } finally {
      draining = false
      scheduleRetry()
    }
  }

  return {
    store,
    setSession: (next) => {
      const before = session
      session = next
      if (before?.who !== next?.who) store.set({ ...EMPTY, unsent: mine(), unreachable: nextToSend() !== undefined })
      if (opening !== null && next?.client && next.client !== before?.client) void drain()
    },
    load: drain,
    send: async (route, words) => {
      const owner = session?.who
      if (owner === undefined) throw new Error("Nobody is signed in")
      await open()
      const text = words.trim()
      const refused = mine().filter((message) => message.routeId === route.id && message.refused !== null)
      const same = refused.find((message) => message.text === text)
      const message: UnsentMessage = { id: same?.id ?? nextId(), owner, routeId: route.id, route: route.label, text, refused: null }
      const replaced = new Set(refused.map((candidate) => candidate.id))
      messages = [...messages.filter((candidate) => !replaced.has(candidate.id)), message]
      publish()
      // The new words are on the disk before the old ones leave it.
      await persist(message)
      for (const id of replaced) if (id !== message.id) await forget(id)
      void drain()
    },
    drain,
    dismiss: async (id) => {
      messages = messages.filter((message) => message.id !== id)
      publish()
      await forget(id)
    },
    dispose: () => {
      disposed = true
      if (retryTimer !== null) timers.clear(retryTimer)
      retryTimer = null
      kept?.close()
    },
  }
}
