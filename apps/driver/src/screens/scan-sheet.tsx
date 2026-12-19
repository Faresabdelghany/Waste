// Scan container (O19 of #290), as the web's dialog
// (apps/web/components/waste/driver/driver-scan-dialog.tsx): the code read
// off a bin — by the phone's camera where the driver allows it, else typed
// off the label or a hand-held RFID reader's screen — asked of the door, and
// the door's answer said. A code naming this stop's container sends the
// arrival with it; out of reach, the arrival may be queued with the code and
// the server judges it when the phone is back (@waste/driver-app/
// container-scan). The web's `BarcodeDetector` is expo-camera's scanner here.
import { useRef, useState } from "react"
import { Keyboard, StyleSheet } from "react-native"
import { CameraView, useCameraPermissions, type BarcodeScanningResult, type BarcodeType } from "expo-camera"
import { Barcode, Camera } from "phosphor-react-native"

import { firstCode, scanVerdict } from "@waste/driver-app/container-scan"
import type { IdentifyAnswer } from "@waste/driver-app/driver-app"

import { Button, Field, Notice, Sheet, Stack } from "../ui/kit"
import { radius, space, useTheme } from "../ui/theme"

type Method = "camera" | "typed"

/** The formats a bin's label is printed in (`BIN_BARCODE_FORMATS`), as expo-camera names them. */
const BIN_BARCODE_TYPES: BarcodeType[] = ["code128", "code39", "code93", "codabar", "ean13", "ean8", "itf14", "upc_a", "upc_e", "qr", "datamatrix"]

const CAMERA_FAILED = "The camera could not be opened. Type the code instead."

export type ScanDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  stopId: string
  numberOf: (pickupId: string) => number | undefined
  identify: (code: string) => Promise<IdentifyAnswer>
  /** The arrival with the code: sent once the door named this stop's container, or queued for the server to judge. */
  onConfirm: (identification: { code: string; method: Method }) => void
}

/** Scan container: a code scanned or typed, asked of the door, and the arrival confirmed with it where the door names this stop's container. */
export function ScanDialog({ open, onOpenChange, title, description, stopId, numberOf, identify, onConfirm }: ScanDialogProps) {
  const theme = useTheme()
  const [permission, requestPermission] = useCameraPermissions()
  const [code, setCode] = useState("")
  const [checking, setChecking] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  /** The code the door could not be asked about, which may be queued. */
  const [unchecked, setUnchecked] = useState<{ code: string; method: Method } | null>(null)
  const [scanning, setScanning] = useState(false)
  /** A code is being asked of the door: the camera's next frames, which read the same label again, are not. */
  const asking = useRef(false)
  // The camera is offered until the phone says it may never be used: then the code is typed, as on a browser with no detector.
  const cameraOffered = permission === null || permission.granted || permission.canAskAgain

  /** Which opening of the dialog this is: an answer that comes back to a dialog since cancelled is nobody's, and confirms no arrival. */
  const opening = useRef(0)

  const reset = () => {
    opening.current += 1
    setCode("")
    setChecking(false)
    setSaid(null)
    setUnchecked(null)
    setScanning(false)
    asking.current = false
  }
  const close = (next: boolean) => {
    if (!next) reset()
    onOpenChange(next)
  }

  const check = async (read: string, method: Method) => {
    const trimmed = read.trim()
    if (trimmed === "" || asking.current) return
    asking.current = true
    setScanning(false)
    setChecking(true)
    setSaid(null)
    setUnchecked(null)
    const asked = opening.current
    const answer = await identify(trimmed)
    if (opening.current !== asked) return
    asking.current = false
    setChecking(false)
    if (answer.status === "unreachable") {
      setSaid(`Can't reach the server to check ${trimmed}.`)
      setUnchecked({ code: trimmed, method })
      return
    }
    if (answer.status === "refused") {
      setSaid(answer.sentence)
      return
    }
    const verdict = scanVerdict(answer.answer, stopId, numberOf)
    if (verdict.kind === "this-stop") {
      onConfirm({ code: trimmed, method })
      close(false)
      return
    }
    setSaid(verdict.sentence)
  }

  const scanned = ({ data }: BarcodeScanningResult) => {
    const found = firstCode([{ rawValue: data }])
    if (found === null || asking.current) return
    setCode(found)
    void check(found, "camera")
  }

  const failed = () => {
    setScanning(false)
    setSaid(CAMERA_FAILED)
  }

  const toggleCamera = async () => {
    if (scanning) {
      setScanning(false)
      return
    }
    if (permission?.granted !== true) {
      try {
        const answered = await requestPermission()
        if (!answered.granted) {
          failed()
          return
        }
      } catch {
        failed()
        return
      }
    }
    // The keyboard and the picture together leave no room for what the door says of the code.
    Keyboard.dismiss()
    setScanning(true)
  }

  return (
    <Sheet
      open={open}
      onClose={() => close(false)}
      title={title}
      description={description}
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={() => close(false)} />
          {unchecked !== null ? (
            <Button
              label="Send; the server checks it"
              onPress={() => {
                onConfirm(unchecked)
                close(false)
              }}
            />
          ) : (
            <Button label={checking ? "Checking…" : "Check code"} icon={Barcode} onPress={() => void check(code, "typed")} disabled={checking || code.trim() === ""} />
          )}
        </>
      }
    >
      {cameraOffered ? (
        <Stack gap={space.sm}>
          {scanning ? (
            <CameraView
              accessibilityLabel="Camera"
              facing="back"
              // Android draws the preview on a surface behind the sheet's window, as large as filling the box takes: a filled box lets the picture show past it, through the dimmed page. A 4:3 picture is fitted instead, into a box of its own shape.
              ratio="4:3"
              barcodeScannerSettings={{ barcodeTypes: BIN_BARCODE_TYPES }}
              // Once a code is read the camera is let go: the door is asked once, not on every frame.
              onBarcodeScanned={checking ? undefined : scanned}
              onMountError={failed}
              style={[styles.camera, { backgroundColor: theme.muted }]}
            />
          ) : null}
          <Button label={scanning ? "Stop the camera" : "Scan with camera"} icon={Camera} variant="outline" disabled={checking} onPress={() => void toggleCamera()} />
        </Stack>
      ) : null}
      <Field label="Barcode, tag or label" value={code} onChangeText={setCode} autoComplete="off" autoCapitalize="characters" maxLength={200} returnKeyType="go" onSubmitEditing={() => void check(code, "typed")} />
      {said === null ? null : <Notice role="status">{said}</Notice>}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  camera: { width: "72%", aspectRatio: 3 / 4, alignSelf: "center", borderRadius: radius.lg, overflow: "hidden" },
})
