// A route's messages on the Driver App (O24 of #290, ADR-0014): the thread
// with the office, oldest first, read when the route's screen opens, every
// 30 s while it shows, and after each send — by the route's screen
// (`useRouteThread`), which says when the office has written — and the page
// it is read and answered on. The driver's word is on the phone's disk from
// the press and stands in the thread as not sent until the server takes it,
// whatever screen shows by then and whether or not the app was closed
// meanwhile (@waste/driver-app/message-outbox). One the server would not take
// goes back to the box, and is kept until it is sent anew or dismissed. The
// reading rules are @waste/driver-app/route-messages's. The client is the session's
// at the moment of each call: a token run out with no signal to refresh it
// gives none, which reads as a request that never reached the server.
import { useEffect, useRef, useState, type ComponentRef } from "react"
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from "react-native"
import { ChatText, PaperPlaneRight } from "phosphor-react-native"

import { UNREACHABLE_STATUS, type ApiClient } from "@waste/client/client"
import { ApiProblem, problemOfError, problemSentence, unansweredProblem } from "@waste/client/problem"
import type { RouteMessage } from "@waste/contracts/route-messages"
import { authorLine, MESSAGE_SAVED, messageDays, readDriverRouteMessages, sendable, sentAt, writtenAt } from "@waste/driver-app/route-messages"

import { useMessageOutbox, useSession, useSessionState } from "../providers/phone-provider"
import { MessageField } from "../ui/form"
import { Empty, Notice, Page, SyncBar, Txt, WaitingIcon } from "../ui/kit"
import { pressedStyle } from "../ui/motion"
import { radius, space, useFoot, useTheme } from "../ui/theme"

const THREAD_POLL_MS = 30_000

/** A call made with the session's client, or, with none, refused as the client refuses a request that never reached the API. */
const withClient = <Answer,>(client: ApiClient | null, call: (client: ApiClient) => Promise<Answer>): Promise<Answer> =>
  client === null ? Promise.reject(new ApiProblem(unansweredProblem(UNREACHABLE_STATUS))) : call(client)

export type RouteThread = {
  /** The thread as last read, null until then. */
  messages: RouteMessage[] | null
  /** Why the last read came to nothing. */
  problem: string | null
  /** The driver's word the server has not taken yet, and whether it is on its way or waits for a connection. */
  unsent: { id: string; text: string; waits: boolean } | null
  /** What stands in the driver's box: what they type, or the words the server refused. */
  draft: string
  setDraft: (text: string) => void
  /** Why the server would not take a message, and its words where others stand in the box. */
  refused: { sentence: string; text: string | null } | null
  dismiss: () => void
  /** Reads the thread again, and sends what is unsent. */
  retry: () => void
  /** Sends the box's words: they leave it for the thread, where they stand until the server has them. */
  send: () => void
}

/** The route's thread, kept read for as long as the screen that asks for it is shown. */
export function useRouteThread(route: { id: string; label: string }): RouteThread {
  const { client: clientOf } = useSession()
  // The session itself: a sign-in or a refresh reads the thread again.
  const { session } = useSessionState()
  const outbox = useMessageOutbox()
  const { state, drain } = outbox
  const [read, setRead] = useState<RouteMessage[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const [reading, setReading] = useState(0)

  const mine = state.unsent.filter((message) => message.routeId === route.id)
  const unsent = mine.find((message) => message.refused === null)
  const refused = mine.findLast((message) => message.refused !== null)
  const sent = state.sent[route.id]
  const draft = typed ?? refused?.text ?? ""

  // Read again once a message is taken, too.
  const sentId = sent?.id
  useEffect(() => {
    let current = true
    withClient(session === null ? null : clientOf(), (client) => readDriverRouteMessages(client, route.id)).then(
      (answer) => {
        if (!current) return
        setRead(answer)
        setProblem(null)
        // The server is in reach: what waited for it need not wait for the next try.
        void drain()
      },
      (error: unknown) => current && setProblem(problemSentence(problemOfError(error))),
    )
    return () => {
      current = false
    }
  }, [clientOf, session, route.id, reading, sentId, drain])
  useEffect(() => {
    const timer = setInterval(() => setReading((count) => count + 1), THREAD_POLL_MS)
    return () => clearInterval(timer)
  }, [])

  return {
    messages: read === null || sent === undefined || read.some((message) => message.id === sent.id) ? read : [...read, sent],
    problem,
    unsent: unsent === undefined ? null : { id: unsent.id, text: unsent.text, waits: state.unreachable },
    draft,
    setDraft: setTyped,
    refused: refused === undefined || refused.refused === null ? null : { sentence: refused.refused, text: draft.trim() === refused.text ? null : refused.text },
    dismiss: () => {
      // The words stay in the box, now the driver's to change or clear.
      setTyped(draft)
      if (refused !== undefined) void outbox.dismiss(refused.id)
    },
    retry: () => {
      setReading((count) => count + 1)
      void drain()
    },
    send: () => {
      setTyped(null)
      // The field lets go of the keyboard. One that kept the focus would be handed it back as any page above closed.
      Keyboard.dismiss()
      void outbox.send(route, draft)
    },
  }
}

/** The thread and the driver's box. `timeZone` is the route's project's clock, which each message's time is told on (#781). */
export function MessagesPage({ route, timeZone, thread, onClose }: { route: string; timeZone: string | undefined; thread: RouteThread; onClose: () => void }) {
  const theme = useTheme()
  const foot = useFoot()
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const { messages, problem, unsent, draft, refused } = thread
  const empty = messages !== null && messages.length === 0 && unsent === null
  // One at a time, so the office reads them in the order they were written.
  const ready = sendable(draft) && unsent === null

  return (
    <Page
      title="Messages"
      sub={`With the office, ${route}`}
      fixed
      onClose={onClose}
      foot={
        <View style={[styles.compose, { paddingBottom: foot }]}>
          <MessageField label="Write to the office" value={draft} onChangeText={thread.setDraft} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send to the office"
            accessibilityState={{ disabled: !ready, busy: unsent !== null && !unsent.waits }}
            disabled={!ready}
            onPress={thread.send}
            style={({ pressed }) => [styles.send, { backgroundColor: !ready ? theme.well : pressed ? theme.accentPress : theme.accent }, pressedStyle(pressed)]}
          >
            <PaperPlaneRight size={26} color={ready ? theme.onAccent : theme.inkSoft} weight="bold" />
          </Pressable>
        </View>
      }
    >
      {unsent?.waits === true ? (
        <SyncBar on="page" state="offline" title="No connection" action={{ label: "Retry", onPress: thread.retry }}>
          {MESSAGE_SAVED}
        </SyncBar>
      ) : problem === null ? null : (
        <SyncBar on="page" state="offline" title="The messages could not be read" action={{ label: "Retry", onPress: thread.retry }}>
          {problem}
        </SyncBar>
      )}
      {refused === null ? null : (
        <Notice title={`Not sent: ${refused.sentence}`} onDismiss={thread.dismiss}>
          {refused.text ?? undefined}
        </Notice>
      )}
      {empty ? (
        <Empty icon={ChatText} title="No messages yet">
          <Txt tone="soft">Write to the office about this route. The answer comes here.</Txt>
        </Empty>
      ) : messages === null && unsent === null ? (
        problem === null ? <Txt tone="soft">Reading the messages…</Txt> : null
      ) : (
        // It opens at its end and stays there as it grows: the last word is what the driver came for.
        <ScrollView ref={list} style={styles.fill} contentContainerStyle={styles.thread} keyboardDismissMode="on-drag" onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })} onLayout={() => list.current?.scrollToEnd({ animated: false })}>
          {messageDays(messages ?? [], timeZone).map((day) => (
            <View key={day.day} accessibilityRole="list" accessibilityLabel={day.label} style={styles.day}>
              <Txt variant="meta" tone="soft" center>
                {day.label}
              </Txt>
              {day.messages.map((message) => (
                <Bubble key={message.id} id={message.id} mine={message.author === "driver"} author={authorLine(message)} time={sentAt(message, timeZone)}>
                  {message.body}
                </Bubble>
              ))}
            </View>
          ))}
          {unsent === null ? null : (
            <Bubble id={unsent.id} mine author={authorLine({ author: "driver", senderName: "" })} time={writtenAt(unsent, timeZone)} waiting={unsent.waits ? "Saved on this phone" : "Sending"}>
              {unsent.text}
            </Bubble>
          )}
        </ScrollView>
      )}
    </Page>
  )
}

/** One message: who wrote it and when, then its words. One of the driver's the server has not taken says under its words where it is. */
function Bubble({ id, mine, author, time, waiting, children }: { id: string; mine: boolean; author: string; time: string; waiting?: string; children: string }) {
  const theme = useTheme()
  const ink = mine ? theme.onStrong : theme.ink
  return (
    <View testID={`message-${id}`} style={[styles.bubble, mine ? [styles.mine, { backgroundColor: theme.strong }] : [styles.theirs, { backgroundColor: theme.well }]]}>
      <View style={styles.line}>
        <Txt variant="meta" color={ink} style={styles.author}>
          {author}
        </Txt>
        <Txt variant="meta" color={ink} style={styles.time}>
          {time}
        </Txt>
      </View>
      <Txt selectable color={ink}>
        {children}
      </Txt>
      {waiting === undefined ? null : (
        <View style={styles.waiting}>
          <WaitingIcon size={18} color={ink} weight="bold" />
          <Txt variant="meta" color={ink}>
            {waiting}
          </Txt>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  thread: { flexGrow: 1, justifyContent: "flex-end", gap: space.lg },
  day: { gap: space.md },
  bubble: { maxWidth: 286, paddingTop: space.md, paddingHorizontal: space.lg, paddingBottom: 13, borderRadius: radius.control },
  mine: { alignSelf: "flex-end", borderBottomRightRadius: 6 },
  theirs: { alignSelf: "flex-start", borderBottomLeftRadius: 6 },
  line: { flexDirection: "row", gap: space.sm, marginBottom: 2 },
  author: { fontWeight: "600", flexShrink: 1 },
  time: { opacity: 0.78 },
  waiting: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  compose: { flexDirection: "row", alignItems: "flex-end", gap: space.sm, paddingTop: space.md, paddingLeft: space.xl, paddingRight: space.md },
  // Centred on a box of one line, which it is taller than.
  send: { width: 66, height: 66, marginBottom: -4, alignItems: "center", justifyContent: "center", borderRadius: radius.round },
})
