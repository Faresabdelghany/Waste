// A route's messages on the Driver App's route screen (O24 of #290,
// ADR-0014), as the web's are (apps/web/components/waste/driver/
// driver-route-messages.tsx): the thread with the office, oldest first, read
// when the screen opens, every 30 s while it shows, and after each send; and
// the driver's box. A send keeps its id, minted with the phone's randomness,
// while its text is unchanged, so a send tried again after a lost answer is
// the same message, never a second. The rules are
// @waste/driver-app/route-messages's. The client is the session's at the
// moment of each call: a token run out with no signal to refresh it gives
// none, which reads as a request that never reached the server, and a
// refresh reads the thread again.
import { useEffect, useRef, useState } from "react"
import { Keyboard, StyleSheet, View } from "react-native"
import { ChatText, PaperPlaneRight } from "phosphor-react-native"

import { UNREACHABLE_STATUS, type ApiClient } from "@waste/client/client"
import { ApiProblem, problemOfError, problemSentence, unansweredProblem } from "@waste/client/problem"
import type { RouteMessage } from "@waste/contracts/route-messages"
import { authorLine, mintMessageId, readDriverRouteMessages, sendable, sendDriverRouteMessage, sentAt } from "@waste/driver-app/route-messages"

import { phoneRandom } from "../device/random"
import { useSession, useSessionState } from "../providers/phone-provider"
import { Button, Card, Field, Notice, Row, Txt, useScreenEnd } from "../ui/kit"
import { radius, space, useTheme } from "../ui/theme"

const THREAD_POLL_MS = 30_000

/** A call made with the session's client, or, with none, refused as the client refuses a request that never reached the API. */
const withClient = <Answer,>(client: ApiClient | null, call: (client: ApiClient) => Promise<Answer>): Promise<Answer> =>
  client === null ? Promise.reject(new ApiProblem(unansweredProblem(UNREACHABLE_STATUS))) : call(client)

/** `timeZone` is the route's project's clock, which each message's time is told on (#781). */
export function DriverRouteMessages({ routeId, timeZone }: { routeId: string; timeZone: string | undefined }) {
  const theme = useTheme()
  const holdEnd = useScreenEnd()
  const { client: clientOf } = useSession()
  // The session itself: a sign-in or a refresh reads the thread again, as the web's client does.
  const { session } = useSessionState()
  const [thread, setThread] = useState<RouteMessage[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [reading, setReading] = useState(0)
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  // The send in flight or last refused: its id is kept while its text is.
  const pending = useRef<{ id: string; text: string } | null>(null)

  useEffect(() => {
    let current = true
    withClient(session === null ? null : clientOf(), (client) => readDriverRouteMessages(client, routeId)).then(
      (messages) => {
        if (!current) return
        setThread(messages)
        setProblem(null)
      },
      (error: unknown) => current && setProblem(problemSentence(problemOfError(error))),
    )
    return () => {
      current = false
    }
  }, [clientOf, session, routeId, reading])
  useEffect(() => {
    const timer = setInterval(() => setReading((count) => count + 1), THREAD_POLL_MS)
    return () => clearInterval(timer)
  }, [])

  const send = () => {
    if (!sendable(text)) return
    const id = pending.current?.text === text ? pending.current.id : mintMessageId(Date.now(), phoneRandom)
    pending.current = { id, text }
    setSending(true)
    withClient(clientOf(), (client) => sendDriverRouteMessage(client, routeId, { id, body: text }))
      .then(
        () => {
          pending.current = null
          setText("")
          // Sent: the field lets go of the keyboard. One that kept the focus would be handed it back as any sheet above the page closed, and the page pulled down to it.
          Keyboard.dismiss()
          setProblem(null)
          setReading((count) => count + 1)
        },
        (error: unknown) => setProblem(`Not sent: ${problemSentence(problemOfError(error))}`),
      )
      .finally(() => setSending(false))
  }

  return (
    <Card accessibilityLabel="Messages with the office">
      <Row gap={space.sm} wrap={false}>
        <ChatText size={20} color={theme.foreground} />
        <Txt variant="label" weight="600" header>
          Messages with the office
        </Txt>
      </Row>
      {thread === null && problem === null ? (
        <Txt variant="small" muted>
          Reading the messages…
        </Txt>
      ) : null}
      {thread !== null && thread.length === 0 ? (
        <Txt variant="small" muted>
          No message yet.
        </Txt>
      ) : null}
      {thread !== null && thread.length > 0 ? (
        <View accessibilityRole="list" accessibilityLabel="Messages" style={styles.thread}>
            {thread.map((message) => (
              <View
                key={message.id}
                testID={`message-${message.id}`}
                style={[styles.message, message.author === "driver" ? [styles.fromDriver, { backgroundColor: theme.muted, borderColor: theme.muted }] : [styles.fromOffice, { borderColor: theme.border }]]}
              >
                <Row justify="space-between" gap={space.sm}>
                  <Txt variant="small" muted>
                    {authorLine(message)}
                  </Txt>
                  <Txt variant="small" muted>
                    {sentAt(message, timeZone)}
                  </Txt>
                </Row>
                <Txt variant="small" selectable>
                  {message.body}
                </Txt>
              </View>
            ))}
        </View>
      ) : null}
      {problem === null ? null : (
        <Notice tone="destructive" role="alert">
          {problem}
        </Notice>
      )}
      {/* The composer is the screen's last part: while it is written in, the screen keeps its end above the keyboard, the send button with it. */}
      <Field label="Message to the office" value={text} onChangeText={setText} multiline placeholder="Write to the office" autoCapitalize="sentences" onFocus={() => holdEnd(true)} onBlur={() => holdEnd(false)} />
      <Button label="Send to the office" icon={PaperPlaneRight} disabled={!sendable(text)} busy={sending} onPress={send} />
    </Card>
  )
}

const styles = StyleSheet.create({
  thread: { gap: space.sm },
  message: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2 },
  fromDriver: { marginLeft: space.xl },
  fromOffice: { marginRight: space.xl },
})
