// The pages a stop is told something on (ADR-0014): a weight or litres on a
// pad, how full it was, a note, why it was not done, and a problem — the
// last one the route's own too. Each shapes its command's body and no more:
// whether it holds is the server's to say, and a rejection comes back as its
// sentence on the stop. The main button waits until the page holds, and says
// what it will do.
import { useState, type ReactNode } from "react"
import { View } from "react-native"

import type { DriverPickup } from "@waste/contracts/driver-commands"
import { DRIVER_PICKUP_REASONS, type DriverPickupReason, type FillLevel } from "@waste/domain/execution/vocabulary"
import { PARAGRAPH_MAX } from "@waste/domain/text"
import { wholeKilograms, type ProofBytes } from "@waste/driver-app/commands"
import { fillQuestion } from "@waste/driver-app/route-view"
import { NOT_DONE, splitAddress, stopLine } from "@waste/driver-app/stop-view"
import { DRIVER_REASON_LABELS } from "@waste/driver-app/words/route-labels"

import { Choices, FillPicker, Keypad, TextField } from "../ui/form"
import { ActionBar, Button, Page, Txt } from "../ui/kit"
import { space } from "../ui/theme"
import { PhotoField } from "./photo-page"

/** A stop's weight above this is a slip of the finger, not a load: the pad takes no more digits, as the door would refuse what no weight column holds. */
export const WEIGHT_MAX_KG = 99_999

type NumberPageProps = {
  title: string
  sub: string
  unit: string
  /** The most it may be, which bounds what the pad takes. */
  max: number
  onConfirm: (amount: number) => void
  onClose: () => void
}

/** A whole number of something, from 1 up. */
export function NumberPage({ title, sub, unit, max, onConfirm, onClose }: NumberPageProps) {
  const [value, setValue] = useState("")
  const amount = wholeKilograms(value) ?? 0
  const holds = amount >= 1 && amount <= max
  return (
    <Page
      title={title}
      sub={sub}
      fixed
      onClose={onClose}
      foot={
        <ActionBar>
          <Button label={holds ? `Record ${amount} ${unit}` : `Record ${title.toLowerCase()}`} variant="main" size="bar" grow disabled={!holds} onPress={() => onConfirm(amount)} />
        </ActionBar>
      }
    >
      <Keypad value={value} unit={unit} digits={String(max).length} onChange={setValue} />
    </Page>
  )
}

/** How full the stop's container was (M23 of #293): one press records it, a later one replacing it. */
export function FillPage({ stop, number, onConfirm, onClose }: { stop: DriverPickup; number: number; onConfirm: (fill: FillLevel) => void; onClose: () => void }) {
  const { title, description } = fillQuestion(stop, number)
  return (
    <Page title={title} sub={description} fixed onClose={onClose}>
      <FillPicker value={stop.fill ?? null} onPick={onConfirm} />
    </Page>
  )
}

/** Anything the driver wants on the stop's record, which the office reads there. */
export function NotePage({ stop, number, onConfirm, onClose }: { stop: DriverPickup; number: number; onConfirm: (note: string) => void; onClose: () => void }) {
  const [note, setNote] = useState("")
  const text = note.trim()
  return (
    <Page
      title="Note"
      sub={stopLine(stop, number)}
      onClose={onClose}
      foot={
        <ActionBar>
          <Button label="Save note" variant="main" size="bar" grow disabled={text === ""} onPress={() => onConfirm(text)} />
        </ActionBar>
      }
    >
      <TextField label="What should the office know?" value={note} onChangeText={setNote} lines={5} maxLength={PARAGRAPH_MAX} autoCapitalize="sentences" autoFocus />
    </Page>
  )
}

const REASONS = DRIVER_PICKUP_REASONS.map((value) => ({ value, label: DRIVER_REASON_LABELS[value] }))

export type NotDoneAs = keyof typeof NOT_DONE
const AS = (["skip", "fail"] as const).map((value) => ({ value, label: NOT_DONE[value].title, detail: NOT_DONE[value].detail }))

export type NotDonePageProps = { stop: DriverPickup; number: number; onConfirm: (as: NotDoneAs, reason: DriverPickupReason, note: string | undefined, photo: ProofBytes | null) => void; onClose: () => void }

/** Closes a stop that was not collected: skipped or failed, neither picked beforehand since only one opens a ticket, and why. */
export function NotDonePage({ stop, number, onConfirm, onClose }: NotDonePageProps) {
  const [as, setAs] = useState<NotDoneAs | null>(null)
  const [reason, setReason] = useState<DriverPickupReason | null>(null)
  const [note, setNote] = useState("")
  const [photo, setPhoto] = useState<ProofBytes | null>(null)
  const chosen = as !== null && reason !== null
  const { street } = splitAddress(stop.address)
  return (
    <Page
      title={`Stop ${number} not done`}
      sub={street}
      onClose={onClose}
      foot={
        <ActionBar note={chosen ? NOT_DONE[as].means : "Choose Skip or Fail, and a reason."}>
          <Button
            label={chosen ? `${NOT_DONE[as].title} stop ${number}` : `Close stop ${number}`}
            variant="main"
            size="bar"
            grow
            disabled={!chosen}
            onPress={() => {
              if (chosen) onConfirm(as, reason, note.trim() === "" ? undefined : note.trim(), photo)
            }}
          />
        </ActionBar>
      }
    >
      <Part title="What happened">
        <Choices label="What happened" options={AS} value={as} onChange={setAs} />
      </Part>
      <Part title="Reason">
        <Choices label="Reason" options={REASONS} value={reason} onChange={setReason} />
      </Part>
      <TextField label="Note" optional value={note} onChangeText={setNote} lines={2} maxLength={PARAGRAPH_MAX} autoCapitalize="sentences" />
      <PhotoField title={`Photo of stop ${number}`} sub={street} photo={photo} onPhoto={setPhoto} />
    </Page>
  )
}

export type ProblemPageProps = {
  /** The stop the problem is at, or the route it is of. */
  of: { stop: DriverPickup; number: number } | { route: string }
  onConfirm: (reason: DriverPickupReason, note: string, photo: ProofBytes | null) => void
  onClose: () => void
}

/** A problem: a reason, and what happened, without which the office's ticket says nothing. A route's own takes no photo, since no office surface reads one. */
export function ProblemPage({ of, onConfirm, onClose }: ProblemPageProps) {
  const [reason, setReason] = useState<DriverPickupReason | null>(null)
  const [note, setNote] = useState("")
  const [writing, setWriting] = useState(false)
  const [photo, setPhoto] = useState<ProofBytes | null>(null)
  const text = note.trim()
  const at = "stop" in of ? of : null
  const stays = at === null ? "The route goes on." : `The stop stays ${at.stop.status === "planned" ? "open" : at.stop.status}.`
  return (
    <Page
      title="Report a problem"
      sub={"stop" in of ? stopLine(of.stop, of.number) : `The whole route, ${of.route}`}
      onClose={onClose}
      foot={
        <ActionBar note={`${stays} The office gets a ticket.`}>
          <Button
            label="Send report"
            variant="main"
            size="bar"
            grow
            disabled={reason === null || text === ""}
            onPress={() => {
              if (reason !== null) onConfirm(reason, text, photo)
            }}
          />
        </ActionBar>
      }
    >
      <Part title="Reason">
        <Choices label="Reason" options={REASONS} value={reason} onChange={setReason} />
      </Part>
      <TextField
        label="What happened"
        value={note}
        onChangeText={setNote}
        lines={3}
        maxLength={PARAGRAPH_MAX}
        autoCapitalize="sentences"
        onFocus={() => setWriting(true)}
        onBlur={() => setWriting(false)}
        // Said once the reason is in and the words are what is missing.
        error={reason !== null && text === "" && !writing ? "Say what happened, so the office can help." : null}
      />
      {at === null ? null : <PhotoField title={`Photo of stop ${at.number}`} sub={splitAddress(at.stop.address).street} photo={photo} onPhoto={setPhoto} />}
    </Page>
  )
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={{ gap: space.sm }}>
    <Txt variant="label">{title}</Txt>
    {children}
  </View>
)
