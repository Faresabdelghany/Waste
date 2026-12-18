// Scan container (O19 of #290) on a phone of the test's own: a code typed or
// read by the camera (expo-camera, stood in for here), asked of the fake door
// through the real controller, and the door's answer said — the arrival
// handed on only where the door names this stop's container, or queued for
// the server to judge where the door is out of reach.
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native"
import { useCameraPermissions } from "expo-camera"
import { useState } from "react"

import type { DriverIdentification } from "@waste/contracts/driver-commands"
import { json, offline, pickupId, problem, ROUTE_ID } from "@waste/driver-app/testing/driver-fixtures"

import { renderOnPhone, testPhone, type TestPhone } from "../../testing/render-phone"
import { ScanDialog } from "../scan-sheet"

jest.mock("expo-camera", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native")
  return { CameraView: (props: object) => <View testID="camera" {...props} />, useCameraPermissions: jest.fn() }
})

type Permission = ReturnType<typeof useCameraPermissions>[0]
const permissions = jest.mocked(useCameraPermissions)
const GRANTED = { granted: true, canAskAgain: true, status: "granted", expires: "never" } as NonNullable<Permission>
const NOT_ASKED = { granted: false, canAskAgain: true, status: "undetermined", expires: "never" } as NonNullable<Permission>
const REFUSED = { granted: false, canAskAgain: false, status: "denied", expires: "never" } as NonNullable<Permission>

/** The phone's camera permission as it stands, and what asking for it answers. */
function cameraPermission(held: Permission, asked: NonNullable<Permission> | (() => Promise<NonNullable<Permission>>) = held ?? NOT_ASKED) {
  const request = jest.fn(typeof asked === "function" ? asked : async () => asked)
  permissions.mockReturnValue([held, request, jest.fn(async () => held ?? NOT_ASKED)])
  return request
}

const STOP = pickupId(1)
const IDENTIFY = `GET /driver/routes/${ROUTE_ID}/identify`
const numberOf = (id: string) => (id === pickupId(1) ? 1 : id === pickupId(2) ? 2 : undefined)

const named = (code: string, stops: Array<{ n: number; label: string; replacement?: boolean }>): DriverIdentification => ({
  code,
  stops: stops.map(({ n, label, replacement = false }) => ({ pickupId: pickupId(n), position: n, containerId: `01950000-0000-7000-8000-0000000002${String(n).padStart(2, "0")}`, containerLabel: label, matchedBy: "barcode", replacement })),
})

/** The sheet at stop 1 over the real controller, opened; what the door was asked and what was handed on are the test's to read. */
async function scanning(device: TestPhone = testPhone()) {
  const asked: string[] = []
  const confirmed = jest.fn()
  const changed = jest.fn()
  function Host() {
    const [open, setOpen] = useState(true)
    return (
      <ScanDialog
        open={open}
        onOpenChange={(next) => {
          changed(next)
          setOpen(next)
        }}
        title="Scan the container at stop 1"
        description="BIN-1 · Strandvejen 1"
        stopId={STOP}
        numberOf={numberOf}
        identify={(code) => {
          asked.push(code)
          return device.app.identify(ROUTE_ID, code)
        }}
        onConfirm={confirmed}
      />
    )
  }
  const view = await renderOnPhone(<Host />, device)
  // The controller has the signed-in driver's client, so the door is asked rather than taken to be out of reach.
  await waitFor(() => expect(device.app.store.getSnapshot().me).not.toBeNull())
  return { ...view, asked, confirmed, changed, identifications: () => device.door.calls.filter((call) => `${call.method} ${call.path}` === IDENTIFY) }
}

async function typeAndCheck(code: string) {
  await fireEvent.changeText(screen.getByLabelText("Barcode, tag or label"), code)
  await fireEvent.press(screen.getByRole("button", { name: "Check code" }))
}

beforeEach(() => {
  permissions.mockReset()
  cameraPermission(GRANTED)
})

describe("Scan container", () => {
  test("a typed code the door names as this stop's container sends the arrival with it, and the sheet closes", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, () => json(named("BIN-1", [{ n: 1, label: "BIN-1" }])))
    const sheet = await scanning(device)
    expect(screen.getByRole("header", { name: "Scan the container at stop 1" })).toBeOnTheScreen()
    expect(screen.getByText("BIN-1 · Strandvejen 1")).toBeOnTheScreen()
    expect(screen.getByRole("button", { name: "Check code" })).toBeDisabled()
    await fireEvent.changeText(screen.getByLabelText("Barcode, tag or label"), "   ")
    expect(screen.getByRole("button", { name: "Check code" })).toBeDisabled()
    await typeAndCheck("  BIN-1 ")
    await waitFor(() => expect(sheet.confirmed).toHaveBeenCalledWith({ code: "BIN-1", method: "typed" }))
    expect(sheet.asked).toEqual(["BIN-1"])
    expect(sheet.identifications()).toHaveLength(1)
    expect(sheet.changed).toHaveBeenCalledWith(false)
    expect(screen.queryByRole("header", { name: "Scan the container at stop 1" })).toBeNull()
    // Asking is a read: nothing is queued or sent by the sheet itself.
    expect(device.door.batches()).toEqual([])
  })

  test("the field's own Enter checks the code too", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, () => json(named("BIN-1", [{ n: 1, label: "BIN-1" }])))
    const sheet = await scanning(device)
    await fireEvent.changeText(screen.getByLabelText("Barcode, tag or label"), "BIN-1")
    await fireEvent(screen.getByLabelText("Barcode, tag or label"), "submitEditing")
    await waitFor(() => expect(sheet.confirmed).toHaveBeenCalledWith({ code: "BIN-1", method: "typed" }))
  })

  test("says Checking… while the door is asked, and takes no second check meanwhile", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next(IDENTIFY, () => new Promise<Response>((resolve) => (answer = resolve)))
    const sheet = await scanning(device)
    await typeAndCheck("BIN-1")
    expect(await screen.findByRole("button", { name: "Checking…" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Scan with camera" })).toBeDisabled()
    await fireEvent(screen.getByLabelText("Barcode, tag or label"), "submitEditing")
    expect(sheet.asked).toEqual(["BIN-1"])
    await act(async () => answer(json(named("BIN-2", [{ n: 2, label: "BIN-2" }]))))
    expect(await screen.findByRole("button", { name: "Check code" })).toBeEnabled()
    expect(screen.getByText("BIN-2 is stop 2's container, not this one")).toBeOnTheScreen()
  })

  test("a code naming another stop's container says which, and sends nothing", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, () => json(named("BIN-2", [{ n: 2, label: "BIN-2" }])), () => json(named("BIN-9", [{ n: 9, label: "BIN-9" }])))
    const sheet = await scanning(device)
    await typeAndCheck("BIN-2")
    expect(await screen.findByText("BIN-2 is stop 2's container, not this one")).toBeOnTheScreen()
    expect(screen.getByRole("summary")).toHaveTextContent("BIN-2 is stop 2's container, not this one")
    // A stop the screen does not number is another stop's.
    await typeAndCheck("BIN-9")
    expect(await screen.findByText("BIN-9 is another stop's container, not this one")).toBeOnTheScreen()
    expect(screen.queryByText("BIN-2 is stop 2's container, not this one")).toBeNull()
    expect(sheet.confirmed).not.toHaveBeenCalled()
    expect(screen.getByRole("header", { name: "Scan the container at stop 1" })).toBeOnTheScreen()
  })

  test("the replacement a swap brings is never this stop's container", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, () => json(named("NEW-1", [{ n: 1, label: "NEW-1", replacement: true }])), () => json(named("NEW-9", [{ n: 9, label: "NEW-9", replacement: true }])))
    const sheet = await scanning(device)
    await typeAndCheck("NEW-1")
    expect(await screen.findByText("NEW-1 is the replacement a swap brings at stop 1, not this stop's container")).toBeOnTheScreen()
    await typeAndCheck("NEW-9")
    expect(await screen.findByText("NEW-9 is the replacement a swap brings, not this stop's container")).toBeOnTheScreen()
    expect(sheet.confirmed).not.toHaveBeenCalled()
  })

  test("a code on no container of the route says so", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, () => json(named("XYZ", [])))
    const sheet = await scanning(device)
    await typeAndCheck("XYZ")
    expect(await screen.findByText("XYZ names no container on this route")).toBeOnTheScreen()
    expect(sheet.confirmed).not.toHaveBeenCalled()
  })

  test("a door that refuses is told in its own sentence, and nothing may be sent", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, () => problem(404, `No route ${ROUTE_ID} assigned to this driver`))
    const sheet = await scanning(device)
    await typeAndCheck("BIN-1")
    expect(await screen.findByText(`No route ${ROUTE_ID} assigned to this driver`)).toBeOnTheScreen()
    expect(screen.queryByRole("button", { name: "Send; the server checks it" })).toBeNull()
    expect(screen.getByRole("button", { name: "Check code" })).toBeEnabled()
    expect(sheet.confirmed).not.toHaveBeenCalled()
  })

  test("out of reach, the arrival may be sent with the code for the server to check", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, offline)
    const sheet = await scanning(device)
    await typeAndCheck(" BIN-1 ")
    expect(await screen.findByText("Can't reach the server to check BIN-1.")).toBeOnTheScreen()
    expect(screen.queryByRole("button", { name: "Check code" })).toBeNull()
    await fireEvent.press(screen.getByRole("button", { name: "Send; the server checks it" }))
    expect(sheet.confirmed).toHaveBeenCalledWith({ code: "BIN-1", method: "typed" })
    expect(sheet.changed).toHaveBeenCalledWith(false)
  })

  test("Cancel closes the sheet and the next opening starts over", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, offline)
    const sheet = await scanning(device)
    await typeAndCheck("BIN-1")
    expect(await screen.findByText("Can't reach the server to check BIN-1.")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }))
    expect(sheet.changed).toHaveBeenCalledWith(false)
    expect(screen.queryByRole("header", { name: "Scan the container at stop 1" })).toBeNull()
    expect(sheet.confirmed).not.toHaveBeenCalled()
  })

  test("an answer that comes back after Cancel confirms no arrival", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next(IDENTIFY, () => new Promise<Response>((resolve) => (answer = resolve)))
    const sheet = await scanning(device)
    await typeAndCheck("BIN-1")
    await waitFor(() => expect(sheet.identifications()).toHaveLength(1))
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }))
    expect(sheet.changed).toHaveBeenCalledWith(false)
    // The door names this stop's container, to a driver who has walked away from the question.
    await act(async () => {
      answer(json(named("BIN-1", [{ n: 1, label: "BIN-1" }])))
      await Promise.resolve()
    })
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))
    expect(sheet.confirmed).not.toHaveBeenCalled()
  })
})

describe("Scan container's camera", () => {
  test("a code the camera reads is asked of the door once, and confirmed as read by the camera", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next(IDENTIFY, () => new Promise<Response>((resolve) => (answer = resolve)))
    const sheet = await scanning(device)
    expect(screen.queryByTestId("camera")).toBeNull()
    await fireEvent.press(screen.getByRole("button", { name: "Scan with camera" }))
    const camera = screen.getByTestId("camera")
    expect(camera.props.facing).toBe("back")
    expect(camera.props.barcodeScannerSettings).toEqual({ barcodeTypes: ["code128", "code39", "code93", "codabar", "ean13", "ean8", "itf14", "upc_a", "upc_e", "qr", "datamatrix"] })
    expect(screen.getByLabelText("Camera")).toBeOnTheScreen()
    // Frames come faster than the screen draws: the second, before the camera is let go, is not asked again.
    await act(async () => {
      camera.props.onBarcodeScanned({ data: " BIN-1 ", type: "code128" })
      camera.props.onBarcodeScanned({ data: "BIN-1", type: "code128" })
    })
    expect(sheet.asked).toEqual(["BIN-1"])
    expect(screen.queryByTestId("camera")).toBeNull()
    expect(screen.getByLabelText("Barcode, tag or label").props.value).toBe("BIN-1")
    await act(async () => answer(json(named("BIN-1", [{ n: 1, label: "BIN-1" }]))))
    await waitFor(() => expect(sheet.confirmed).toHaveBeenCalledWith({ code: "BIN-1", method: "camera" }))
    expect(sheet.identifications()).toHaveLength(1)
  })

  test("a camera read the door cannot be asked about is queued as read by the camera", async () => {
    const device = testPhone()
    device.door.next(IDENTIFY, offline)
    const sheet = await scanning(device)
    await fireEvent.press(screen.getByRole("button", { name: "Scan with camera" }))
    await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "BIN-1", type: "code128" })
    expect(await screen.findByText("Can't reach the server to check BIN-1.")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Send; the server checks it" }))
    expect(sheet.confirmed).toHaveBeenCalledWith({ code: "BIN-1", method: "camera" })
  })

  test("a blank read is passed over, and the camera stops when asked", async () => {
    const sheet = await scanning()
    await fireEvent.press(screen.getByRole("button", { name: "Scan with camera" }))
    await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "   ", type: "qr" })
    expect(sheet.asked).toEqual([])
    expect(screen.getByTestId("camera")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Stop the camera" }))
    expect(screen.queryByTestId("camera")).toBeNull()
    expect(screen.getByRole("button", { name: "Scan with camera" })).toBeOnTheScreen()
  })

  test("a camera not yet allowed is asked for, and opens once allowed", async () => {
    const request = cameraPermission(NOT_ASKED, GRANTED)
    await scanning()
    await fireEvent.press(screen.getByRole("button", { name: "Scan with camera" }))
    expect(request).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId("camera")).toBeOnTheScreen()
  })

  test("a camera the driver does not allow, or that fails to open, says to type the code", async () => {
    cameraPermission(NOT_ASKED, NOT_ASKED)
    await scanning()
    await fireEvent.press(screen.getByRole("button", { name: "Scan with camera" }))
    expect(screen.queryByTestId("camera")).toBeNull()
    expect(screen.getByRole("summary")).toHaveTextContent("The camera could not be opened. Type the code instead.")
    expect(screen.getByLabelText("Barcode, tag or label")).toBeOnTheScreen()
  })

  test("a camera that fails as it opens says to type the code", async () => {
    await scanning()
    await fireEvent.press(screen.getByRole("button", { name: "Scan with camera" }))
    await act(async () => screen.getByTestId("camera").props.onMountError({ message: "No camera" }))
    expect(screen.queryByTestId("camera")).toBeNull()
    expect(screen.getByText("The camera could not be opened. Type the code instead.")).toBeOnTheScreen()
  })

  test("a request the phone cannot answer says to type the code", async () => {
    cameraPermission(null, async () => {
      throw new Error("no permission module")
    })
    await scanning()
    await fireEvent.press(screen.getByRole("button", { name: "Scan with camera" }))
    expect(screen.getByText("The camera could not be opened. Type the code instead.")).toBeOnTheScreen()
  })

  test("a camera the phone will never allow is not offered: the code is typed", async () => {
    cameraPermission(REFUSED)
    const device = testPhone()
    device.door.next(IDENTIFY, () => json(named("BIN-1", [{ n: 1, label: "BIN-1" }])))
    const sheet = await scanning(device)
    expect(screen.queryByRole("button", { name: "Scan with camera" })).toBeNull()
    await typeAndCheck("BIN-1")
    await waitFor(() => expect(sheet.confirmed).toHaveBeenCalledWith({ code: "BIN-1", method: "typed" }))
  })
})
