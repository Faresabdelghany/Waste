// What the card over the map turns into (ADR-0014): all the route's stops,
// what the route itself can be told, what can be added to a stop, and the
// vehicle it is driven with. Each is a body for the route screen's card, so
// the map and the way back stay where they are.
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { Camera, CaretDown, CaretUp, ChatText, Check, Drop, FlagCheckered, Gauge, MapTrifold, NotePencil, Pause, Play, Prohibit, Scales, Truck, TruckTrailer, Warning } from "phosphor-react-native"

import type { DriverMe, DriverPickup } from "@waste/contracts/driver-commands"
import type { RouteActions, StopActions } from "@waste/driver-app/route-view"
import { recordedAt, stopsClosed, type RouteStep, type StopStep } from "@waste/driver-app/stop-view"
import { count } from "@waste/domain/text"

import { STOP_PHOTOS } from "../config"
import { Tile } from "../ui/form"
import { ListRow, Marker, MenuRow, Rows, Txt, type Icon } from "../ui/kit"
import { space, useTheme } from "../ui/theme"
import { StepList, type StopWords } from "./route-content"

/** Every stop of the route: those left in the order they are driven, and the finished ones behind one row, for a stop to go back to. */
export function StopsBody({ steps, words, current, onOpen }: { steps: readonly RouteStep[]; words: StopWords; /** The step the driver is at. */ current: string | null; onOpen?: (key: string) => void }) {
  const theme = useTheme()
  const [shown, setShown] = useState(false)
  const left = steps.filter((step) => !step.done)
  const finished = steps.filter((step): step is StopStep => step.kind === "stop" && step.done)
  const opens = onOpen === undefined ? {} : { onOpen }
  const Caret = shown ? CaretUp : CaretDown
  return (
    <View>
      {left.length === 0 ? null : <StepList label="Stops left" steps={left} words={words} current={current} {...opens} />}
      {finished.length === 0 ? null : (
        <>
          <ListRow first={left.length === 0} lead={<Marker icon={Check} />} title={count(finished.length, "finished stop")} end={<Caret size={20} color={theme.inkSoft} weight="bold" />} onPress={() => setShown(!shown)} />
          {shown ? <StepList label="Finished stops" steps={finished} words={words} current={current} {...opens} /> : null}
        </>
      )}
    </View>
  )
}

export type OptionsBodyProps = {
  actions: RouteActions
  /** How many stops are still to do. */
  left: number
  /** Whether this phone records the route's position. */
  records: boolean
  unseen: number
  /** The next stops in the phone's maps, where there is one to go to. */
  onMaps: (() => void) | null
  onMessages: () => void
  onUnload: () => void
  onProblem: () => void
  onPause: () => void
  onResume: () => void
  onEnd: () => void
}

/** What the route itself can be told, away from the stop: none of it is needed at every one. */
export function OptionsBody({ actions, left, records, unseen, onMaps, onMessages, onUnload, onProblem, onPause, onResume, onEnd }: OptionsBodyProps) {
  return (
    <>
      <Rows>
        {onMaps === null ? null : <MenuRow first icon={MapTrifold} label="Open next stops in Maps" onPress={onMaps} />}
        <MenuRow first={onMaps === null} icon={ChatText} label="Messages with the office" {...(unseen === 0 ? {} : { hint: `${unseen} new` })} onPress={onMessages} />
        {actions.unload ? <MenuRow icon={Scales} label="Record unload" onPress={onUnload} /> : null}
        {actions.report ? <MenuRow icon={Warning} label="Report a problem" hint="About the whole route" onPress={onProblem} /> : null}
        {actions.resume ? <MenuRow icon={Play} label="Continue route" onPress={onResume} /> : null}
        {actions.pause ? <MenuRow icon={Pause} label="Pause route" onPress={onPause} /> : null}
        {actions.end ? <MenuRow icon={FlagCheckered} label="End route" tone="refused" hint={left === 0 ? "Every stop has an outcome" : `${count(left, "stop")} ${left === 1 ? "is" : "are"} still to do`} onPress={onEnd} /> : null}
      </Rows>
      {records ? (
        <Txt variant="meta" tone="soft">
          The office sees your position while this route runs, also when the app is not on screen.
        </Txt>
      ) : null}
    </>
  )
}

/** Before an end with stops still to do: the next of those it closes. */
export const EndBody = ({ steps, words }: { steps: readonly RouteStep[]; words: StopWords }) => {
  const closed = stopsClosed(steps, words.lines)
  return closed.length === 0 ? null : <StepList label="Not done" steps={closed.map(({ step }) => step)} words={words} line={({ key }) => closed.find(({ step }) => step.key === key)?.line} />
}

export type Addition = "weight" | "volume" | "fill" | "photo" | "note" | "problem"

/** What adds to a stop's record without deciding it, each with what was added already. */
export function AddBody({ stop, actions, onAdd }: { stop: DriverPickup; actions: StopActions; onAdd: (what: Addition) => void }) {
  const said = recordedAt(stop)
  const tiles: { what: Addition; label: string; icon: Icon; value: string | undefined }[] = [
    { what: "weight", label: "Weight", icon: Scales, value: said.weight },
    // A stop with a container is estimated (M23 of #293): what right-sizing reads; an address's sacks have no size to right-size.
    ...(stop.containerId === null ? [] : [{ what: "fill" as const, label: "Fill level", icon: Gauge, value: said.fill }]),
    ...(STOP_PHOTOS ? [{ what: "photo" as const, label: "Photo", icon: Camera, value: said.photo }] : []),
    { what: "note", label: "Note", icon: NotePencil, value: said.note },
  ]
  const tile = ({ what, value, ...rest }: (typeof tiles)[number], wide: boolean) => <Tile key={what} {...rest} {...(value === undefined ? {} : { value })} wide={wide} disabled={!actions.report} onPress={() => onAdd(what)} />
  return (
    <>
      <View style={styles.tiles}>
        {/* Truthy, not non-null: an API from before the tank register answers none at all (M11 of #293). */}
        {stop.tank ? tile({ what: "volume", label: "Volume", icon: Drop, value: said.volume }, true) : null}
        {/* Two to a row, the odd one out as wide as both. */}
        {tiles.map((item, index) => tile(item, tiles.length % 2 === 1 && index === tiles.length - 1))}
      </View>
      <Rows>
        <MenuRow first icon={Warning} label="Report a problem" hint={`The stop stays ${stop.status === "planned" ? "open" : stop.status}`} disabled={!actions.report} onPress={() => onAdd("problem")} />
      </Rows>
    </>
  )
}

/** The vehicle or the trailer the route is driven with: one of the project's, the office's own choice named. */
export function VehiclesBody({ vehicles, trailer = false, picked, planned, onPick }: { vehicles: DriverMe["vehicles"]; trailer?: boolean; picked: string; planned: string | null; onPick: (id: string) => void }) {
  return (
    <Rows choice label={trailer ? "Trailer" : "Vehicle"}>
      {trailer ? <MenuRow first icon={Prohibit} label="No trailer" {...(planned === null ? { hint: "Planned by the office" } : {})} checked={picked === ""} onPress={() => onPick("")} /> : null}
      {vehicles.map((vehicle, index) => (
        <MenuRow key={vehicle.id} first={!trailer && index === 0} icon={trailer ? TruckTrailer : Truck} label={vehicle.label} {...(vehicle.id === planned ? { hint: "Planned by the office" } : {})} checked={vehicle.id === picked} onPress={() => onPick(vehicle.id)} />
      ))}
    </Rows>
  )
}

const styles = StyleSheet.create({ tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.sm } })
