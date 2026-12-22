// The Driver App's forms (ADR-0014): what a stop that was not done asks for —
// skipped or failed, neither picked beforehand since only one opens a ticket,
// and one of the driver's six reasons — what a problem does, with the note it
// must carry, each with a photo if the driver takes one; a stop's
// note, its weight, its fill level and its litres, an unload's station,
// fraction and weights, and the end of a route behind a confirm that counts
// the stops still to do. Each is a sheet; a picker is the kit's Select, which
// a phone draws as a sheet of its own. The forms shape the body and no more:
// whether it holds is the server's to say, and a rejection comes back as its
// sentence on the stop or the route. Where the web leaves a field's bounds to
// the browser (`required`, `min`, `step`), the confirm here waits until the
// field holds, since a phone has no browser to say so.
import { useState } from "react"
import { StyleSheet, View } from "react-native"

import type { DriverMe, DriverRouteDetail } from "@waste/contracts/driver-commands"
import { SAY_WHY_REFUSED } from "@waste/domain/execution/unloads"
import { DRIVER_PICKUP_REASONS, UNLOAD_REFUSAL_REASONS, type DriverPickupReason, type FillLevel, type UnloadRefusalReason } from "@waste/domain/execution/vocabulary"
import { PARAGRAPH_MAX } from "@waste/domain/text"
import { wholeKilograms, type PilotBody, type ProofBytes } from "@waste/driver-app/commands"
import { plannedStation, routeFraction, unloadStations } from "@waste/driver-app/unload-choices"
import { FILL_OPTIONS } from "@waste/driver-app/words/fill-levels"
import { NOT_DONE } from "@waste/driver-app/stop-view"
import { DRIVER_REASON_LABELS } from "@waste/driver-app/words/route-labels"
import { litresOf } from "@waste/driver-app/words/tank-words"
import { REFUSAL_LABELS } from "@waste/driver-app/words/unload-refusals"

import { Button, CheckRow, Choice, Field, Notice, Row, Select, Sheet, Txt } from "../ui/kit"
import { space } from "../ui/theme"
import { PhotoField } from "./proof-dialogs"

/** The web's native `<select>` is the kit's Select on the phone: a field named by its label that opens a sheet of options. */
export { Select as NativeSelect } from "../ui/kit"

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

type ProblemProps = {
  title: string
  description?: string
  /** Whether the form takes a photo: a stop's does, which the stop's details show; the route's own problem does not, since no office surface reads a photo of a route. */
  takesPhoto: boolean
  onConfirm: (reason: DriverPickupReason, note: string, photo: ProofBytes | null) => void
}

const REASON_OPTIONS = DRIVER_PICKUP_REASONS.map((value) => ({ value, label: DRIVER_REASON_LABELS[value] }))

export type NotDoneAs = keyof typeof NOT_DONE

/** Closes a stop that was not collected: skipped or failed, why, and a note and a photo of what the driver found. The button waits for both choices and says what they come to. */
export function NotDoneDialog({ open, onOpenChange, ...form }: DialogProps & NotDoneProps) {
  // Mounted with each opening, as the problem's is.
  if (!open) return null
  return <NotDoneForm {...form} onClose={() => onOpenChange(false)} />
}

type NotDoneProps = { number: number; description: string; onConfirm: (as: NotDoneAs, reason: DriverPickupReason, note: string | undefined, photo: ProofBytes | null) => void }

function NotDoneForm({ number, description, onConfirm, onClose }: NotDoneProps & { onClose: () => void }) {
  const [as, setAs] = useState<NotDoneAs | null>(null)
  const [reason, setReason] = useState<DriverPickupReason | null>(null)
  const [note, setNote] = useState("")
  const [photo, setPhoto] = useState<ProofBytes | null>(null)
  const [preparing, setPreparing] = useState(false)
  const chosen = as !== null && reason !== null
  const submit = () => {
    if (!chosen || preparing) return
    const text = note.trim()
    onConfirm(as, reason, text === "" ? undefined : text, photo)
    onClose()
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Stop ${number} not done`}
      description={description}
      footer={
        <View style={styles.foot}>
          <Txt variant="small" muted center>
            {chosen ? NOT_DONE[as].means : "Choose Skip or Fail, and a reason."}
          </Txt>
          <Button label={chosen ? `${NOT_DONE[as].title} stop ${number}` : `Close stop ${number}`} size="large" onPress={submit} disabled={!chosen || preparing} />
        </View>
      }
    >
      <View accessibilityRole="radiogroup" accessibilityLabel="Skip or fail" style={styles.choices}>
        {(["skip", "fail"] as const).map((value) => (
          <Choice key={value} label={NOT_DONE[value].title} detail={NOT_DONE[value].detail} selected={as === value} onPress={() => setAs(value)} />
        ))}
      </View>
      <Txt variant="heading" header>
        Reason
      </Txt>
      <View accessibilityRole="radiogroup" accessibilityLabel="Reason" style={styles.choices}>
        {REASON_OPTIONS.map((option) => (
          <Choice key={option.value} label={option.label} selected={reason === option.value} onPress={() => setReason(option.value)} />
        ))}
      </View>
      <Field label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={PARAGRAPH_MAX} />
      <PhotoField photo={photo} onPhoto={setPhoto} onPreparing={setPreparing} />
    </Sheet>
  )
}

/** Report a problem: a reason, a note that a problem must carry, and a photo of what the driver found. */
export function ProblemDialog({ open, onOpenChange, ...form }: DialogProps & ProblemProps) {
  // Mounted with each opening: a cancelled form, or a photo still being prepared when it closed, leaves nothing for the next.
  if (!open) return null
  return <ProblemForm {...form} onClose={() => onOpenChange(false)} />
}

function ProblemForm({ title, description, takesPhoto, onConfirm, onClose }: ProblemProps & { onClose: () => void }) {
  const [reason, setReason] = useState<DriverPickupReason>(DRIVER_PICKUP_REASONS[0])
  const [note, setNote] = useState("")
  const [photo, setPhoto] = useState<ProofBytes | null>(null)
  const [preparing, setPreparing] = useState(false)
  const text = note.trim()
  const unsaid = text === ""
  const submit = () => {
    if (preparing || unsaid) return
    onConfirm(reason, text, photo)
    onClose()
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      {...(description === undefined ? {} : { description })}
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={onClose} />
          <Button label="Report problem" onPress={submit} disabled={preparing || unsaid} />
        </>
      }
    >
      <Select label="Reason" value={reason} options={REASON_OPTIONS} onChange={setReason} />
      <Field label="What happened" value={note} onChangeText={setNote} multiline maxLength={PARAGRAPH_MAX} />
      {takesPhoto ? <PhotoField photo={photo} onPhoto={setPhoto} onPreparing={setPreparing} /> : null}
    </Sheet>
  )
}

type UnloadBody = Omit<PilotBody<"record-unload">, "location" | "accuracyM">

const REFUSAL_OPTIONS = UNLOAD_REFUSAL_REASONS.map((value) => ({ value, label: REFUSAL_LABELS[value] }))

/** A weight field's whole kilograms where they are 1 or more, as the web's `min={1} step={1}` holds them; else undefined. */
const atLeastOneKilogram = (value: string): number | undefined => {
  const kilograms = wholeKilograms(value)
  return kilograms !== undefined && kilograms >= 1 ? kilograms : undefined
}

/** Record an unload: the station — the route's own first and picked, else none picked (#759) — the fraction it takes, the net weight, and a gross/tare pair and a weighbridge ticket where there are ones. */
export function UnloadDialog({ open, onOpenChange, me, route, onConfirm }: DialogProps & { me: DriverMe; route: Pick<DriverRouteDetail, "planned" | "pickups">; onConfirm: (body: UnloadBody) => void }) {
  const stations = unloadStations(me.unloadingStations, route)
  // Until the driver picks, the route's own station where the door lists it, else none: never the first in the list.
  const [picked, setStationId] = useState<string | undefined>(undefined)
  const stationId = picked !== undefined && stations.some((candidate) => candidate.id === picked) ? picked : plannedStation(stations, route)
  const [fractionId, setFractionId] = useState(() => routeFraction(route.pickups) ?? "")
  const [net, setNet] = useState("")
  const [gross, setGross] = useState("")
  const [tare, setTare] = useState("")
  const [ticket, setTicket] = useState("")
  const [note, setNote] = useState("")
  // The station turned the load away (O9 of #290): why, and in its words, which another reason needs.
  const [refused, setRefused] = useState(false)
  const [reason, setReason] = useState<UnloadRefusalReason>("contamination")
  const [refusalNote, setRefusalNote] = useState("")
  const station = stations.find((candidate) => candidate.id === stationId)
  // What the station accepts where it says; any of the company's where it says nothing, or where it refused the load.
  const fractions = !refused && station !== undefined && station.wasteFractionIds.length > 0 ? me.wasteFractions.filter((fraction) => station.wasteFractionIds.includes(fraction.id)) : me.wasteFractions
  const wordless = refused && reason === "other" && refusalNote.trim() === ""
  const chosenFraction = fractions.some((fraction) => fraction.id === fractionId) ? fractionId : (fractions[0]?.id ?? "")
  const weighed = gross !== "" && tare !== ""
  const netKg = weighed ? (wholeKilograms(gross) ?? 0) - (wholeKilograms(tare) ?? 0) : wholeKilograms(net)
  const pairMissing = (gross === "") !== (tare === "")
  // The bounds the web's number fields hold the browser to: a gross and a tare given are whole kilograms of 1 or more.
  const pairHolds = !weighed || (atLeastOneKilogram(gross) !== undefined && atLeastOneKilogram(tare) !== undefined)
  const ready = stationId !== "" && chosenFraction !== "" && netKg !== undefined && netKg >= 1 && !pairMissing && pairHolds && !wordless

  const close = () => onOpenChange(false)
  const submit = () => {
    if (!ready || netKg === undefined) return
    const text = note.trim()
    const words = refusalNote.trim()
    onConfirm({
      unloadingStationId: stationId,
      wasteFractionId: chosenFraction,
      netKg,
      ...(weighed ? { grossKg: wholeKilograms(gross), tareKg: wholeKilograms(tare) } : {}),
      ...(ticket.trim() === "" ? {} : { weighbridgeTicket: ticket.trim() }),
      ...(text === "" ? {} : { note: text }),
      ...(refused ? { refusal: { reason, ...(words === "" ? {} : { note: words }) } } : {}),
    })
    onOpenChange(false)
    for (const clear of [setNet, setGross, setTare, setTicket, setNote, setRefusalNote]) clear("")
    setRefused(false)
    setStationId(undefined)
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Record an unload"
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={close} />
          <Button label="Record unload" onPress={submit} disabled={!ready} />
        </>
      }
    >
      <Select label="Unloading station" value={stationId === "" ? null : stationId} placeholder="Pick the station" options={stations.map((candidate) => ({ value: candidate.id, label: candidate.name }))} onChange={setStationId} />
      <Select label="Waste fraction" value={chosenFraction === "" ? null : chosenFraction} placeholder="" options={fractions.map((fraction) => ({ value: fraction.id, label: fraction.name }))} onChange={setFractionId} />
      <Row gap={space.md} align="flex-start" wrap={false}>
        <View style={styles.half}>
          <Field label="Gross kg" value={gross} onChangeText={setGross} keyboardType="number-pad" inputMode="numeric" />
        </View>
        <View style={styles.half}>
          <Field label="Tare kg" value={tare} onChangeText={setTare} keyboardType="number-pad" inputMode="numeric" />
        </View>
      </Row>
      {pairMissing ? (
        <Notice tone="destructive" role="alert">
          Give both gross and tare, or neither.
        </Notice>
      ) : null}
      <Field label="Net kg" value={weighed ? String(netKg ?? "") : net} onChangeText={setNet} editable={!weighed} keyboardType="number-pad" inputMode="numeric" />
      <Field label="Weighbridge ticket (optional)" value={ticket} onChangeText={setTicket} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={PARAGRAPH_MAX} />
      <CheckRow label="The station refused the load" checked={refused} onChange={setRefused} />
      {refused ? (
        <>
          <Select label="Why it was refused" value={reason} options={REFUSAL_OPTIONS} onChange={setReason} />
          <Field label={reason === "other" ? "In the station's words" : "In the station's words (optional)"} value={refusalNote} onChangeText={setRefusalNote} multiline maxLength={PARAGRAPH_MAX} />
          {wordless ? (
            <Notice tone="destructive" role="alert">
              {`${SAY_WHY_REFUSED}.`}
            </Notice>
          ) : null}
        </>
      ) : null}
    </Sheet>
  )
}

/** A note on a stop: anything the driver wants on its record, which the office reads among its proofs. */
export function NoteDialog({ open, onOpenChange, title, description, onConfirm }: DialogProps & { title: string; description: string; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState("")
  const text = note.trim()
  const close = () => onOpenChange(false)
  const submit = () => {
    if (text === "") return
    onConfirm(text)
    onOpenChange(false)
    setNote("")
  }
  return (
    <Sheet
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={close} />
          <Button label="Add note" onPress={submit} disabled={text === ""} />
        </>
      }
    >
      <Field label="Note" value={note} onChangeText={setNote} multiline maxLength={PARAGRAPH_MAX} />
    </Sheet>
  )
}

/** A stop's weight above this is a slip of the finger, not a load: the form stops it, as the door would refuse what no weight column holds. */
export const WEIGHT_MAX_KG = 99_999

/** A stop's weight in whole kilograms, as an on-board scale or a reading shows it. */
export function WeightDialog({ open, onOpenChange, title, description, onConfirm }: DialogProps & { title: string; description: string; onConfirm: (weightKg: number) => void }) {
  const [weight, setWeight] = useState("")
  const weightKg = wholeKilograms(weight)
  const holds = weightKg !== undefined && weightKg >= 1 && weightKg <= WEIGHT_MAX_KG
  const close = () => onOpenChange(false)
  const submit = () => {
    if (!holds || weightKg === undefined) return
    onConfirm(weightKg)
    onOpenChange(false)
    setWeight("")
  }
  return (
    <Sheet
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={close} />
          <Button label="Record weight" onPress={submit} disabled={!holds} />
        </>
      }
    >
      <Field label="Weight kg" value={weight} onChangeText={setWeight} keyboardType="number-pad" inputMode="numeric" />
    </Sheet>
  )
}

/** How full the stop's container was (M23 of #293): one tap on a level records it, a later one replacing it. The level given before is the filled button. */
export function FillDialog({ open, onOpenChange, title, description, current, onConfirm }: DialogProps & { title: string; description: string; current: FillLevel | null; onConfirm: (fill: FillLevel) => void }) {
  const close = () => onOpenChange(false)
  const pick = (fill: FillLevel) => {
    onConfirm(fill)
    onOpenChange(false)
  }
  return (
    <Sheet open={open} onClose={close} title={title} description={description} footer={<Button label="Cancel" variant="outline" onPress={close} />}>
      <View role="group" accessibilityLabel="How full it was" style={styles.levels}>
        {FILL_OPTIONS.map((option) => (
          <Button key={option.value} label={option.label} variant={option.value === current ? "primary" : "outline"} selected={option.value === current} style={styles.level} onPress={() => pick(option.value)} />
        ))}
      </View>
    </Sheet>
  )
}

/** End the route, behind a confirm that says how many stops the end closes as skipped. */
export function EndRouteDialog({ open, onOpenChange, warning, onConfirm }: DialogProps & { warning: string; onConfirm: () => void }) {
  const close = () => onOpenChange(false)
  return (
    <Sheet
      open={open}
      onClose={close}
      title="End this route?"
      description={warning}
      footer={
        <>
          <Button label="Not yet" variant="outline" onPress={close} />
          <Button
            label="End route"
            onPress={() => {
              onOpenChange(false)
              onConfirm()
            }}
          />
        </>
      }
    />
  )
}

/** The litres a tank was emptied of at the stop (M11 of #293), whole litres as the tanker's gauge shows them, 1 to `LITRES_MAX` (`litresOf`). */
export function VolumeDialog({ open, onOpenChange, title, description, onConfirm }: DialogProps & { title: string; description: string; onConfirm: (volumeLitres: number) => void }) {
  const [volume, setVolume] = useState("")
  const volumeLitres = litresOf(volume)
  const close = () => onOpenChange(false)
  const submit = () => {
    if (volumeLitres === undefined) return
    onConfirm(volumeLitres)
    onOpenChange(false)
    setVolume("")
  }
  return (
    <Sheet
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={close} />
          <Button label="Record volume" onPress={submit} disabled={volumeLitres === undefined} />
        </>
      }
    >
      <Field label="Litres pumped" value={volume} onChangeText={setVolume} keyboardType="number-pad" inputMode="numeric" />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  half: { flex: 1 },
  foot: { flex: 1, gap: space.sm },
  choices: { gap: space.sm },
  levels: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  level: { flexBasis: "45%", flexGrow: 1 },
})
