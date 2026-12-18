// The Driver App's photos and signatures (O1 of #290), as the driver sees
// them: the photo taken by the system's camera (stood in for here), shown,
// removed and sent, and the signature drawn on the pad with the touches a
// finger makes and handed on as the PNG the office keeps.
import { fireEvent, render, screen } from "@testing-library/react-native"
import { useState } from "react"

import type { ProofBytes } from "@waste/driver-app/commands"

import { takePhoto } from "../../device/photo-tools"
import { signatureOf } from "../../device/signature"
import { PhotoDialog, PhotoField, SignatureDialog } from "../proof-dialogs"

jest.mock("../../device/photo-tools", () => ({ takePhoto: jest.fn(), CAMERA_REFUSED: "The camera is not allowed for this app. Allow it in the phone's settings to take a photo." }))

const taking = jest.mocked(takePhoto)

const JPEG: ProofBytes = { extension: "jpg", contentType: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer }

/** A camera the test answers when it likes, as the system's camera screen does when the driver presses its shutter. */
function cameraOpen() {
  let answer: (photo: ProofBytes | null) => void = () => undefined
  let refuse: (error: unknown) => void = () => undefined
  taking.mockImplementationOnce(
    () =>
      new Promise<ProofBytes | null>((resolve, reject) => {
        answer = resolve
        refuse = reject
      }),
  )
  return { shutter: (photo: ProofBytes | null) => answer(photo), refuse: (error: unknown) => refuse(error) }
}

beforeEach(() => taking.mockReset())

describe("the photo of a stop", () => {
  test("is taken, shown, and sent; the sheet then closes", async () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    await render(<PhotoDialog open onOpenChange={changed} title="A photo of stop 3" description="Strandvejen 12" onConfirm={confirmed} />)
    expect(screen.getByRole("header", { name: "A photo of stop 3" })).toBeOnTheScreen()
    expect(screen.getByText("Strandvejen 12")).toBeOnTheScreen()
    expect(screen.getByText("Photo")).toBeOnTheScreen()
    expect(screen.getByRole("button", { name: "Send photo" })).toBeDisabled()

    const camera = cameraOpen()
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    expect(screen.getByText("Preparing the photo…")).toBeOnTheScreen()
    expect(screen.getByRole("button", { name: "Take photo" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Send photo" })).toBeDisabled()
    camera.shutter(JPEG)
    expect(await screen.findByLabelText("The photo to send")).toBeOnTheScreen()
    expect(screen.queryByText("Preparing the photo…")).toBeNull()
    expect(screen.getByLabelText("The photo to send").props.source).toEqual({ uri: "data:image/jpeg;base64,/9j/4A==" })

    await fireEvent.press(screen.getByRole("button", { name: "Send photo" }))
    expect(confirmed).toHaveBeenCalledWith(JPEG)
    expect(changed).toHaveBeenCalledWith(false)
  })

  test("a photo removed is taken again before it is sent", async () => {
    const confirmed = jest.fn()
    await render(<PhotoDialog open onOpenChange={() => undefined} title="A photo of stop 3" description="Strandvejen 12" onConfirm={confirmed} />)
    taking.mockResolvedValueOnce(JPEG)
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    await fireEvent.press(await screen.findByRole("button", { name: "Remove photo" }))
    expect(screen.queryByLabelText("The photo to send")).toBeNull()
    expect(screen.getByRole("button", { name: "Send photo" })).toBeDisabled()
    const again: ProofBytes = { ...JPEG, bytes: new Uint8Array([1, 2, 3]).buffer }
    taking.mockResolvedValueOnce(again)
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    await fireEvent.press(await screen.findByRole("button", { name: "Send photo" }))
    expect(confirmed).toHaveBeenCalledWith(again)
  })

  test("the camera closed with no picture leaves the field as it was", async () => {
    await render(<PhotoDialog open onOpenChange={() => undefined} title="A photo of stop 3" description="Strandvejen 12" onConfirm={() => undefined} />)
    taking.mockResolvedValueOnce(null)
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    expect(screen.getByRole("button", { name: "Take photo" })).toBeEnabled()
    expect(screen.queryByLabelText("The photo to send")).toBeNull()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByRole("button", { name: "Send photo" })).toBeDisabled()
  })

  test("says the camera's refusal in its own sentence, and a failure without one in the web's", async () => {
    await render(<PhotoDialog open onOpenChange={() => undefined} title="A photo of stop 3" description="Strandvejen 12" onConfirm={() => undefined} />)
    taking.mockRejectedValueOnce(new Error("The camera is not allowed for this app. Allow it in the phone's settings to take a photo."))
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The camera is not allowed for this app. Allow it in the phone's settings to take a photo.")
    taking.mockRejectedValueOnce("no picture")
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("This photo could not be read; take another")
    taking.mockResolvedValueOnce(JPEG)
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    expect(await screen.findByLabelText("The photo to send")).toBeOnTheScreen()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  test("Cancel closes without sending, and the next opening starts with no photo", async () => {
    const confirmed = jest.fn()
    function Host() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <PhotoDialog open={open} onOpenChange={setOpen} title="A photo of stop 3" description="Strandvejen 12" onConfirm={confirmed} />
          {open ? null : <PhotoDialog open onOpenChange={() => undefined} title="Again" description="Strandvejen 12" onConfirm={confirmed} />}
        </>
      )
    }
    await render(<Host />)
    taking.mockResolvedValueOnce(JPEG)
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    expect(await screen.findByLabelText("The photo to send")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("header", { name: "A photo of stop 3" })).toBeNull()
    expect(screen.getByRole("header", { name: "Again" })).toBeOnTheScreen()
    expect(screen.queryByLabelText("The photo to send")).toBeNull()
    expect(confirmed).not.toHaveBeenCalled()
  })

  test("mounts nothing while closed", async () => {
    await render(<PhotoDialog open={false} onOpenChange={() => undefined} title="A photo of stop 3" description="Strandvejen 12" onConfirm={() => undefined} />)
    expect(screen.queryByRole("header", { name: "A photo of stop 3" })).toBeNull()
  })
})

describe("the photo field of an exception's form", () => {
  test("is optional by default, and tells the form while the photo is prepared", async () => {
    const preparing = jest.fn()
    const photos = jest.fn()
    await render(<PhotoField photo={null} onPhoto={photos} onPreparing={preparing} />)
    expect(screen.getByText("Photo (optional)")).toBeOnTheScreen()
    taking.mockResolvedValueOnce(JPEG)
    await fireEvent.press(screen.getByRole("button", { name: "Take photo" }))
    expect(preparing.mock.calls).toEqual([[true], [false]])
    expect(photos).toHaveBeenCalledWith(JPEG)
  })

  test("shows the photo it is given with Remove, which hands on none", async () => {
    const photos = jest.fn()
    await render(<PhotoField photo={JPEG} onPhoto={photos} onPreparing={() => undefined} />)
    expect(screen.getByLabelText("The photo to send")).toBeOnTheScreen()
    expect(screen.queryByRole("button", { name: "Take photo" })).toBeNull()
    await fireEvent.press(screen.getByRole("button", { name: "Remove photo" }))
    expect(photos).toHaveBeenCalledWith(null)
  })
})

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

async function draw(pad: ReturnType<typeof screen.getByLabelText>, points: ReadonlyArray<[number, number]>) {
  const [first, ...rest] = points
  if (first === undefined) return
  await fireEvent(pad, "responderGrant", { nativeEvent: { locationX: first[0], locationY: first[1] } })
  for (const [x, y] of rest) await fireEvent(pad, "responderMove", { nativeEvent: { locationX: x, locationY: y } })
  await fireEvent(pad, "responderRelease", { nativeEvent: { locationX: rest.at(-1)?.[0] ?? first[0], locationY: rest.at(-1)?.[1] ?? first[1] } })
}

describe("the signature", () => {
  test("drawn on the pad, is handed on as a PNG of the pad's size, and the sheet closes", async () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    await render(<SignatureDialog open onOpenChange={changed} title="Signature at stop 3" description="Strandvejen 12" onConfirm={confirmed} />)
    expect(screen.getByRole("header", { name: "Signature at stop 3" })).toBeOnTheScreen()
    expect(screen.getByText("Sign here")).toBeOnTheScreen()
    expect(screen.getByRole("button", { name: "Save signature" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled()

    const pad = screen.getByLabelText("Signature pad")
    await fireEvent(pad, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 192 } } })
    expect(pad.props.onStartShouldSetResponder()).toBe(true)
    expect(pad.props.onResponderTerminationRequest()).toBe(false)
    await draw(pad, [
      [20, 50],
      [60, 80],
      [120, 60],
    ])
    expect(screen.getByRole("button", { name: "Clear" })).toBeEnabled()
    await fireEvent.press(screen.getByRole("button", { name: "Save signature" }))

    expect(confirmed).toHaveBeenCalledTimes(1)
    const signature = confirmed.mock.calls[0][0] as ProofBytes
    expect(signature.contentType).toBe("image/png")
    expect(signature.extension).toBe("png")
    const bytes = new Uint8Array(signature.bytes)
    expect([...bytes.slice(0, 8)]).toEqual(PNG_SIGNATURE)
    // The IHDR's width and height: the pad's points at two pixels a point.
    const header = new DataView(signature.bytes, 16, 8)
    expect([header.getUint32(0), header.getUint32(4)]).toEqual([640, 384])
    // The one stroke the finger drew, point by point.
    const drawn = signatureOf(
      [
        [
          { x: 20, y: 50 },
          { x: 60, y: 80 },
          { x: 120, y: 60 },
        ],
      ],
      { width: 320, height: 192 },
    )
    expect(bytes).toEqual(new Uint8Array(drawn.bytes))
    expect(changed).toHaveBeenCalledWith(false)
  })

  test("Clear empties the pad, and a pad with nothing drawn is not a signature", async () => {
    const confirmed = jest.fn()
    await render(<SignatureDialog open onOpenChange={() => undefined} title="Signature at stop 3" description="Strandvejen 12" onConfirm={confirmed} />)
    const pad = screen.getByLabelText("Signature pad")
    await fireEvent(pad, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 192 } } })
    await draw(pad, [
      [20, 50],
      [80, 90],
    ])
    expect(screen.getByRole("button", { name: "Save signature" })).toBeEnabled()
    await fireEvent.press(screen.getByRole("button", { name: "Clear" }))
    expect(screen.getByRole("button", { name: "Save signature" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled()
    await fireEvent.press(screen.getByRole("button", { name: "Save signature" }))
    expect(confirmed).not.toHaveBeenCalled()
  })

  test("a move before a touch, or after the touch was taken away, draws nothing", async () => {
    const confirmed = jest.fn()
    await render(<SignatureDialog open onOpenChange={() => undefined} title="Signature at stop 3" description="Strandvejen 12" onConfirm={confirmed} />)
    const pad = screen.getByLabelText("Signature pad")
    await fireEvent(pad, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 192 } } })
    await fireEvent(pad, "responderMove", { nativeEvent: { locationX: 40, locationY: 40 } })
    expect(screen.getByRole("button", { name: "Save signature" })).toBeDisabled()
    await fireEvent(pad, "responderGrant", { nativeEvent: { locationX: 20, locationY: 50 } })
    await fireEvent(pad, "responderTerminate", { nativeEvent: { locationX: 20, locationY: 50 } })
    await fireEvent(pad, "responderMove", { nativeEvent: { locationX: 90, locationY: 90 } })
    // A touch put down and taken away without a move is no signature, as on the web's pad.
    expect(screen.getByRole("button", { name: "Save signature" })).toBeDisabled()
    await fireEvent.press(screen.getByRole("button", { name: "Save signature" }))
    expect(confirmed).not.toHaveBeenCalled()
  })

  test("Cancel closes without a signature", async () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    await render(<SignatureDialog open onOpenChange={changed} title="Signature at stop 3" description="Strandvejen 12" onConfirm={confirmed} />)
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }))
    expect(changed).toHaveBeenCalledWith(false)
    expect(confirmed).not.toHaveBeenCalled()
  })
})
