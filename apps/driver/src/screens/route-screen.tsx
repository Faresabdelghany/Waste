// The Driver App's route screen (#145, ADR-0014), from
// `GET /driver/routes/:id`: one stop at a time, the next one the driver has to
// do, with its address largest and Complete at the foot. A press moves the
// screen on at once (`withTaps`, @waste/driver-app/route-view): the stop shows
// as done, the next one is at hand, and for five seconds a bar takes the
// Complete back before it is sent. All stops opens any other, an unload the
// active Plan makes on the way (O15 of #290) is a step of its own, and once
// every stop is closed the route is ended with a slide. What the driver adds
// to a stop, and what the route itself can be told, are sheets of their own
// (route-sheets.tsx). A refusal from the server comes back on the stop it
// names, which opens again, with a card that leads to it from wherever the
// driver has got to. The words and the order are @waste/driver-app/stop-view's.
//
// Whatever leaves the app from here — Directions, the next stops in Maps, a
// call — sends a held Complete first (`leave`), as the app going to the
// background does (phone-provider.tsx).
import { useEffect, useState, type ReactNode } from "react"
import { Linking, StyleSheet, View } from "react-native"
import { router } from "expo-router"
import { ArrowDown, ArrowLeft, ArrowsDownUp, ArrowUp, Broom, CalendarPlus, ChatText, Check, CloudSlash, Couch, DotsThree, Drop, Info, MapPin, NavigationArrow, PaperPlaneTilt, Pause, Phone, Plus, Scales, SprayBottle, Warning, Wrench, XCircle } from "phosphor-react-native"

import type { DriverMe, DriverPickup, DriverRouteDetail, DriverUnloadingStation } from "@waste/contracts/driver-commands"
import { justCompleted, UNDO_SECONDS } from "@waste/driver-app/driver-app"
import { unseenMessages } from "@waste/driver-app/route-messages"
import { mapsHref, routeActions, stopActions, underway, withTaps, type ConfirmedTap, type StopActions } from "@waste/driver-app/route-view"
import { doneLine, finishedNote, outcomeLine, outcomesLine, nextStep, phoneNumberIn, routeSteps, savedLine, SENDING_NOTE, splitAddress, stopChips, stopJobs, type RouteStep, type StopJob, type StopJobKind, type StopStep } from "@waste/driver-app/stop-view"
import { tankSummary } from "@waste/driver-app/words/tank-words"
import { count } from "@waste/domain/text"

import { useDriverApp, useDriverAppState } from "../providers/phone-provider"
import { Chip, DriveScreen, MainButton, RoundButton, RoutePill, SlideButton, Tile, UndoBar } from "../ui/drive"
import { Button, Card, Notice, Page, Row, Stack, Txt, type Icon } from "../ui/kit"
import { space, useTheme } from "../ui/theme"
import { NotDoneDialog, UnloadDialog } from "./driver-dialogs"
import { DiscardDialog, DriverFrame } from "./driver-frame"
import { KeptNotice, RejectionList, TapConfirmation } from "./driver-parts"
import { DriverRouteMessages, useRouteThread } from "./route-messages"
import { AddSheet, RouteOptionsSheet, StopRow, StopsSheet, withPhoto } from "./route-sheets"

/** Back to the start screen, the way the driver came where there is one. */
function toYourRoutes() {
  if (router.canGoBack()) router.back()
  else router.replace("/")
}

/** Hands a link to the phone — a place to its maps, a number to its dialler — and sends what was held for an Undo, since the driver is leaving. Every phone opens these, so a refusal has nothing to tell the driver. */
function useLeave(): (url: string) => void {
  const app = useDriverApp()
  return (url) => {
    app.sendHeld()
    void Linking.openURL(url).catch(() => undefined)
  }
}

/** The route as the door last answered it; until it has, the frame says why there is none. */
export function DriverRouteScreen({ routeId }: { routeId: string }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  useEffect(() => app.watchRoute(routeId), [app, routeId])
  const read = state.routes[routeId]
  if (state.status === "ready" && state.me !== null && read?.status === "ready") return <RouteView key={routeId} read={read.detail} me={state.me} />
  return (
    <DriverFrame>
      <Button label="Your routes" icon={ArrowLeft} variant="ghost" style={styles.back} onPress={toYourRoutes} />
      {read?.status === "missing" ? (
        <Card>
          <Txt variant="small">{read.sentence}</Txt>
        </Card>
      ) : (
        <Txt variant="small" muted center style={styles.loading}>
          {state.unreachable ? "The route could not be read yet." : "Loading the route…"}
        </Txt>
      )}
    </DriverFrame>
  )
}

/** The last message shown to the driver of each route, for as long as the app runs: a route opened again counts none of them as new. */
const seenMessages = new Map<string, string>()

/** A tap confirmed where it was made: at its stop, or anywhere on the route for one of the route's own. */
type ConfirmedAt = ConfirmedTap & { pickupId: string | null }

function RouteView({ read, me }: { read: DriverRouteDetail; me: DriverMe }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  const leave = useLeave()
  const thread = useRouteThread(read.id)
  const [seenId, setSeenId] = useState(() => seenMessages.get(read.id))
  const [sheet, setSheet] = useState<"stops" | "options" | "messages" | "add" | "not-done" | "unload" | "discard" | null>(null)
  // The step the driver opened from the list; without one, the next still to do.
  const [opened, setOpened] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<ConfirmedAt | null>(null)

  const detail = withTaps(read, state.waiting)
  const steps = routeSteps(detail, state.waiting)
  const jobs = stopJobs(detail.pickups)
  // A refused stop is open again, but the driver has driven on: the card leads back to it, and the screen stays where it is.
  const refused = new Set(state.rejections.flatMap((rejection) => (rejection.routeId === read.id && rejection.pickupId !== null ? [rejection.pickupId] : [])))
  const next = nextStep(steps, refused)
  const step = steps.find((candidate) => candidate.key === opened) ?? next
  const actions = routeActions(read, read.session, state.waiting)
  const running = underway(read, state.waiting) && actions.end
  const undo = state.undo?.routeId === read.id ? state.undo : null
  // What stands where Complete stood takes no press for a second: a double tap closes one stop.
  const held = justCompleted(undo)
  const unseen = unseenMessages(thread.messages ?? [], seenId)
  const numberOf = (pickupId: string | null) => steps.find((candidate): candidate is StopStep => candidate.kind === "stop" && candidate.key === pickupId)?.number
  const sending = (pickupId: string) => stopActions(detail, { id: pickupId, status: "planned", arrivedAt: null }, state.waiting).sending
  const stationOf = (id: string) => me.unloadingStations.find((candidate) => candidate.id === id)
  const close = () => setSheet(null)
  const closing = (open: boolean) => {
    if (!open) close()
  }
  /** Stays at the stop whatever the office does to the route meanwhile: what a form adds goes to the stop it was opened at. */
  const openAt = (stop: DriverPickup, form: "add" | "not-done") => {
    setOpened(stop.id)
    setSheet(form)
  }
  const goOn = () => {
    setSheet(null)
    setOpened(null)
    setConfirmed(null)
  }
  const complete = (stop: DriverPickup) => {
    if (held) return
    void app.complete(read.id, stop.id)
    goOn()
  }
  const showMessages = () => {
    const last = thread.messages?.at(-1)?.id
    if (last !== undefined) seenMessages.set(read.id, last)
    setSeenId(last)
  }

  // Not begun, or underway, the route shows a step, or its end once there is none left; ended, what became of it, and any stop the driver opens.
  const begun = read.status !== "ready" && read.status !== "planned"
  const over = begun && !running
  const shown = over && opened === null ? null : step
  const station = shown?.kind === "unload" ? stationOf(shown.unloadingStationId) : undefined
  const lists = { jobs, sending, onOpen: setOpened }

  const undoNumber = undo === null ? undefined : numberOf(undo.pickupId)
  // A refusal at a stop the driver has left: the card leads back to it.
  const elsewhere = state.rejections.find((rejection) => rejection.routeId === read.id && rejection.pickupId !== null && rejection.pickupId !== shown?.key)
  return (
    <>
      <DriveScreen
        scrollKey={shown?.key ?? "end"}
        top={
          <>
            <RoundButton label="Back to your routes" icon={ArrowLeft} onPress={toYourRoutes} />
            <RoutePill label={`All stops, ${read.label}, ${doneLine(detail.progress)}`} code={read.label} line={doneLine(detail.progress)} onPress={() => setSheet("stops")} />
            <RoundButton label={`Messages with the office${unseen === 0 ? "" : `, ${unseen} new`}`} icon={ChatText} count={unseen} onPress={() => setSheet("messages")} />
            <RoundButton label="Route options" icon={DotsThree} onPress={() => setSheet("options")} />
          </>
        }
        foot={
          <>
            {/* One thing at a time over the main button: the Undo while it can be pressed, else what the phone has to say. */}
            {undo === null ? <SyncCard elsewhere={elsewhere === undefined ? null : { number: numberOf(elsewhere.pickupId), open: () => setOpened(elsewhere.pickupId) }} onDiscard={() => setSheet("discard")} /> : null}
            <UndoBar
              undo={
                undo === null
                  ? null
                  : {
                      line: `Stop ${undoNumber} completed`,
                      name: `Undo, stop ${undoNumber} opens again`,
                      secondsLeft: undo.secondsLeft,
                      seconds: UNDO_SECONDS,
                      onUndo: () => {
                        const pickupId = app.undo()
                        if (pickupId !== null) setOpened(pickupId)
                      },
                    }
              }
            />
            {shown?.kind === "stop" ? (
              <StopBar actions={stopActions(detail, shown.stop, state.waiting)} started={running || begun} ready={read.status === "ready"} next={running ? next : null} held={held} onComplete={() => complete(shown.stop)} onBack={() => setOpened(null)} />
            ) : shown?.kind === "unload" ? (
              running ? <MainButton label="Record unload" icon={Scales} disabled={held} onPress={() => setSheet("unload")} /> : null
            ) : over ? (
              <MainButton label="Your routes" icon={ArrowLeft} quiet onPress={toYourRoutes} />
            ) : running ? (
              <>
                <Txt variant="small" muted center>
                  The office stops seeing your position.
                </Txt>
                <SlideButton label="Slide to end route" disabled={held} onConfirm={() => void app.tap({ kind: "end-route", routeId: read.id, body: {} })} />
              </>
            ) : null}
          </>
        }
      >
        <KeptNotice readAt={state.shownFrom.routes[read.id]} timeZone={read.timezone} />
        {read.session?.pausedAt != null && running ? (
          <Notice role="status" icon={Pause} title="Route paused" actions={<Button label="Resume route" variant="outline" disabled={!actions.resume} onPress={() => void app.tap({ kind: "resume", routeId: read.id, body: {} })} />}>
            The office does not see your position.
          </Notice>
        ) : null}
        <RejectionList rejections={state.rejections.filter((rejection) => rejection.routeId === read.id && rejection.pickupId === null)} onDismiss={app.dismiss} />
        {confirmed?.pickupId === null ? <TapConfirmation tap={confirmed} onDismiss={() => setConfirmed(null)} /> : null}
        {shown?.kind === "stop" ? (
          <StopContent
            step={shown}
            total={detail.progress.total}
            job={jobs.get(shown.key)}
            actions={stopActions(detail, shown.stop, state.waiting)}
            rejections={<RejectionList rejections={state.rejections.filter((rejection) => rejection.pickupId === shown.key)} onDismiss={app.dismiss} />}
            confirmation={confirmed?.pickupId === shown.key ? <TapConfirmation tap={confirmed} onDismiss={() => setConfirmed(null)} /> : null}
            onArrived={() => void app.tap({ kind: "arrive", routeId: read.id, body: { pickupId: shown.key } })}
            onAdd={() => openAt(shown.stop, "add")}
            onNotDone={() => openAt(shown.stop, "not-done")}
            leave={leave}
          />
        ) : shown?.kind === "unload" ? (
          <UnloadContent station={station} later={stopsOf(steps.slice(steps.indexOf(shown) + 1)).filter((candidate) => !candidate.done)} leave={leave} {...lists} />
        ) : (
          <EndContent
            route={read.label}
            title={!over ? "All stops closed" : read.status === "cancelled" ? "Route cancelled" : "Route ended"}
            line={outcomesLine(detail.progress)}
            unsent={actions.sending}
            missed={stopsOf(steps).filter((candidate) => candidate.stop.status === "skipped" || candidate.stop.status === "failed")}
            {...lists}
          />
        )}
      </DriveScreen>

      <StopsSheet open={sheet === "stops"} onClose={close} detail={detail} steps={steps} jobs={jobs} stationName={(id) => stationOf(id)?.name ?? "the unloading station"} current={shown?.key ?? null} sending={sending} onOpenStep={setOpened} leave={leave} />
      <RouteOptionsSheet open={sheet === "options"} onClose={close} detail={detail} me={me} onConfirmed={(tap) => setConfirmed({ ...tap, pickupId: null })} onEnd={goOn} leave={leave} />
      <Page
        open={sheet === "messages"}
        onClose={() => {
          showMessages()
          close()
        }}
        title="Messages with the office"
      >
        <DriverRouteMessages routeId={read.id} timeZone={read.timezone} thread={thread} />
      </Page>
      <DiscardDialog open={sheet === "discard"} onOpenChange={closing} />
      <UnloadDialog
        open={sheet === "unload"}
        onOpenChange={closing}
        me={me}
        route={detail}
        onConfirm={(body) => {
          setOpened(null)
          void app.tap({ kind: "record-unload", routeId: read.id, body }).then((commandId) => setConfirmed({ commandId, kind: "record-unload", pickupId: null }))
        }}
      />
      {step?.kind === "stop" ? (
        <>
          <AddSheet
            open={sheet === "add"}
            onClose={close}
            step={step}
            actions={stopActions(detail, step.stop, state.waiting)}
            confirmed={confirmed?.pickupId === step.key ? confirmed : null}
            onConfirmed={(tap) => setConfirmed(tap === null ? null : { ...tap, pickupId: step.key })}
            onComplete={() => complete(step.stop)}
            held={held}
          />
          <NotDoneDialog
            open={sheet === "not-done"}
            onOpenChange={closing}
            number={step.number}
            description={splitAddress(step.stop.address).street}
            onConfirm={(as, reason, note, photo) => {
              const pickupId = step.key
              void withPhoto(app, photo, read.id, pickupId, { kind: as === "skip" ? "skip-pickup" : "fail-pickup", routeId: read.id, body: { pickupId, reason, ...(note === undefined ? {} : { note }) } })
              goOn()
            }}
          />
        </>
      ) : null}
    </>
  )
}

const stopsOf = (steps: readonly RouteStep[]): StopStep[] => steps.filter((step): step is StopStep => step.kind === "stop")

/** The one thing to do at a stop, or the way back from one there is nothing left to do at. */
function StopBar({ actions, started, ready, next, held, onComplete, onBack }: { actions: StopActions; started: boolean; ready: boolean; next: RouteStep | null; held: boolean; onComplete: () => void; onBack: () => void }) {
  if (actions.outcome) return <MainButton label="Complete" icon={Check} size="complete" disabled={held} onPress={onComplete} />
  if (started) return <MainButton label={next === null ? "Back to the route" : next.kind === "unload" ? "Back to the unload" : `${actions.sending ? "Go" : "Back"} to stop ${next.number}`} quiet onPress={onBack} />
  return (
    <>
      <Txt variant="small" muted center>
        {ready ? "Start this route from your routes." : "This route is not ready to drive yet."}
      </Txt>
      <MainButton label="Your routes" icon={ArrowLeft} quiet onPress={toYourRoutes} />
    </>
  )
}

/** What a list of the route's stops needs to say of each, and to open one. */
type Lists = { jobs: ReadonlyMap<string, StopJob>; sending: (pickupId: string) => boolean; onOpen: (pickupId: string) => void }

/** An unload visit the active Plan makes on the way (O15 of #290): the vehicle is full here, so it empties at the station and goes on. */
function UnloadContent({ station, later, leave, ...lists }: Lists & { station: DriverUnloadingStation | undefined; later: readonly StopStep[]; leave: (url: string) => void }) {
  const maps = station === undefined ? null : mapsHref(station.location)
  return (
    <View accessibilityLabel="Unload on the way" style={styles.parts}>
      <Heading kicker="Unload" title={station?.name ?? "The unloading station"} sub={`The vehicle is full. Empty it here${later.length === 0 ? "." : `, then go on to stop ${later[0].number}.`}`} />
      {maps === null ? null : <Button label="Directions" icon={NavigationArrow} size="large" variant="outline" onPress={() => leave(maps)} />}
      {later.length === 0 ? null : <StopList label="Next" steps={later.slice(0, 3)} {...lists} />}
    </View>
  )
}

/** Every stop closed, or the route itself: how it went, and what was not collected. */
function EndContent({ route, title, line, unsent, missed, ...lists }: Lists & { route: string; title: string; line: string; /** Its end waits to be sent. */ unsent: boolean; missed: readonly StopStep[] }) {
  return (
    <View style={styles.parts}>
      <Heading kicker={route} title={title} sub={line} />
      {unsent ? (
        <Notice role="status" icon={PaperPlaneTilt}>
          The end is saved on this phone. It is sent as soon as the server answers.
        </Notice>
      ) : null}
      {missed.length === 0 ? null : <StopList label="Not completed" steps={missed} {...lists} />}
    </View>
  )
}

/** A few of the route's stops, each a way to it. */
function StopList({ label, steps, jobs, sending, onOpen }: Lists & { label: string; steps: readonly StopStep[] }) {
  return (
    <Stack gap={space.xs}>
      <Txt variant="heading" header>
        {label}
      </Txt>
      <Card style={styles.list}>
        {steps.map((step) => (
          <StopRow key={step.key} step={step} job={jobs.get(step.key)} sending={sending(step.key)} onPress={() => onOpen(step.key)} />
        ))}
      </Card>
    </Stack>
  )
}

/** Where the driver is: a small line, the largest one, and the rest of it. */
function Heading({ kicker, title, sub }: { kicker: string; title: string; sub: string | null }) {
  return (
    <Stack gap={space.xs}>
      <Txt variant="label" muted>
        {kicker}
      </Txt>
      <Txt variant="address" header>
        {title}
      </Txt>
      {sub === null ? null : <Txt muted>{sub}</Txt>}
    </Stack>
  )
}

/** A job of more items than this stands under the actions, which it would push off the screen. */
const ITEMS_ABOVE = 6

type StopContentProps = {
  step: StopStep
  total: number
  job: StopJob | undefined
  actions: StopActions
  rejections: ReactNode
  confirmation: ReactNode
  onArrived: () => void
  onAdd: () => void
  onNotDone: () => void
  leave: (url: string) => void
}

function StopContent({ step: { stop, number }, total, job, actions, rejections, confirmation, onArrived, onAdd, onNotDone, leave }: StopContentProps) {
  const { street, place } = splitAddress(stop.address)
  const maps = mapsHref(stop.location)
  const open = stop.status === "planned"
  const jobCard = job === undefined ? null : <JobCard job={job} />
  const long = (job?.items.length ?? 0) > ITEMS_ABOVE
  return (
    <View accessibilityLabel={`Stop ${number}`} style={styles.parts}>
      <Stack gap={space.md}>
        <Heading kicker={`Stop ${number} of ${total}`} title={street} sub={place} />
        <Row>
          {stopChips(stop, job).map((chip) => (
            <Chip key={chip.label} label={chip.label} tone={chip.alert ? "alert" : "plain"} />
          ))}
          {actions.sending ? <Chip label="Sending" tone="accent" /> : null}
        </Row>
      </Stack>
      {rejections}
      {open ? null : (
        <Notice role="status" icon={stop.status === "completed" ? Check : XCircle} {...(actions.sending ? { title: outcomeLine(stop) } : {})}>
          {actions.sending ? SENDING_NOTE : finishedNote(stop)}
        </Notice>
      )}
      {confirmation}
      {long ? null : jobCard}
      <View style={styles.actions}>
        {maps === null ? null : <Tile label="Directions" icon={NavigationArrow} strong onPress={() => leave(maps)} />}
        {actions.arrive || (open && actions.outcome) ? <Tile label="Arrived" icon={MapPin} done={!actions.arrive} onPress={onArrived} /> : null}
        {actions.report ? <Tile label="Add" icon={Plus} onPress={onAdd} /> : null}
        {actions.outcome ? <Tile label="Not done" icon={XCircle} onPress={onNotDone} /> : null}
      </View>
      {/* Truthy, not non-null: an API from before the field answers none at all, and an empty note is worse than none. */}
      {stop.driverInstructions ? <DriverNote text={stop.driverInstructions} leave={leave} /> : null}
      {/* Truthy, not non-null: an API from before the tank register answers none at all (M11 of #293). */}
      {stop.tank ? (
        <View accessibilityLabel="Tank">
          <Notice role="note" icon={Drop}>
            {tankSummary(stop.tank)}
          </Notice>
        </View>
      ) : null}
      {long ? jobCard : null}
    </View>
  )
}

/** The place's instructions to the driver, in full, with a button to call the number they hold. */
function DriverNote({ text, leave }: { text: string; leave: (url: string) => void }) {
  const number = phoneNumberIn(text)
  return (
    <View accessibilityLabel="Driver instructions">
      <Notice role="note" icon={Info} {...(number === null ? {} : { actions: <Button label={`Call ${number}`} icon={Phone} variant="outline" onPress={() => leave(`tel:${number}`)} /> })}>
        {text}
      </Notice>
    </View>
  )
}

const JOB_ICONS: Readonly<Record<StopJobKind, Icon>> = { deliver: ArrowDown, remove: ArrowUp, swap: ArrowsDownUp, repair: Wrench, wash: SprayBottle, bulky: Couch, clear: Broom, extra: CalendarPlus }

/** What the stop is for where it is more than its collection. */
function JobCard({ job }: { job: StopJob }) {
  const theme = useTheme()
  const Glyph = JOB_ICONS[job.kind]
  return (
    <Card tone="info" accessibilityLabel="Job">
      <Row wrap={false} gap={space.md}>
        <Glyph size={26} color={theme.accentText} weight="bold" />
        <Txt variant="heading" header style={styles.shrink}>
          {job.title}
        </Txt>
      </Row>
      {job.rows.map((row) => (
        <Row key={row.label} justify="space-between" wrap={false}>
          <Txt muted>{row.label}</Txt>
          <Txt weight="600" style={styles.shrink}>
            {row.value}
          </Txt>
        </Row>
      ))}
      {job.items.map((item, index) => (
        <Txt key={index}>{item}</Txt>
      ))}
    </Card>
  )
}

/** How long a send takes before the driver is told of it: most are over sooner, and a card that comes and goes at every tap is noise. */
export const SENDING_AFTER_MS = 2_000

/** What the phone has to say over the main button: a refusal first, then no signal, then a send that takes its time. */
function SyncCard({ elsewhere, onDiscard }: { elsewhere: { number: number | undefined; open: () => void } | null; onDiscard: () => void }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  const waiting = state.waiting.length
  if (state.refused !== null)
    return (
      <Notice tone="destructive" role="alert" icon={Warning} title={`${count(waiting, "action")} not accepted`} actions={<Button label="Discard" variant="outline" onPress={onDiscard} />}>
        {state.refused}
      </Notice>
    )
  if (elsewhere !== null) return <Notice tone="destructive" role="alert" icon={Warning} title={elsewhere.number === undefined ? "A stop was not accepted" : `Stop ${elsewhere.number} was not accepted`} actions={<Button label="See it" variant="outline" onPress={elsewhere.open} />} />
  if (state.unreachable)
    return (
      <Notice role="status" icon={CloudSlash} title="No connection" actions={<Button label="Retry" variant="outline" onPress={() => void app.retry()} />}>
        {savedLine(waiting)}
      </Notice>
    )
  return waiting === 0 ? null : <SlowSend waiting={waiting} />
}

function SlowSend({ waiting }: { waiting: number }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SENDING_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  if (!slow) return null
  return (
    <Notice role="status" icon={PaperPlaneTilt}>
      {`Sending ${count(waiting, "action")}`}
    </Notice>
  )
}

const styles = StyleSheet.create({
  back: { alignSelf: "flex-start" },
  loading: { paddingVertical: space.xxl },
  shrink: { flexShrink: 1 },
  parts: { gap: space.lg },
  actions: { flexDirection: "row", gap: space.sm },
  list: { padding: space.xs, gap: 0 },
})
