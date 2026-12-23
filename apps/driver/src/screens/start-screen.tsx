// The Driver App's start screen (#145, ADR-0014), from `GET /driver/me`: the
// routes there is something to drive on, the one underway first with how far
// it has come. A route is opened from here and started on its own screen.
// Before there is a day to show it says why there is none: the first read is
// still out, it found no server and nothing kept on the phone, or the login
// is not a driver's.
import { useState, type ReactNode } from "react"
import { Animated, Pressable, StyleSheet, View } from "react-native"
import { router } from "expo-router"
import { ArrowClockwise, CaretRight, CloudSlash, MapTrifold, User } from "phosphor-react-native"

import type { Route } from "@waste/contracts/routes"
import { count } from "@waste/domain/text"
import { keptLine, progressWithTaps, underway } from "@waste/driver-app/route-view"
import { nextPlace, notADriverLine, routesToDrive, startLine, unreachableLine } from "@waste/driver-app/start-view"
import { savedLine } from "@waste/driver-app/stop-view"

import { useDriverAppState, useMessageOutbox, useRetry, useSession, useSessionState } from "../providers/phone-provider"
import { ActionBar, Brand, Button, Empty, Ground, Notice, ProgressBar, RoundButton, SyncBar, Txt } from "../ui/kit"
import { pressedStyle, usePulse } from "../ui/motion"
import { radius, space, useTheme } from "../ui/theme"
import { AccountPage } from "./account-page"
import { DiscardQuestion } from "./discard"

const openRoute = (id: string) => router.push({ pathname: "/routes/[id]", params: { id } })

export function StartScreen() {
  const retry = useRetry()
  const state = useDriverAppState()
  const messages = useMessageOutbox()
  const session = useSession()
  const email = useSessionState().session?.email ?? null
  const [busy, setBusy] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const during = (work: Promise<void>) => {
    setBusy(true)
    void work.finally(() => setBusy(false))
  }
  const { me, waiting } = state
  const refusedMessages = messages.state.unsent.filter((message) => message.refused !== null)
  const unsent = messages.state.unsent.length - refusedMessages.length

  if (state.status === "not-a-driver")
    return (
      <Frame foot={<Button label="Sign in as someone else" variant="main" size="bar" grow busy={busy} onPress={() => during(session.signOutOfPhone())} />}>
        <Empty icon={User} title="This login does not drive">
          <Txt tone="soft">{notADriverLine(email)}</Txt>
          <Txt>Ask the office to make it one, or sign in with the login you drive with.</Txt>
        </Empty>
      </Frame>
    )
  if (state.status === "unreachable")
    return (
      <Frame foot={<Button label="Try again" icon={ArrowClockwise} variant="main" size="bar" grow busy={busy} onPress={() => during(retry())} />}>
        <Empty icon={CloudSlash} title="Can’t reach the server">
          <Txt tone="soft">{unreachableLine(waiting.length, unsent)}</Txt>
        </Empty>
      </Frame>
    )
  if (me === null)
    return (
      <Frame foot={<Button label="Loading your routes" size="bar" grow busy onPress={() => undefined} />}>
        <Title />
        <View style={styles.cards}>
          <Skeleton />
          <Skeleton />
        </View>
      </Frame>
    )

  const refresh = (alone: boolean) => <Button label="Refresh" icon={ArrowClockwise} size="bar" grow={alone} busy={busy} onPress={() => during(retry())} />
  const kept = state.shownFrom.me
  const said =
    state.refused !== null ? (
      <SyncBar on="page" state="refused" title={`${count(waiting.length, "action")} not accepted`} action={{ label: "See it", onPress: () => setDiscarding(true) }}>
        {state.refused}
      </SyncBar>
    ) : state.unreachable || kept !== null ? (
      <SyncBar on="page" state="offline" testID={kept === null ? undefined : "offline-copy"} title="No connection" action={{ label: "Retry", onPress: () => void retry() }}>
        {[...(kept === null ? [] : [keptLine("Your routes", kept, me.timezone)]), ...(waiting.length + unsent === 0 && kept !== null ? [] : [savedLine(waiting.length, unsent)])].join(". ")}
      </SyncBar>
    ) : null
  // Told here too: its route may be the driver's to open no longer.
  const notTaken = refusedMessages.map((message) => (
    <Notice key={message.id} title={`Message about ${message.route} not sent: ${message.refused}`} onDismiss={() => void messages.dismiss(message.id)}>
      {message.text}
    </Notice>
  ))
  const routes = routesToDrive(me.routes, waiting)
  const [first] = routes
  if (first === undefined)
    return (
      <Frame foot={refresh(true)}>
        {said}
        {notTaken}
        <Empty icon={MapTrifold} title="No route yet">
          <Txt tone="soft">When the office dispatches a route to you, it appears here.</Txt>
        </Empty>
      </Frame>
    )
  return (
    <Frame
      foot={
        <>
          {refresh(false)}
          <Button label={underway(first, waiting) ? "Continue route" : `Open ${first.label}`} variant="main" size="bar" grow onPress={() => openRoute(first.id)} />
        </>
      }
    >
      <Title />
      {said}
      {notTaken}
      <View accessibilityRole="list" accessibilityLabel="Your routes" style={styles.cards}>
        {routes.map((route) => (
          <RouteCard key={route.id} route={route} />
        ))}
      </View>
      {discarding && state.refused !== null ? <DiscardQuestion onClose={() => setDiscarding(false)} /> : null}
    </Frame>
  )
}

const Title = () => (
  <Txt variant="address" header style={styles.title}>
    Your routes
  </Txt>
)

/** What stands around the start screen: the app and its driver, and the way to their account. */
function Frame({ children, foot }: { children: ReactNode; foot: ReactNode }) {
  const { me } = useDriverAppState()
  const [account, setAccount] = useState(false)
  return (
    <Ground
      head={
        <View style={styles.top}>
          <Brand driver={me?.driver.name ?? null} />
          <RoundButton label="Your account" icon={User} on="page" onPress={() => setAccount(true)} />
        </View>
      }
      foot={<ActionBar>{foot}</ActionBar>}
    >
      {children}
      {account ? <AccountPage onClose={() => setAccount(false)} /> : null}
    </Ground>
  )
}

function RouteCard({ route }: { route: Route }) {
  const theme = useTheme()
  const { me, waiting, routes } = useDriverAppState()
  const running = underway(route, waiting)
  const progress = progressWithTaps(route, waiting)
  const done = progress.total - progress.planned
  const read = routes[route.id]
  const next = running && read?.status === "ready" ? nextPlace(read.detail, waiting, (id) => me?.unloadingStations.find((station) => station.id === id)?.name ?? "the unloading station") : null
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Route ${route.label}`} onPress={() => openRoute(route.id)} style={({ pressed }) => [styles.card, running ? styles.cardRunning : null, { backgroundColor: running ? theme.accentTint : theme.well }, pressedStyle(pressed)]}>
      <View style={styles.number}>
        <View style={styles.shrink}>
          {running ? (
            <Txt variant="label" tone="accent">
              You are on
            </Txt>
          ) : null}
          <Txt variant={running ? "address" : "title"}>{route.label}</Txt>
        </View>
        <CaretRight size={24} color={theme.ink} weight="bold" />
      </View>
      {running ? (
        <>
          <Txt variant="label">{`${done} of ${count(progress.total, "stop")} done`}</Txt>
          <ProgressBar done={done} total={progress.total} track={theme.surface} />
          {next === null ? null : (
            <Txt>
              {"Next: "}
              <Txt style={styles.next}>{next}</Txt>
            </Txt>
          )}
        </>
      ) : (
        <Txt tone="soft">{startLine(route, new Date(), me?.timezone)}</Txt>
      )}
    </Pressable>
  )
}

function Skeleton() {
  const theme = useTheme()
  const opacity = usePulse()
  return (
    <View accessible={false} style={[styles.card, { backgroundColor: theme.well }]}>
      <Animated.View style={[styles.bone, styles.boneNumber, { backgroundColor: theme.line, opacity }]} />
      <Animated.View style={[styles.bone, styles.boneLine, { backgroundColor: theme.line, opacity }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  cards: { gap: space.md },
  card: { gap: space.sm, paddingTop: 18, paddingHorizontal: space.xl, paddingBottom: space.xl, borderRadius: radius.card },
  title: { marginTop: space.sm },
  cardRunning: { gap: space.md, paddingBottom: 22 },
  next: { fontWeight: "700" },
  number: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  shrink: { flexShrink: 1 },
  bone: { borderRadius: radius.round },
  boneNumber: { width: "60%", height: 36, marginTop: space.xs, marginBottom: space.md },
  boneLine: { width: "80%", height: 18 },
})
