// Record unload (ADR-0014): what the page picks, what holds its button back,
// and the exact body it hands on.
import { fireEvent, render, screen } from "@testing-library/react-native"

import { driverMe, FRACTION_ID, pickup, routeDetail, STATION_ID } from "@waste/driver-app/testing/driver-fixtures"

import { UnloadPage, type UnloadPageProps } from "../unload-page"

const SECOND_STATION_ID = "01950000-0000-7000-8000-0000000000a2"
const GLASS_ID = "01950000-0000-7000-8000-0000000000b2"
const PAPER_ID = "01950000-0000-7000-8000-0000000000b3"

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
const owned = routeDetail({ planned: { ...routeDetail().planned, unloadingStationId: SECOND_STATION_ID } })

const shown = async (props: Partial<UnloadPageProps> = {}) => {
  const confirmed = jest.fn()
  await render(<UnloadPage me={me} route={routeDetail()} onConfirm={confirmed} onClose={() => undefined} {...props} />)
  return confirmed
}
const button = (name: string | RegExp) => screen.getByRole("button", { name })
const press = (name: string | RegExp) => fireEvent.press(button(name))
const choose = (name: string) => fireEvent.press(screen.getByRole("radio", { name }))
const options = () => screen.getAllByRole("radio").map((option) => option.props.accessibilityLabel as string)
const digits = async (number: string) => {
  for (const digit of number) await press(digit)
}
const net = async (kg: string) => {
  await press(/^Net, /)
  await digits(kg)
  await press("Save weight")
}

describe("Record unload", () => {
  test("on a route that names no station, asks for one before it records, the route's own fraction picked", async () => {
    const confirmed = await shown()
    expect(button("Unloading station")).toHaveAccessibilityValue({ text: "Pick the station" })
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Residual" })
    await net("1200")
    expect(button("Record 1200 kg")).toBeDisabled()
    await press("Unloading station")
    await choose("ARC Amager")
    await press("Record 1200 kg")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: STATION_ID, wasteFractionId: FRACTION_ID, netKg: 1200 })
  })

  test("the route's own station comes first and is picked, and the fraction follows what it takes", async () => {
    const confirmed = await shown({ route: owned })
    expect(button("Unloading station")).toHaveAccessibilityValue({ text: "Vestforbrænding, planned" })
    // The station takes paper alone, so the route's residual gives way to it.
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Paper" })
    await press("Unloading station")
    expect(options()).toEqual(["Vestforbrænding", "ARC Amager"])
    await choose("ARC Amager")
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Residual" })
    await press("Waste fraction")
    await choose("Glass")
    await net("640")
    await press("Record 640 kg")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: STATION_ID, wasteFractionId: GLASS_ID, netKg: 640 })
  })

  test("opened from a visit the Plan makes, the station is that visit's", async () => {
    await shown({ route: owned, stationId: STATION_ID })
    expect(button("Unloading station")).toHaveAccessibilityValue({ text: "ARC Amager, planned" })
  })

  test("the route's fraction is the one its stops collect most", async () => {
    await shown({ route: routeDetail({ pickups: [pickup(1), pickup(2, { wasteFractionId: GLASS_ID }), pickup(3, { wasteFractionId: GLASS_ID })], planned: { ...routeDetail().planned, unloadingStationId: STATION_ID } }) })
    expect(button("Waste fraction")).toHaveAccessibilityValue({ text: "Glass" })
  })

  test("gross leads to tare, and the two give the net", async () => {
    const confirmed = await shown({ route: owned })
    await press("Gross, empty")
    expect(button("Next, tare weight")).toBeDisabled()
    await digits("15200")
    await press("Next, tare weight")
    // A tare over the gross weighs nothing.
    await digits("16000")
    expect(button("Save weights")).toBeDisabled()
    for (let digit = 0; digit < 5; digit += 1) await press("Delete last digit")
    await digits("11000")
    await press("Save weights")
    expect(button("Net, 4200 kg")).toBeDisabled()
    await fireEvent.changeText(screen.getByLabelText("Weighbridge ticket (optional)"), "  WB-2231 ")
    await fireEvent.changeText(screen.getByLabelText("Note (optional)"), " Queue at the gate ")
    await press("Record 4200 kg")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: SECOND_STATION_ID, wasteFractionId: PAPER_ID, netKg: 4200, grossKg: 15200, tareKg: 11000, weighbridgeTicket: "WB-2231", note: "Queue at the gate" })
  })

  test("a refused load is of any of the company's fractions, and the note says why; without one the office reads that none was given", async () => {
    const confirmed = await shown({ route: owned })
    await net("900")
    await fireEvent.press(screen.getByRole("checkbox", { name: "The station refused the load" }))
    await press("Waste fraction")
    expect(options()).toEqual(expect.arrayContaining(["Residual", "Glass", "Paper"]))
    await choose("Glass")
    await press("Record unload")
    const load = { unloadingStationId: SECOND_STATION_ID, wasteFractionId: GLASS_ID, netKg: 900 }
    expect(confirmed).toHaveBeenLastCalledWith({ ...load, refusal: { reason: "other", note: "The driver gave no reason" } })
    await fireEvent.changeText(screen.getByLabelText("Note (optional)"), " Scale is down ")
    await press("Record unload")
    expect(confirmed).toHaveBeenLastCalledWith({ ...load, refusal: { reason: "other", note: "Scale is down" } })
  })

  test("a weight with decimals is recorded whole, as the form then shows it", async () => {
    const confirmed = await shown({ route: owned })
    await press("Net, empty")
    await digits("120")
    await press("Comma")
    await press("5")
    expect(screen.getByLabelText("120,5 kg")).toBeOnTheScreen()
    await press("Save weight")
    expect(button("Net, 121 kg")).toBeOnTheScreen()
    await press("Record 121 kg")
    expect(confirmed).toHaveBeenCalledWith({ unloadingStationId: SECOND_STATION_ID, wasteFractionId: PAPER_ID, netKg: 121 })
  })
})
