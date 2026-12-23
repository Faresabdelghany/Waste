// A photo of a stop (ADR-0014): taken with the app's own camera, looked at,
// taken again, sent or kept for the form it was opened from. The camera is
// stood in for (testing/jest-setup.ts) and takes the same picture each time.
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native"
import { Camera } from "expo-camera"
import { useState } from "react"
import { Linking } from "react-native"

import type { ProofBytes } from "@waste/driver-app/commands"

import { dataUrlOf } from "../../device/base64"
import { proofOf } from "../../device/photo-tools"
import { PhotoField, PhotoPage } from "../photo-page"

jest.mock("../../device/photo-tools", () => ({ proofOf: jest.fn() }))

const PHOTO: ProofBytes = { extension: "jpg", contentType: "image/jpeg", bytes: new Uint8Array([1, 2, 3, 4]).buffer }
const fitted = jest.mocked(proofOf)
const button = (name: string) => screen.getByRole("button", { name })
const press = (name: string) => fireEvent.press(button(name))
const take = async () => {
  await waitFor(() => expect(button("Take the photo")).toBeEnabled())
  await press("Take the photo")
}

beforeEach(() => fitted.mockReset().mockResolvedValue(PHOTO))

describe("PhotoPage", () => {
  const page = async () => {
    const sent = jest.fn()
    await render(<PhotoPage title="Photo of stop 2" sub="Strandvejen 2" confirm="Send photo" onPhoto={sent} onClose={() => undefined} />)
    return sent
  }

  test("shows the picture taken and sends it once it is drawn to fit", async () => {
    let fit: (photo: ProofBytes) => void = () => undefined
    fitted.mockReturnValueOnce(new Promise((resolve) => (fit = resolve)))
    const sent = await page()
    await take()
    expect(await screen.findByRole("image", { name: "Photo of stop 2" })).toHaveProp("source", { uri: "file:///taken.jpg" })
    expect(button("Send photo")).toBeBusy()
    await press("Send photo")
    expect(sent).not.toHaveBeenCalled()
    fit(PHOTO)
    await waitFor(() => expect(button("Send photo")).toBeEnabled())
    await press("Send photo")
    expect(sent).toHaveBeenCalledWith(PHOTO)
  })

  test("one that cannot be read is said and not sent, and is taken again", async () => {
    fitted.mockRejectedValueOnce(new Error("no picture"))
    await page()
    await take()
    expect(await screen.findByRole("alert")).toBeOnTheScreen()
    expect(button("Send photo")).toBeDisabled()
    await press("Take again")
    await take()
    await waitFor(() => expect(button("Send photo")).toBeEnabled())
    expect(screen.queryByRole("alert")).toBeNull()
  })

  test("a camera the phone keeps from the app leads to its settings", async () => {
    const settings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined)
    jest.mocked(Camera.getCameraPermissionsAsync).mockResolvedValueOnce({ granted: false, canAskAgain: false } as never)
    await page()
    expect(await screen.findByRole("header", { name: "The camera is off" })).toBeOnTheScreen()
    await press("Open settings")
    expect(settings).toHaveBeenCalledTimes(1)
    settings.mockRestore()
  })
})

test("PhotoField keeps the photo for its form, shows it again, and takes it off", async () => {
  function Form() {
    const [photo, setPhoto] = useState<ProofBytes | null>(null)
    return <PhotoField title="Photo of stop 2" sub="Strandvejen 2" photo={photo} onPhoto={setPhoto} />
  }
  await render(<Form />)
  await press("Take photo")
  await take()
  await waitFor(() => expect(button("Use photo")).toBeEnabled())
  await press("Use photo")
  await press("1 photo")
  expect(screen.getByRole("image", { name: "Photo of stop 2" })).toHaveProp("source", { uri: dataUrlOf(PHOTO) })
  await press("Remove photo")
  expect(button("Take photo")).toBeOnTheScreen()
})
