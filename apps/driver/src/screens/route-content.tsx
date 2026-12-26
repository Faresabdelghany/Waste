// What the card over the map says of the route (ADR-0014), one thing at a
// time: ready to start, the stop at hand, an unload on the way, paused, every
// stop closed, and ended. Each is the card's body; its foot is the route
// screen's, which knows what can be pressed.
import { StyleSheet, View } from "react-native"
import { ArrowLineDown, ArrowLineUp, ArrowsDownUp, Broom, CalendarPlus, Check, CloudArrowUp, Couch, Drop, Info, MapPin, NavigationArrow, Plus, SkipForward, SprayBottle, Truck, TruckTrailer, Warning, Wrench, X, XCircle } from "phosphor-react-native"
import type { ReactNode } from "react"

import type { DriverPickup, DriverUnloadingStation } from "@waste/contracts/driver-commands"
import type { RouteProgress } from "@waste/contracts/routes"
import type { Rejection } from "@waste/driver-app/driver-app"
import { mapsHref, type StopActions } from "@waste/driver-app/route-view"
import { ENDING_NOTE, finishedNote, NO_CONTAINER, noteToDriver, outcomeChips, outcomesLine, recordedAt, rejectionTitle, SENDING_NOTE, splitAddress, stopChips, tankNote, type RouteStep, type StopJob, type StopJobKind, type StopStep, type UnloadStep } from "@waste/driver-app/stop-view"

import { PlaceHead, QuickAction, QuickActions } from "../ui/drive"
import { Button, Chip, Chips, ListRow, Marker, Note, Notice, PickerRow, Rows, Txt, type Icon } from "../ui/kit"
import { radius, space, useTheme } from "../ui/theme"

/** What a list of the route's stops says of each. */
export type StopWords = { jobs: ReadonlyMap<string, StopJob>; lines: ReadonlyMap<string, string>; stationName: (id: string) => string; /** Whether a stop's outcome waits to be sent. */ sending: (pickupId: string) => boolean }

export const JOB_ICONS: Readonly<Record<StopJobKind, Icon>> = { deliver: ArrowLineDown, remove: ArrowLineUp, swap: ArrowsDownUp, repair: Wrench, wash: SprayBottle, bulky: Couch, clear: Broom, extra: CalendarPlus }

function leadOf(step: StopStep, current: boolean, sending: boolean): ReactNode {
  if (step.stop.status === "planned") return <Marker number={step.number} fill={current ? "accent" : "well"} />
  if (sending) return <Marker icon={CloudArrowUp} size={20} />
  return step.stop.status === "failed" ? <Marker icon={X} size={20} fill="refused" /> : <Marker icon={step.stop.status === "completed" ? Check : SkipForward} size={20} />
}

/** The route's steps as rows, each a way to it, or only read. */
export function StepList({ label, steps, words: { jobs, lines, stationName, sending }, current = null, line, onOpen }: { label: string; steps: readonly RouteStep[]; words: StopWords; current?: string | null; /** What a stop says beneath its street in this list alone. */ line?: (step: StopStep) => string | undefined; onOpen?: (key: string) => void }) {
  return (
    <Rows label={label}>
      {steps.map((step, index) => {
        const press = onOpen === undefined ? {} : { onPress: () => onOpen(step.key) }
        const now = step.key === current
        if (step.kind === "unload") return <ListRow key={step.key} first={index === 0} oneLine lead={<Marker icon={Truck} size={20} fill={now ? "accent" : "strong"} />} title={`Unload at ${stationName(step.unloadingStationId)}`} detail="The vehicle is full here" current={now} {...press} />
        const { street } = splitAddress(step.stop.address)
        const job = step.done ? undefined : jobs.get(step.key)
        const detail = line?.(step) ?? lines.get(step.key)
        return (
          <ListRow
            key={step.key}
            oneLine
            first={index === 0}
            lead={leadOf(step, now, sending(step.key))}
            title={street}
            name={`${step.number}. ${street}`}
            tone={step.stop.status === "completed" ? "soft" : "ink"}
            {...(detail === undefined ? {} : { detail })}
            {...(job === undefined ? {} : { beside: <Chip small label={job.chip} icon={JOB_ICONS[job.kind]} /> })}
            current={now}
            {...press}
          />
        )
      })}
    </Rows>
  )
}

/** The sentences the server answered rejected actions with, each dismissible. */
export const Rejections = ({ rejections, onDismiss }: { rejections: readonly Rejection[]; onDismiss: (commandId: string) => void }) =>
  rejections.map((rejection) => (
    <Notice key={rejection.commandId} title={rejectionTitle(rejection.kind)} onDismiss={() => onDismiss(rejection.commandId)}>
      {rejection.sentence}
    </Notice>
  ))

export type ReadyContentProps = {
  route: string
  when: string
  stops: string
  /** False for one the office has yet to make ready. */
  ready: boolean
  /** The containers the vehicle sets off with. */
  bring: string | null
  vehicle: { label: string | null; planned: boolean }
  /** Null where none is asked for. */
  trailer: { label: string; planned: boolean } | null
  onVehicle: () => void
  onTrailer: () => void
}

/** A route not begun: what it is, and the vehicle it is driven with. */
export function ReadyContent({ route, when, stops, ready, bring, vehicle, trailer, onVehicle, onTrailer }: ReadyContentProps) {
  const hint = (planned: boolean) => (planned ? { hint: "planned" } : {})
  return (
    <>
      <PlaceHead kicker={ready ? "Ready to start" : "Not ready to drive yet"} title={route} sub={when}>
        <Chips>
          <Chip label={stops} />
        </Chips>
      </PlaceHead>
      {bring === null ? null : (
        <Note plain icon={ArrowLineDown}>
          {bring}
        </Note>
      )}
      {!ready ? null : (
        <View>
          <PickerRow first icon={Truck} label="Vehicle" value={vehicle.label} placeholder="Pick the vehicle" {...hint(vehicle.planned)} onPress={onVehicle} />
          {trailer === null ? null : <PickerRow icon={TruckTrailer} label="Trailer" value={trailer.label} {...hint(trailer.planned)} onPress={onTrailer} />}
        </View>
      )}
    </>
  )
}

/** A job of more items than this stands under the actions, which it would push off the screen. */
const ITEMS_ABOVE = 6

export type StopContentProps = {
  step: StopStep
  total: number
  job: StopJob | undefined
  actions: StopActions
  rejections: readonly Rejection[]
  onDismiss: (commandId: string) => void
  onArrived: () => void
  onAdd: () => void
  onNotDone: () => void
  onProblem: () => void
  leave: (url: string) => void
}

export function StopContent({ step: { stop, number }, total, job, actions, rejections, onDismiss, onArrived, onAdd, onNotDone, onProblem, leave }: StopContentProps) {
  const { street, place } = splitAddress(stop.address)
  const maps = mapsHref(stop.location)
  const open = stop.status === "planned"
  const jobCard = job === undefined || !open ? null : <JobCard job={job} />
  const chips = actions.sending ? [] : stopChips(stop, open ? job : undefined)
  const finished = finishedNote(stop)
  const finishedLine =
    finished === null ? null : (
      <Note plain={stop.status !== "failed"} icon={stop.status === "failed" ? Info : Check}>
        {finished}
      </Note>
    )
  const long = (job?.items.length ?? 0) > ITEMS_ABOVE
  const refused = rejections.length > 0
  // A refusal is what the driver came back for: what is known of the place waits until it is dismissed.
  const told = open && !refused
  return (
    <View accessibilityLabel={`Stop ${number}`} style={styles.parts}>
      <PlaceHead kicker={`Stop ${number} of ${total}`} title={street} sub={place}>
        {/* A refusal takes the chips' place. */}
        {refused || (chips.length === 0 && !actions.sending) ? null : (
          <Chips>
            {actions.sending ? <Chip label="Sending" tone="alert" icon={CloudArrowUp} /> : null}
            {chips.map((chip, index) => (
              <Chip key={chip.label} label={chip.label} tone={chip.tone} {...(chip.tone === "alert" ? { icon: Warning } : chip.tone === "refused" ? { icon: X } : stop.status === "skipped" && index === 0 ? { icon: SkipForward } : {})} />
            ))}
          </Chips>
        )}
      </PlaceHead>
      <Rejections rejections={rejections} onDismiss={onDismiss} />
      {actions.sending ? (
        <>
          {finishedLine}
          <Txt>{SENDING_NOTE}</Txt>
        </>
      ) : null}
      {long ? null : jobCard}
      {actions.sending ? null : (
        <QuickActions>
          {maps === null ? null : <QuickAction label="Directions" icon={DirectionsIcon} strong onPress={() => leave(maps)} />}
          {actions.outcome ? <QuickAction label="Arrived" icon={MapPin} done={!actions.arrive} onPress={onArrived} /> : null}
          {actions.report ? <QuickAction label="Add details" icon={Plus} count={recordedAt(stop).count} onPress={onAdd} /> : null}
          {actions.outcome ? <QuickAction label="Not done" icon={XCircle} onPress={onNotDone} /> : null}
          {actions.report && !open ? <QuickAction label="Problem" icon={Warning} onPress={onProblem} /> : null}
        </QuickActions>
      )}
      {actions.sending ? null : finishedLine}
      {/* On a stop still to do the note is the office's, for this visit; on one closed it says what became of it. */}
      {told && stop.note ? (
        <NoteToDriver label="Note from the office" leave={leave}>
          {stop.note}
        </NoteToDriver>
      ) : null}
      {/* Truthy, not non-null: an API from before the field answers none at all, and an empty note is worse than none. */}
      {told && stop.driverInstructions ? (
        <NoteToDriver label="Driver instructions" leave={leave}>
          {stop.driverInstructions}
        </NoteToDriver>
      ) : null}
      {/* Truthy, not non-null: an API from before the tank register answers none at all (M11 of #293). */}
      {told && stop.tank ? (
        <Note label="Tank" icon={Drop}>
          {tankNote(stop.tank)}
        </Note>
      ) : null}
      {long ? jobCard : null}
    </View>
  )
}

/** What the driver is told in somebody's words, with the number they name to call. */
function NoteToDriver({ label, children, leave }: { label: string; children: string; leave: (url: string) => void }) {
  const { text, call } = noteToDriver(children)
  return (
    <Note label={label} {...(call === null ? {} : { call: { number: call, onPress: () => leave(`tel:${call}`) } })}>
      {text}
    </Note>
  )
}

/** The way out of the app is drawn filled. */
export const DirectionsIcon: Icon = (props) => <NavigationArrow {...props} weight="fill" />

/** What the stop is for where it is more than its collection. */
function JobCard({ job }: { job: StopJob }) {
  const theme = useTheme()
  return (
    <View accessibilityLabel="Job" style={[styles.job, { backgroundColor: theme.well }]}>
      <View style={styles.jobHead}>
        <Marker icon={JOB_ICONS[job.kind]} size={24} fill="strong" />
        <View style={styles.shrink}>
          <Txt variant="job" header>
            {job.title}
          </Txt>
          {job.noContainer ? <Txt tone="soft">{NO_CONTAINER}</Txt> : null}
        </View>
      </View>
      {job.rows.length === 0 ? null : (
        <View style={styles.jobRows}>
          {job.rows.map((row) => (
            <View key={row.label} style={styles.jobRow}>
              <Txt tone="soft">{row.label}</Txt>
              <Txt variant={row.label === "Size" ? "body" : "heading"} style={styles.jobValue}>
                {row.value}
              </Txt>
            </View>
          ))}
        </View>
      )}
      {job.fault === null ? null : <Txt>{job.fault}</Txt>}
      {job.items.length === 0 ? null : (
        <View style={styles.items}>
          {job.items.map((item, index) => (
            <Txt key={index} style={styles.item}>
              {item}
            </Txt>
          ))}
        </View>
      )}
    </View>
  )
}

/** An unload visit the active Plan makes on the way (O15 of #290): the vehicle is full here, so it empties at the station and goes on. */
export function UnloadContent({ step, station, next, words, onOpen, leave }: { step: UnloadStep; station: DriverUnloadingStation | undefined; next: StopStep | undefined; words: StopWords; onOpen: (key: string) => void; leave: (url: string) => void }) {
  const maps = station === undefined ? null : mapsHref(station.location)
  return (
    <View accessibilityLabel="Unload on the way" style={styles.parts}>
      <PlaceHead kicker="Unload" title={words.stationName(step.unloadingStationId)} sub={`The vehicle is full. Empty it here${next === undefined ? "." : `, then go on to stop ${next.number}.`}`} />
      {maps === null ? null : <Button label="Directions" icon={DirectionsIcon} variant="strong" onPress={() => leave(maps)} />}
      {next === undefined ? null : (
        <StepList label="Next" steps={[next]} words={words} line={nextStopLine} onOpen={onOpen} />
      )}
    </View>
  )
}

const nextStopLine = ({ stop }: StopStep): string => ["Next stop", splitAddress(stop.address).place].filter((part) => part !== null).join(", ")

export function PausedContent({ route, since, next, words }: { route: string; since: string; next: RouteStep | null; words: StopWords }) {
  return (
    <View style={styles.parts}>
      <PlaceHead kicker={route} title="Route paused" sub={`Since ${since}`} />
      {next === null ? null : <StepList label="Next stop" steps={[next]} words={words} line={nextStopLine} />}
    </View>
  )
}

/** Every stop closed and the route still to end: how it went, and what was not collected. */
export function ClosedContent({ route, progress, missed, words, onOpen }: { route: string; progress: RouteProgress; missed: readonly StopStep[]; words: StopWords; onOpen: (key: string) => void }) {
  return (
    <View style={styles.parts}>
      <PlaceHead kicker={route} title="All stops closed" sub={outcomesLine(progress)} />
      {missed.length === 0 ? null : (
        <StepList label="Not completed" steps={missed} words={words} onOpen={onOpen} />
      )}
    </View>
  )
}

export function EndedContent({ route, cancelled, when, progress, unsent }: { route: string; cancelled: boolean; when: string; progress: RouteProgress; /** Its end waits to be sent. */ unsent: boolean }) {
  // With all three said the icons give way, so that they keep to a line.
  const icons: Partial<Record<string, Icon>> = { completed: Check, ...(progress.failed === 0 ? { skipped: SkipForward } : {}) }
  return (
    <View style={styles.parts}>
      <PlaceHead kicker={route} title={cancelled ? "Route cancelled" : "Route ended"} sub={when}>
        <Chips>
          {outcomeChips(progress).map((chip) => {
            const icon = icons[chip.kind]
            return <Chip key={chip.kind} label={chip.label} {...(icon === undefined ? {} : { icon })} />
          })}
        </Chips>
      </PlaceHead>
      {unsent ? (
        <Note plain icon={CloudArrowUp}>
          {ENDING_NOTE}
        </Note>
      ) : null}
    </View>
  )
}

/** A stop the driver decided and that was not collected. */
export const missedOf = (steps: readonly RouteStep[]): StopStep[] => steps.filter((step): step is StopStep => step.kind === "stop" && (["skipped", "failed"] as readonly DriverPickup["status"][]).includes(step.stop.status))

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  parts: { gap: space.lg },
  job: { gap: space.md, paddingVertical: 14, paddingHorizontal: space.lg, borderRadius: radius.control },
  jobHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  jobRows: { gap: space.xs },
  jobRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.md },
  jobValue: { flexShrink: 1, textAlign: "right" },
  items: { flexDirection: "row", flexWrap: "wrap", columnGap: space.md, rowGap: space.xs },
  item: { flexBasis: "45%", flexGrow: 1 },
})
