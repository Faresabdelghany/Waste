// The Driver App's photos and signatures (O1 of #290), as the web's
// (apps/web/components/waste/driver/driver-proof-dialogs.tsx): the photo
// field an exception's form carries — the system's camera, the picture drawn
// to fit and shown before it is sent (device/photo-tools.ts) — a photo of a
// stop on its own where the deployment turns it on, and the signature pad,
// whose strokes are drawn on the screen as vectors and sent as the PNG the
// web's canvas makes (device/signature.ts). The bytes are the Command
// Queue's from the tap until Storage has them; a refusal comes back as the
// stop's sentence.
import { useRef, useState } from "react"
import { Image, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native"
import Svg, { Path } from "react-native-svg"
import { Camera } from "phosphor-react-native"

import type { ProofBytes } from "@waste/driver-app/commands"

import { dataUrlOf } from "../device/base64"
import { takePhoto } from "../device/photo-tools"
import { INK_COLOUR, PAPER_COLOUR, pathOf, PEN_WIDTH, signatureOf, signed, type PadSize, type Stroke } from "../device/signature"
import { Button, Notice, Row, Sheet, Stack, Txt } from "../ui/kit"
import { radius, space, useTheme } from "../ui/theme"

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

export type PhotoFieldProps = {
  photo: ProofBytes | null
  onPhoto: (photo: ProofBytes | null) => void
  /** Told while the photo is being taken and drawn, which the form waits for. */
  onPreparing: (preparing: boolean) => void
  /** Whether the form may be sent without one; the label says so. */
  optional?: boolean
}

/** A photo to send with the form, or none: taken, then shown with Remove until the form is sent; `onPreparing` says while it is being drawn, which the form waits for. */
export function PhotoField({ photo, onPhoto, onPreparing, optional = true }: PhotoFieldProps) {
  const theme = useTheme()
  const [reading, setReading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const preview = photo === null ? null : dataUrlOf(photo)
  const preparing = (now: boolean) => {
    setReading(now)
    onPreparing(now)
  }
  const take = async () => {
    preparing(true)
    setProblem(null)
    try {
      const taken = await takePhoto()
      // The camera closed with no picture: the field stays as it was.
      if (taken !== null) onPhoto(taken)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "This photo could not be read; take another")
    } finally {
      preparing(false)
    }
  }
  return (
    <Stack gap={space.sm}>
      <Txt variant="label">{optional ? "Photo (optional)" : "Photo"}</Txt>
      {preview === null ? (
        <Button label="Take photo" icon={Camera} variant="outline" disabled={reading} onPress={() => void take()} />
      ) : (
        <Row gap={space.md}>
          <Image accessible accessibilityRole="image" accessibilityLabel="The photo to send" source={{ uri: preview }} resizeMode="cover" style={[styles.preview, { borderColor: theme.border }]} />
          <Button label="Remove photo" variant="outline" onPress={() => onPhoto(null)} />
        </Row>
      )}
      {reading ? (
        <Txt variant="small" muted>
          Preparing the photo…
        </Txt>
      ) : null}
      {problem === null ? null : (
        <Notice tone="destructive" role="alert">
          {problem}
        </Notice>
      )}
    </Stack>
  )
}

export type PhotoDialogProps = DialogProps & { title: string; description: string; onConfirm: (photo: ProofBytes) => void }

/** A photo of a stop on its own, where the deployment offers one at every stop. */
export function PhotoDialog({ open, onOpenChange, title, description, onConfirm }: PhotoDialogProps) {
  // Mounted with each opening, so a cancelled photo is never the next one's.
  if (!open) return null
  return (
    <PhotoSheet
      title={title}
      description={description}
      onCancel={() => onOpenChange(false)}
      onPhoto={(photo) => {
        onConfirm(photo)
        onOpenChange(false)
      }}
    />
  )
}

function PhotoSheet({ title, description, onCancel, onPhoto }: { title: string; description: string; onCancel: () => void; onPhoto: (photo: ProofBytes) => void }) {
  const [photo, setPhoto] = useState<ProofBytes | null>(null)
  const [preparing, setPreparing] = useState(false)
  const submit = () => {
    if (photo !== null && !preparing) onPhoto(photo)
  }
  return (
    <Sheet
      open
      onClose={onCancel}
      title={title}
      description={description}
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={onCancel} />
          <Button label="Send photo" onPress={submit} disabled={photo === null || preparing} />
        </>
      }
    >
      <PhotoField photo={photo} onPhoto={setPhoto} onPreparing={setPreparing} optional={false} />
    </Sheet>
  )
}

// The pad is paper whatever the phone's theme: the signature is sent as dark
// ink on white (device/signature.ts, which names both), so the pad shows what
// will be kept. The one place a screen draws in colours that are not the theme's.
const INK = INK_COLOUR
const PAPER = PAPER_COLOUR
/** The pad's height in points: the web's `h-48`. */
const PAD_HEIGHT = 192

export type SignatureDialogProps = DialogProps & { title: string; description: string; onConfirm: (signature: ProofBytes) => void }

/** Signed with a finger or a stylus: the strokes as PNG once the person has drawn on the pad, Clear to begin again. */
export function SignatureDialog({ open, onOpenChange, title, description, onConfirm }: SignatureDialogProps) {
  // Mounted with each opening, so every signature starts on a blank sheet.
  if (!open) return null
  return (
    <SignatureSheet
      title={title}
      description={description}
      onCancel={() => onOpenChange(false)}
      onSigned={(signature) => {
        onConfirm(signature)
        onOpenChange(false)
      }}
    />
  )
}

function SignatureSheet({ title, description, onCancel, onSigned }: { title: string; description: string; onCancel: () => void; onSigned: (signature: ProofBytes) => void }) {
  const theme = useTheme()
  const [strokes, setStrokes] = useState<readonly Stroke[]>([])
  const [pad, setPad] = useState<PadSize | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** Whether a finger is on the pad: a move after the touch was taken away draws nothing. */
  const drawing = useRef(false)
  const done = signed(strokes)

  const point = (event: GestureResponderEvent) => ({ x: event.nativeEvent.locationX, y: event.nativeEvent.locationY })
  /** Whether a stroke is being drawn, which holds the sheet still: a line drawn down the pad is the pad's, never the sheet's scroll. */
  const [inking, setInking] = useState(false)
  const down = (event: GestureResponderEvent) => {
    drawing.current = true
    setInking(true)
    const at = point(event)
    setStrokes((drawn) => [...drawn, [at]])
    // True keeps a native scroll from taking the touch back until it lifts.
    return true
  }
  const move = (event: GestureResponderEvent) => {
    if (!drawing.current) return
    const at = point(event)
    setStrokes((drawn) => {
      const last = drawn[drawn.length - 1]
      return last === undefined ? [[at]] : [...drawn.slice(0, -1), [...last, at]]
    })
  }
  const up = () => {
    drawing.current = false
    setInking(false)
  }
  const measured = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout
    setPad({ width, height })
  }
  const clear = () => {
    setStrokes([])
    setProblem(null)
  }
  const submit = () => {
    if (pad === null || !done) return
    try {
      onSigned(signatureOf(strokes, pad))
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The signature could not be kept; sign again")
    }
  }

  return (
    <Sheet
      open
      onClose={onCancel}
      title={title}
      description={description}
      scrollEnabled={!inking}
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={onCancel} />
          <Button label="Clear" variant="outline" onPress={clear} disabled={!done} />
          <Button label="Save signature" onPress={submit} disabled={!done} />
        </>
      }
    >
      <Stack gap={space.sm}>
        <Txt variant="label">Sign here</Txt>
        <View
          accessible
          accessibilityLabel="Signature pad"
          onLayout={measured}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          // The sheet scrolls; a stroke drawn down the pad is the pad's, never the scroll's.
          onResponderTerminationRequest={() => false}
          onResponderGrant={down}
          onResponderMove={move}
          onResponderRelease={up}
          onResponderTerminate={up}
          style={[styles.pad, { borderColor: theme.border }]}
        >
          {/* Touches pass through the drawing to the pad, so every point is in the pad's own coordinates. */}
          <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
            {strokes.map((stroke, index) => (
              <Path key={index} d={pathOf(stroke)} stroke={INK} strokeWidth={PEN_WIDTH} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            ))}
          </Svg>
        </View>
        {problem === null ? null : (
          <Notice tone="destructive" role="alert">
            {problem}
          </Notice>
        )}
      </Stack>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  preview: { width: 80, height: 80, borderRadius: radius.md, borderWidth: 1 },
  pad: { width: "100%", height: PAD_HEIGHT, borderRadius: radius.md, borderWidth: 1, backgroundColor: PAPER, overflow: "hidden" },
})
