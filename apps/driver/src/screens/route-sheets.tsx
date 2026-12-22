// The sheets over the route screen (ADR-0014): all its stops, what the route
// itself can be told, and what can be added to a stop. A form opened from one
// is drawn inside it, so that closing the form comes back to the sheet, and a
// phone is never asked to raise one sheet while another falls.
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { Camera, CaretDown, CaretUp, Check, Drop, FlagCheckered, Gauge, MapTrifold, NotePencil, Pause, Play, Scales, SkipForward, Truck, Warning, X } from "phosphor-react-native"

import type { DriverMe, DriverPickup, DriverRouteDetail } from "@waste/contracts/driver-commands"
import { formatShortDay } from "@waste/domain/days"
import type { ProofBytes } from "@waste/driver-app/commands"
import type { DriverAppController, Tap } from "@waste/driver-app/driver-app"
import { sessionRecords } from "@waste/driver-app/position-recorder"
import { endRouteWarning, fillQuestion, routeActions, routeMapsHref, stopCollects, type ConfirmedTap, type StopActions } from "@waste/driver-app/route-view"
import { outcomeLine, splitAddress, stopsLeft, type RouteStep, type StopJob, type StopStep } from "@waste/driver-app/stop-view"
import { count } from "@waste/domain/text"
import { FILL_LABELS } from "@waste/driver-app/words/fill-levels"
import { tankSummary } from "@waste/driver-app/words/tank-words"

import { STOP_PHOTOS } from "../config"
import { useDriverApp, useDriverAppState } from "../providers/phone-provider"
import { Chip, MainButton, Marker, PressRow, Tile } from "../ui/drive"
import { Button, Divider, Sheet, Stack, Txt, type Icon } from "../ui/kit"
import { space, useTheme } from "../ui/theme"
import { EndRouteDialog, FillDialog, NoteDialog, ProblemDialog, UnloadDialog, VolumeDialog, WeightDialog } from "./driver-dialogs"
import { TapConfirmation } from "./driver-parts"
import { PhotoDialog } from "./proof-dialogs"

/** A photo taken with a stop's exception goes first, then the exception: the queue sends in the order of the taps. Answers the exception's command id. */
export async function withPhoto(app: DriverAppController, photo: ProofBytes | null, routeId: string, pickupId: string, then: Tap): Promise<string> {
  if (photo !== null) await app.tap({ kind: "add-photo", routeId, body: { pickupId }, object: photo })
  return app.tap(then)
}

const OUTCOME_ICONS: Readonly<Record<Exclude<DriverPickup["status"], "planned">, Icon>> = { completed: Check, skipped: SkipForward, failed: X }

export type StopsSheetProps = {
  open: boolean
  onClose: () => void
  detail: DriverRouteDetail
  steps: readonly RouteStep[]
  jobs: ReadonlyMap<string, StopJob>
  stationName: (id: string) => string
  /** The step on the screen behind. */
  current: string | null
  /** Whether a stop's outcome waits to be sent. */
  sending: (pickupId: string) => boolean
  onOpenStep: (key: string) => void
  /** Hands a link to the phone. */
  leave: (url: string) => void
}

/** Every stop of the route: those left in the order they are driven, and the finished ones behind one row, for a stop to go back to. */
export function StopsSheet({ open, onClose, detail, steps, jobs, stationName, current, sending, onOpenStep, leave }: StopsSheetProps) {
  const theme = useTheme()
  const { waiting } = useDriverAppState()
  const [finishedShown, setFinishedShown] = useState(false)
  const left = steps.filter((step) => !step.done)
  const finished = steps.filter((step): step is StopStep => step.kind === "stop" && step.done)
  const maps = routeMapsHref(detail, waiting)
  const pick = (key: string) => {
    onOpenStep(key)
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title={stopsLeft(detail.progress)} {...(maps === null ? {} : { footer: <Button label="Open next stops in Maps" icon={MapTrifold} variant="outline" grow onPress={() => leave(maps)} /> })}>
      {left.length === 0 ? null : (
        <View accessibilityRole="list" accessibilityLabel="Stops left" style={styles.list}>
          {left.map((step) =>
            step.kind === "stop" ? (
              <StopRow key={step.key} step={step} job={jobs.get(step.key)} current={step.key === current} sending={sending(step.key)} onPress={() => pick(step.key)} />
            ) : (
              <PressRow key={step.key} label={`Unload at ${stationName(step.unloadingStationId)}`} detail="The vehicle is full here" lead={<Marker icon={Truck} current={step.key === current} />} current={step.key === current} onPress={() => pick(step.key)} />
            ),
          )}
        </View>
      )}
      {finished.length === 0 ? null : (
        <View style={styles.list}>
          <PressRow label={count(finished.length, "finished stop")} lead={<Marker icon={Check} />} end={finishedShown ? <CaretUp size={18} color={theme.mutedForeground} weight="bold" /> : <CaretDown size={18} color={theme.mutedForeground} weight="bold" />} onPress={() => setFinishedShown(!finishedShown)} />
          {finishedShown ? finished.map((step) => <StopRow key={step.key} step={step} job={jobs.get(step.key)} current={step.key === current} sending={sending(step.key)} onPress={() => pick(step.key)} />) : null}
        </View>
      )}
    </Sheet>
  )
}

/** A stop in a list: its street under its number, and what became of it. */
export function StopRow({ step: { stop, number }, job, current = false, sending, onPress }: { step: StopStep; job: StopJob | undefined; current?: boolean; sending: boolean; onPress: () => void }) {
  const { street } = splitAddress(stop.address)
  const chip = sending ? <Chip label="Sending" /> : job !== undefined && stop.status === "planned" ? <Chip label={job.chip} tone="accent" /> : undefined
  return (
    <PressRow
      label={`${number}. ${street}`}
      detail={stop.status === "planned" ? stopCollects(stop) : outcomeLine(stop)}
      lead={stop.status === "planned" ? <Marker number={number} current={current} /> : <Marker icon={OUTCOME_ICONS[stop.status]} current={current} />}
      {...(chip === undefined ? {} : { end: chip })}
      current={current}
      onPress={onPress}
    />
  )
}

export type RouteOptionsProps = {
  open: boolean
  onClose: () => void
  detail: DriverRouteDetail
  me: DriverMe
  onConfirmed: (tap: ConfirmedTap) => void
  /** The route's end was confirmed: the screen leaves the stop it stood at. */
  onEnd: () => void
  leave: (url: string) => void
}

/** What the route itself can be told, away from the stop: none of it is needed at every one. */
export function RouteOptionsSheet({ open, onClose, detail, me, onConfirmed, onEnd, leave }: RouteOptionsProps) {
  const app = useDriverApp()
  const { waiting } = useDriverAppState()
  const [dialog, setDialog] = useState<"report" | "unload" | "end" | null>(null)
  const actions = routeActions(detail, detail.session, waiting)
  const maps = routeMapsHref(detail, waiting)
  const vehicle = me.vehicles.find((candidate) => candidate.id === (detail.session?.vehicleId ?? detail.planned.vehicleId))
  const left = detail.progress.planned
  const closing = (shown: boolean) => {
    if (!shown) setDialog(null)
  }
  const confirmed = (kind: ConfirmedTap["kind"]) => (commandId: string) => onConfirmed({ commandId, kind })
  return (
    <Sheet open={open} onClose={onClose} title={detail.label} description={[formatShortDay(detail.operatingDate), ...(vehicle === undefined ? [] : [vehicle.label])].join(" · ")}>
      <View style={styles.list}>
        {maps === null ? null : <PressRow label="Open next stops in Maps" lead={<Marker icon={MapTrifold} />} onPress={() => leave(maps)} />}
        {actions.unload ? <PressRow label="Record unload" lead={<Marker icon={Scales} />} onPress={() => setDialog("unload")} /> : null}
        {actions.report ? <PressRow label="Report a problem" detail="About the whole route" lead={<Marker icon={Warning} />} onPress={() => setDialog("report")} /> : null}
        {!actions.end ? null : detail.session?.pausedAt != null ? (
          <PressRow
            label="Resume route"
            lead={<Marker icon={Play} />}
            disabled={!actions.resume}
            onPress={() => {
              onClose()
              void app.tap({ kind: "resume", routeId: detail.id, body: {} })
            }}
          />
        ) : (
          <PressRow
            label="Pause route"
            lead={<Marker icon={Pause} />}
            disabled={!actions.pause}
            onPress={() => {
              onClose()
              void app.tap({ kind: "pause", routeId: detail.id, body: {} })
            }}
          />
        )}
        {actions.end ? <PressRow label="End route" detail={left === 0 ? "Every stop has an outcome" : `${count(left, "stop")} still to do`} tone="destructive" lead={<Marker icon={FlagCheckered} />} onPress={() => setDialog("end")} /> : null}
      </View>
      {sessionRecords(detail, me.driver.id) ? (
        <Txt variant="small" muted>
          The office sees your position while this route runs, also when the app is not on screen.
        </Txt>
      ) : null}
      <ProblemDialog
        open={dialog === "report"}
        onOpenChange={closing}
        title="Report a problem on the route"
        takesPhoto={false}
        onConfirm={(reason, note) => {
          onClose()
          void app.tap({ kind: "report-problem", routeId: detail.id, body: { reason, note } }).then(confirmed("report-problem"))
        }}
      />
      <UnloadDialog
        open={dialog === "unload"}
        onOpenChange={closing}
        me={me}
        route={detail}
        onConfirm={(body) => {
          onClose()
          void app.tap({ kind: "record-unload", routeId: detail.id, body }).then(confirmed("record-unload"))
        }}
      />
      <EndRouteDialog
        open={dialog === "end"}
        onOpenChange={closing}
        warning={endRouteWarning(detail, waiting)}
        onConfirm={() => {
          onEnd()
          void app.tap({ kind: "end-route", routeId: detail.id, body: {} })
        }}
      />
    </Sheet>
  )
}

export type AddSheetProps = {
  open: boolean
  onClose: () => void
  step: StopStep
  actions: StopActions
  /** The last thing added at this stop, confirmed until dismissed or replaced. */
  confirmed: ConfirmedTap | null
  onConfirmed: (tap: ConfirmedTap | null) => void
  /** Completes the stop from here; a press is held off just after another stop's Complete. */
  onComplete: () => void
  held: boolean
}

/** What adds to a stop's record without deciding it. It stays open between two things added, with Complete at its foot for when the last is in. */
export function AddSheet({ open, onClose, step: { stop, number }, actions, confirmed, onConfirmed, onComplete, held }: AddSheetProps) {
  const app = useDriverApp()
  const [dialog, setDialog] = useState<"weight" | "fill" | "volume" | "note" | "photo" | "report" | null>(null)
  const { street } = splitAddress(stop.address)
  const off = !actions.report
  const closing = (shown: boolean) => {
    if (!shown) setDialog(null)
  }
  const add = (kind: ConfirmedTap["kind"], sent: Promise<string>) => void sent.then((commandId) => onConfirmed({ commandId, kind }))
  const routeId = stop.routeId
  const pickupId = stop.id
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Add to stop ${number}`}
      description={street}
      {...(actions.outcome
        ? {
            footer: (
              <View style={styles.foot}>
                <MainButton label={`Complete stop ${number}`} icon={Check} disabled={held} onPress={onComplete} />
              </View>
            ),
          }
        : {})}
    >
      <TapConfirmation tap={confirmed} onDismiss={() => onConfirmed(null)} />
      <View style={styles.tiles}>
        {/* Truthy, not non-null: an API from before the tank register answers none at all (M11 of #293). */}
        {stop.tank ? <Tile label="Volume" icon={Drop} wide disabled={off} onPress={() => setDialog("volume")} /> : null}
        <Tile label="Weight" icon={Scales} disabled={off} onPress={() => setDialog("weight")} />
        {/* A stop with a container is estimated (M23 of #293): what right-sizing reads; an address's sacks have no size to right-size. */}
        {stop.containerId !== null ? <Tile label="Fill level" icon={Gauge} {...(stop.fill ? { detail: FILL_LABELS[stop.fill] } : {})} disabled={off} onPress={() => setDialog("fill")} /> : null}
        {STOP_PHOTOS ? <Tile label="Photo" icon={Camera} disabled={off} onPress={() => setDialog("photo")} /> : null}
        <Tile label="Note" icon={NotePencil} disabled={off} onPress={() => setDialog("note")} />
      </View>
      <Divider />
      <Stack gap={0}>
        <PressRow label="Report a problem" detail={stop.status === "planned" ? "The stop stays open" : "The stop stays as it is"} lead={<Marker icon={Warning} />} disabled={off} onPress={() => setDialog("report")} />
      </Stack>
      <WeightDialog open={dialog === "weight"} onOpenChange={closing} title={`Weight at stop ${number}`} description={stopCollects(stop)} onConfirm={(weightKg) => add("add-weight", app.tap({ kind: "add-weight", routeId, body: { pickupId, weightKg } }))} />
      {/* A fill level needs no word: the tile shows it. */}
      <FillDialog open={dialog === "fill"} onOpenChange={closing} {...fillQuestion(stop, number)} current={stop.fill ?? null} onConfirm={(fill) => void app.tap({ kind: "record-fill", routeId, body: { pickupId, fill } })} />
      <VolumeDialog open={dialog === "volume"} onOpenChange={closing} title={`Volume at stop ${number}`} description={stop.tank ? tankSummary(stop.tank) : stop.address} onConfirm={(volumeLitres) => add("record-volume", app.tap({ kind: "record-volume", routeId, body: { pickupId, volumeLitres } }))} />
      <NoteDialog open={dialog === "note"} onOpenChange={closing} title={`A note on stop ${number}`} description={stop.address} onConfirm={(note) => add("add-note", app.tap({ kind: "add-note", routeId, body: { pickupId, note } }))} />
      <PhotoDialog open={dialog === "photo"} onOpenChange={closing} title={`A photo of stop ${number}`} description={stop.address} onConfirm={(photo) => add("add-photo", app.tap({ kind: "add-photo", routeId, body: { pickupId }, object: photo }))} />
      <ProblemDialog
        open={dialog === "report"}
        onOpenChange={closing}
        title={`Report a problem at stop ${number}`}
        description={stop.address}
        takesPhoto
        onConfirm={(reason, note, photo) => add("report-problem", withPhoto(app, photo, routeId, pickupId, { kind: "report-problem", routeId, body: { pickupId, reason, note } }))}
      />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  list: { gap: space.xs, marginHorizontal: -space.sm },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  foot: { flex: 1 },
})
