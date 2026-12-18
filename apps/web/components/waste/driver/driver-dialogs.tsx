"use client"

// The Driver App's forms (Issue #145): what a skip, a failure and a problem
// ask for — one of the driver's six reasons and a note, which a problem
// requires, and a photo if the driver takes one (O1 of #290,
// driver-proof-dialogs.tsx) — a stop's note and its weight (O2), an unload's station,
// fraction and weights, and the end of a
// route behind a confirm that counts the stops still to do. Native selects,
// since a phone draws its own picker for them. The forms shape the body and
// no more: whether it holds is the server's to say, and a rejection comes
// back as its sentence on the stop or the route.
import { useId, useState, type FormEvent, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PhotoField } from "@/components/waste/driver/driver-proof-dialogs"
import type { DriverMe, DriverRouteDetail } from "@waste/contracts/driver-commands"
import { SAY_WHY_REFUSED } from "@waste/domain/execution/unloads"
import { DRIVER_PICKUP_REASONS, UNLOAD_REFUSAL_REASONS, type DriverPickupReason, type FillLevel, type UnloadRefusalReason } from "@waste/domain/execution/vocabulary"
import { PARAGRAPH_MAX } from "@waste/domain/text"
import { wholeKilograms, type PilotBody, type ProofBytes } from "@waste/driver-app/commands"
import { plannedStation, routeFraction, unloadStations } from "@waste/driver-app/unload-choices"
import { LITRES_MAX, litresOf } from "@/lib/data/tank-words"
import { DRIVER_REASON_LABELS } from "@/lib/data/route-labels"
import { FILL_OPTIONS } from "@/lib/data/fill-levels"
import { REFUSAL_LABELS } from "@/lib/data/unload-refusals"

const SELECT = "border-input dark:bg-input/30 h-11 w-full rounded-md border bg-transparent px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"

export function NativeSelect({ id, label, value, onChange, children }: { id: string; label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={SELECT} value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </div>
  )
}

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

type ReasonProps = {
  title: string
  description?: string
  confirm: string
  noteRequired: boolean
  /** Whether the form takes a photo: a stop's exception does, which the stop's details show; the route's own problem does not, since no office surface reads a photo of a route. */
  takesPhoto: boolean
  onConfirm: (reason: DriverPickupReason, note: string | undefined, photo: ProofBytes | null) => void
}

/** Skip, fail or report a problem: a reason, a note that a problem must carry, and a photo of what the driver found. */
export function ReasonDialog({ open, onOpenChange, title, description, ...form }: DialogProps & ReasonProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent {...(description === undefined ? { "aria-describedby": undefined } : {})}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description !== undefined && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {/* Mounted with each opening: a cancelled form, or a photo still being prepared when it closed, leaves nothing for the next. */}
        <ReasonForm {...form} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function ReasonForm({ confirm, noteRequired, takesPhoto, onConfirm, onClose }: Omit<ReasonProps, "title" | "description"> & { onClose: () => void }) {
  const id = useId()
  const [reason, setReason] = useState<DriverPickupReason>(DRIVER_PICKUP_REASONS[0])
  const [note, setNote] = useState("")
  const [photo, setPhoto] = useState<ProofBytes | null>(null)
  const [preparing, setPreparing] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = note.trim()
    if (preparing || (noteRequired && text === "")) return
    onConfirm(reason, text === "" ? undefined : text, photo)
    onClose()
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <NativeSelect id={`${id}-reason`} label="Reason" value={reason} onChange={(value) => setReason(value as DriverPickupReason)}>
        {DRIVER_PICKUP_REASONS.map((candidate) => (
          <option key={candidate} value={candidate}>
            {DRIVER_REASON_LABELS[candidate]}
          </option>
        ))}
      </NativeSelect>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-note`}>{noteRequired ? "What happened" : "Note (optional)"}</Label>
        <Textarea id={`${id}-note`} value={note} required={noteRequired} maxLength={PARAGRAPH_MAX} onChange={(event) => setNote(event.target.value)} />
      </div>
      {takesPhoto && <PhotoField photo={photo} onPhoto={setPhoto} onPreparing={setPreparing} />}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className="h-11" disabled={preparing}>
          {confirm}
        </Button>
      </DialogFooter>
    </form>
  )
}

type UnloadBody = Omit<PilotBody<"record-unload">, "location" | "accuracyM">

/** Record an unload: the station — the route's own first and picked, else none picked (#759) — the fraction it takes, the net weight, and a gross/tare pair and a weighbridge ticket where there are ones. */
export function UnloadDialog({ open, onOpenChange, me, route, onConfirm }: DialogProps & { me: DriverMe; route: Pick<DriverRouteDetail, "planned" | "pickups">; onConfirm: (body: UnloadBody) => void }) {
  const id = useId()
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

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (stationId === "" || chosenFraction === "" || netKg === undefined || netKg < 1 || pairMissing || wordless) return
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Record an unload</DialogTitle>
          </DialogHeader>
          <NativeSelect id={`${id}-station`} label="Unloading station" value={stationId} onChange={setStationId}>
            {stationId === "" && (
              <option value="" disabled>
                Pick the station
              </option>
            )}
            {stations.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect id={`${id}-fraction`} label="Waste fraction" value={chosenFraction} onChange={setFractionId}>
            {fractions.map((fraction) => (
              <option key={fraction.id} value={fraction.id}>
                {fraction.name}
              </option>
            ))}
          </NativeSelect>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-gross`}>Gross kg</Label>
              <Input id={`${id}-gross`} inputMode="numeric" type="number" min={1} step={1} className="h-11" value={gross} onChange={(event) => setGross(event.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-tare`}>Tare kg</Label>
              <Input id={`${id}-tare`} inputMode="numeric" type="number" min={1} step={1} className="h-11" value={tare} onChange={(event) => setTare(event.target.value)} />
            </div>
          </div>
          {pairMissing && <p className="text-sm text-destructive">Give both gross and tare, or neither.</p>}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-net`}>Net kg</Label>
            <Input
              id={`${id}-net`}
              inputMode="numeric"
              type="number"
              min={1}
              step={1}
              required={!weighed}
              disabled={weighed}
              className="h-11"
              value={weighed ? String(netKg ?? "") : net}
              onChange={(event) => setNet(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-ticket`}>Weighbridge ticket (optional)</Label>
            <Input id={`${id}-ticket`} className="h-11" value={ticket} onChange={(event) => setTicket(event.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-note`}>Note (optional)</Label>
            <Textarea id={`${id}-note`} value={note} maxLength={PARAGRAPH_MAX} onChange={(event) => setNote(event.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm" htmlFor={`${id}-refused`}>
            <input id={`${id}-refused`} type="checkbox" className="h-5 w-5" checked={refused} onChange={(event) => setRefused(event.target.checked)} />
            The station refused the load
          </label>
          {refused && (
            <>
              <NativeSelect id={`${id}-reason`} label="Why it was refused" value={reason} onChange={(value) => setReason(value as UnloadRefusalReason)}>
                {UNLOAD_REFUSAL_REASONS.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {REFUSAL_LABELS[candidate]}
                  </option>
                ))}
              </NativeSelect>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-refusal-note`}>{reason === "other" ? "In the station's words" : "In the station's words (optional)"}</Label>
                <Textarea id={`${id}-refusal-note`} value={refusalNote} maxLength={PARAGRAPH_MAX} required={reason === "other"} onChange={(event) => setRefusalNote(event.target.value)} />
                {wordless && <p className="text-sm text-destructive">{SAY_WHY_REFUSED}.</p>}
              </div>
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-11" disabled={stationId === ""}>
              Record unload
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A note on a stop: anything the driver wants on its record, which the office reads among its proofs. */
export function NoteDialog({ open, onOpenChange, title, description, onConfirm }: DialogProps & { title: string; description: string; onConfirm: (note: string) => void }) {
  const id = useId()
  const [note, setNote] = useState("")
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = note.trim()
    if (text === "") return
    onConfirm(text)
    onOpenChange(false)
    setNote("")
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-note`}>Note</Label>
            <Textarea id={`${id}-note`} value={note} required maxLength={PARAGRAPH_MAX} onChange={(event) => setNote(event.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-11">
              Add note
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A stop's weight above this is a slip of the finger, not a load: the form stops it, as the door would refuse what no weight column holds. */
export const WEIGHT_MAX_KG = 99_999

/** A stop's weight in whole kilograms, as an on-board scale or a reading shows it. */
export function WeightDialog({ open, onOpenChange, title, description, onConfirm }: DialogProps & { title: string; description: string; onConfirm: (weightKg: number) => void }) {
  const id = useId()
  const [weight, setWeight] = useState("")
  const weightKg = wholeKilograms(weight)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (weightKg === undefined || weightKg < 1 || weightKg > WEIGHT_MAX_KG) return
    onConfirm(weightKg)
    onOpenChange(false)
    setWeight("")
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-weight`}>Weight kg</Label>
            <Input id={`${id}-weight`} inputMode="numeric" type="number" min={1} max={WEIGHT_MAX_KG} step={1} required className="h-11" value={weight} onChange={(event) => setWeight(event.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-11">
              Record weight
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** How full the stop's container was (M23 of #293): one tap on a level records it, a later one replacing it. */
export function FillDialog({ open, onOpenChange, title, description, current, onConfirm }: DialogProps & { title: string; description: string; current: FillLevel | null; onConfirm: (fill: FillLevel) => void }) {
  const pick = (fill: FillLevel) => {
    onConfirm(fill)
    onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div role="group" aria-label="How full it was" className="grid grid-cols-2 gap-2">
          {FILL_OPTIONS.map((option) => (
            <Button key={option.value} type="button" variant={option.value === current ? "default" : "outline"} className="h-11" aria-pressed={option.value === current} onClick={() => pick(option.value)}>
              {option.label}
            </Button>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** End the route, behind a confirm that says how many stops the end closes as skipped. */
export function EndRouteDialog({ open, onOpenChange, warning, onConfirm }: DialogProps & { warning: string; onConfirm: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>End this route?</DialogTitle>
          <DialogDescription>{warning}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Not yet
          </Button>
          <Button
            className="h-11"
            onClick={() => {
              onOpenChange(false)
              onConfirm()
            }}
          >
            End route
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The litres a tank was emptied of at the stop (M11 of #293), whole litres as the tanker's gauge shows them. */
export function VolumeDialog({ open, onOpenChange, title, description, onConfirm }: DialogProps & { title: string; description: string; onConfirm: (volumeLitres: number) => void }) {
  const id = useId()
  const [volume, setVolume] = useState("")
  const volumeLitres = litresOf(volume)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (volumeLitres === undefined) return
    onConfirm(volumeLitres)
    onOpenChange(false)
    setVolume("")
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-volume`}>Litres pumped</Label>
            <Input id={`${id}-volume`} inputMode="numeric" type="number" min={1} max={LITRES_MAX} step={1} required className="h-11" value={volume} onChange={(event) => setVolume(event.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-11">
              Record volume
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
