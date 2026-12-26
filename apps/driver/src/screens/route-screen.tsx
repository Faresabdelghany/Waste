// The Driver App's route screen (#145, ADR-0014), from
// `GET /driver/routes/:id`: the route on a map, and on it a card with the one
// thing to do next — start, the stop at hand with its address largest and
// Complete at the foot, an unload the active Plan makes on the way (O15 of
// #290), and once every stop is closed a slide that ends the route. A press
// moves the screen on at once (`withTaps`, @waste/driver-app/route-view): the
// stop shows as done, the next one is at hand, and for five seconds a bar
// takes the Complete back before it is sent. All stops, the route's options
// and what is added to a stop take the card's place (route-sheets.tsx), and
// what is typed or read is a page over it all. A refusal from the server
// comes back on the stop it names, which opens again, with a bar on the map
// that leads to it from wherever the driver has got to. The words and the
// order are @waste/driver-app's.
//
// Whatever leaves the app from here — Directions, the next stops in Maps, a
// call — sends a held Complete first (`leave`), as the app going to the
// background does (phone-provider.tsx).
import { useEffect, useState, type ReactNode } from "react"
import { BackHandler, Linking } from "react-native"
import { router } from "expo-router"
import { ArrowLeft, ChatText, Check, CrosshairSimple, DotsThree, ListBullets, MapTrifold, Play, Scales, User } from "phosphor-react-native"

import type { DriverMe, DriverPickup, DriverRouteDetail } from "@waste/contracts/driver-commands"
import { timeOn } from "@waste/client/clock"
import { formatLongDay } from "@waste/domain/days"
import { count } from "@waste/domain/text"
import { pickupIdOf, type ProofBytes } from "@waste/driver-app/commands"
import { justCompleted, UNDO_SECONDS, type DriverAppController, type Tap } from "@waste/driver-app/driver-app"
import { mapLegs, mapPins, placeOf } from "@waste/driver-app/map-view"
import { sessionRecords } from "@waste/driver-app/position-recorder"
import { officeLine, unseenMessages } from "@waste/driver-app/route-messages"
import { endRouteWarning, keptLine, mapsHref, pausedSince, routeActions, routeMapsHref, stopActions, tapConfirmation, underway, waitingOn, withTaps, type ConfirmedTap } from "@waste/driver-app/route-view"
import { POSITION_OFF, POSITION_ON } from "@waste/driver-app/start-view"
import { bringLine, discardQuestion, doneLine, isJobRoute, nextStep, routeSteps, savedLine, sendingLine, splitAddress, stopJobs, stopLines, stopsLeft, volumeLine, weightLine, whenLine, type RouteStep, type StopStep } from "@waste/driver-app/stop-view"
import { LITRES_MAX } from "@waste/driver-app/words/tank-words"

import { buzzDone } from "../device/haptics"
import { useDriverApp, useDriverAppState, useMessageOutbox, usePositionRefused, useRetry } from "../providers/phone-provider"
import { GrabHead, MapScreen, RoutePill, SlideButton, UndoBar, type Covered } from "../ui/drive"
import { ActionBar, Brand, Button, Empty, Ground, Head, Note, RoundButton, SyncBar, Txt } from "../ui/kit"
import { RouteMap } from "../ui/route-map"
import { AccountPage } from "./account-page"
import { DiscardBar, DiscardRows } from "./discard"
import { PhotoPage } from "./photo-page"
import { ClosedContent, DirectionsIcon, EndedContent, missedOf, PausedContent, ReadyContent, Rejections, StopContent, UnloadContent, type StopWords } from "./route-content"
import { MessagesPage, useRouteThread } from "./route-messages"
import { AddBody, EndBody, OptionsBody, StopsBody, VehiclesBody, type Addition } from "./route-sheets"
import { StartScreen } from "./start-screen"
import { FillPage, NotDonePage, NotePage, NumberPage, ProblemPage, WEIGHT_MAX_KG } from "./stop-pages"
import { UnloadPage } from "./unload-page"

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

/** A photo taken with a stop's exception goes first, then the exception: the queue sends in the order of the taps. */
async function withPhoto(app: DriverAppController, photo: ProofBytes | null, routeId: string, pickupId: string, then: Tap): Promise<void> {
  if (photo !== null) await app.tap({ kind: "add-photo", routeId, body: { pickupId }, object: photo })
  await app.tap(then)
}

/** The route as the door last answered it; until it has, why there is none. */
export function DriverRouteScreen({ routeId }: { routeId: string }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  useEffect(() => app.watchRoute(routeId), [app, routeId])
  const read = state.routes[routeId]
  if (state.status !== "ready" || state.me === null) return <StartScreen />
  if (read?.status === "ready") return <RouteView key={routeId} read={read.detail} me={state.me} />
  return (
    <Ground
      foot={
        <ActionBar>
          <Button label="Your routes" icon={ArrowLeft} variant="main" size="bar" grow onPress={toYourRoutes} />
        </ActionBar>
      }
    >
      {read?.status === "missing" ? (
        <Empty icon={MapTrifold} title="No such route">
          <Txt tone="soft">{read.sentence}</Txt>
        </Empty>
      ) : (
        <Empty icon={MapTrifold} title={state.unreachable ? "No connection" : "Loading the route"}>
          {state.unreachable ? <Txt tone="soft">The route could not be read yet.</Txt> : null}
        </Empty>
      )}
    </Ground>
  )
}

/** The last message shown to the driver of each route, for as long as the app runs: a route opened again counts none of them as new. */
const seenMessages = new Map<string, string>()

/** What stands in the card in place of the step at hand. */
type Sheet = "stops" | "options" | "add" | "end" | "vehicle" | "trailer" | "see-stops" | "position" | "discard"
/** What stands over it all. */
type PageOf = Addition | "not-done" | "route-problem" | "unload" | "messages" | "account"

/** The card on the map: what it is of, its head where it has one of its own, and its foot. */
type Card = { key: string; head?: ReactNode; body: ReactNode; bar?: ReactNode; /** With the buttons on the map over it. */ acts?: boolean; tall?: boolean }

function RouteView({ read, me }: { read: DriverRouteDetail; me: DriverMe }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  const leave = useLeave()
  const positionRefused = usePositionRefused()
  const thread = useRouteThread(read)
  const [seenId, setSeenId] = useState(() => seenMessages.get(read.id))
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [page, setPage] = useState<PageOf | null>(null)
  // The step the driver opened from the list; without one, the next still to do.
  const [opened, setOpened] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<ConfirmedTap | null>(null)
  const [covered, setCovered] = useState<Covered>({ top: 0, bottom: 0, opening: null })
  const [centred, setCentred] = useState(0)

  const vehicles = me.vehicles.filter((vehicle) => vehicle.kind !== "trailer")
  const trailers = me.vehicles.filter((vehicle) => vehicle.kind === "trailer")
  const plannedOf = (id: string | null, from: typeof vehicles) => (id !== null && from.some((vehicle) => vehicle.id === id) ? id : "")
  const [vehicleId, setVehicleId] = useState(() => plannedOf(read.planned.vehicleId, vehicles) || (vehicles[0]?.id ?? ""))
  const [trailerId, setTrailerId] = useState(() => plannedOf(read.planned.trailerId, trailers))

  const { waiting } = state
  const detail = withTaps(read, waiting)
  const steps = routeSteps(detail, waiting)
  const jobs = stopJobs(detail.pickups)
  const stationOf = (id: string) => me.unloadingStations.find((candidate) => candidate.id === id)
  const outcomeWaits = (pickupId: string) => stopActions(detail, { id: pickupId, status: "planned", arrivedAt: null }, waiting).sending
  // A refused stop is open again, but the driver has driven on: the bar leads back to it, and the screen stays where it is.
  const refused = new Set(state.rejections.flatMap((rejection) => (rejection.routeId === read.id && rejection.pickupId !== null ? [rejection.pickupId] : [])))
  const next = nextStep(steps, refused)
  const actions = routeActions(read, read.session, waiting)
  const running = underway(read, waiting) && actions.end
  const over = !running && (read.status !== "ready" && read.status !== "planned")
  const step = running ? (steps.find((candidate) => candidate.key === opened) ?? next) : null
  const paused = running ? pausedSince(read, read.session, waiting) : null
  const undo = state.undo?.routeId === read.id ? state.undo : null
  // One held for its Undo is done, and not on its way yet.
  const sending = (pickupId: string) => pickupId !== undo?.pickupId && outcomeWaits(pickupId)
  const words: StopWords = { jobs, lines: stopLines(detail.pickups, jobs), stationName: (id) => stationOf(id)?.name ?? "the unloading station", sending }
  // What stands where Complete stood takes no press for a second: a double tap closes one stop.
  const held = justCompleted(undo)
  const unseen = unseenMessages(thread.messages ?? [], seenId)
  const numberOf = (pickupId: string | null) => steps.find((candidate): candidate is StopStep => candidate.kind === "stop" && candidate.key === pickupId)?.number
  const maps = routeMapsHref(detail, waiting)

  const close = () => setSheet(null)
  const closePage = () => setPage(null)
  /** To the step at hand, with nothing over it. */
  const goOn = () => {
    setSheet(null)
    setPage(null)
    setOpened(null)
    setConfirmed(null)
  }
  const open = (key: string) => {
    goOn()
    setOpened(key)
  }
  /** Stays at the stop whatever the office does to the route meanwhile: what a page adds goes to the stop it was opened at. */
  const at = (stop: DriverPickup, what: () => void) => () => {
    setOpened(stop.id)
    what()
  }
  const complete = (stop: DriverPickup) => {
    if (held) return
    void app.complete(read.id, stop.id)
    buzzDone()
    goOn()
  }
  const closeMessages = () => {
    const last = thread.messages?.at(-1)?.id
    if (last !== undefined) seenMessages.set(read.id, last)
    setSeenId(last)
    closePage()
  }
  const start = () => {
    setSheet(null)
    void app.tap({ kind: "start-route", routeId: read.id, body: { vehicleId, ...(trailerId === "" ? {} : { trailerId }) } })
  }
  /** Where the phone's settings keep the position from the app the driver is told before the route starts; it starts all the same if they go on. */
  const begin = () => {
    if (vehicleId === "") return
    void positionRefused().then((off) => {
      if (off) setSheet("position")
      else start()
    })
  }
  const endRoute = () => {
    goOn()
    void app.tap({ kind: "end-route", routeId: read.id, body: {} })
  }
  const resume = () => {
    goOn()
    void app.tap({ kind: "resume", routeId: read.id, body: {} })
  }

  // The system's back closes what the card turned into before it leaves the route.
  const covering = sheet !== null
  useEffect(() => {
    if (!covering) return
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      setSheet(null)
      return true
    })
    return () => back.remove()
  }, [covering])

  const undoNumber = undo === null ? undefined : numberOf(undo.pickupId)
  const undoBar = (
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
                if (pickupId !== null) open(pickupId)
              },
            }
      }
    />
  )
  const startButton = <Button label="Start route" icon={Play} variant="main" size="bar" grow disabled={vehicleId === ""} onPress={begin} />
  const slide = <SlideButton label="Slide to end route" asleep={held} onConfirm={endRoute} />
  const NOT_SEEN = "The office stops seeing your position."

  const confirmation = confirmed === null ? null : tapConfirmation(confirmed, waiting, state.rejections)
  const said = (
    <>
      <Rejections rejections={state.rejections.filter((rejection) => rejection.routeId === read.id && rejection.pickupId === null)} onDismiss={app.dismiss} />
      {confirmation === null ? null : (
        <Note plain icon={Check}>
          {confirmation}
        </Note>
      )}
    </>
  )
  const stop = step?.kind === "stop" ? step : null
  const stopCan = stop === null ? null : stopActions(detail, stop.stop, waiting)
  const stopRefusals = stop === null ? [] : state.rejections.filter((rejection) => rejection.pickupId === stop.key)
  const starts = read.plannedStartTime === null ? "" : `, starts ${read.plannedStartTime.slice(0, 5)}`
  const vehicleOf = (id: string) => me.vehicles.find((vehicle) => vehicle.id === id)?.label

  let card: Card
  if (sheet === "stops" && running)
    card = {
      key: "stops",
      tall: true,
      head: <GrabHead title={stopsLeft(detail.progress)} onClose={close} />,
      body: <StopsBody steps={steps} words={words} current={next?.key ?? null} onOpen={open} />,
      ...(maps === null
        ? {}
        : {
            bar: (
              <ActionBar>
                <Button label="Open next stops in Maps" icon={MapTrifold} size="bar" grow onPress={() => leave(maps)} />
              </ActionBar>
            ),
          }),
    }
  else if (sheet === "options" && running)
    card = {
      key: "options",
      head: <Head title={read.label} sub={[formatLongDay(read.operatingDate), vehicleOf(read.session?.vehicleId ?? vehicleId)].filter((part) => part !== undefined).join(", ")} oneLine onClose={close} />,
      body: (
        <OptionsBody
          actions={actions}
          left={detail.progress.planned}
          records={sessionRecords(read, me.driver.id)}
          unseen={unseen}
          onMaps={maps === null ? null : () => leave(maps)}
          onMessages={() => setPage("messages")}
          onUnload={() => setPage("unload")}
          onProblem={() => setPage("route-problem")}
          onPause={() => {
            goOn()
            void app.tap({ kind: "pause", routeId: read.id, body: {} })
          }}
          onResume={resume}
          onEnd={() => setSheet("end")}
        />
      ),
    }
  else if (sheet === "end" && running)
    card = { key: "end-early", head: <Head title="End this route?" sub={endRouteWarning(read, waiting)} onClose={() => setSheet("options")} />, body: <EndBody steps={steps} words={words} />, bar: <ActionBar note={NOT_SEEN}>{slide}</ActionBar> }
  else if (sheet === "discard" && state.refused !== null)
    card = { key: "discard", head: <Head {...discardQuestion(waiting.length)} onClose={close} />, body: <DiscardRows />, bar: <DiscardBar onClose={close} /> }
  else if (sheet === "add" && stop !== null && stopCan !== null)
    card = {
      key: `add-${stop.key}`,
      head: <Head title={`Add to stop ${stop.number}`} sub={[splitAddress(stop.stop.address).street, ...(stop.stop.status === "planned" ? [] : [stop.stop.status])].join(", ")} onClose={close} />,
      body: <AddBody stop={stop.stop} actions={stopCan} onAdd={setPage} />,
      ...(stopCan.outcome
        ? {
            bar: (
              <ActionBar>
                <Button label={`Complete stop ${stop.number}`} icon={Check} variant="main" size="complete" grow asleep={held} onPress={() => complete(stop.stop)} />
              </ActionBar>
            ),
          }
        : {}),
    }
  else if ((sheet === "vehicle" || sheet === "trailer") && actions.start)
    card = {
      key: sheet,
      head: <Head title={sheet === "vehicle" ? "Vehicle" : "Trailer"} sub={`For ${read.label}`} onClose={close} />,
      body: (
        <VehiclesBody
          trailer={sheet === "trailer"}
          vehicles={sheet === "vehicle" ? vehicles : trailers}
          picked={sheet === "vehicle" ? vehicleId : trailerId}
          planned={sheet === "vehicle" ? read.planned.vehicleId : read.planned.trailerId}
          onPick={(id) => {
            if (sheet === "vehicle") setVehicleId(id)
            else setTrailerId(id)
            close()
          }}
        />
      ),
    }
  else if (sheet === "see-stops" && !running && !over)
    card = { key: "see-stops", tall: true, head: <Head title={count(detail.progress.total, "stop")} sub={`${read.label}${starts}`} onClose={close} />, body: <StopsBody steps={steps} words={words} current={null} />, ...(actions.start ? { bar: <ActionBar>{startButton}</ActionBar> } : {}) }
  else if (sheet === "position" && actions.start)
    card = {
      key: "position",
      head: <Head title="Turn on position" onClose={close} />,
      body: <Txt tone="soft">{POSITION_OFF}</Txt>,
      bar: (
        <ActionBar>
          <Button label="Not now" size="bar" onPress={start} />
          <Button label="Open settings" variant="main" size="bar" grow onPress={() => void Linking.openSettings().catch(() => undefined)} />
        </ActionBar>
      ),
    }
  else if (over) {
    // The door names a session here only while it is open: one that has ended is among the route's sessions.
    const ended = waitingOn(waiting, read.id).findLast((entry) => entry.command.kind === "end-route")?.command.occurredAt ?? read.sessions.findLast((session) => session.endedAt !== null)?.endedAt ?? null
    // An end still to be sent closes the stops left as skipped, as the server will.
    const { progress } = detail
    const closed = actions.sending ? { ...progress, planned: 0, skipped: progress.skipped + progress.planned } : progress
    card = {
      key: "ended",
      body: <EndedContent route={read.label} cancelled={read.status === "cancelled"} when={whenLine(read.operatingDate, ended === null ? null : timeOn(ended, read.timezone))} progress={closed} unsent={actions.sending} />,
      bar: (
        <ActionBar>
          <Button label="Back to your routes" variant="main" size="bar" grow onPress={toYourRoutes} />
        </ActionBar>
      ),
    }
  } else if (!running)
    card = {
      key: "ready",
      body: (
        <>
          {said}
          <ReadyContent
            route={read.label}
            when={whenLine(read.operatingDate, read.plannedStartTime)}
            stops={count(detail.progress.total, "stop")}
            ready={read.status === "ready"}
            bring={bringLine(detail.pickups, jobs)}
            vehicle={{ label: vehicleOf(vehicleId) ?? null, planned: vehicleId !== "" && vehicleId === read.planned.vehicleId }}
            // A route of jobs is driven without a trailer unless the office planned one.
            trailer={trailers.length === 0 || (isJobRoute(read.pickups) && plannedOf(read.planned.trailerId, trailers) === "") ? null : { label: vehicleOf(trailerId) ?? "No trailer", planned: trailerId !== "" && trailerId === read.planned.trailerId }}
            onVehicle={() => setSheet("vehicle")}
            onTrailer={() => setSheet("trailer")}
          />
        </>
      ),
      bar: (
        <ActionBar {...(actions.start ? { note: POSITION_ON } : {})}>
          <Button label="See stops" size="bar" grow={!actions.start} onPress={() => setSheet("see-stops")} />
          {actions.start ? startButton : null}
        </ActionBar>
      ),
    }
  else if (paused !== null && opened === null)
    card = {
      key: "paused",
      body: (
        <>
          {said}
          <PausedContent route={read.label} since={timeOn(paused, read.timezone)} next={next} words={words} />
        </>
      ),
      bar: (
        <ActionBar over={undoBar}>
          <Button label="Continue route" icon={Play} variant="main" size="bar" grow asleep={held} onPress={resume} />
        </ActionBar>
      ),
    }
  else if (stop !== null && stopCan !== null)
    card = {
      key: stop.key,
      acts: stopRefusals.length === 0,
      body: (
        <>
          {said}
          <StopContent
            step={stop}
            total={detail.progress.total}
            job={jobs.get(stop.key)}
            actions={stopCan}
            rejections={stopRefusals}
            onDismiss={app.dismiss}
            onArrived={() => void app.tap({ kind: "arrive", routeId: read.id, body: { pickupId: stop.key } })}
            onAdd={at(stop.stop, () => setSheet("add"))}
            onNotDone={at(stop.stop, () => setPage("not-done"))}
            onProblem={at(stop.stop, () => setPage("problem"))}
            leave={leave}
          />
        </>
      ),
      bar: (
        <ActionBar over={undoBar}>
          {stopCan.outcome ? (
            <Button label="Complete" icon={Check} variant="main" size="complete" grow asleep={held} onPress={() => complete(stop.stop)} />
          ) : (
            <>
              {stopCan.sending ? <DirectionsButton stop={stop.stop} leave={leave} /> : null}
              <Button label={wayOn(next, stopCan.sending)} variant="main" size="bar" grow asleep={held} onPress={goOn} />
            </>
          )}
        </ActionBar>
      ),
    }
  else if (step?.kind === "unload")
    card = {
      key: step.key,
      acts: true,
      body: (
        <>
          {said}
          <UnloadContent step={step} station={stationOf(step.unloadingStationId)} next={steps.slice(steps.indexOf(step) + 1).find((later): later is StopStep => later.kind === "stop" && !later.done)} words={words} onOpen={open} leave={leave} />
        </>
      ),
      bar: (
        <ActionBar over={undoBar}>
          <Button label="Record unload" icon={Scales} variant="main" size="bar" grow asleep={held} onPress={() => setPage("unload")} />
        </ActionBar>
      ),
    }
  else
    card = {
      key: "closed",
      body: (
        <>
          {said}
          <ClosedContent route={read.label} progress={detail.progress} missed={missedOf(steps)} words={words} onOpen={open} />
        </>
      ),
      bar: (
        <ActionBar note={NOT_SEEN} over={undoBar}>
          {slide}
        </ActionBar>
      ),
    }

  // A refusal at a stop the driver has left: the bar leads back to it.
  const elsewhere = state.rejections.find((rejection) => rejection.routeId === read.id && rejection.pickupId !== null && rejection.pickupId !== step?.key)
  const wrote = unseen === 0 ? undefined : thread.messages?.findLast((message) => message.author === "office")
  const heading = step !== null && !step.done ? step.key : (next?.key ?? null)
  const lookedAt = step !== null && step.done ? step.key : null
  // A batch refused whole is every stop's that waits in it.
  const notTaken = state.refused === null ? refused : new Set([...refused, ...waiting.flatMap(({ command }) => pickupIdOf(command) ?? [])])
  const pins = mapPins(steps, me.unloadingStations, { heading: running ? heading : null, opened: lookedAt, sending, refused: notTaken })
  const route = { code: read.label, line: doneLine(detail.progress) }
  return (
    <>
      <MapScreen
        map={<RouteMap pins={pins} legs={mapLegs(state.roads[read.id], steps, running ? heading : null, over ? "over" : running ? "underway" : "before")} at={step === null ? null : placeOf(step, me.unloadingStations)} going={step?.done !== true} viewKey={step?.key ?? "all"} centred={centred} covered={card.acts === true ? covered : { ...covered, opening: null }} />}
        onCovered={setCovered}
        cardKey={card.key}
        tall={card.tall === true}
        top={
          running ? (
            <>
              <RoundButton label="Back to your routes" icon={ArrowLeft} onPress={toYourRoutes} />
              <RoutePill {...route} onPress={() => setSheet(sheet === "stops" ? null : "stops")} />
              <RoundButton label="Route options" icon={DotsThree} onPress={() => setSheet("options")} />
            </>
          ) : (
            <>
              {over ? <Brand on="map" driver={me.driver.name} /> : <RoundButton label="Back to your routes" icon={ArrowLeft} onPress={toYourRoutes} />}
              <RoundButton label="Your account" icon={User} onPress={() => setPage("account")} />
            </>
          )
        }
        // One thing at a time: nothing while the Undo can be pressed, or while the card is of something else.
        float={
          undo !== null || sheet !== null ? null : (
            <SyncCard
              routeId={read.id}
              timeZone={read.timezone}
              numberOf={numberOf}
              elsewhere={elsewhere === undefined ? null : { number: numberOf(elsewhere.pickupId), open: () => elsewhere.pickupId !== null && open(elsewhere.pickupId) }}
              message={wrote === undefined ? null : { from: officeLine(wrote), text: wrote.body, read: () => setPage("messages") }}
              unsentRefused={thread.refused !== null}
              onMessages={() => setPage("messages")}
              onDiscard={() => setSheet("discard")}
            />
          )
        }
        {...(card.acts === true
          ? {
              acts: {
                aside: <RoundButton label={`Messages with the office${unseen === 0 ? "" : `, ${unseen} new`}`} icon={ChatText} count={unseen} onPress={() => setPage("messages")} />,
                others: (
                  <>
                    <RoundButton label="Centre on me" icon={CrosshairSimple} onPress={() => setCentred(centred + 1)} />
                    <Button label="All stops" icon={ListBullets} variant="float" onPress={() => setSheet("stops")} />
                  </>
                ),
              },
            }
          : {})}
        {...(card.head === undefined ? {} : { head: card.head })}
        {...(card.bar === undefined ? {} : { bar: card.bar })}
      >
        {card.body}
      </MapScreen>

      {page === "account" ? <AccountPage onClose={closePage} /> : null}
      {page === "messages" ? <MessagesPage route={read.label} timeZone={read.timezone} thread={thread} onClose={closeMessages} /> : null}
      {page === "unload" ? (
        <UnloadPage
          me={me}
          route={detail}
          stationId={step?.kind === "unload" ? step.unloadingStationId : undefined}
          onClose={closePage}
          onConfirm={(body) => {
            goOn()
            void app.tap({ kind: "record-unload", routeId: read.id, body }).then((commandId) => setConfirmed({ commandId, kind: "record-unload" }))
          }}
        />
      ) : null}
      {page === "route-problem" ? (
        <ProblemPage
          of={{ route: read.label }}
          onClose={closePage}
          onConfirm={(reason, note) => {
            goOn()
            void app.tap({ kind: "report-problem", routeId: read.id, body: { reason, note } }).then((commandId) => setConfirmed({ commandId, kind: "report-problem" }))
          }}
        />
      ) : null}
      {stop === null || page === null ? null : <StopPages page={page} step={stop} onClose={closePage} onReported={() => setSheet(null)} onClosed={goOn} />}
    </>
  )
}

/** What the driver tells a stop, each on a page over the card it was opened from. */
function StopPages({ page, step: { stop, number }, onClose, onReported, onClosed }: { page: PageOf; step: StopStep; onClose: () => void; onReported: () => void; onClosed: () => void }) {
  const app = useDriverApp()
  const { routeId, id: pickupId } = stop
  const add = (tap: Tap) => {
    onClose()
    void app.tap(tap)
  }
  if (page === "weight") return <NumberPage title="Weight" sub={weightLine(stop, number)} unit="kg" max={WEIGHT_MAX_KG} onClose={onClose} onConfirm={(weightKg) => add({ kind: "add-weight", routeId, body: { pickupId, weightKg } })} />
  if (page === "volume") return <NumberPage title="Volume" sub={volumeLine(stop, number)} unit="L" max={LITRES_MAX} onClose={onClose} onConfirm={(volumeLitres) => add({ kind: "record-volume", routeId, body: { pickupId, volumeLitres } })} />
  if (page === "fill") return <FillPage stop={stop} number={number} onClose={onClose} onConfirm={(fill) => add({ kind: "record-fill", routeId, body: { pickupId, fill } })} />
  if (page === "note") return <NotePage stop={stop} number={number} onClose={onClose} onConfirm={(note) => add({ kind: "add-note", routeId, body: { pickupId, note } })} />
  if (page === "photo") return <PhotoPage title={`Photo of stop ${number}`} sub={splitAddress(stop.address).street} confirm="Send photo" onClose={onClose} onPhoto={(photo) => add({ kind: "add-photo", routeId, body: { pickupId }, object: photo })} />
  if (page === "problem")
    return (
      <ProblemPage
        of={{ stop, number }}
        onClose={onClose}
        onConfirm={(reason, note, photo) => {
          onClose()
          onReported()
          void withPhoto(app, photo, routeId, pickupId, { kind: "report-problem", routeId, body: { pickupId, reason, note } })
        }}
      />
    )
  if (page === "not-done")
    return (
      <NotDonePage
        stop={stop}
        number={number}
        onClose={onClose}
        onConfirm={(as, reason, note, photo) => {
          onClosed()
          void withPhoto(app, photo, routeId, pickupId, { kind: as === "skip" ? "skip-pickup" : "fail-pickup", routeId, body: { pickupId, reason, ...(note === undefined ? {} : { note }) } })
        }}
      />
    )
  return null
}

function DirectionsButton({ stop, leave }: { stop: DriverPickup; leave: (url: string) => void }) {
  const maps = mapsHref(stop.location)
  return maps === null ? null : <Button label="Directions" icon={DirectionsIcon} size="bar" onPress={() => leave(maps)} />
}

/** From a stop there is nothing left to do at to the step at hand. */
const wayOn = (next: RouteStep | null, forward: boolean): string => (next === null ? "Back to the route" : `${forward ? "Go" : "Back"} to ${next.kind === "unload" ? "unload" : `stop ${next.number}`}`)

/** How long a send takes before the driver is told of it: most are over sooner, and a card that comes and goes at every tap is noise. */
export const SENDING_AFTER_MS = 2_000

type SyncCardProps = {
  routeId: string
  timeZone: string | undefined
  numberOf: (pickupId: string) => number | undefined
  elsewhere: { number: number | undefined; open: () => void } | null
  /** The office's last word, not read yet. */
  message: { from: string; text: string; read: () => void } | null
  /** Whether the server would not take a word of the driver's on this route. */
  unsentRefused: boolean
  onMessages: () => void
  onDiscard: () => void
}

/** What the phone has to say on the map: a refusal first, then no signal, then the office's word, then a send that takes its time. */
function SyncCard({ routeId, timeZone, numberOf, elsewhere, message, unsentRefused, onMessages, onDiscard }: SyncCardProps) {
  const retry = useRetry()
  const { waiting, refused, unreachable, shownFrom } = useDriverAppState()
  const unsent = useMessageOutbox().state.unsent.filter((message) => message.refused === null).length
  if (refused !== null)
    return (
      <SyncBar state="refused" title={`${count(waiting.length, "action")} not accepted`} action={{ label: "See it", onPress: onDiscard }}>
        {refused}
      </SyncBar>
    )
  if (elsewhere !== null) return <SyncBar state="refused" title={elsewhere.number === undefined ? "A stop was not accepted" : `Stop ${elsewhere.number} was not accepted`} action={{ label: "See it", onPress: elsewhere.open }} />
  if (unsentRefused) return <SyncBar state="refused" title="A message was not accepted" action={{ label: "See it", onPress: onMessages }} />
  const kept = shownFrom.routes[routeId]
  if (unreachable || kept !== undefined)
    return (
      <SyncBar state="offline" title="No connection" testID={kept === undefined ? undefined : "offline-copy"} action={{ label: "Retry", onPress: () => void retry() }}>
        {waiting.length + unsent === 0 && kept !== undefined ? keptLine("This route", kept, timeZone) : savedLine(waiting.length, unsent)}
      </SyncBar>
    )
  if (message !== null)
    return (
      <SyncBar state="message" title={message.from} action={{ label: "Read", onPress: message.read }}>
        {message.text}
      </SyncBar>
    )
  return waiting.length === 0 ? null : <SlowSend line={sendingLine(waiting, numberOf)} />
}

function SlowSend({ line }: { line: string }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SENDING_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  return slow ? <SyncBar state="sending" title={line} /> : null
}
