// The start screen (#145, ADR-0014), on a phone of the test's own: the open
// Session, the routes in day order, the start form and what the door answers
// to it, and every empty state.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native"
import { router } from "expo-router"

import { whoOf } from "@waste/client/auth"
import { keptNotice } from "@waste/driver-app/route-view"
import { commandsOf, DRIVER_ID, driverMe, json, NOW, offline, outcomes, PROJECT_ID, route, ROUTE_ID, settle, TRAILER_ID, VEHICLE_ID } from "@waste/driver-app/testing/driver-fixtures"

import { renderOnPhone, SIGNED_IN, testPhone, type TestPhone } from "../../testing/render-phone"
import { StartScreen } from "../start-screen"

jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() } }))

/** Where the fake geolocation puts the phone: the controller adds it to a start. */
const HERE = { location: { type: "Point", coordinates: [12.58, 55.7] }, accuracyM: 8 }

const SECOND_ID = "01950000-0000-7000-8000-000000000002"
const OTHER_VEHICLE = "01950000-0000-7000-8000-0000000000e3"

const shown = async (device: TestPhone = testPhone()) => {
  await renderOnPhone(<StartScreen />, device)
  await screen.findByText("Your routes")
  return device
}

const card = (label: string) => within(screen.getByLabelText(`Route ${label}`))

/** Presses a card's Start route, and answers the position lookup the start carries. */
const start = async (device: TestPhone, label = "RC-1042") => {
  await fireEvent.press(card(label).getByRole("button", { name: "Start route" }))
  await waitFor(() => expect(device.position.asked).toHaveLength(1))
  await act(async () => device.position.answer())
}

/** Picks an option of a card's picker: the field, then the option in the sheet it opens. */
const pick = async (label: string, field: string, option: string) => {
  await fireEvent.press(card(label).getByRole("button", { name: field }))
  await fireEvent.press(screen.getByRole("radio", { name: option }))
}

beforeEach(() => jest.mocked(router.push).mockClear())

describe("the start screen", () => {
  test("shows nothing until the start screen has been read", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next("GET /driver/me", () => new Promise<Response>((resolve) => (answer = resolve)))
    await renderOnPhone(<StartScreen />, device)
    await waitFor(() => expect(device.door.calls.map((call) => `${call.method} ${call.path}`)).toContain("GET /driver/me"))
    expect(screen.queryByText("Your routes")).toBeNull()
    answer(json(driverMe()))
    expect(await screen.findByText("Your routes")).toBeOnTheScreen()
  })

  test("lists the routes in day order, each with its day, start, progress and status, and opens one", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () =>
      json(
        driverMe({
          routes: [
            route({ id: SECOND_ID, label: "RC-2001", number: 2001, operatingDate: "2027-01-16", plannedStartTime: null, status: "active", progress: { planned: 1, completed: 2, skipped: 0, failed: 0, total: 3, fraction: 0.66 } }),
            route(),
          ],
        }),
      ),
    )
    await shown(device)
    const headers = screen.getAllByRole("header").map((header) => header.props.children as string)
    expect(headers).toEqual(["Your routes", "RC-1042", "RC-2001"])
    expect(card("RC-1042").getByText("Fri 15 Jan · starts 06:00")).toBeOnTheScreen()
    expect(card("RC-1042").getByText("0 of 3 stops done")).toBeOnTheScreen()
    expect(card("RC-1042").getByText("Ready")).toBeOnTheScreen()
    expect(card("RC-2001").getByText("Sat 16 Jan")).toBeOnTheScreen()
    expect(card("RC-2001").getByText("2 of 3 stops done")).toBeOnTheScreen()
    expect(card("RC-2001").getByText("Active")).toBeOnTheScreen()
    expect(card("RC-2001").queryByRole("button", { name: "Start route" })).toBeNull()
    expect(screen.queryByText("You are on")).toBeNull()

    await fireEvent.press(card("RC-2001").getByRole("button", { name: "Open route" }))
    expect(router.push).toHaveBeenCalledWith({ pathname: "/routes/[id]", params: { id: SECOND_ID } })
  })

  test("with no route dispatched says so", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => json(driverMe({ routes: [] })))
    await shown(device)
    expect(screen.getByText("No route is dispatched to you. When the office dispatches one, it appears here.")).toBeOnTheScreen()
    expect(screen.queryByRole("button", { name: "Open route" })).toBeNull()
  })

  test("the open Session's route is named on top, and Continue route opens it", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () =>
      json(
        driverMe({
          routes: [route({ status: "active" })],
          openSession: {
            id: "01950000-0000-7000-8000-000000000501",
            createdAt: "2027-01-15T06:00:00.000Z",
            updatedAt: "2027-01-15T06:00:00.000Z",
            projectId: PROJECT_ID,
            routeId: ROUTE_ID,
            driverId: DRIVER_ID,
            vehicleId: VEHICLE_ID,
            trailerId: null,
            deviceId: "test-device",
            appVersion: null,
            startedAt: "2027-01-15T06:00:00.000Z",
            endedAt: null,
            pausedAt: null,
            lastSeenAt: "2027-01-15T07:55:00.000Z",
          },
        }),
      ),
    )
    await shown(device)
    expect(screen.getByText("You are on")).toBeOnTheScreen()
    expect(screen.getAllByText("RC-1042")).toHaveLength(2)
    await fireEvent.press(screen.getByRole("button", { name: "Continue route" }))
    expect(router.push).toHaveBeenCalledWith({ pathname: "/routes/[id]", params: { id: ROUTE_ID } })
  })

  test("Start route starts on the planned vehicle with no trailer", async () => {
    const device = await shown()
    expect(card("RC-1042").getByRole("button", { name: "Vehicle" })).toHaveAccessibilityValue({ text: "WH-24 (planned)" })
    expect(card("RC-1042").getByRole("button", { name: "Trailer" })).toHaveAccessibilityValue({ text: "No trailer" })
    await start(device)
    await waitFor(() => expect(device.door.batches()).toHaveLength(1))
    expect(device.door.batches()[0]?.map((command) => [command.kind, command.body])).toEqual([["start-route", { vehicleId: VEHICLE_ID, ...HERE }]])
  })

  test("a trailer picked rides with the start, and a planned one is picked already until No trailer is chosen", async () => {
    const device = await shown()
    await pick("RC-1042", "Trailer", "TR-03")
    await start(device)
    await waitFor(() => expect(device.door.batches()).toHaveLength(1))
    expect(device.door.batches()[0]?.[0]?.body).toEqual({ vehicleId: VEHICLE_ID, trailerId: TRAILER_ID, ...HERE })

    const planned = testPhone()
    planned.door.always("GET /driver/me", () => json(driverMe({ routes: [route({ planned: { ...route().planned, trailerId: TRAILER_ID } })] })))
    await shown(planned)
    expect(card("RC-1042").getByRole("button", { name: "Trailer" })).toHaveAccessibilityValue({ text: "TR-03 (planned)" })
    await pick("RC-1042", "Trailer", "No trailer")
    await start(planned)
    await waitFor(() => expect(planned.door.batches()).toHaveLength(1))
    expect(planned.door.batches()[0]?.[0]?.body).toEqual({ vehicleId: VEHICLE_ID, ...HERE })
  })

  test("another vehicle can be picked; a planned one not in the list falls to the first; no trailers, no Trailer", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () =>
      json(
        driverMe({
          routes: [route({ planned: { ...route().planned, vehicleId: "01950000-0000-7000-8000-0000000000e9" } })],
          vehicles: [
            { id: VEHICLE_ID, kind: "powered-vehicle", requiredLicenceClass: "c", label: "WH-24" },
            { id: OTHER_VEHICLE, kind: "powered-vehicle", requiredLicenceClass: "c", label: "WH-31" },
          ],
        }),
      ),
    )
    await shown(device)
    expect(card("RC-1042").getByRole("button", { name: "Vehicle" })).toHaveAccessibilityValue({ text: "WH-24" })
    expect(card("RC-1042").queryByRole("button", { name: "Trailer" })).toBeNull()
    await pick("RC-1042", "Vehicle", "WH-31")
    await start(device)
    await waitFor(() => expect(device.door.batches()).toHaveLength(1))
    expect(device.door.batches()[0]?.[0]?.body).toEqual({ vehicleId: OTHER_VEHICLE, ...HERE })
  })

  test("with no vehicle to take, Start route is disabled", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => json(driverMe({ vehicles: [] })))
    await shown(device)
    expect(card("RC-1042").getByRole("button", { name: "Start route" })).toBeDisabled()
    await fireEvent.press(card("RC-1042").getByRole("button", { name: "Start route" }))
    await act(() => settle())
    expect(device.door.batches()).toEqual([])
  })

  test("a start kept on the phone shows Sending and offers no second start", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", offline)
    await start(device)
    expect(await card("RC-1042").findByText("Sending")).toBeOnTheScreen()
    expect(card("RC-1042").queryByRole("button", { name: "Start route" })).toBeNull()
    expect(device.queue.rows().map((row) => row.command.kind)).toEqual(["start-route"])
  })

  test("a start the server refused says its sentence on the route, which stays ready, until dismissed", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", ({ body }) =>
      outcomes(commandsOf(body), () => ({ outcome: "rejected", problem: { type: "about:blank", title: "Refused", status: 409, detail: "Another route of yours is still open" } })),
    )
    await start(device)
    expect(await card("RC-1042").findByText("Another route of yours is still open")).toBeOnTheScreen()
    expect(card("RC-1042").getByRole("button", { name: "Start route" })).toBeOnTheScreen()
    await fireEvent.press(card("RC-1042").getByRole("button", { name: "Dismiss" }))
    expect(card("RC-1042").queryByText("Another route of yours is still open")).toBeNull()
  })

  test("Refresh reads the start screen again", async () => {
    const device = await shown()
    device.door.always("GET /driver/me", () => json(driverMe({ routes: [route({ label: "RC-1043" })] })))
    await fireEvent.press(screen.getByRole("button", { name: "Refresh" }))
    expect(await screen.findByText("RC-1043")).toBeOnTheScreen()
  })

  test("a start screen the phone kept says when the server gave it", async () => {
    const device = await shown()
    // The kept read is written after the read lands.
    await act(() => settle())
    device.door.always("GET /driver/me", offline)
    const client = device.session.client()
    await act(async () => {
      device.app.setSession({ who: "someone-else", client: null })
      await settle()
    })
    await act(async () => {
      device.app.setSession({ who: whoOf(SIGNED_IN), client })
      await settle()
    })
    expect(await screen.findByTestId("offline-copy")).toHaveTextContent(keptNotice(new Date(NOW).toISOString(), "Europe/Copenhagen"))
    expect(screen.getByText("RC-1042")).toBeOnTheScreen()
  })
})
