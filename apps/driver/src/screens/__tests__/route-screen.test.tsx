// The route screen (#145, ADR-0014), on a phone of the test's own, as a
// driver works it: the route read from the fake door through the real
// controller, every action the screen offers pressed, its sheet filled, and
// the command the door received read back — kind and body, the position the
// fake geolocation gives a located one included — and every condition under
// which an action is and is not offered: the route planned, ready, active,
// paused or completed; a stop to do, arrived, decided or with a command
// waiting; this driver's session, another's or none. Beside them, the
// sentences of a route not read, a route the door no longer answers for, an
// offline copy, a rejection on its stop, a tap saved on the phone, and the
// line that says the position is shared.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native"
import { Linking } from "react-native"
import { router, useLocalSearchParams } from "expo-router"

import { whoOf } from "@waste/client/auth"
import type { DriverIdentification, DriverRouteDetail } from "@waste/contracts/driver-commands"
import type { ActivePlan } from "@waste/contracts/plans"
import type { Session } from "@waste/contracts/sessions"
import type { ProofBytes } from "@waste/driver-app/commands"
import { keptNotice, mapsHref, routeMapsHref } from "@waste/driver-app/route-view"
import { tankSummary } from "@waste/driver-app/words/tank-words"
import { commandsOf, DRIVER_ID, driverMe, FRACTION_ID, json, NOW, objectKey, offline, outcomes, pickup, pickupId, PROJECT_ID, routeDetail, ROUTE_ID, settle, STATION_ID, VEHICLE_ID, type DoorCall } from "@waste/driver-app/testing/driver-fixtures"

import RouteRoute from "../../app/routes/[id]"
import { takePhoto } from "../../device/photo-tools"
import { renderOnPhone, SIGNED_IN, testPhone, type TestPhone } from "../../testing/render-phone"
import { DriverRouteScreen } from "../route-screen"

jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) }, useLocalSearchParams: jest.fn(() => ({ id: "01950000-0000-7000-8000-000000000001" })) }))
jest.mock("../../device/photo-tools", () => ({ takePhoto: jest.fn(), CAMERA_REFUSED: "The camera is not allowed for this app. Allow it in the phone's settings to take a photo." }))
jest.mock("expo-camera", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native")
  return { CameraView: (props: object) => <View testID="camera" {...props} />, useCameraPermissions: jest.fn(() => [{ granted: false, canAskAgain: false }, jest.fn()]) }
})
jest.mock("expo-crypto", () => ({ getRandomValues: (bytes: Uint8Array) => bytes.fill(7), randomUUID: () => "00000000-0000-4000-8000-000000000000" }))

/** The deployment's photo of any stop (EXPO_PUBLIC_DRIVER_STOP_PHOTOS), which a test turns on. */
let mockStopPhotos = false
// The flag is a getter read where the screen uses it: an object spread would read it once, and so would an import of a module not marked as an ES module.
jest.mock("../../config", () => Object.defineProperty({ ...jest.requireActual<typeof import("../../config")>("../../config"), __esModule: true }, "STOP_PHOTOS", { get: () => mockStopPhotos, enumerable: true }))

const ROUTE = `/driver/routes/${ROUTE_ID}`
const OTHER_DRIVER = "01950000-0000-7000-8000-0000000000d2"

/** Where the fake geolocation puts the phone: the controller adds it to a located command. */
const HERE = { location: { type: "Point", coordinates: [12.58, 55.7] }, accuracyM: 8 }

const JPEG: ProofBytes = { extension: "jpg", contentType: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer }

const session = (overrides: Partial<Session> = {}): Session => ({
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
  ...overrides,
})

/** The route underway on this driver's open session, its own station planned. */
const active = (overrides: Partial<DriverRouteDetail> = {}): DriverRouteDetail => {
  const open = overrides.session === undefined ? session() : overrides.session
  return routeDetail({ status: "active", startedAt: "2027-01-15T06:00:00.000Z", planned: { ...routeDetail().planned, unloadingStationId: STATION_ID }, session: open, sessions: open === null ? [] : [open], ...overrides })
}

const plan = (unloads: ActivePlan["unloads"]): ActivePlan => ({ id: "01950000-0000-7000-8000-000000000801", solver: "optimiser", status: "ready", trip: "full", distanceMetres: 12_000, durationSeconds: 3_600, stale: false, deferredUntil: null, stopWarnings: [], unloads })

const rejecting = (detail: string) => ({ body }: DoorCall) => outcomes(commandsOf(body), () => ({ outcome: "rejected", problem: { type: "about:blank", title: "Refused", status: 409, detail } }))

/** Storage holds the object already: the API names its key and no bytes travel, so the command's key is the test's to read. */
const uploaded = ({ body }: DoorCall) => {
  const { commandId, extension } = body as { commandId: string; extension: string }
  return json({ state: "uploaded", objectKey: objectKey(commandId, extension) })
}

/** The route screen on a phone of the test's own, its route read as `detail` and its thread empty, once the route is shown. */
async function shown(detail: DriverRouteDetail = active(), device: TestPhone = testPhone()) {
  device.door.always(`GET ${ROUTE}`, () => json(detail))
  device.door.always(`GET ${ROUTE}/messages`, () => json([]))
  device.door.always("POST /driver/uploads", uploaded)
  await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
  await screen.findByRole("header", { name: detail.label })
  return device
}

const header = () => within(screen.getByLabelText("Route RC-1042"))
const stop = (n: number) => within(screen.getByLabelText(`Stop ${n}`))
/** A sheet by its title. */
const sheet = (title: string) => within(screen.getByLabelText(title))

/** Every command the door was sent, in order across its batches, as kind and body. */
const sent = (device: TestPhone) => device.door.batches().flat().map((command) => [command.kind, command.body])

/** Answers the position lookups the located taps made, one by one as each is asked. */
async function located(device: TestPhone, lookups = 1) {
  for (let answered = 0; answered < lookups; answered += 1) {
    await waitFor(() => expect(device.position.asked.length).toBeGreaterThan(0))
    await act(async () => device.position.answer())
  }
}

const press = (scope: ReturnType<typeof within>, name: string) => fireEvent.press(scope.getByRole("button", { name }))

/** Picks an option of a picker: the field, then the option in the sheet it opens. */
const pick = async (scope: ReturnType<typeof within>, field: string, option: string) => {
  await fireEvent.press(scope.getByRole("button", { name: field }))
  await fireEvent.press(screen.getByRole("radio", { name: option }))
}

const taking = jest.mocked(takePhoto)
let opened: jest.SpiedFunction<typeof Linking.openURL>

beforeEach(() => {
  mockStopPhotos = false
  taking.mockReset()
  opened = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
  jest.mocked(router.back).mockClear()
  jest.mocked(router.replace).mockClear()
  jest.mocked(router.canGoBack).mockReturnValue(true)
})
afterEach(() => opened.mockRestore())

describe("reading the route", () => {
  test("says it is loading the route, then shows it: its label, day, progress and status, and the stops in order", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next(`GET ${ROUTE}`, () => new Promise<Response>((resolve) => (answer = resolve)))
    device.door.always(`GET ${ROUTE}`, () => json(routeDetail()))
    device.door.always(`GET ${ROUTE}/messages`, () => json([]))
    await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
    expect(await screen.findByText("Loading the route…")).toBeOnTheScreen()
    answer(json(routeDetail()))

    expect(await screen.findByRole("header", { name: "RC-1042" })).toBeOnTheScreen()
    expect(screen.queryByText("Loading the route…")).toBeNull()
    expect(header().getByText("Fri 15 Jan")).toBeOnTheScreen()
    expect(header().getByText("0 of 3 stops done")).toBeOnTheScreen()
    expect(header().getByText("Ready")).toBeOnTheScreen()
    expect(screen.getAllByText(/^Stop \d$/).map((node) => node.props.children as string)).toEqual(["Stop 1", "Stop 2", "Stop 3"])
    expect(stop(1).getByRole("header", { name: "Strandvejen 1, 2100 København Ø" })).toBeOnTheScreen()
    expect(stop(1).getByText("BIN-91001 · Residual")).toBeOnTheScreen()
    expect(stop(1).getByText("To do")).toBeOnTheScreen()
    // The route's messages with the office stand under its stops.
    expect(await screen.findByText("No message yet.")).toBeOnTheScreen()
    expect(device.door.calls.map((call) => `${call.method} ${call.path}`)).toEqual(expect.arrayContaining([`GET ${ROUTE}`, `GET ${ROUTE}/messages`]))
  })

  test("a route not read for want of a server says so", async () => {
    const device = testPhone()
    // The route's read fails after the start screen's lands, which would say the server is back.
    device.door.always(`GET ${ROUTE}`, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      return offline()
    })
    device.door.always(`GET ${ROUTE}/messages`, () => json([]))
    await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
    expect(await screen.findByText("The route could not be read yet.")).toBeOnTheScreen()
    expect(screen.queryByLabelText("Stops")).toBeNull()
  })

  test("a route the door no longer answers for shows the door's sentence and nothing of it", async () => {
    const device = testPhone()
    device.door.always(`GET ${ROUTE}`, () => new Response(JSON.stringify({ type: "about:blank", title: "Not found", status: 404, detail: "This route is no longer yours to drive" }), { status: 404, headers: { "content-type": "application/problem+json" } }))
    await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
    expect(await screen.findByText("This route is no longer yours to drive")).toBeOnTheScreen()
    expect(screen.queryByLabelText("Stops")).toBeNull()
    expect(screen.queryByText("Messages with the office")).toBeNull()
  })

  test("is read when shown, and no longer once it is gone", async () => {
    const device = await shown(routeDetail())
    const reads = () => device.door.calls.filter((call) => call.method === "GET" && call.path === ROUTE).length
    const before = reads()
    expect(before).toBeGreaterThanOrEqual(1)
    await act(() => device.app.refresh())
    expect(reads()).toBe(before + 1)
    await screen.unmount()
    await act(() => device.app.refresh())
    expect(reads()).toBe(before + 1)
  })

  test("its route of the app reads the id it was opened with, in the frame", async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: ROUTE_ID })
    const device = testPhone()
    device.door.always(`GET ${ROUTE}`, () => json(routeDetail()))
    device.door.always(`GET ${ROUTE}/messages`, () => json([]))
    await renderOnPhone(<RouteRoute />, device)
    expect(await screen.findByRole("header", { name: "RC-1042" })).toBeOnTheScreen()
    expect(screen.getByText("Driver App")).toBeOnTheScreen()
    expect(screen.getByText("Mads Jensen")).toBeOnTheScreen()
  })

  test("Your routes goes back the way the driver came, or to the start screen where there is none", async () => {
    await shown(routeDetail())
    await press(screen, "Your routes")
    expect(router.back).toHaveBeenCalledTimes(1)
    jest.mocked(router.canGoBack).mockReturnValue(false)
    await press(screen, "Your routes")
    expect(router.replace).toHaveBeenCalledWith("/")
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  test("the stops are in the order they are driven, with the active Plan's unload visits on the way, unnumbered", async () => {
    await shown(
      active({
        pickups: [pickup(1, { sequence: 3 }), pickup(2, { sequence: 1 }), pickup(3, { sequence: 2 })],
        activePlan: plan([
          { afterPickupId: pickupId(2), unloadingStationId: STATION_ID },
          { afterPickupId: pickupId(3), unloadingStationId: "01950000-0000-7000-8000-0000000000a9" },
        ]),
      }),
    )
    const list = within(screen.getByLabelText("Stops"))
    expect(list.getAllByRole("header").map((node) => node.props.children as string)).toEqual([
      "Strandvejen 2, 2100 København Ø",
      "Unload at ARC Amager",
      "Strandvejen 3, 2100 København Ø",
      "Unload at the unloading station",
      "Strandvejen 1, 2100 København Ø",
    ])
    expect(stop(1).getByText("Strandvejen 2, 2100 København Ø")).toBeOnTheScreen()
    expect(stop(3).getByText("Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()

    const [known, unknown] = screen.getAllByLabelText("Unload on the way").map((card) => within(card))
    expect(known?.getByText("The vehicle is full here: empty it at the station, then go on to the next stop.")).toBeOnTheScreen()
    // A station the door does not list has no point to hand to Maps.
    expect(unknown?.queryByRole("button", { name: "Open in Maps" })).toBeNull()
    if (known === undefined) throw new Error("no unload visit")
    await press(known, "Open in Maps")
    expect(opened).toHaveBeenCalledWith(mapsHref(driverMe().unloadingStations[0]?.location ?? null))

    // An unload visit records the unload the route's own button does.
    await press(known, "Record unload")
    expect(screen.getByRole("header", { name: "Record an unload" })).toBeOnTheScreen()
  })

  test("an unload visit on a route not underway offers its Record unload disabled", async () => {
    await shown(routeDetail({ activePlan: plan([{ afterPickupId: pickupId(1), unloadingStationId: STATION_ID }]) }))
    expect(within(screen.getByLabelText("Unload on the way")).getByRole("button", { name: "Record unload" })).toBeDisabled()
  })

  test("each stop says what it collects and why it was missed, the place's instructions, its tank, and its badges", async () => {
    await shown(
      active({
        pickups: [
          pickup(1, { arrivedAt: "2027-01-15T07:40:00.000Z", containerConfirmedAt: "2027-01-15T07:41:00.000Z", fill: "half", driverInstructions: "Gate code 4711\nBins behind the shed", service: "swap", replacementContainerLabel: "BIN-92000" }),
          pickup(2, { status: "skipped", reason: "inaccessible", outcomeAt: "2027-01-15T07:50:00.000Z" }),
          pickup(3, { containerId: null, containerLabel: null }),
          pickup(4, { status: "failed", reason: "route-ended", tank: { kind: "septic-tank", volumeLitres: 3000, outlet: "soakaway" }, service: "bulky", bulkyItems: [{ description: "Sofa", quantity: 1 }, { description: "Chair", quantity: 2 }] }),
        ],
      }),
    )
    expect(stop(1).getByText("Arrived")).toBeOnTheScreen()
    expect(stop(1).getByText("Container confirmed")).toBeOnTheScreen()
    expect(stop(1).getByText("Half full")).toBeOnTheScreen()
    expect(stop(1).getByText("Swap for BIN-92000")).toBeOnTheScreen()
    expect(within(stop(1).getByLabelText("Driver instructions")).getByText("Gate code 4711\nBins behind the shed")).toBeOnTheScreen()
    expect(stop(1).queryByLabelText("Tank")).toBeNull()

    expect(stop(2).getByText("Skipped")).toBeOnTheScreen()
    expect(stop(2).getByText("Skipped · Inaccessible")).toBeOnTheScreen()
    expect(stop(2).queryByText("Arrived")).toBeNull()
    expect(stop(2).queryByLabelText("Driver instructions")).toBeNull()

    // An address-only stop the office added names no container.
    expect(stop(3).getByText("Residual")).toBeOnTheScreen()
    expect(stop(3).queryByText(/·/)).toBeNull()

    expect(stop(4).getByText("Failed · Route ended")).toBeOnTheScreen()
    expect(stop(4).getByText("Bulky collection: Sofa · 2 × Chair")).toBeOnTheScreen()
    expect(within(stop(4).getByLabelText("Tank")).getByText("Septic tank · 3,000 L · outlet to a soakaway")).toBeOnTheScreen()
  })

  test("an empty instruction is no note", async () => {
    await shown(active({ pickups: [pickup(1, { driverInstructions: "" })] }))
    expect(stop(1).queryByLabelText("Driver instructions")).toBeNull()
  })

  test("Navigate the next stops in Maps hands the next places to do to Maps, and a stop's Open in Maps its own point", async () => {
    const detail = active({ pickups: [pickup(1, { status: "completed" }), pickup(2), pickup(3, { location: null }), pickup(4)] })
    await shown(detail)
    await press(header(), "Navigate the next stops in Maps")
    expect(opened).toHaveBeenLastCalledWith(routeMapsHref(detail, []))
    expect(routeMapsHref(detail, [])).toContain("destination=55.704%2C12.58")
    await press(stop(2), "Open in Maps")
    expect(opened).toHaveBeenLastCalledWith(mapsHref(pickup(2).location))
    // A property not yet geocoded has no point to hand over.
    expect(stop(3).queryByRole("button", { name: "Open in Maps" })).toBeNull()
  })

  test("with no stop still to do at a point, there is no route link to Maps", async () => {
    await shown(active({ pickups: [pickup(1, { status: "completed" }), pickup(2, { location: null })] }))
    expect(header().queryByRole("button", { name: "Navigate the next stops in Maps" })).toBeNull()
  })

  test("a route the phone kept says when the server gave it, on the project's clock", async () => {
    const device = await shown(routeDetail())
    // The kept read is written after the read lands.
    await act(() => settle())
    expect(screen.queryByTestId("offline-copy")).toBeNull()
    device.door.always("GET /driver/me", offline)
    device.door.always(`GET ${ROUTE}`, offline)
    const client = device.session.client()
    await act(async () => {
      device.app.setSession({ who: "someone-else", client: null })
      await settle()
    })
    await act(async () => {
      device.app.setSession({ who: whoOf(SIGNED_IN), client })
      await settle()
    })
    expect(await header().findByTestId("offline-copy")).toHaveTextContent(keptNotice(new Date(NOW).toISOString(), "Europe/Copenhagen"))
    expect(stop(1).getByText("Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()
  })
})

describe("the position-sharing line", () => {
  const LINE = "Your position is shared with the office while this route runs, also when this app is not on screen."

  test("says the position is shared while this driver's session runs, unpaused", async () => {
    await shown(active())
    expect(header().getByText(LINE)).toBeOnTheScreen()
  })

  test.each([
    ["paused", active({ session: session({ pausedAt: "2027-01-15T07:30:00.000Z" }) })],
    ["another driver's", active({ session: session({ driverId: OTHER_DRIVER }) })],
    ["no session", active({ session: null })],
    ["ended", active({ session: session({ endedAt: "2027-01-15T07:59:00.000Z" }) })],
    ["on a completed route", active({ status: "completed" })],
  ])("is not said with %s", async (_case, detail) => {
    await shown(detail)
    expect(screen.queryByText(LINE)).toBeNull()
  })
})

describe("the route's own actions", () => {
  test("a ready route says it is started from the driver's routes, and offers nothing until then", async () => {
    await shown(routeDetail())
    expect(header().getByText("Start this route from your routes.")).toBeOnTheScreen()
    for (const name of ["Pause", "Resume", "Record unload", "Report a problem", "End route"]) expect(header().queryByRole("button", { name })).toBeNull()
    for (const name of ["Arrived", "Scan container", "Complete", "Skip", "Fail", "Problem", "Note", "Weight", "Fill", "Signature"]) expect(stop(1).queryByRole("button", { name })).toBeNull()
    // Its stops are still there to navigate to.
    expect(stop(1).getByRole("button", { name: "Open in Maps" })).toBeOnTheScreen()
    await fireEvent.press(header().getByRole("link", { name: "your routes" }))
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  test("a planned route says nothing of a start, and offers nothing", async () => {
    await shown(routeDetail({ status: "planned" }))
    expect(header().getByText("Planned")).toBeOnTheScreen()
    expect(screen.queryByText("Start this route from your routes.")).toBeNull()
    expect(header().queryByRole("button", { name: "Pause" })).toBeNull()
    expect(stop(1).queryByRole("button", { name: "Complete" })).toBeNull()
  })

  test("a start waiting on the phone counts the route underway: the stops and the route's actions are offered", async () => {
    const device = await shown(routeDetail())
    device.door.always("POST /driver/commands", offline)
    await act(() => device.app.tap({ kind: "start-route", routeId: ROUTE_ID, body: { vehicleId: VEHICLE_ID } }))
    await located(device)
    expect(await header().findByText("Sending 1")).toBeOnTheScreen()
    expect(screen.queryByText("Start this route from your routes.")).toBeNull()
    expect(header().getByRole("button", { name: "Pause" })).toBeEnabled()
    expect(header().getByRole("button", { name: "End route" })).toBeEnabled()
    expect(stop(1).getByRole("button", { name: "Complete" })).toBeEnabled()
    expect(stop(1).getByRole("button", { name: "Arrived" })).toBeOnTheScreen()
  })

  test("an active route offers Pause, Record unload, Report a problem and End route; Pause pauses it", async () => {
    const device = await shown(active())
    expect(header().getByText("Active")).toBeOnTheScreen()
    expect(header().queryByText("Paused")).toBeNull()
    expect(header().queryByRole("button", { name: "Resume" })).toBeNull()
    for (const name of ["Pause", "Record unload", "Report a problem", "End route"]) expect(header().getByRole("button", { name })).toBeEnabled()
    expect(screen.queryByText("Start this route from your routes.")).toBeNull()

    await press(header(), "Pause")
    await waitFor(() => expect(sent(device)).toEqual([["pause", {}]]))
  })

  test("a paused route says so and offers Resume, which resumes it", async () => {
    const device = await shown(active({ session: session({ pausedAt: "2027-01-15T07:30:00.000Z" }) }))
    expect(header().getByText("Paused")).toBeOnTheScreen()
    expect(header().queryByRole("button", { name: "Pause" })).toBeNull()
    await press(header(), "Resume")
    await waitFor(() => expect(sent(device)).toEqual([["resume", {}]]))
  })

  test("a pause waiting on the phone holds Pause back and counts what is sending; the rest is still offered", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", offline)
    await press(header(), "Pause")
    expect(await header().findByText("Sending 1")).toBeOnTheScreen()
    expect(header().getByRole("button", { name: "Pause" })).toBeDisabled()
    expect(header().getByRole("button", { name: "Record unload" })).toBeEnabled()
    expect(header().getByRole("button", { name: "End route" })).toBeEnabled()
    expect(device.queue.rows().map((row) => row.command.kind)).toEqual(["pause"])
  })

  test("Record unload records the net weight at the route's own station, and confirms it once the server has it", async () => {
    const device = await shown(active())
    await press(header(), "Record unload")
    const form = sheet("Record an unload")
    expect(form.getByRole("button", { name: "Unloading station" })).toHaveAccessibilityValue({ text: "ARC Amager" })
    expect(form.getByRole("button", { name: "Waste fraction" })).toHaveAccessibilityValue({ text: "Residual" })
    await fireEvent.changeText(form.getByLabelText("Net kg"), "4200")
    await press(form, "Record unload")
    expect(screen.queryByRole("header", { name: "Record an unload" })).toBeNull()
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["record-unload", { unloadingStationId: STATION_ID, wasteFractionId: FRACTION_ID, netKg: 4200, ...HERE }]]))
    expect(await header().findByText("Unload recorded.")).toBeOnTheScreen()
    await press(header(), "Dismiss")
    expect(header().queryByText("Unload recorded.")).toBeNull()
  })

  test("an unload recorded out of reach is saved on the phone, and recorded once the server answers", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", offline)
    await press(header(), "Record unload")
    await fireEvent.changeText(sheet("Record an unload").getByLabelText("Net kg"), "900")
    await press(sheet("Record an unload"), "Record unload")
    await located(device)
    expect(await header().findByText("Unload saved on this phone. It is recorded as soon as the server answers.")).toBeOnTheScreen()
    expect(device.queue.rows().map((row) => row.command.kind)).toEqual(["record-unload"])

    device.door.always("POST /driver/commands", ({ body }) => outcomes(commandsOf(body)))
    await act(() => device.app.retry())
    expect(await header().findByText("Unload recorded.")).toBeOnTheScreen()
    // The batch that reached the server: the one the door answered.
    expect(device.door.batches().at(-1)?.map((command) => [command.kind, command.body])).toEqual([["record-unload", { unloadingStationId: STATION_ID, wasteFractionId: FRACTION_ID, netKg: 900, ...HERE }]])
    expect(device.queue.rows()).toEqual([])
  })

  test("Report a problem on the route asks for what happened, takes no photo, and confirms the report", async () => {
    const device = await shown(active())
    await press(header(), "Report a problem")
    const form = sheet("Report a problem on the route")
    expect(form.queryByRole("button", { name: "Take photo" })).toBeNull()
    expect(form.getByRole("button", { name: "Report problem" })).toBeDisabled()
    await pick(form, "Reason", "Safety")
    await fireEvent.changeText(form.getByLabelText("What happened"), "  The road is closed at the bridge  ")
    await press(form, "Report problem")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["report-problem", { reason: "safety", note: "The road is closed at the bridge", ...HERE }]]))
    expect(await header().findByText("Problem reported to the office.")).toBeOnTheScreen()
    // The route's problem is the route's: no stop shows it.
    expect(stop(1).queryByText("Problem reported to the office.")).toBeNull()
  })

  test("a problem reported out of reach is saved on the phone until the server answers", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", offline)
    await press(header(), "Report a problem")
    await fireEvent.changeText(sheet("Report a problem on the route").getByLabelText("What happened"), "Flat tyre")
    await press(sheet("Report a problem on the route"), "Report problem")
    await located(device)
    expect(await header().findByText("Problem saved on this phone. It goes to the office as soon as the server answers.")).toBeOnTheScreen()
    expect(header().getByText("Sending 1")).toBeOnTheScreen()
    expect(device.queue.rows().map((row) => [row.command.kind, row.command.body])).toEqual([["report-problem", { reason: "inaccessible", note: "Flat tyre", ...HERE }]])
  })

  test("End route asks first, saying how many stops the end marks skipped; Not yet sends nothing", async () => {
    const device = await shown(active())
    await press(header(), "End route")
    expect(sheet("End this route?").getByText("3 stops not done will be marked skipped")).toBeOnTheScreen()
    await press(sheet("End this route?"), "Not yet")
    expect(screen.queryByRole("header", { name: "End this route?" })).toBeNull()
    await act(() => settle())
    expect(device.door.batches()).toEqual([])

    await press(header(), "End route")
    await press(sheet("End this route?"), "End route")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["end-route", HERE]]))
  })

  test("the end's count leaves out a stop whose outcome waits, and every stop decided is said so", async () => {
    const device = await shown(active({ pickups: [pickup(1), pickup(2, { status: "completed" })] }))
    device.door.always("POST /driver/commands", offline)
    await press(header(), "End route")
    expect(sheet("End this route?").getByText("1 stop not done will be marked skipped")).toBeOnTheScreen()
    await press(sheet("End this route?"), "Not yet")
    await press(stop(1), "Complete")
    await located(device)
    await stop(1).findByText("Sending")
    await press(header(), "End route")
    expect(sheet("End this route?").getByText("Every stop has an outcome.")).toBeOnTheScreen()
  })

  test("an end waiting on the phone offers nothing more on the route or its stops", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", offline)
    await press(header(), "End route")
    await press(sheet("End this route?"), "End route")
    await located(device)
    expect(await header().findByText("Sending 1")).toBeOnTheScreen()
    for (const name of ["Pause", "Record unload", "Report a problem", "End route"]) expect(header().queryByRole("button", { name })).toBeNull()
    expect(stop(1).queryByRole("button", { name: "Complete" })).toBeNull()
    expect(stop(1).queryByRole("button", { name: "Problem" })).toBeNull()
    expect(within(screen.getByLabelText("Stops")).queryByText("Sending")).toBeNull()
  })

  test("a completed route offers nothing, on itself or its stops", async () => {
    await shown(active({ status: "completed", session: session({ endedAt: "2027-01-15T07:59:00.000Z" }), pickups: [pickup(1, { status: "completed" }), pickup(2, { status: "skipped", reason: "route-ended" })] }))
    expect(header().getByText("Completed")).toBeOnTheScreen()
    for (const name of ["Pause", "Resume", "Record unload", "Report a problem", "End route"]) expect(header().queryByRole("button", { name })).toBeNull()
    for (const name of ["Arrived", "Scan container", "Problem", "Note", "Weight", "Fill", "Signature"]) expect(stop(1).queryByRole("button", { name })).toBeNull()
    expect(header().queryByRole("button", { name: "Navigate the next stops in Maps" })).toBeNull()
  })

  test("a route's action the server rejected says its sentence on the route, not on a stop, until dismissed", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", rejecting("The route is already paused"))
    await press(header(), "Pause")
    expect(await header().findByRole("alert")).toHaveTextContent("The route is already paused")
    expect(stop(1).queryByText("The route is already paused")).toBeNull()
    await press(header(), "Dismiss")
    expect(screen.queryByText("The route is already paused")).toBeNull()
  })
})

describe("a stop's actions", () => {
  test("a stop to do offers Arrived, Scan container, its outcomes and what adds to its record, in the web's order", async () => {
    await shown(active())
    const card = within(screen.getByLabelText("Stop 1"))
    expect(card.getAllByRole("button").map((node) => node.props.accessibilityLabel as string)).toEqual(["Open in Maps", "Arrived", "Scan container", "Complete", "Skip", "Fail", "Problem", "Note", "Weight", "Fill", "Signature"])
    for (const name of ["Arrived", "Complete", "Skip", "Fail", "Problem", "Note", "Weight", "Fill", "Signature"]) expect(card.getByRole("button", { name })).toBeEnabled()
  })

  test("Arrived records the arrival where the phone is", async () => {
    const device = await shown(active())
    await press(stop(2), "Arrived")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["arrive", { pickupId: pickupId(2), ...HERE }]]))
  })

  test("a stop arrived at says so and offers no second arrival", async () => {
    await shown(active({ pickups: [pickup(1, { arrivedAt: "2027-01-15T07:40:00.000Z" })] }))
    expect(stop(1).getByText("Arrived")).toBeOnTheScreen()
    expect(stop(1).queryByRole("button", { name: "Arrived" })).toBeNull()
    expect(stop(1).getByRole("button", { name: "Complete" })).toBeEnabled()
  })

  test("Complete completes the stop where the phone is", async () => {
    const device = await shown(active())
    await press(stop(1), "Complete")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["complete-pickup", { pickupId: pickupId(1), ...HERE }]]))
  })

  test("Skip asks for a reason and an optional note, and skips the stop", async () => {
    const device = await shown(active())
    await press(stop(1), "Skip")
    const form = sheet("Skip stop 1")
    expect(form.getByText("Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()
    expect(form.getByRole("button", { name: "Skip stop" })).toBeEnabled()
    await pick(form, "Reason", "Not presented")
    await fireEvent.changeText(form.getByLabelText("Note (optional)"), "Bin not at the kerb")
    await press(form, "Skip stop")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["skip-pickup", { pickupId: pickupId(1), reason: "not-presented", note: "Bin not at the kerb", ...HERE }]]))
  })

  test("a skip with no note sends none, and a photo taken goes first", async () => {
    const device = await shown(active())
    taking.mockResolvedValueOnce(JPEG)
    await press(stop(1), "Skip")
    await press(sheet("Skip stop 1"), "Take photo")
    expect(await sheet("Skip stop 1").findByLabelText("The photo to send")).toBeOnTheScreen()
    await press(sheet("Skip stop 1"), "Skip stop")
    await located(device, 2)
    await waitFor(() => expect(device.door.batches().flat()).toHaveLength(2))
    const [photo, skip] = device.door.batches().flat()
    expect([photo?.kind, photo?.body]).toEqual(["add-photo", { pickupId: pickupId(1), objectKey: objectKey(photo?.id ?? "", "jpg"), ...HERE }])
    expect([skip?.kind, skip?.body]).toEqual(["skip-pickup", { pickupId: pickupId(1), reason: "inaccessible", ...HERE }])
  })

  test("Fail asks for a reason and fails the stop, with a photo where one was taken", async () => {
    const device = await shown(active())
    taking.mockResolvedValueOnce(JPEG)
    await press(stop(3), "Fail")
    const form = sheet("Fail stop 3")
    expect(form.getByText("Strandvejen 3, 2100 København Ø")).toBeOnTheScreen()
    await pick(form, "Reason", "Contamination")
    await press(form, "Take photo")
    await form.findByLabelText("The photo to send")
    await press(form, "Fail stop")
    await located(device, 2)
    await waitFor(() => expect(sent(device).map(([kind]) => kind)).toEqual(["add-photo", "fail-pickup"]))
    expect(sent(device)[1]).toEqual(["fail-pickup", { pickupId: pickupId(3), reason: "contamination", ...HERE }])
  })

  test("Problem asks what happened, reports it at the stop, and confirms it on the stop", async () => {
    const device = await shown(active())
    await press(stop(1), "Problem")
    const form = sheet("Report a problem at stop 1")
    expect(form.getByText("Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()
    expect(form.getByRole("button", { name: "Take photo" })).toBeOnTheScreen()
    expect(form.getByRole("button", { name: "Report problem" })).toBeDisabled()
    await pick(form, "Reason", "Over capacity")
    await fireEvent.changeText(form.getByLabelText("What happened"), "Overfilled, lid open")
    await press(form, "Report problem")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["report-problem", { pickupId: pickupId(1), reason: "capacity", note: "Overfilled, lid open", ...HERE }]]))
    expect(await stop(1).findByText("Problem reported to the office.")).toBeOnTheScreen()
    expect(header().queryByText("Problem reported to the office.")).toBeNull()
    await press(stop(1), "Dismiss")
    expect(stop(1).queryByText("Problem reported to the office.")).toBeNull()
  })

  test("a problem at a stop reported out of reach is saved on the phone, the stop sending and offering nothing more", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", offline)
    await press(stop(1), "Problem")
    await fireEvent.changeText(sheet("Report a problem at stop 1").getByLabelText("What happened"), "Dog in the yard")
    await press(sheet("Report a problem at stop 1"), "Report problem")
    await located(device)
    expect(await stop(1).findByText("Problem saved on this phone. It goes to the office as soon as the server answers.")).toBeOnTheScreen()
    expect(stop(1).getByText("Sending")).toBeOnTheScreen()
    expect(header().getByText("Sending 1")).toBeOnTheScreen()
    expect(stop(1).getAllByRole("button").map((node) => node.props.accessibilityLabel as string)).toEqual(["Dismiss", "Open in Maps"])
    // The other stops go on.
    expect(stop(2).getByRole("button", { name: "Complete" })).toBeEnabled()
  })

  test("Note adds a note to the stop's record", async () => {
    const device = await shown(active())
    await press(stop(1), "Note")
    const form = sheet("A note on stop 1")
    expect(form.getByText("Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()
    expect(form.getByRole("button", { name: "Add note" })).toBeDisabled()
    await fireEvent.changeText(form.getByLabelText("Note"), "Gate code changed to 1234")
    await press(form, "Add note")
    await waitFor(() => expect(sent(device)).toEqual([["add-note", { pickupId: pickupId(1), note: "Gate code changed to 1234" }]]))
    expect(device.position.asked).toHaveLength(0)
  })

  test("Weight records the stop's weight in whole kilograms", async () => {
    const device = await shown(active())
    await press(stop(2), "Weight")
    const form = sheet("Weight at stop 2")
    expect(form.getByText("BIN-91002 · Residual")).toBeOnTheScreen()
    await fireEvent.changeText(form.getByLabelText("Weight kg"), "0")
    expect(form.getByRole("button", { name: "Record weight" })).toBeDisabled()
    await fireEvent.changeText(form.getByLabelText("Weight kg"), "350")
    await press(form, "Record weight")
    await waitFor(() => expect(sent(device)).toEqual([["add-weight", { pickupId: pickupId(2), weightKg: 350 }]]))
  })

  test("Fill records how full the container was, the level given before marked", async () => {
    const device = await shown(active({ pickups: [pickup(1, { fill: "half" })] }))
    await press(stop(1), "Fill")
    const form = sheet("How full was stop 1?")
    expect(form.getByText("BIN-91001 · Residual")).toBeOnTheScreen()
    expect(form.getByRole("button", { name: "Half full" })).toBeSelected()
    await press(form, "Three quarters full")
    expect(screen.queryByRole("header", { name: "How full was stop 1?" })).toBeNull()
    await waitFor(() => expect(sent(device)).toEqual([["record-fill", { pickupId: pickupId(1), fill: "three-quarters" }]]))
  })

  test("an address-only stop has no container to scan or estimate", async () => {
    await shown(active({ pickups: [pickup(1, { containerId: null, containerLabel: null })] }))
    expect(stop(1).queryByRole("button", { name: "Scan container" })).toBeNull()
    expect(stop(1).queryByRole("button", { name: "Fill" })).toBeNull()
    expect(stop(1).getByRole("button", { name: "Weight" })).toBeEnabled()
  })

  test("Volume, at a stop with a tank alone, records the litres pumped", async () => {
    const tank = { kind: "holding-tank" as const, volumeLitres: 6000, outlet: "none" as const }
    const device = await shown(active({ pickups: [pickup(1), pickup(2, { tank })] }))
    expect(stop(1).queryByRole("button", { name: "Volume" })).toBeNull()
    await press(stop(2), "Volume")
    const form = sheet("Volume at stop 2")
    expect(form.getByText(tankSummary(tank))).toBeOnTheScreen()
    await fireEvent.changeText(form.getByLabelText("Litres pumped"), "5800")
    await press(form, "Record volume")
    await waitFor(() => expect(sent(device)).toEqual([["record-volume", { pickupId: pickupId(2), volumeLitres: 5800 }]]))
  })

  test("Signature sends what was signed on the pad as the stop's signature", async () => {
    const device = await shown(active())
    await press(stop(1), "Signature")
    const form = sheet("Signature at stop 1")
    expect(form.getByText("Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()
    const pad = form.getByLabelText("Signature pad")
    await fireEvent(pad, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 192 } } })
    await fireEvent(pad, "responderGrant", { nativeEvent: { locationX: 20, locationY: 50 } })
    await fireEvent(pad, "responderMove", { nativeEvent: { locationX: 60, locationY: 80 } })
    await fireEvent(pad, "responderMove", { nativeEvent: { locationX: 120, locationY: 60 } })
    await fireEvent(pad, "responderRelease", { nativeEvent: { locationX: 120, locationY: 60 } })
    await press(form, "Save signature")
    expect(screen.queryByRole("header", { name: "Signature at stop 1" })).toBeNull()
    await located(device)
    await waitFor(() => expect(device.door.batches().flat()).toHaveLength(1))
    const [signature] = device.door.batches().flat()
    expect([signature?.kind, signature?.body]).toEqual(["add-signature", { pickupId: pickupId(1), objectKey: objectKey(signature?.id ?? "", "png"), ...HERE }])
    const upload = device.door.calls.find((call) => call.path === "/driver/uploads")
    expect(upload?.body).toEqual({ routeId: ROUTE_ID, commandId: signature?.id, extension: "png" })
  })

  test("Photo, where the deployment offers it, sends a photo of the stop", async () => {
    mockStopPhotos = true
    const device = await shown(active())
    taking.mockResolvedValueOnce(JPEG)
    expect(stop(1).getAllByRole("button").map((node) => node.props.accessibilityLabel as string).at(-1)).toBe("Photo")
    await press(stop(1), "Photo")
    const form = sheet("A photo of stop 1")
    expect(form.getByText("Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()
    await press(form, "Take photo")
    await form.findByLabelText("The photo to send")
    await press(form, "Send photo")
    await located(device)
    await waitFor(() => expect(device.door.batches().flat()).toHaveLength(1))
    const [photo] = device.door.batches().flat()
    expect([photo?.kind, photo?.body]).toEqual(["add-photo", { pickupId: pickupId(1), objectKey: objectKey(photo?.id ?? "", "jpg"), ...HERE }])
  })

  test("without the deployment's photo of any stop, there is no Photo", async () => {
    await shown(active())
    expect(stop(1).queryByRole("button", { name: "Photo" })).toBeNull()
  })

  test("Scan container asks the door which stop a code names, and arrives with it where it names this stop's container", async () => {
    const device = await shown(active())
    const identification: DriverIdentification = { code: "BIN-91001", stops: [{ pickupId: pickupId(1), position: 1, containerId: pickup(1).containerId ?? "", containerLabel: "BIN-91001", matchedBy: "barcode", replacement: false }] }
    device.door.always(`GET ${ROUTE}/identify`, () => json(identification))
    await press(stop(1), "Scan container")
    const form = sheet("Scan the container at stop 1")
    expect(form.getByText("BIN-91001 · Strandvejen 1, 2100 København Ø")).toBeOnTheScreen()
    await fireEvent.changeText(form.getByLabelText("Barcode, tag or label"), "BIN-91001")
    await press(form, "Check code")
    await waitFor(() => expect(screen.queryByRole("header", { name: "Scan the container at stop 1" })).toBeNull())
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["arrive", { pickupId: pickupId(1), identification: { code: "BIN-91001", method: "typed" }, ...HERE }]]))
  })

  test("a code naming another stop's container says which, numbered as the screen numbers stops, and sends nothing", async () => {
    const device = await shown(active({ pickups: [pickup(1, { sequence: 2 }), pickup(2, { sequence: 1 })] }))
    device.door.always(`GET ${ROUTE}/identify`, () => json({ code: "BIN-91002", stops: [{ pickupId: pickupId(2), position: 2, containerId: pickup(2).containerId ?? "", containerLabel: "BIN-91002", matchedBy: "barcode", replacement: false }] } satisfies DriverIdentification))
    // Driven second, pickup 1 is stop 2; pickup 2 is stop 1.
    await press(stop(2), "Scan container")
    const form = sheet("Scan the container at stop 2")
    await fireEvent.changeText(form.getByLabelText("Barcode, tag or label"), "BIN-91002")
    await press(form, "Check code")
    expect(await form.findByText("BIN-91002 is stop 1's container, not this one")).toBeOnTheScreen()
    await act(() => settle())
    expect(device.door.batches()).toEqual([])
  })

  test("a decided stop keeps what adds to its record, and offers no outcome or arrival", async () => {
    await shown(active({ pickups: [pickup(1, { status: "completed" }), pickup(2, { status: "skipped", reason: "inaccessible" }), pickup(3, { status: "failed", reason: "safety" })] }))
    for (const n of [1, 2, 3]) {
      expect(stop(n).getAllByRole("button").map((node) => node.props.accessibilityLabel as string)).toEqual(["Open in Maps", "Scan container", "Problem", "Note", "Weight", "Fill", "Signature"])
    }
    expect(stop(1).getByText("Completed")).toBeOnTheScreen()
    expect(stop(3).getByText("Failed · Safety")).toBeOnTheScreen()
  })

  test("a note added to a decided stop is sent all the same", async () => {
    const device = await shown(active({ pickups: [pickup(1, { status: "completed" })] }))
    await press(stop(1), "Note")
    await fireEvent.changeText(sheet("A note on stop 1").getByLabelText("Note"), "Lid broken")
    await press(sheet("A note on stop 1"), "Add note")
    await waitFor(() => expect(sent(device)).toEqual([["add-note", { pickupId: pickupId(1), note: "Lid broken" }]]))
  })

  test("a stop with a command waiting shows Sending and offers nothing more until the server answers", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", offline)
    await press(stop(1), "Complete")
    await located(device)
    expect(await stop(1).findByText("Sending")).toBeOnTheScreen()
    expect(stop(1).getAllByRole("button").map((node) => node.props.accessibilityLabel as string)).toEqual(["Open in Maps"])
    expect(header().getByText("Sending 1")).toBeOnTheScreen()
    expect(stop(2).queryByText("Sending")).toBeNull()
    expect(stop(2).getByRole("button", { name: "Complete" })).toBeEnabled()
    // The stop the outcome waits on is behind the driver: Maps starts at the next.
    await press(header(), "Navigate the next stops in Maps")
    expect(opened).toHaveBeenLastCalledWith(routeMapsHref(active(), device.app.store.getSnapshot().waiting))
    expect(opened.mock.lastCall?.[0]).not.toContain("55.701")
  })

  test("a stop's action the server rejected says its sentence on that stop, not on the route, until dismissed", async () => {
    const device = await shown(active())
    device.door.always("POST /driver/commands", rejecting("The stop is already decided"))
    await press(stop(1), "Complete")
    await located(device)
    expect(await stop(1).findByRole("alert")).toHaveTextContent("The stop is already decided")
    expect(header().queryByText("The stop is already decided")).toBeNull()
    expect(stop(2).queryByText("The stop is already decided")).toBeNull()
    await press(stop(1), "Dismiss")
    expect(screen.queryByText("The stop is already decided")).toBeNull()
  })

  test("on another driver's session the stops are still offered: the server decides", async () => {
    const device = await shown(active({ session: session({ driverId: OTHER_DRIVER }) }))
    await press(stop(1), "Complete")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["complete-pickup", { pickupId: pickupId(1), ...HERE }]]))
  })
})
