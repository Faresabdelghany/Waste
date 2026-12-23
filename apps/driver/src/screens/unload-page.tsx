// Record unload (ADR-0014): the station — the route's own picked from the
// start, else none (#759) — the fraction it takes, and the weighbridge's
// figures, typed on a pad one after the other. A station that gives a net
// alone has it typed in the net's place. A load the station turned away (O9
// of #290) says why, the note then being the station's words.
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { Recycle, Warehouse } from "phosphor-react-native"

import type { DriverMe, DriverRouteDetail } from "@waste/contracts/driver-commands"
import { UNLOAD_REFUSAL_REASONS, type UnloadRefusalReason } from "@waste/domain/execution/vocabulary"
import { PARAGRAPH_MAX } from "@waste/domain/text"
import { wholeKilograms, type PilotBody } from "@waste/driver-app/commands"
import { netOf, plannedStation, routeFraction, tareLine, unloadMissing, unloadStations, type UnloadWeights } from "@waste/driver-app/unload-choices"
import { REFUSAL_LABELS } from "@waste/driver-app/words/unload-refusals"

import { CheckRow, Choices, Keypad, NumberField, TextField } from "../ui/form"
import { ActionBar, Button, MenuRow, Page, PickerRow, Rows, Txt } from "../ui/kit"
import { space } from "../ui/theme"

export type UnloadBody = Omit<PilotBody<"record-unload">, "location" | "accuracyM">

const REFUSALS = UNLOAD_REFUSAL_REASONS.map((value) => ({ value, label: REFUSAL_LABELS[value] }))
/** No vehicle's load has more digits, in kilograms. */
const DIGITS = 6

export type UnloadPageProps = {
  me: DriverMe
  route: Pick<DriverRouteDetail, "planned" | "pickups">
  /** The station the vehicle is at, where the Plan makes the visit; without one the route's own. */
  stationId?: string | undefined
  onConfirm: (body: UnloadBody) => void
  onClose: () => void
}

export function UnloadPage({ me, route, stationId: visited, onConfirm, onClose }: UnloadPageProps) {
  const stations = unloadStations(me.unloadingStations, route)
  const own = plannedStation(stations, route)
  const at = visited !== undefined && stations.some((candidate) => candidate.id === visited) ? visited : own
  const [picked, setPicked] = useState<string | null>(null)
  const station = stations.find((candidate) => candidate.id === (picked ?? at))
  const [fractionId, setFractionId] = useState(() => routeFraction(route.pickups) ?? "")
  const [weights, setWeights] = useState<UnloadWeights>({ gross: "", tare: "", net: "" })
  const [ticket, setTicket] = useState("")
  const [note, setNote] = useState("")
  const [refused, setRefused] = useState(false)
  const [reason, setReason] = useState<UnloadRefusalReason | null>(null)
  const [over, setOver] = useState<"station" | "fraction" | keyof UnloadWeights | null>(null)
  const back = () => setOver(null)

  // What the station accepts where it says; any of the company's where it says nothing, or where it refused the load.
  const fractions = !refused && station !== undefined && station.wasteFractionIds.length > 0 ? me.wasteFractions.filter((fraction) => station.wasteFractionIds.includes(fraction.id)) : me.wasteFractions
  const collected = routeFraction(route.pickups)
  const fraction = fractions.find((candidate) => candidate.id === fractionId) ?? fractions[0]
  const net = netOf(weights)
  const paired = weights.gross !== "" || weights.tare !== ""
  const words = note.trim()
  const missing = unloadMissing({ station: station !== undefined, weighed: net !== undefined, refusal: !refused ? null : reason === null ? "unpicked" : reason === "other" && words === "" ? "wordless" : null })

  const submit = () => {
    if (missing !== null || station === undefined || fraction === undefined || net === undefined) return
    onConfirm({
      unloadingStationId: station.id,
      wasteFractionId: fraction.id,
      netKg: net,
      ...(paired ? { grossKg: wholeKilograms(weights.gross), tareKg: wholeKilograms(weights.tare) } : {}),
      ...(ticket.trim() === "" ? {} : { weighbridgeTicket: ticket.trim() }),
      ...(words === "" || refused ? {} : { note: words }),
      ...(refused && reason !== null ? { refusal: { reason, ...(words === "" ? {} : { note: words }) } } : {}),
    })
  }

  return (
    <Page
      title="Record unload"
      onClose={onClose}
      foot={
        <ActionBar {...(missing === null ? {} : { note: missing })}>
          <Button label={net === undefined || refused ? "Record unload" : `Record ${net} kg`} variant="main" size="bar" grow disabled={missing !== null || fraction === undefined} onPress={submit} />
        </ActionBar>
      }
    >
      <View>
        <PickerRow first icon={Warehouse} label="Unloading station" value={station?.name ?? null} placeholder="Pick the station" {...(station !== undefined && station.id === at ? { hint: "planned" } : {})} onPress={() => setOver("station")} />
        <PickerRow icon={Recycle} label="Waste fraction" value={fraction?.name ?? null} placeholder="Pick the fraction" onPress={() => setOver("fraction")} />
      </View>
      <View style={styles.weights}>
        <NumberField label="Gross" unit="kg" value={weights.gross} onPress={() => setOver("gross")} />
        <NumberField label="Tare" unit="kg" value={weights.tare} onPress={() => setOver("tare")} />
        <NumberField label="Net" unit="kg" sum={paired} value={net === undefined ? "" : String(net)} {...(paired ? {} : { onPress: () => setOver("net") })} />
      </View>
      <TextField label="Weighbridge ticket" optional value={ticket} onChangeText={setTicket} />
      <TextField label={refused ? "In the station’s words" : "Note"} optional={!(refused && reason === "other")} value={note} onChangeText={setNote} lines={2} maxLength={PARAGRAPH_MAX} autoCapitalize="sentences" />
      <CheckRow label="The station refused the load" checked={refused} onChange={setRefused} />
      {refused ? (
        <View style={styles.part}>
          <Txt variant="label">Why it was refused</Txt>
          <Choices label="Why it was refused" options={REFUSALS} value={reason} onChange={setReason} />
        </View>
      ) : null}

      {over === "station" ? (
        <Page title="Unloading station" onClose={back}>
          <Rows choice label="Unloading station">
            {stations.map((candidate, index) => (
              <MenuRow
                key={candidate.id}
                first={index === 0}
                icon={Warehouse}
                label={candidate.name}
                {...(candidate.id === own ? { hint: "Planned by the office" } : {})}
                checked={candidate.id === station?.id}
                onPress={() => {
                  setPicked(candidate.id)
                  back()
                }}
              />
            ))}
          </Rows>
        </Page>
      ) : null}
      {over === "fraction" ? (
        <Page title="Waste fraction" onClose={back}>
          <Rows choice label="Waste fraction">
            {fractions.map((candidate, index) => (
              <MenuRow
                key={candidate.id}
                first={index === 0}
                icon={Recycle}
                label={candidate.name}
                {...(candidate.id === collected ? { hint: "From the stops on this route" } : {})}
                checked={candidate.id === fraction?.id}
                onPress={() => {
                  setFractionId(candidate.id)
                  back()
                }}
              />
            ))}
          </Rows>
        </Page>
      ) : null}
      {over === "gross" || over === "tare" || over === "net" ? <WeightPage key={over} of={over} station={station?.name} weights={weights} onChange={setWeights} onTurn={setOver} /> : null}
    </Page>
  )
}

type WeightPageProps = { of: keyof UnloadWeights; station: string | undefined; weights: UnloadWeights; onChange: (weights: UnloadWeights) => void; onTurn: (to: keyof UnloadWeights | null) => void }

/** One of the weighbridge's figures: the gross leads to the tare, which says the net the two leave. */
function WeightPage({ of, station, weights, onChange, onTurn }: WeightPageProps) {
  const value = weights[of]
  const type = (next: string) => onChange(of === "net" ? { ...weights, net: next } : { ...weights, net: "", [of]: next })
  const empty = (wholeKilograms(value) ?? 0) < 1
  const sub = of === "tare" ? (tareLine(weights.gross, value) ?? station) : station
  return (
    <Page
      title={{ gross: "Gross weight", tare: "Tare weight", net: "Net weight" }[of]}
      {...(sub === undefined ? {} : { sub })}
      fixed
      onClose={() => onTurn(null)}
      foot={
        <ActionBar>
          {of === "tare" ? <Button label="Gross" size="bar" onPress={() => onTurn("gross")} /> : null}
          {of === "gross" ? (
            <Button label="Next, tare weight" variant="main" size="bar" grow disabled={empty} onPress={() => onTurn("tare")} />
          ) : (
            <Button label={of === "net" ? "Save weight" : "Save weights"} variant="main" size="bar" grow disabled={empty || (of === "tare" && weights.gross !== "" && netOf(weights) === undefined)} onPress={() => onTurn(weights.gross === "" && of === "tare" ? "gross" : null)} />
          )}
        </ActionBar>
      }
    >
      <Keypad value={value} unit="kg" digits={DIGITS} onChange={type} />
    </Page>
  )
}

const styles = StyleSheet.create({
  weights: { flexDirection: "row", gap: space.sm },
  part: { gap: space.sm },
})
