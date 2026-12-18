// The Driver App's route screen (#145, ADR-0014), as the web's is
// (apps/web/components/waste/driver/driver-route-screen.tsx), from
// `GET /driver/routes/:id`: the stops in the order they are driven (the
// Plan's `sequence` where there is one, else `position`), with the Plan's
// unload visits on the way between them (O15 of #290), each with its address,
// container (none at an address-only stop the office added, #111), fraction
// and status, the place's instructions to the driver where it has some (never
// the office's own notes), and an "Open in Maps" button over its own point,
// and per stop: arrived, scan the container to confirm it (O19 of #290),
// complete, skip, fail, report a problem, add a note, record a weight (O2 of
// #290), a fill level (M23 of #293), a tank's litres (M11 of #293), a
// signature, and a photo with a skip, a failure or a problem — of any stop
// where the deployment offers it (O1). On the route: the next places still to
// do handed to Maps in one link, report a problem, pause or resume, record an
// unload (any time while active, never required) and end the route behind a
// confirm that counts the stops still planned; and the route's messages with
// the office. What the read model makes impossible is not offered and a stop
// with a command waiting shows "Sending" until the server has answered;
// everything else is sent and the server decides (@waste/driver-app/
// route-view). The web's app-shell effect has no place here: the screens are
// in the app already. A map link is handed to the phone, which opens its maps
// app or its browser.
import { useEffect, useState } from "react"
import { Linking, StyleSheet, Text, View } from "react-native"
import { router } from "expo-router"
import { ArrowLeft, Barcode, Camera, CheckCircle, Drop, FlagCheckered, Gauge, Info, MapPin, MapTrifold, NavigationArrow, NotePencil, Pause, Play, Scales, Signature, SkipForward, Truck, Warning, XCircle } from "phosphor-react-native"

import type { DriverMe, DriverPickup, DriverRouteDetail, DriverUnloadingStation } from "@waste/contracts/driver-commands"
import { formatShortDay } from "@waste/domain/days"
import { stopsInOrder } from "@waste/domain/execution/routes"
import type { PickupStatus } from "@waste/domain/execution/vocabulary"
import type { ProofBytes } from "@waste/driver-app/commands"
import { scanOffered } from "@waste/driver-app/container-scan"
import type { DriverAppController, Tap } from "@waste/driver-app/driver-app"
import { sessionRecords } from "@waste/driver-app/position-recorder"
import { endRouteWarning, entriesInOrder, fillQuestion, mapsHref, routeActions, routeMapsHref, stopActions, stopCollects, stopServices, waitingOn, type ConfirmedTap } from "@waste/driver-app/route-view"
import { FILL_LABELS } from "@waste/driver-app/words/fill-levels"
import { PICKUP_STATUS_LABELS, pickupReasonLabel, ROUTE_STATUS_LABELS } from "@waste/driver-app/words/route-labels"
import { tankSummary } from "@waste/driver-app/words/tank-words"

import { STOP_PHOTOS } from "../config"
import { useDriverApp, useDriverAppState } from "../providers/phone-provider"
import { Badge, Button, Card, Notice, Row, Stack, Txt } from "../ui/kit"
import { space, useTheme, type Tone } from "../ui/theme"
import { EndRouteDialog, FillDialog, NoteDialog, ReasonDialog, UnloadDialog, VolumeDialog, WeightDialog } from "./driver-dialogs"
import { KeptNotice, progressLine, RejectionList, TapConfirmation } from "./driver-parts"
import { PhotoDialog, SignatureDialog } from "./proof-dialogs"
import { DriverRouteMessages } from "./route-messages"
import { ScanDialog } from "./scan-sheet"

/** The web's `DriverLink href="/driver"`: back to the start screen, the way the driver came where there is one. */
function toYourRoutes() {
  if (router.canGoBack()) router.back()
  else router.replace("/")
}

/** Hands a Maps link to the phone. Every phone opens a web link, so a refusal has nothing to tell the driver. */
function openMaps(url: string) {
  void Linking.openURL(url).catch(() => undefined)
}

/** A stop's status in its tone: the web draws a stop to do in outline and a decided one filled. */
const STOP_TONES: Readonly<Record<PickupStatus, Tone>> = { planned: "neutral", completed: "success", skipped: "warning", failed: "destructive" }

/** A photo taken with a stop's exception goes first, then the exception: the queue sends in the order of the taps. Answers the exception's command id. */
async function withPhoto(app: DriverAppController, photo: ProofBytes | null, routeId: string, pickupId: string, then: Tap): Promise<string> {
  if (photo !== null) await app.tap({ kind: "add-photo", routeId, body: { pickupId }, object: photo })
  return app.tap(then)
}

/** The route screen's content, under `DriverFrame`: the way back to the driver's routes, and the route as the door last answered it. */
export function DriverRouteScreen({ routeId }: { routeId: string }) {
  const app = useDriverApp()
  useEffect(() => app.watchRoute(routeId), [app, routeId])
  return (
    <>
      <Button label="Your routes" icon={ArrowLeft} variant="ghost" style={styles.back} onPress={toYourRoutes} />
      <RouteContent routeId={routeId} />
    </>
  )
}

function RouteContent({ routeId }: { routeId: string }) {
  const state = useDriverAppState()
  const read = state.routes[routeId]
  if (read === undefined || state.me === null) {
    return (
      <Txt variant="small" muted center style={styles.loading}>
        {state.unreachable ? "The route could not be read yet." : "Loading the route…"}
      </Txt>
    )
  }
  if (read.status === "missing") {
    return (
      <Card>
        <Txt variant="small">{read.sentence}</Txt>
      </Card>
    )
  }
  return <RouteDetailView detail={read.detail} me={state.me} />
}

function RouteDetailView({ detail, me }: { detail: DriverRouteDetail; me: DriverMe }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  const theme = useTheme()
  const actions = routeActions(detail, detail.session, state.waiting)
  const waiting = waitingOn(state.waiting, detail.id).length
  const rejections = state.rejections.filter((rejection) => rejection.routeId === detail.id && rejection.pickupId === null)
  const routeMaps = routeMapsHref(detail, state.waiting)
  // What each stop is for, read once for the route rather than per card.
  const services = stopServices(detail.pickups)
  // A stop's number counts the stops alone, the unload visits between them unnumbered.
  const numbers = new Map(stopsInOrder(detail.pickups).map((stop, index) => [stop.id, index + 1]))
  const [dialog, setDialog] = useState<"report" | "unload" | "end" | null>(null)
  const close = (open: boolean) => {
    if (!open) setDialog(null)
  }
  // The last problem reported or unload recorded on the route, confirmed until dismissed or replaced.
  const [confirmed, setConfirmed] = useState<ConfirmedTap | null>(null)
  const confirm = (kind: ConfirmedTap["kind"]) => (commandId: string) => setConfirmed({ commandId, kind })

  return (
    <Stack gap={space.lg}>
      <Card accessibilityLabel={`Route ${detail.label}`}>
        <Row justify="space-between" align="flex-start" wrap={false}>
          <Stack gap={2} style={styles.shrink}>
            <Txt variant="title">{detail.label}</Txt>
            <Txt variant="small" muted>
              {formatShortDay(detail.operatingDate)}
            </Txt>
            <Txt variant="small" muted>
              {progressLine(detail.progress)}
            </Txt>
            {/* Not the web's sentence, which ends "and this screen is open": the phone follows an open session from every screen and with the app behind another (ADR-0014), and the driver is told what is so. */}
            {sessionRecords(detail, me.driver.id) ? (
              <Txt variant="small" muted>
                Your position is shared with the office while this route runs, also when this app is not on screen.
              </Txt>
            ) : null}
          </Stack>
          <Stack gap={space.xs} style={styles.badges}>
            <Badge label={ROUTE_STATUS_LABELS[detail.status]} tone={detail.status === "active" ? "info" : "neutral"} />
            {detail.session?.pausedAt != null ? <Badge label="Paused" /> : null}
            {waiting > 0 ? <Badge label={`Sending ${waiting}`} /> : null}
          </Stack>
        </Row>
        <KeptNotice readAt={state.shownFrom.routes[detail.id]} timeZone={detail.timezone} />
        <RejectionList rejections={rejections} onDismiss={app.dismiss} />
        <TapConfirmation tap={confirmed} onDismiss={() => setConfirmed(null)} />
        {routeMaps !== null ? <Button label="Navigate the next stops in Maps" icon={MapTrifold} variant="outline" onPress={() => openMaps(routeMaps)} /> : null}
        {detail.status === "ready" && !actions.sending ? (
          <Txt variant="small" muted>
            Start this route from{" "}
            <Text accessibilityRole="link" onPress={toYourRoutes} style={[styles.link, { color: theme.foreground }]}>
              your routes
            </Text>
            .
          </Txt>
        ) : null}
        {actions.pause || actions.resume || actions.report || actions.unload || actions.end ? (
          <View style={styles.grid}>
            {actions.resume ? (
              <Button label="Resume" icon={Play} variant="outline" style={styles.cell} onPress={() => void app.tap({ kind: "resume", routeId: detail.id, body: {} })} />
            ) : (
              <Button label="Pause" icon={Pause} variant="outline" style={styles.cell} disabled={!actions.pause} onPress={() => void app.tap({ kind: "pause", routeId: detail.id, body: {} })} />
            )}
            <Button label="Record unload" icon={Scales} variant="outline" style={styles.cell} disabled={!actions.unload} onPress={() => setDialog("unload")} />
            <Button label="Report a problem" icon={Warning} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("report")} />
            <Button label="End route" icon={FlagCheckered} style={styles.cell} disabled={!actions.end} onPress={() => setDialog("end")} />
          </View>
        ) : null}
      </Card>

      {/* A plain list inside the frame's scroll: a route's tens of stops are drawn at once, as the web's are. */}
      <View accessibilityRole="list" accessibilityLabel="Stops" style={styles.stops}>
        {entriesInOrder(detail.pickups, detail.activePlan).map((entry, index) =>
          entry.kind === "stop" ? (
            <StopCard key={entry.stop.id} detail={detail} stop={entry.stop} number={numbers.get(entry.stop.id) ?? index + 1} service={services.get(entry.stop.id) ?? null} numberOf={(id) => numbers.get(id)} />
          ) : (
            <UnloadCard key={`unload-${index}`} station={me.unloadingStations.find((candidate) => candidate.id === entry.unloadingStationId)} recordable={actions.unload} onRecord={() => setDialog("unload")} />
          ),
        )}
      </View>

      <ReasonDialog
        open={dialog === "report"}
        onOpenChange={close}
        title="Report a problem on the route"
        confirm="Report problem"
        noteRequired
        takesPhoto={false}
        onConfirm={(reason, note) => void app.tap({ kind: "report-problem", routeId: detail.id, body: { reason, note: note ?? "" } }).then(confirm("report-problem"))}
      />
      <UnloadDialog open={dialog === "unload"} onOpenChange={close} me={me} route={detail} onConfirm={(body) => void app.tap({ kind: "record-unload", routeId: detail.id, body }).then(confirm("record-unload"))} />
      <EndRouteDialog open={dialog === "end"} onOpenChange={close} warning={endRouteWarning(detail, state.waiting)} onConfirm={() => void app.tap({ kind: "end-route", routeId: detail.id, body: {} })} />
      <DriverRouteMessages routeId={detail.id} timeZone={detail.timezone} />
    </Stack>
  )
}

/** An unload visit the active Plan makes on the way (O15 of #290): the vehicle is full here, so it empties at the station and goes on. */
function UnloadCard({ station, recordable, onRecord }: { station: DriverUnloadingStation | undefined; recordable: boolean; onRecord: () => void }) {
  const theme = useTheme()
  const maps = station === undefined ? null : mapsHref(station.location)
  return (
    <Card accessibilityLabel="Unload on the way" style={styles.dashed}>
      <Row align="flex-start" gap={space.md} wrap={false}>
        <Truck size={20} color={theme.foreground} style={styles.glyph} />
        <Stack gap={2} style={styles.shrink}>
          <Txt variant="heading" header>
            {`Unload at ${station?.name ?? "the unloading station"}`}
          </Txt>
          <Txt variant="small" muted>
            The vehicle is full here: empty it at the station, then go on to the next stop.
          </Txt>
        </Stack>
      </Row>
      <Row>
        {maps !== null ? <Button label="Open in Maps" icon={NavigationArrow} variant="ghost" onPress={() => openMaps(maps)} /> : null}
        <Button label="Record unload" icon={Scales} variant="outline" disabled={!recordable} onPress={onRecord} />
      </Row>
    </Card>
  )
}

function StopCard({ detail, stop, number, service, numberOf }: { detail: DriverRouteDetail; stop: DriverPickup; number: number; service: string | null; numberOf: (pickupId: string) => number | undefined }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  const actions = stopActions(detail, stop, state.waiting)
  const rejections = state.rejections.filter((rejection) => rejection.pickupId === stop.id)
  const maps = mapsHref(stop.location)
  const [dialog, setDialog] = useState<"skip" | "fail" | "report" | "note" | "weight" | "fill" | "volume" | "signature" | "photo" | "scan" | null>(null)
  const close = (open: boolean) => {
    if (!open) setDialog(null)
  }
  // The last problem reported at this stop, confirmed until dismissed or replaced.
  const [reported, setReported] = useState<ConfirmedTap | null>(null)

  return (
    <Card accessibilityLabel={`Stop ${number}`}>
      <Row justify="space-between" align="flex-start" wrap={false}>
        <Stack gap={2} style={styles.shrink}>
          <Txt variant="small" muted>
            {`Stop ${number}`}
          </Txt>
          <Txt variant="heading" header>
            {stop.address}
          </Txt>
          <Txt variant="small" muted>
            {stopCollects(stop)}
          </Txt>
          {stop.reason !== null ? (
            <Txt variant="small" muted>
              {`${PICKUP_STATUS_LABELS[stop.status]} · ${pickupReasonLabel(stop.reason)}`}
            </Txt>
          ) : null}
        </Stack>
        <Stack gap={space.xs} style={styles.badges}>
          <Badge label={PICKUP_STATUS_LABELS[stop.status]} tone={STOP_TONES[stop.status]} />
          {stop.status === "planned" && stop.arrivedAt !== null ? <Badge label="Arrived" /> : null}
          {/* Truthy, not non-null: an API from before the scan answers none at all. */}
          {stop.containerConfirmedAt ? <Badge label="Container confirmed" /> : null}
          {/* Truthy, not non-null: an API from before the estimate answers none at all. */}
          {stop.fill ? <Badge label={FILL_LABELS[stop.fill]} /> : null}
          {service !== null ? <Badge label={service} /> : null}
          {actions.sending ? <Badge label="Sending" /> : null}
        </Stack>
      </Row>
      {/* Truthy, not non-null: an API from before the field answers none at all, and an empty note is worse than none. */}
      {stop.driverInstructions ? (
        <View accessibilityLabel="Driver instructions">
          <Notice role="note" icon={Info}>
            {stop.driverInstructions}
          </Notice>
        </View>
      ) : null}
      {/* Truthy, not non-null: an API from before the tank register answers none at all (M11 of #293). */}
      {stop.tank ? (
        <View accessibilityLabel="Tank">
          <Notice role="note" icon={Drop}>
            {tankSummary(stop.tank)}
          </Notice>
        </View>
      ) : null}
      <RejectionList rejections={rejections} onDismiss={app.dismiss} />
      <TapConfirmation tap={reported} onDismiss={() => setReported(null)} />
      {maps !== null || actions.arrive || scanOffered(stop, actions) ? (
        <Row>
          {maps !== null ? <Button label="Open in Maps" icon={NavigationArrow} variant="ghost" onPress={() => openMaps(maps)} /> : null}
          {actions.arrive ? <Button label="Arrived" icon={MapPin} variant="outline" onPress={() => void app.tap({ kind: "arrive", routeId: detail.id, body: { pickupId: stop.id } })} /> : null}
          {scanOffered(stop, actions) ? <Button label="Scan container" icon={Barcode} variant="outline" onPress={() => setDialog("scan")} /> : null}
        </Row>
      ) : null}
      {actions.outcome || actions.report ? (
        <View style={styles.grid}>
          {/* A decided stop keeps its problem report, a note and a weight: its outcome stands, and a second is the office's correction. */}
          {stop.status === "planned" ? (
            <>
              <Button label="Complete" icon={CheckCircle} style={styles.cell} disabled={!actions.outcome} onPress={() => void app.tap({ kind: "complete-pickup", routeId: detail.id, body: { pickupId: stop.id } })} />
              <Button label="Skip" icon={SkipForward} variant="outline" style={styles.cell} disabled={!actions.outcome} onPress={() => setDialog("skip")} />
              <Button label="Fail" icon={XCircle} variant="outline" style={styles.cell} disabled={!actions.outcome} onPress={() => setDialog("fail")} />
            </>
          ) : null}
          <Button label="Problem" icon={Warning} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("report")} />
          <Button label="Note" icon={NotePencil} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("note")} />
          <Button label="Weight" icon={Scales} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("weight")} />
          {/* A stop with a container is estimated (M23 of #293): what right-sizing reads; an address's sacks have no size to right-size. */}
          {stop.containerId !== null ? <Button label="Fill" icon={Gauge} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("fill")} /> : null}
          {stop.tank ? <Button label="Volume" icon={Drop} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("volume")} /> : null}
          <Button label="Signature" icon={Signature} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("signature")} />
          {STOP_PHOTOS ? <Button label="Photo" icon={Camera} variant="outline" style={styles.cell} disabled={!actions.report} onPress={() => setDialog("photo")} /> : null}
        </View>
      ) : null}
      <ScanDialog
        open={dialog === "scan"}
        onOpenChange={close}
        title={`Scan the container at stop ${number}`}
        description={stop.containerLabel === null ? stop.address : `${stop.containerLabel} · ${stop.address}`}
        stopId={stop.id}
        numberOf={numberOf}
        identify={(code) => app.identify(detail.id, code)}
        onConfirm={(identification) => void app.tap({ kind: "arrive", routeId: detail.id, body: { pickupId: stop.id, identification } })}
      />
      <ReasonDialog
        open={dialog === "skip"}
        onOpenChange={close}
        title={`Skip stop ${number}`}
        description={stop.address}
        confirm="Skip stop"
        noteRequired={false}
        takesPhoto
        onConfirm={(reason, note, photo) => void withPhoto(app, photo, detail.id, stop.id, { kind: "skip-pickup", routeId: detail.id, body: { pickupId: stop.id, reason, ...(note === undefined ? {} : { note }) } })}
      />
      <ReasonDialog
        open={dialog === "fail"}
        onOpenChange={close}
        title={`Fail stop ${number}`}
        description={stop.address}
        confirm="Fail stop"
        noteRequired={false}
        takesPhoto
        onConfirm={(reason, note, photo) => void withPhoto(app, photo, detail.id, stop.id, { kind: "fail-pickup", routeId: detail.id, body: { pickupId: stop.id, reason, ...(note === undefined ? {} : { note }) } })}
      />
      <ReasonDialog
        open={dialog === "report"}
        onOpenChange={close}
        title={`Report a problem at stop ${number}`}
        description={stop.address}
        confirm="Report problem"
        noteRequired
        takesPhoto
        onConfirm={(reason, note, photo) => void withPhoto(app, photo, detail.id, stop.id, { kind: "report-problem", routeId: detail.id, body: { pickupId: stop.id, reason, note: note ?? "" } }).then((commandId) => setReported({ commandId, kind: "report-problem" }))}
      />
      <NoteDialog open={dialog === "note"} onOpenChange={close} title={`A note on stop ${number}`} description={stop.address} onConfirm={(note) => void app.tap({ kind: "add-note", routeId: detail.id, body: { pickupId: stop.id, note } })} />
      <SignatureDialog
        open={dialog === "signature"}
        onOpenChange={close}
        title={`Signature at stop ${number}`}
        description={stop.address}
        onConfirm={(signature) => void app.tap({ kind: "add-signature", routeId: detail.id, body: { pickupId: stop.id }, object: signature })}
      />
      <PhotoDialog open={dialog === "photo"} onOpenChange={close} title={`A photo of stop ${number}`} description={stop.address} onConfirm={(photo) => void app.tap({ kind: "add-photo", routeId: detail.id, body: { pickupId: stop.id }, object: photo })} />
      <FillDialog
        open={dialog === "fill"}
        onOpenChange={close}
        {...fillQuestion(stop, number)}
        current={stop.fill ?? null}
        onConfirm={(fill) => void app.tap({ kind: "record-fill", routeId: detail.id, body: { pickupId: stop.id, fill } })}
      />
      <VolumeDialog open={dialog === "volume"} onOpenChange={close} title={`Volume at stop ${number}`} description={stop.tank ? tankSummary(stop.tank) : stop.address} onConfirm={(volumeLitres) => void app.tap({ kind: "record-volume", routeId: detail.id, body: { pickupId: stop.id, volumeLitres } })} />
      <WeightDialog open={dialog === "weight"} onOpenChange={close} title={`Weight at stop ${number}`} description={stopCollects(stop)} onConfirm={(weightKg) => void app.tap({ kind: "add-weight", routeId: detail.id, body: { pickupId: stop.id, weightKg } })} />
    </Card>
  )
}

const styles = StyleSheet.create({
  back: { alignSelf: "flex-start" },
  loading: { paddingVertical: space.xxl },
  shrink: { flexShrink: 1 },
  badges: { alignItems: "flex-end" },
  link: { textDecorationLine: "underline" },
  // Two columns, as the web's grid: a last button alone keeps its half.
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  cell: { flexBasis: "40%", flexGrow: 1, maxWidth: "50%" },
  stops: { gap: space.md },
  dashed: { borderStyle: "dashed" },
  glyph: { marginTop: 2 },
})
