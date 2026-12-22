// The Driver App's forms on the phone (ADR-0014), as the web's are:
// what each sheet
// shows, what holds its confirm back, the exact values it hands on, and what
// a cancel keeps or forgets. The camera is scripted per test; nothing else is
// stood in for.
import { act, fireEvent, render, screen } from "@testing-library/react-native"
import { useState, type ReactElement } from "react"

import type { ProofBytes } from "@waste/driver-app/commands"
import { driverMe, FRACTION_ID, pickup, routeDetail, STATION_ID } from "@waste/driver-app/testing/driver-fixtures"

import { dataUrlOf } from "../../device/base64"
import { CAMERA_REFUSED, takePhoto } from "../../device/photo-tools"
import { Button, Select } from "../../ui/kit"
import { EndRouteDialog, FillDialog, NativeSelect, NotDoneDialog, NoteDialog, ProblemDialog, UnloadDialog, VolumeDialog, WEIGHT_MAX_KG, WeightDialog } from "../driver-dialogs"

jest.mock("../../device/photo-tools", () => ({ takePhoto: jest.fn(), CAMERA_REFUSED: "The camera is not allowed for this app. Allow it in the phone's settings to take a photo." }))

const camera = jest.mocked(takePhoto)

beforeEach(() => camera.mockReset())

const PHOTO: ProofBytes = { extension: "jpg", contentType: "image/jpeg", bytes: new Uint8Array([1, 2, 3, 4]).buffer }
const SECOND_STATION_ID = "01950000-0000-7000-8000-0000000000a2"
const GLASS_ID = "01950000-0000-7000-8000-0000000000b2"
const PAPER_ID = "01950000-0000-7000-8000-0000000000b3"

/** A dialog under an Open button, as a screen holds one: `changed` hears every open and close it asks for. */
function Host({ dialog, changed }: { dialog: (open: boolean, onOpenChange: (open: boolean) => void) => ReactElement; changed: (open: boolean) => void }) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <Button label="Open" onPress={() => setOpen(true)} />
      {dialog(open, (next) => {
        changed(next)
        setOpen(next)
      })}
    </>
  )
}

const button = (name: string) => screen.getByRole("button", { name })
const press = (name: string) => fireEvent.press(button(name))
const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value)
const choose = async (field: string, option: string) => {
  await press(field)
  await fireEvent.press(screen.getByRole("radio", { name: option }))
}
const typed = (label: string) => screen.getByLabelText(label).props.value as string

describe("ProblemDialog", () => {
  const problemDialog = (overrides: Partial<Parameters<typeof ProblemDialog>[0]> = {}) => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    const ui = (
      <Host
        changed={changed}
        dialog={(open, onOpenChange) => <ProblemDialog open={open} onOpenChange={onOpenChange} title="Report a problem at stop 2" description="Strandvejen 2" takesPhoto={false} onConfirm={confirmed} {...overrides} />}
      />
    )
    return { confirmed, changed, ui }
  }

  test("offers the six reasons in the driver's words, the first picked, and no photo where none is read", async () => {
    const { ui } = problemDialog()
    await render(ui)
    expect(screen.getByText("Strandvejen 2")).toBeOnTheScreen()
    expect(button("Reason")).toHaveAccessibilityValue({ text: "Inaccessible" })
    expect(screen.queryByRole("button", { name: "Take photo" })).toBeNull()
    await press("Reason")
    expect(screen.getAllByRole("radio").map((option) => option.props.accessibilityLabel)).toEqual(["Inaccessible", "Contamination", "Not presented", "Over capacity", "Safety", "Other"])
  })

  test("a problem asks what happened, and holds its confirm until it is said", async () => {
    const { confirmed, changed, ui } = problemDialog()
    await render(ui)
    expect(button("Report problem")).toBeDisabled()
    await type("What happened", "   ")
    expect(button("Report problem")).toBeDisabled()
    await press("Report problem")
    expect(confirmed).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
    await choose("Reason", "Safety")
    await type("What happened", " Loose dog in the yard ")
    expect(button("Report problem")).toBeEnabled()
    await press("Report problem")
    expect(confirmed).toHaveBeenCalledWith("safety", "Loose dog in the yard", null)
  })

  test("takes a photo, shows it, and sends it with the reason", async () => {
    const { confirmed, ui } = problemDialog({ takesPhoto: true })
    camera.mockResolvedValueOnce(PHOTO)
    await render(ui)
    await type("What happened", "Gate locked")
    expect(screen.getByText("Photo (optional)")).toBeOnTheScreen()
    await press("Take photo")
    expect(camera).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText("The photo to send")).toHaveProp("source", { uri: dataUrlOf(PHOTO) })
    expect(screen.queryByRole("button", { name: "Take photo" })).toBeNull()
    await press("Report problem")
    expect(confirmed).toHaveBeenCalledWith("inaccessible", "Gate locked", PHOTO)
  })

  test("Remove photo takes the photo away, and the form goes without one", async () => {
    const { confirmed, ui } = problemDialog({ takesPhoto: true })
    camera.mockResolvedValueOnce(PHOTO)
    await render(ui)
    await type("What happened", "Gate locked")
    await press("Take photo")
    await press("Remove photo")
    expect(screen.queryByLabelText("The photo to send")).toBeNull()
    expect(button("Take photo")).toBeEnabled()
    await press("Report problem")
    expect(confirmed).toHaveBeenCalledWith("inaccessible", "Gate locked", null)
  })

  test("while the photo is prepared the form waits, and a camera closed with none taken leaves no photo", async () => {
    const { confirmed, ui } = problemDialog({ takesPhoto: true })
    let answer: (photo: ProofBytes | null) => void = () => undefined
    camera.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await render(ui)
    await type("What happened", "Gate locked")
    await press("Take photo")
    expect(screen.getByText("Preparing the photo…")).toBeOnTheScreen()
    expect(button("Take photo")).toBeDisabled()
    expect(button("Report problem")).toBeDisabled()
    await press("Report problem")
    expect(confirmed).not.toHaveBeenCalled()
    await act(async () => answer(null))
    expect(screen.queryByText("Preparing the photo…")).toBeNull()
    expect(screen.queryByLabelText("The photo to send")).toBeNull()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(button("Report problem")).toBeEnabled()
  })

  test("a camera the phone refuses is told in the camera's sentence, and the form still goes", async () => {
    const { confirmed, ui } = problemDialog({ takesPhoto: true })
    camera.mockRejectedValueOnce(new Error(CAMERA_REFUSED))
    await render(ui)
    await type("What happened", "Gate locked")
    await press("Take photo")
    expect(screen.getByRole("alert")).toHaveTextContent(CAMERA_REFUSED)
    camera.mockResolvedValueOnce(PHOTO)
    await press("Take photo")
    expect(screen.queryByRole("alert")).toBeNull()
    await press("Report problem")
    expect(confirmed).toHaveBeenCalledWith("inaccessible", "Gate locked", PHOTO)
  })

  test("a failure that is no sentence is told as an unreadable photo", async () => {
    const { ui } = problemDialog({ takesPhoto: true })
    camera.mockRejectedValueOnce("no picture")
    await render(ui)
    await type("What happened", "Gate locked")
    await press("Take photo")
    expect(screen.getByRole("alert")).toHaveTextContent("This photo could not be read; take another")
  })

  test("Cancel closes the form and the next opening starts afresh", async () => {
    const { confirmed, changed, ui } = problemDialog({ takesPhoto: true })
    camera.mockResolvedValueOnce(PHOTO)
    await render(ui)
    await choose("Reason", "Other")
    await type("What happened", "Gate locked")
    await press("Take photo")
    await press("Cancel")
    expect(changed).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole("header", { name: "Report a problem at stop 2" })).toBeNull()
    await press("Open")
    expect(button("Reason")).toHaveAccessibilityValue({ text: "Inaccessible" })
    expect(typed("What happened")).toBe("")
    expect(screen.queryByLabelText("The photo to send")).toBeNull()
    await press("Close")
    expect(changed).toHaveBeenLastCalledWith(false)
    expect(confirmed).not.toHaveBeenCalled()
  })
})

describe("NotDoneDialog", () => {
  const dialog = () => {
    const confirmed = jest.fn()
    return { confirmed, ui: <Host changed={jest.fn()} dialog={(open, onOpenChange) => <NotDoneDialog open={open} onOpenChange={onOpenChange} number={2} description="Strandvejen 2" onConfirm={confirmed} />} /> }
  }
  const choice = (name: string) => screen.getByRole("radio", { name })

  test("picks nothing for the driver, and waits for Skip or Fail and a reason", async () => {
    const { confirmed, ui } = dialog()
    await render(ui)
    for (const option of screen.getAllByRole("radio")) expect(option).not.toBeChecked()
    await fireEvent.press(choice("Over capacity"))
    expect(button("Close stop 2")).toBeDisabled()
    await fireEvent.press(choice("Skip"))
    await fireEvent.press(choice("Fail"))
    expect(choice("Skip")).not.toBeChecked()
    await type("Note (optional)", "   ")
    await press("Fail stop 2")
    expect(confirmed).toHaveBeenCalledWith("fail", "capacity", undefined, null)
  })

  test("closed and opened again, it starts afresh", async () => {
    const { ui } = dialog()
    await render(ui)
    await fireEvent.press(choice("Skip"))
    await type("Note (optional)", "Gate locked")
    await press("Close")
    await press("Open")
    expect(choice("Skip")).not.toBeChecked()
    expect(typed("Note (optional)")).toBe("")
  })
})

describe("UnloadDialog", () => {
  const me = driverMe({
    unloadingStations: [
      { id: STATION_ID, name: "ARC Amager", location: { type: "Point", coordinates: [12.62, 55.68] }, weighbridge: true, wasteFractionIds: [FRACTION_ID, GLASS_ID] },
      { id: SECOND_STATION_ID, name: "Vestforbrænding", location: { type: "Point", coordinates: [12.4, 55.7] }, weighbridge: false, wasteFractionIds: [PAPER_ID] },
    ],
    wasteFractions: [
      { id: FRACTION_ID, key: "residual", name: "Residual" },
      { id: GLASS_ID, key: "glass", name: "Glass" },
      { id: PAPER_ID, key: "paper", name: "Paper" },
    ],
  })
  const unloadDialog = (detail = routeDetail()) => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    const ui = <Host changed={changed} dialog={(open, onOpenChange) => <UnloadDialog open={open} onOpenChange={onOpenChange} me={me} route={detail} onConfirm={confirmed} />} />
    return { confirmed, changed, ui }
  }
  const owned = routeDetail({ planned: { ...routeDetail().planned, unloadingStationId: SECOND_STATION_ID } })

  test("on a route that names no station, asks for one before it records, the route's own fraction picked", async () => {
    const { confirmed, changed, ui } = unloadDialog()
    await render(ui)
    expect(screen.getByRole("header", { name: "Record an unload" })).toBeOnTheScreen()
    expect(button("Unloading station")).toHaveAccessibilityValue({ text: "Pick the station" })
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Residual" })
    await type("Net kg", "1200")
    expect(button("Record unload")).toBeDisabled()
    await press("Record unload")
    expect(confirmed).not.toHaveBeenCalled()
    await choose("Unloading station", "ARC Amager")
    await press("Record unload")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: STATION_ID, wasteFractionId: FRACTION_ID, netKg: 1200 })
    expect(changed).toHaveBeenCalledWith(false)
  })

  test("the route's own station comes first and is picked, and the fraction follows what it takes", async () => {
    const { confirmed, ui } = unloadDialog(owned)
    await render(ui)
    expect(button("Unloading station")).toHaveAccessibilityValue({ text: "Vestforbrænding" })
    // The station takes paper alone, so the route's residual gives way to it.
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Paper" })
    await press("Waste fraction")
    expect(screen.getAllByRole("radio").map((option) => option.props.accessibilityLabel)).toEqual(["Paper"])
    await fireEvent.press(screen.getByRole("radio", { name: "Paper" }))
    await press("Unloading station")
    expect(screen.getAllByRole("radio").map((option) => option.props.accessibilityLabel)).toEqual(["Vestforbrænding", "ARC Amager"])
    await fireEvent.press(screen.getByRole("radio", { name: "ARC Amager" }))
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Residual" })
    await choose("Waste fraction", "Glass")
    await type("Net kg", "640")
    await press("Record unload")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: STATION_ID, wasteFractionId: GLASS_ID, netKg: 640 })
  })

  test("a route with no stops starts on the station's first fraction", async () => {
    const { ui } = unloadDialog(routeDetail({ pickups: [], planned: { ...routeDetail().planned, unloadingStationId: STATION_ID } }))
    await render(ui)
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Residual" })
  })

  test("the route's fraction is the one its stops collect most", async () => {
    const { ui } = unloadDialog(routeDetail({ pickups: [pickup(1), pickup(2, { wasteFractionId: GLASS_ID }), pickup(3, { wasteFractionId: GLASS_ID })], planned: { ...routeDetail().planned, unloadingStationId: STATION_ID } }))
    await render(ui)
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Glass" })
  })

  test("a net weight is whole kilograms of 1 or more", async () => {
    const { confirmed, ui } = unloadDialog(owned)
    await render(ui)
    expect(button("Record unload")).toBeDisabled()
    for (const weight of ["0", "12.5", "-4", "heavy"]) {
      await type("Net kg", weight)
      expect(button("Record unload")).toBeDisabled()
    }
    await press("Record unload")
    expect(confirmed).not.toHaveBeenCalled()
    await type("Net kg", "1")
    expect(button("Record unload")).toBeEnabled()
  })

  test("a gross without a tare is told to give both, and a pair gives the net it comes to", async () => {
    const { confirmed, ui } = unloadDialog(owned)
    await render(ui)
    expect(screen.queryByRole("alert")).toBeNull()
    await type("Gross kg", "15200")
    expect(screen.getByRole("alert")).toHaveTextContent("Give both gross and tare, or neither.")
    await type("Net kg", "4000")
    expect(button("Record unload")).toBeDisabled()
    await type("Tare kg", "11000")
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByLabelText("Net kg")).toHaveProp("value", "4200")
    expect(screen.getByLabelText("Net kg")).toHaveProp("editable", false)
    await type("Weighbridge ticket (optional)", "  WB-2231 ")
    await type("Note (optional)", " Queue at the gate ")
    await press("Record unload")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: SECOND_STATION_ID, wasteFractionId: PAPER_ID, netKg: 4200, grossKg: 15200, tareKg: 11000, weighbridgeTicket: "WB-2231", note: "Queue at the gate" })
  })

  test("a tare alone is told the same, and a pair that weighs nothing or is no whole kilograms does not record", async () => {
    const { confirmed, ui } = unloadDialog(owned)
    await render(ui)
    await type("Tare kg", "11000")
    expect(screen.getByRole("alert")).toHaveTextContent("Give both gross and tare, or neither.")
    await type("Gross kg", "11000")
    expect(screen.getByLabelText("Net kg")).toHaveProp("value", "0")
    expect(button("Record unload")).toBeDisabled()
    await type("Gross kg", "12000.5")
    expect(button("Record unload")).toBeDisabled()
    await type("Gross kg", "500")
    await type("Tare kg", "0")
    expect(button("Record unload")).toBeDisabled()
    await press("Record unload")
    expect(confirmed).not.toHaveBeenCalled()
  })

  test("a refused load says why, from any of the company's fractions", async () => {
    const { confirmed, ui } = unloadDialog(owned)
    await render(ui)
    expect(screen.queryByRole("button", { name: "Why it was refused" })).toBeNull()
    await fireEvent.press(screen.getByRole("checkbox", { name: "The station refused the load" }))
    expect(screen.getByRole("checkbox", { name: "The station refused the load" })).toBeChecked()
    expect(button("Why it was refused")).toHaveAccessibilityValue({ text: "Contamination" })
    expect(screen.getByLabelText("In the station's words (optional)")).toBeOnTheScreen()
    await press("Why it was refused")
    expect(screen.getAllByRole("radio").map((option) => option.props.accessibilityLabel)).toEqual(["Contamination", "Fraction not accepted", "Hazardous waste", "Overweight", "Other"])
    await fireEvent.press(screen.getByRole("radio", { name: "Fraction not accepted" }))
    await choose("Waste fraction", "Residual")
    await type("Net kg", "3100")
    await press("Record unload")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: SECOND_STATION_ID, wasteFractionId: FRACTION_ID, netKg: 3100, refusal: { reason: "fraction-not-accepted" } })
  })

  test("a refusal for another reason needs the station's words", async () => {
    const { confirmed, ui } = unloadDialog(owned)
    await render(ui)
    await type("Net kg", "3100")
    await fireEvent.press(screen.getByRole("checkbox", { name: "The station refused the load" }))
    // Refused, the station's list no longer bounds the fraction, and the route's own stands again.
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Residual" })
    await choose("Why it was refused", "Other")
    expect(screen.getByLabelText("In the station's words")).toBeOnTheScreen()
    expect(screen.getByRole("alert")).toHaveTextContent("Say why the station refused the load.")
    expect(button("Record unload")).toBeDisabled()
    await type("In the station's words", "   ")
    expect(screen.getByRole("alert")).toHaveTextContent("Say why the station refused the load.")
    await type("In the station's words", " Wet load ")
    expect(screen.queryByRole("alert")).toBeNull()
    await press("Record unload")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: SECOND_STATION_ID, wasteFractionId: FRACTION_ID, netKg: 3100, refusal: { reason: "other", note: "Wet load" } })
  })

  test("a recorded unload leaves the next one blank, on the route's own station; a cancelled one keeps what was typed", async () => {
    const { confirmed, changed, ui } = unloadDialog(owned)
    await render(ui)
    await choose("Unloading station", "ARC Amager")
    await type("Gross kg", "9000")
    await type("Tare kg", "8000")
    await type("Weighbridge ticket (optional)", "WB-1")
    await type("Note (optional)", "Queue")
    await fireEvent.press(screen.getByRole("checkbox", { name: "The station refused the load" }))
    await type("In the station's words (optional)", "Smelly")
    await press("Record unload")
    expect(confirmed).toHaveBeenCalledTimes(1)
    await press("Open")
    expect(button("Unloading station")).toHaveAccessibilityValue({ text: "Vestforbrænding" })
    for (const label of ["Gross kg", "Tare kg", "Net kg", "Weighbridge ticket (optional)", "Note (optional)"]) expect(typed(label)).toBe("")
    expect(screen.getByRole("checkbox", { name: "The station refused the load" })).not.toBeChecked()
    await type("Net kg", "700")
    await type("Note (optional)", "Half load")
    await press("Cancel")
    expect(changed).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole("header", { name: "Record an unload" })).toBeNull()
    await press("Open")
    expect(typed("Net kg")).toBe("700")
    expect(typed("Note (optional)")).toBe("Half load")
    expect(confirmed).toHaveBeenCalledTimes(1)
  })
})

describe("NoteDialog", () => {
  const noteDialog = () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    const ui = <Host changed={changed} dialog={(open, onOpenChange) => <NoteDialog open={open} onOpenChange={onOpenChange} title="A note on stop 2" description="Strandvejen 2, 2100 København Ø" onConfirm={confirmed} />} />
    return { confirmed, changed, ui }
  }

  test("adds the note trimmed, once one is written, and starts the next blank", async () => {
    const { confirmed, changed, ui } = noteDialog()
    await render(ui)
    expect(screen.getByRole("header", { name: "A note on stop 2" })).toBeOnTheScreen()
    expect(screen.getByText("Strandvejen 2, 2100 København Ø")).toBeOnTheScreen()
    expect(button("Add note")).toBeDisabled()
    await type("Note", "   ")
    expect(button("Add note")).toBeDisabled()
    await press("Add note")
    expect(confirmed).not.toHaveBeenCalled()
    await type("Note", "  Gate code 4711 ")
    await press("Add note")
    expect(confirmed).toHaveBeenCalledWith("Gate code 4711")
    expect(changed).toHaveBeenCalledWith(false)
    await press("Open")
    expect(typed("Note")).toBe("")
  })

  test("a cancelled note is kept for the next opening", async () => {
    const { confirmed, changed, ui } = noteDialog()
    await render(ui)
    await type("Note", "Gate code")
    await press("Cancel")
    expect(changed).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole("header", { name: "A note on stop 2" })).toBeNull()
    await press("Open")
    expect(typed("Note")).toBe("Gate code")
    expect(confirmed).not.toHaveBeenCalled()
  })
})

describe("WeightDialog", () => {
  const weightDialog = () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    const ui = <Host changed={changed} dialog={(open, onOpenChange) => <WeightDialog open={open} onOpenChange={onOpenChange} title="Weight at stop 2" description="Residual · 240 L" onConfirm={confirmed} />} />
    return { confirmed, changed, ui }
  }

  test("records whole kilograms from 1 to the most a stop weighs, and starts the next blank", async () => {
    const { confirmed, changed, ui } = weightDialog()
    await render(ui)
    expect(WEIGHT_MAX_KG).toBe(99_999)
    expect(screen.getByRole("header", { name: "Weight at stop 2" })).toBeOnTheScreen()
    expect(screen.getByText("Residual · 240 L")).toBeOnTheScreen()
    expect(screen.getByLabelText("Weight kg")).toHaveProp("keyboardType", "number-pad")
    expect(button("Record weight")).toBeDisabled()
    for (const weight of ["0", "12.5", "100000", "kg"]) {
      await type("Weight kg", weight)
      expect(button("Record weight")).toBeDisabled()
    }
    await press("Record weight")
    expect(confirmed).not.toHaveBeenCalled()
    await type("Weight kg", "99999")
    await press("Record weight")
    expect(confirmed).toHaveBeenCalledWith(99_999)
    expect(changed).toHaveBeenCalledWith(false)
    await press("Open")
    expect(typed("Weight kg")).toBe("")
  })

  test("a cancelled weight is kept for the next opening", async () => {
    const { confirmed, ui } = weightDialog()
    await render(ui)
    await type("Weight kg", "42")
    await press("Cancel")
    await press("Open")
    expect(typed("Weight kg")).toBe("42")
    await press("Record weight")
    expect(confirmed).toHaveBeenCalledWith(42)
  })
})

describe("FillDialog", () => {
  test("offers the six levels and records the one tapped", async () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    await render(<Host changed={changed} dialog={(open, onOpenChange) => <FillDialog open={open} onOpenChange={onOpenChange} title="How full was stop 2?" description="Strandvejen 2" current="half" onConfirm={confirmed} />} />)
    expect(screen.getByRole("header", { name: "How full was stop 2?" })).toBeOnTheScreen()
    expect(screen.getByLabelText("How full it was")).toBeOnTheScreen()
    for (const level of ["Empty", "A quarter full", "Half full", "Three quarters full", "Full", "Overflowing"]) expect(button(level)).toBeEnabled()
    await press("Overflowing")
    expect(confirmed).toHaveBeenCalledWith("overflowing")
    expect(changed).toHaveBeenCalledWith(false)
    expect(screen.queryByRole("header", { name: "How full was stop 2?" })).toBeNull()
  })

  test("Cancel records nothing", async () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    await render(<Host changed={changed} dialog={(open, onOpenChange) => <FillDialog open={open} onOpenChange={onOpenChange} title="How full was stop 2?" description="Strandvejen 2" current={null} onConfirm={confirmed} />} />)
    await press("Cancel")
    expect(changed).toHaveBeenCalledWith(false)
    expect(confirmed).not.toHaveBeenCalled()
  })
})

describe("EndRouteDialog", () => {
  test("says what the end closes, and Not yet leaves the route running", async () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    await render(<Host changed={changed} dialog={(open, onOpenChange) => <EndRouteDialog open={open} onOpenChange={onOpenChange} warning="2 stops not done will be closed as skipped." onConfirm={confirmed} />} />)
    expect(screen.getByRole("header", { name: "End this route?" })).toBeOnTheScreen()
    expect(screen.getByText("2 stops not done will be closed as skipped.")).toBeOnTheScreen()
    await press("Not yet")
    expect(changed).toHaveBeenCalledWith(false)
    expect(confirmed).not.toHaveBeenCalled()
  })

  test("End route closes the sheet, then ends the route", async () => {
    const order: string[] = []
    await render(<Host changed={(open) => order.push(`open ${open}`)} dialog={(open, onOpenChange) => <EndRouteDialog open={open} onOpenChange={onOpenChange} warning="Every stop is done." onConfirm={() => order.push("end")} />} />)
    await press("End route")
    expect(order).toEqual(["open false", "end"])
    expect(screen.queryByRole("header", { name: "End this route?" })).toBeNull()
  })
})

describe("VolumeDialog", () => {
  const volumeDialog = () => {
    const confirmed = jest.fn()
    const changed = jest.fn()
    const ui = <Host changed={changed} dialog={(open, onOpenChange) => <VolumeDialog open={open} onOpenChange={onOpenChange} title="Volume at stop 2" description="Septic tank · 4,500 L · outlet to a soakaway" onConfirm={confirmed} />} />
    return { confirmed, changed, ui }
  }

  test("records whole litres from 1 to the most a tank holds, and starts the next blank", async () => {
    const { confirmed, changed, ui } = volumeDialog()
    await render(ui)
    expect(screen.getByRole("header", { name: "Volume at stop 2" })).toBeOnTheScreen()
    expect(screen.getByText("Septic tank · 4,500 L · outlet to a soakaway")).toBeOnTheScreen()
    expect(screen.getByLabelText("Litres pumped")).toHaveProp("keyboardType", "number-pad")
    expect(button("Record volume")).toBeDisabled()
    for (const litres of ["0", "1.5", "1000000", "lots"]) {
      await type("Litres pumped", litres)
      expect(button("Record volume")).toBeDisabled()
    }
    await press("Record volume")
    expect(confirmed).not.toHaveBeenCalled()
    await type("Litres pumped", " 4500 ")
    await press("Record volume")
    expect(confirmed).toHaveBeenCalledWith(4500)
    expect(changed).toHaveBeenCalledWith(false)
    await press("Open")
    expect(typed("Litres pumped")).toBe("")
  })

  test("a cancelled volume is kept for the next opening", async () => {
    const { confirmed, ui } = volumeDialog()
    await render(ui)
    await type("Litres pumped", "999999")
    await press("Cancel")
    await press("Open")
    expect(typed("Litres pumped")).toBe("999999")
    await press("Record volume")
    expect(confirmed).toHaveBeenCalledWith(999_999)
  })
})

test("NativeSelect is the kit's Select, as the start screen picks a vehicle with it", () => {
  expect(NativeSelect).toBe(Select)
})
