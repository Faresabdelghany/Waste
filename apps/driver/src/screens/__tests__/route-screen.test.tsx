// The route screen (#145, ADR-0014), on a phone of the test's own, as a
// driver works it: the route read from the fake door through the real
// controller, one thing on the card at a time, every action pressed, its page
// filled, and the command the door received read back — kind and body, the
// position the fake geolocation gives a located one included. What a press
// moves on at once, and what takes it back: Complete and its Undo, a refusal
// that opens the stop again, an outcome that waits with no signal. And the
// route around the stops: its start, its list, its options, an unload on the
// way, a pause, and its end.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native"
import { AppState, BackHandler, Linking, type AppStateStatus } from "react-native"
import { router, useLocalSearchParams } from "expo-router"

import { whoOf } from "@waste/client/auth"
import type { DriverRouteDetail } from "@waste/contracts/driver-commands"
import type { ActivePlan } from "@waste/contracts/plans"
import type { RouteMessage } from "@waste/contracts/route-messages"
import type { Session } from "@waste/contracts/sessions"
import type { QueueEntry } from "@waste/driver-app/command-queue"
import type { ProofBytes } from "@waste/driver-app/commands"
import { mapsHref, routeMapsHref, withTaps } from "@waste/driver-app/route-view"
import { ENDING_NOTE } from "@waste/driver-app/stop-view"
import { commandsOf, DRIVER_ID, driverMe, FRACTION_ID, json, objectKey, offline, outcomes, pickup, pickupId, PROJECT_ID, routeDetail, ROUTE_ID, settle, STATION_ID, TRAILER_ID, VEHICLE_ID, type DoorCall } from "@waste/driver-app/testing/driver-fixtures"

import RouteRoute from "../../app/routes/[id]"
import { buzzDone, buzzRefused } from "../../device/haptics"
import { proofOf } from "../../device/photo-tools"
import { renderOnPhone, SIGNED_IN, testPhone, type TestPhone } from "../../testing/render-phone"
import { DriverRouteScreen, SENDING_AFTER_MS } from "../route-screen"

jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) }, useLocalSearchParams: jest.fn(() => ({ id: "01950000-0000-7000-8000-000000000001" })) }))
jest.mock("../../device/photo-tools", () => ({ proofOf: jest.fn() }))
jest.mock("../../device/haptics", () => ({ buzzDone: jest.fn(), buzzRefused: jest.fn() }))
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

/** What the door has taken, which its next read of the route shows. */
let taken: { command: QueueEntry["command"] }[] = []
const accepting = ({ body }: DoorCall) => {
  taken.push(...(commandsOf(body) as QueueEntry["command"][]).map((command) => ({ command })))
  return outcomes(commandsOf(body))
}

/** The route screen on a phone of the test's own, its route read as `detail` and its thread empty, once the route is shown. */
async function shown(detail: DriverRouteDetail = active(), device: TestPhone = testPhone()) {
  taken = []
  const has = (kind: string) => taken.some(({ command }) => command.kind === kind)
  device.door.always(`GET ${ROUTE}`, () => json({ ...withTaps(detail, taken), ...(has("start-route") ? { status: "active", session: session() } : {}), ...(has("end-route") ? { status: "completed" } : {}) }))
  device.door.always("POST /driver/commands", accepting)
  device.door.always(`GET ${ROUTE}/messages`, () => json([]))
  device.door.always("POST /driver/uploads", uploaded)
  await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
  // The route's own name, on its pill or its card.
  await screen.findByText("RC-1042")
  return device
}

const stop = (n: number) => within(screen.getByLabelText(`Stop ${n}`))
const at = (n: number) => expect(screen.getByLabelText(`Stop ${n}`)).toBeOnTheScreen()
/** A page by its title. */
const page = (title: string) => within(screen.getAllByLabelText(title).at(-1)!)
const heading = (name: string) => screen.getByRole("header", { name })

/** Every command the door was sent, in order across its batches, as kind and body. */
const sent = (device: TestPhone) => device.door.batches().flat().map((command) => [command.kind, command.body])

/** Answers the position lookups the located taps made, one by one as each is asked. */
async function located(device: TestPhone, lookups = 1) {
  for (let answered = 0; answered < lookups; answered += 1) {
    await waitFor(() => expect(device.position.asked.length).toBeGreaterThan(0))
    await act(async () => device.position.answer())
  }
}

const button = (name: string | RegExp) => screen.getByRole("button", { name })
const gone = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).toBeNull()
const press = (name: string | RegExp) => fireEvent.press(button(name))
const names = (scope: { getAllByRole: typeof screen.getAllByRole }) => scope.getAllByRole("button").map((node) => node.props.accessibilityLabel as string)

const choose = (name: string) => fireEvent.press(screen.getByRole("radio", { name }))
/** Types a number on the pad. */
const digits = async (number: string) => {
  for (const digit of number) await press(digit)
}
/** Takes a photo on the page the button opens, and confirms it. */
const photograph = async (open: string, confirm: string) => {
  await press(open)
  await waitFor(() => expect(button("Take the photo")).toBeEnabled())
  await press("Take the photo")
  await waitFor(() => expect(button(confirm)).toBeEnabled())
  await press(confirm)
}
const slide = () => button("Slide to end route")
const drag = async (to: number) => {
  await fireEvent(slide(), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 74 } } })
  await fireEvent(slide(), "responderGrant", { nativeEvent: { pageX: 40 } })
  await fireEvent(slide(), "responderMove", { nativeEvent: { pageX: to } })
  await fireEvent(slide(), "responderRelease", { nativeEvent: { pageX: to } })
}

/** Completes the stop on screen, and sees the Undo. */
const complete = async (number: number) => {
  await press("Complete")
  await screen.findByText(`Stop ${number} completed`)
}
/** Lets the held Complete go, as leaving the app does. */
const sendNow = (device: TestPhone) => act(async () => device.app.sendHeld())

const openStop = async (name: RegExp) => {
  await press("All stops")
  await press(name)
}

const fitted = jest.mocked(proofOf)
let opened: jest.SpiedFunction<typeof Linking.openURL>

beforeEach(() => {
  mockStopPhotos = false
  fitted.mockReset().mockResolvedValue(JPEG)
  jest.mocked(buzzDone).mockClear()
  jest.mocked(buzzRefused).mockClear()
  opened = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
  jest.mocked(router.back).mockClear()
  jest.mocked(router.replace).mockClear()
  jest.mocked(router.canGoBack).mockReturnValue(true)
})
afterEach(() => opened.mockRestore())

describe("reading the route", () => {
  test("says it is loading the route, then shows the first stop to do", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next(`GET ${ROUTE}`, () => new Promise<Response>((resolve) => (answer = resolve)))
    device.door.always(`GET ${ROUTE}`, () => json(active()))
    device.door.always(`GET ${ROUTE}/messages`, () => json([]))
    await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
    expect(await screen.findByText("Loading the route")).toBeOnTheScreen()
    answer(json(active()))

    expect(await screen.findByRole("header", { name: "Strandvejen 1" })).toBeOnTheScreen()
    expect(screen.queryByText("Loading the route")).toBeNull()
    expect(stop(1).getByText("Stop 1 of 3")).toBeOnTheScreen()
    expect(stop(1).getByText("2100 København Ø")).toBeOnTheScreen()
    expect(stop(1).getByText("Residual")).toBeOnTheScreen()
    expect(stop(1).getByText("BIN-91001")).toBeOnTheScreen()
    expect(button("RC-1042, 0 of 3 done")).toBeOnTheScreen()
  })

  test("a route not read for want of a server says so", async () => {
    const device = testPhone()
    // The route's read fails after the start screen's lands, which would say the server is back.
    device.door.always(`GET ${ROUTE}`, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      return offline()
    })
    await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
    expect(await screen.findByText("The route could not be read yet.")).toBeOnTheScreen()
  })

  test("a route the door no longer answers for shows the door's sentence and nothing of it", async () => {
    const device = testPhone()
    device.door.always(`GET ${ROUTE}`, () => new Response(JSON.stringify({ type: "about:blank", title: "Not found", status: 404, detail: "This route is no longer yours to drive" }), { status: 404, headers: { "content-type": "application/problem+json" } }))
    await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
    expect(await screen.findByText("This route is no longer yours to drive")).toBeOnTheScreen()
    gone("All stops")
    await press("Your routes")
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  test("is read when shown, and no longer once it is gone", async () => {
    const device = await shown()
    const reads = () => device.door.calls.filter((call) => call.method === "GET" && call.path === ROUTE).length
    const before = reads()
    await act(() => device.app.refresh())
    expect(reads()).toBe(before + 1)
    await screen.unmount()
    await act(() => device.app.refresh())
    expect(reads()).toBe(before + 1)
  })

  test("its route of the app reads the id it was opened with, and Back goes the way the driver came or to the start screen", async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: ROUTE_ID })
    const device = testPhone()
    device.door.always(`GET ${ROUTE}`, () => json(active()))
    device.door.always(`GET ${ROUTE}/messages`, () => json([]))
    await renderOnPhone(<RouteRoute />, device)
    await screen.findByLabelText("Stop 1")
    await press("Back to your routes")
    expect(router.back).toHaveBeenCalledTimes(1)
    jest.mocked(router.canGoBack).mockReturnValue(false)
    await press("Back to your routes")
    expect(router.replace).toHaveBeenCalledWith("/")
  })

  test("a route the phone kept says when the server gave it, on the project's clock", async () => {
    const device = await shown()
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
    expect(await screen.findByTestId("offline-copy")).toHaveTextContent(/No connection.*This route as of 09:00/)
    at(1)
  })
})

describe("the stop", () => {
  test("offers Directions, Arrived, Add and Not done, and Complete", async () => {
    await shown()
    expect(names(stop(1))).toEqual(["Directions", "Arrived", "Add details", "Not done"])
    expect(button("Complete")).toBeEnabled()
  })

  test("Directions hands the stop's own point to Maps; a property not yet geocoded has none", async () => {
    await shown(active({ pickups: [pickup(1), pickup(2, { location: null })] }))
    await press("Directions")
    expect(opened).toHaveBeenLastCalledWith(mapsHref(pickup(1).location))
    await openStop(/^2\. /)
    gone("Directions")
  })

  test("Arrived records the arrival where the phone is, and shows as pressed at once", async () => {
    const device = await shown()
    await press("Arrived")
    await waitFor(() => expect(button("Arrived")).toBeDisabled())
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["arrive", { pickupId: pickupId(1), ...HERE }]]))
    expect(button("Complete")).toBeEnabled()
  })

  test("says the place's instructions in full with a number to call, its tank, and a container found overflowing first", async () => {
    await shown(active({ pickups: [pickup(1, { fill: "overflowing", driverInstructions: "Gate code 4711\nCall 20 30 40 50", tank: { kind: "septic-tank", volumeLitres: 3000, outlet: "soakaway" } }), pickup(2, { driverInstructions: "" })] }))
    expect(within(screen.getByLabelText("Driver instructions")).getByText("Gate code 4711\nCall 20 30 40 50")).toBeOnTheScreen()
    await press("Call 20304050")
    expect(opened).toHaveBeenLastCalledWith("tel:20304050")
    expect(within(screen.getByLabelText("Tank")).getByText("Septic tank, 3000 L. Outlet to a soakaway.")).toBeOnTheScreen()
    expect(stop(1).getByText("Overflowing")).toBeOnTheScreen()
    await openStop(/^2\. /)
    expect(screen.queryByLabelText("Driver instructions")).toBeNull()
  })

  test("says the office's note for the visit, with a number to call, and only while the stop is to be done", async () => {
    await shown(active({ pickups: [pickup(1, { service: "repair", note: "Lid hinge is broken. Call 20 30 40 50" }), pickup(2, { note: null }), pickup(3, { status: "skipped", reason: "inaccessible", note: "Moved to RC-2001" })] }))
    expect(within(screen.getByLabelText("Note from the office")).getByText("Lid hinge is broken. Call 20 30 40 50")).toBeOnTheScreen()
    await press("Call 20304050")
    expect(opened).toHaveBeenLastCalledWith("tel:20304050")
    await openStop(/^2\. /)
    expect(screen.queryByLabelText("Note from the office")).toBeNull()
    await press("All stops")
    await press("1 finished stop")
    await press(/^3\. /)
    expect(screen.getByLabelText("Stop 3")).toBeOnTheScreen()
    expect(screen.queryByLabelText("Note from the office")).toBeNull()
  })

  test("a job more than a collection says what is brought and what is taken away", async () => {
    await shown(active({ pickups: [pickup(1, { service: "swap", replacementContainerLabel: "BIN-92000" })] }))
    const job = within(screen.getByLabelText("Job"))
    expect(job.getByRole("header", { name: "Swap the container" })).toBeOnTheScreen()
    expect(job.getByText("BIN-92000")).toBeOnTheScreen()
    expect(job.getByText("BIN-91001")).toBeOnTheScreen()
    // The card says it all: no chip beside it.
    expect(stop(1).queryByText("Residual")).toBeNull()
  })

  test("a bulky collection counts its items, and says there is no container", async () => {
    await shown(active({ pickups: [pickup(1, { service: "bulky", containerId: null, containerLabel: null, containerSize: null, bulkyItems: [{ description: "sofa", quantity: 1 }, { description: "mattresses", quantity: 2 }] })] }))
    const job = within(screen.getByLabelText("Job"))
    for (const line of ["No container at this stop", "1 sofa", "2 mattresses"]) expect(job.getByText(line)).toBeOnTheScreen()
  })
})

describe("Complete and its Undo", () => {
  test("moves on to the next stop at once and counts the stop, sending nothing while it can be taken back", async () => {
    const device = await shown()
    await complete(1)
    at(2)
    expect(buzzDone).toHaveBeenCalledTimes(1)
    expect(button("RC-1042, 1 of 3 done")).toBeOnTheScreen()
    expect(button("Undo, stop 1 opens again")).toBeEnabled()
    await located(device)
    await act(() => settle())
    expect(device.door.batches()).toEqual([])

    await sendNow(device)
    await waitFor(() => expect(sent(device)).toEqual([["complete-pickup", { pickupId: pickupId(1), ...HERE }]]))
    gone(/^Undo/)
    at(2)
  })

  test("Undo opens the stop again, and nothing of it is sent", async () => {
    const device = await shown()
    await openStop(/^3\. /)
    await complete(3)
    at(1)
    await press("Undo, stop 3 opens again")
    // The stop it was, not the next in order.
    at(3)
    expect(button("Complete")).toBeEnabled()
    expect(button("RC-1042, 0 of 3 done")).toBeOnTheScreen()
    await located(device)
    await act(() => settle())
    expect(device.door.batches()).toEqual([])
    expect(device.queue.rows()).toEqual([])
    // Its place takes no press for a moment, for a thumb already on its way.
    expect(screen.getByTestId("undo-shield")).toBeOnTheScreen()
    await waitFor(() => expect(screen.queryByTestId("undo-shield")).toBeNull())
  })

  test("a double tap closes one stop: Complete takes no press for the first second, then the next Complete sends the first", async () => {
    const device = await shown()
    await complete(1)
    expect(button("Complete")).toBeDisabled()
    await press("Complete")
    at(2)
    await waitFor(() => expect(button("Complete")).toBeEnabled(), { timeout: 2_000 })
    await complete(2)
    await located(device, 2)
    await waitFor(() => expect(sent(device)).toEqual([["complete-pickup", { pickupId: pickupId(1), ...HERE }]]))
    at(3)
  })

  test("Directions, and the phone going to another app, send it straight away", async () => {
    const listening = jest.mocked(AppState.addEventListener)
    listening.mockClear()
    const device = await shown()
    const phoneGoes = (state: AppStateStatus) => act(async () => listening.mock.calls.forEach(([type, tell]) => type === "change" && (tell as (state: AppStateStatus) => void)(state)))
    await complete(1)
    await press("Directions")
    gone(/^Undo/)
    expect(opened).toHaveBeenLastCalledWith(mapsHref(pickup(2).location))
    await located(device)
    await waitFor(() => expect(sent(device)).toHaveLength(1))

    await waitFor(() => expect(button("Complete")).toBeEnabled())
    await complete(2)
    // A glance at the notifications is not leaving.
    await phoneGoes("inactive")
    expect(button(/^Undo/)).toBeOnTheScreen()
    await phoneGoes("background")
    gone(/^Undo/)
  })

  test("with no signal the stop stays closed and says it is sending, the next one at hand", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", offline)
    await complete(1)
    await sendNow(device)
    await located(device)
    expect(await screen.findByText("No connection")).toBeOnTheScreen()
    expect(screen.getByText("1 action saved on this phone")).toBeOnTheScreen()
    at(2)
    await press("All stops")
    await press("1 finished stop")
    await press(/^1\. /)
    expect(stop(1).getByText("Sending")).toBeOnTheScreen()
    expect(stop(1).getByText("It is saved on this phone. You can add to it once it is sent.")).toBeOnTheScreen()
    expect(stop(1).queryAllByRole("button")).toEqual([])
    expect(button("Directions")).toBeEnabled()
    gone("Complete")
    await press("Go to stop 2")
    at(2)

    device.door.always("POST /driver/commands", accepting)
    await press("Retry")
    await waitFor(() => expect(screen.queryByText("No connection")).toBeNull())
  })

  test("a refusal opens the stop again without moving the driver, and stands on it until it is tried again", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", rejecting("The stop is already decided"))
    await complete(1)
    await sendNow(device)
    await located(device)
    expect(await screen.findByText("Stop 1 was not accepted")).toBeOnTheScreen()
    at(2)
    expect(button("RC-1042, 0 of 3 done")).toBeOnTheScreen()
    await press("See it")
    expect(stop(1).getByRole("alert")).toHaveTextContent("“Complete” not acceptedThe stop is already decided")
    expect(screen.queryByText("Stop 1 was not accepted")).toBeNull()
    await waitFor(() => expect(button("Complete")).toBeEnabled())
    await complete(1)
    await act(async () => device.app.undo())
    expect(screen.queryByText("The stop is already decided")).toBeNull()
  })

  test("a batch refused whole can be discarded, behind a confirm", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", () => new Response(JSON.stringify({ type: "about:blank", title: "Refused", status: 400, detail: "The request body is invalid" }), { status: 400, headers: { "content-type": "application/problem+json" } }))
    await press("Arrived")
    await located(device)
    expect(await screen.findByText("1 action not accepted")).toBeOnTheScreen()
    expect(screen.getByText("The request body is invalid")).toBeOnTheScreen()
    expect(buzzRefused).toHaveBeenCalledTimes(1)
    await press("See it")
    expect(heading("Discard this action?")).toBeOnTheScreen()
    await press("Keep it")
    expect(device.queue.rows()).toHaveLength(1)
    await press("See it")
    await press("Discard")
    await waitFor(() => expect(device.queue.rows()).toEqual([]))
    at(1)
  })

  test("a send that takes its time is said", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", () => new Promise<Response>(() => undefined))
    await press("Arrived")
    await located(device)
    expect(screen.queryByText("Sending stop 1")).toBeNull()
    expect(await screen.findByText("Sending stop 1", {}, { timeout: SENDING_AFTER_MS + 1_000 })).toBeOnTheScreen()
  })
})

describe("a stop not done", () => {
  const NAME = "Stop 1 not done"

  test("asks for Skip or Fail and a reason, neither picked beforehand, and says what they come to", async () => {
    const device = await shown()
    await press("Not done")
    expect(page(NAME).getByText("Choose Skip or Fail, and a reason.")).toBeOnTheScreen()
    expect(button("Close stop 1")).toBeDisabled()
    await choose("Skip")
    expect(button("Close stop 1")).toBeDisabled()
    await choose("Not presented")
    expect(page(NAME).getByText("The stop closes as skipped. No ticket opens.")).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText("Note (optional)"), " Bin not at the kerb ")
    await press("Skip stop 1")
    at(2)
    // No Undo: the form was asked twice.
    gone(/^Undo/)
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["skip-pickup", { pickupId: pickupId(1), reason: "not-presented", note: "Bin not at the kerb", ...HERE }]]))
  })

  test("a failure says its ticket, and a photo taken goes first", async () => {
    const device = await shown()
    await press("Not done")
    await choose("Fail")
    await choose("Contamination")
    expect(page(NAME).getByText("The stop closes as failed. The office gets a high-priority ticket.")).toBeOnTheScreen()
    await photograph("Take photo", "Use photo")
    expect(button("1 photo")).toBeOnTheScreen()
    await press("Fail stop 1")
    await located(device, 2)
    await waitFor(() => expect(sent(device)).toHaveLength(2))
    const [photo, failure] = device.door.batches().flat()
    expect([photo?.kind, photo?.body]).toEqual(["add-photo", { pickupId: pickupId(1), objectKey: objectKey(photo?.id ?? "", "jpg"), ...HERE }])
    expect([failure?.kind, failure?.body]).toEqual(["fail-pickup", { pickupId: pickupId(1), reason: "contamination", ...HERE }])
  })
})

describe("adding to a stop", () => {
  test("a weight and a note go one after the other, each on its tile once given, and Complete at the foot", async () => {
    const device = await shown()
    await press("Add details")
    expect(heading("Add to stop 1")).toBeOnTheScreen()
    gone("Photo")
    await press("Weight")
    expect(button("Record weight")).toBeDisabled()
    await digits("0")
    expect(button("Record weight")).toBeDisabled()
    await digits("35")
    await press("Delete last digit")
    await digits("50")
    await press("Record 350 kg")
    await waitFor(() => expect(button("Weight")).toHaveAccessibilityValue({ text: "350 kg" }))
    await press("Note")
    expect(button("Save note")).toBeDisabled()
    await fireEvent.changeText(screen.getByLabelText("What should the office know?"), " Lid broken ")
    await press("Save note")
    await waitFor(() => expect(button("Note").props.accessibilityValue).toBeDefined())
    await waitFor(() => expect(sent(device)).toEqual([["add-weight", { pickupId: pickupId(1), weightKg: 350 }], ["add-note", { pickupId: pickupId(1), note: "Lid broken" }]]))
    await press("Complete stop 1")
    await screen.findByText("Stop 1 completed")
    at(2)
  })

  test("a fill level shows on its tile once given", async () => {
    const device = await shown(active({ pickups: [pickup(1, { fill: "half" }), pickup(2)] }))
    device.door.always("POST /driver/commands", offline)
    await press("Add details")
    expect(button("Fill level")).toHaveAccessibilityValue({ text: "Half full" })
    await press("Fill level")
    expect(button("Half full")).toBeSelected()
    await press("Three quarters full")
    await waitFor(() => expect(button("Fill level")).toHaveAccessibilityValue({ text: "Three quarters full" }))
  })

  test("a stop with a tank takes its litres; one with no container no fill level", async () => {
    const device = await shown(active({ pickups: [pickup(1, { containerId: null, containerLabel: null, tank: { kind: "holding-tank", volumeLitres: 6000, outlet: "none" } })] }))
    await press("Add details")
    gone("Fill level")
    await press("Volume")
    await digits("5800")
    await press("Record 5800 L")
    await waitFor(() => expect(sent(device)).toEqual([["record-volume", { pickupId: pickupId(1), volumeLitres: 5800 }]]))
  })

  test("a problem asks for a reason and what happened, and leaves the stop open", async () => {
    const device = await shown()
    await press("Add details")
    await press("Report a problem")
    const form = page("Report a problem")
    expect(form.getByText("The stop stays open. The office gets a ticket.")).toBeOnTheScreen()
    await choose("Over capacity")
    expect(form.getByText("Say what happened, so the office can help.")).toBeOnTheScreen()
    expect(button("Send report")).toBeDisabled()
    await fireEvent.changeText(form.getByLabelText("What happened", { exact: true }), " Lid open ")
    await press("Send report")
    // Back at the stop, not at Add.
    expect(button("Complete")).toBeEnabled()
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["report-problem", { pickupId: pickupId(1), reason: "capacity", note: "Lid open", ...HERE }]]))
  })

  test("a photo, where the deployment offers it", async () => {
    mockStopPhotos = true
    const device = await shown()
    await press("Add details")
    await photograph("Photo", "Send photo")
    expect(fitted).toHaveBeenCalledWith({ uri: "file:///taken.jpg", width: 1200, height: 900 })
    await located(device)
    await waitFor(() => expect(sent(device).map(([kind]) => kind)).toEqual(["add-photo"]))
    expect(heading("Add to stop 1")).toBeOnTheScreen()
  })

  test("what is added goes to the stop the card was opened at, whatever the office does to it meanwhile", async () => {
    const device = await shown()
    await press("Add details")
    device.door.always(`GET ${ROUTE}`, () => json(active({ pickups: [pickup(1, { status: "skipped", reason: "removed-by-dispatcher" }), pickup(2), pickup(3)] })))
    await act(() => device.app.refresh())
    expect(heading("Add to stop 1")).toBeOnTheScreen()
    gone("Complete stop 1")
  })
})

describe("a finished stop", () => {
  test("keeps what adds to its record, says who can correct it, and leads back", async () => {
    const device = await shown(active({ pickups: [pickup(1, { status: "failed", reason: "safety" }), pickup(2)], progress: { planned: 1, completed: 0, skipped: 0, failed: 1, total: 2, fraction: 0.5 } }))
    at(2)
    await press("All stops")
    expect(screen.getByRole("header", { name: "1 stop left" })).toBeOnTheScreen()
    await press("1 finished stop")
    await press(/^1\. /)
    expect(stop(1).getByText("The office has a ticket for this stop.")).toBeOnTheScreen()
    expect(names(stop(1))).toEqual(["Directions", "Add details", "Problem"])
    await press("Add details")
    await press("Note")
    await fireEvent.changeText(screen.getByLabelText("What should the office know?"), "Ice on the steps")
    await press("Save note")
    await waitFor(() => expect(sent(device)).toEqual([["add-note", { pickupId: pickupId(1), note: "Ice on the steps" }]]))
    await press("Close")
    await press("Back to stop 2")
    at(2)
  })

  test("skipped, says so and why and no more", async () => {
    await shown(active({ pickups: [pickup(1, { status: "skipped", reason: "not-presented" }), pickup(2)] }))
    await press("All stops")
    await press("1 finished stop")
    await press(/^1\. /)
    for (const line of ["Skipped", "Not presented"]) expect(stop(1).getByText(line)).toBeOnTheScreen()
    expect(screen.queryByText(/Ask the office/)).toBeNull()
  })
})

describe("the route around the stops", () => {
  test("All stops lists what is left in the order driven, with the unload visits and the jobs, and opens one", async () => {
    await shown(active({ pickups: [pickup(1, { sequence: 3, service: "wash" }), pickup(2, { sequence: 1 }), pickup(3, { sequence: 2 })], activePlan: plan([{ afterPickupId: pickupId(3), unloadingStationId: STATION_ID }]) }))
    await press("All stops")
    const list = within(screen.getByLabelText("Stops left"))
    expect(names(list)).toEqual(["1. Strandvejen 2", "2. Strandvejen 3", "Unload at ARC Amager", "3. Strandvejen 1"])
    expect(list.getByRole("button", { name: "1. Strandvejen 2" })).toBeSelected()
    expect(list.getByText("Wash")).toBeOnTheScreen()
    // Its handle closes it.
    await press("Close")
    at(1)
    await press("All stops")
    await press("3. Strandvejen 1")
    expect(stop(3).getByText("Strandvejen 1")).toBeOnTheScreen()
  })

  test("the next stops are handed to Maps, leaving out one just completed, which is sent", async () => {
    const device = await shown()
    await complete(1)
    await press("All stops")
    const href = routeMapsHref(active(), device.app.store.getSnapshot().waiting)
    await press("Open next stops in Maps")
    expect(opened).toHaveBeenLastCalledWith(href)
    expect(href).not.toContain("55.701")
    expect(device.app.store.getSnapshot().undo).toBeNull()
  })

  test("an unload on the way is a step of its own, done once the load is recorded", async () => {
    const device = await shown(active({ pickups: [pickup(1, { status: "completed" }), pickup(2)], activePlan: plan([{ afterPickupId: pickupId(1), unloadingStationId: STATION_ID }]) }))
    const visit = within(screen.getByLabelText("Unload on the way"))
    expect(visit.getByRole("header", { name: "ARC Amager" })).toBeOnTheScreen()
    expect(visit.getByText("The vehicle is full. Empty it here, then go on to stop 2.")).toBeOnTheScreen()
    await press("Directions")
    expect(opened).toHaveBeenLastCalledWith(mapsHref(driverMe().unloadingStations[0]?.location ?? null))
    device.door.always("POST /driver/commands", offline)
    await press("Record unload")
    expect(button("Unloading station")).toHaveAccessibilityValue({ text: "ARC Amager, planned" })
    await press("Net, empty")
    await digits("4200")
    await press("Save weight")
    await press("Record 4200 kg")
    expect(await screen.findByText("Unload saved on this phone. It is recorded as soon as the server answers.")).toBeOnTheScreen()
    at(2)
    await located(device)
    expect(device.queue.rows().map((row) => row.command.body)).toEqual([{ unloadingStationId: STATION_ID, wasteFractionId: FRACTION_ID, netKg: 4200, ...HERE }])
  })

  test("Route options name the day and the vehicle, say the position is shared, and report a problem on the route", async () => {
    const device = await shown()
    await press("Route options")
    expect(heading("RC-1042")).toBeOnTheScreen()
    expect(screen.getByText("Friday 15 January, WH-24")).toBeOnTheScreen()
    expect(screen.getByText("The office sees your position while this route runs, also when the app is not on screen.")).toBeOnTheScreen()
    for (const name of ["Open next stops in Maps", "Messages with the office", "Record unload", "Pause route", "End route"]) expect(button(name)).toBeEnabled()
    await press("Report a problem")
    const form = page("Report a problem")
    expect(form.getByText("The whole route, RC-1042")).toBeOnTheScreen()
    gone("Take photo")
    await choose("Inaccessible")
    await fireEvent.changeText(form.getByLabelText("What happened", { exact: true }), "Flat tyre")
    await press("Send report")
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["report-problem", { reason: "inaccessible", note: "Flat tyre", ...HERE }]]))
    expect(await screen.findByText("Problem reported to the office.")).toBeOnTheScreen()
    // Said until the driver goes on.
    await complete(1)
    expect(screen.queryByText("Problem reported to the office.")).toBeNull()
  })

  test.each([
    ["another driver's session", active({ session: session({ driverId: OTHER_DRIVER }) })],
    ["no session", active({ session: null })],
  ])("with %s the options say nothing of the position, and the stops are still offered: the server decides", async (_case, detail) => {
    await shown(detail)
    expect(button("Complete")).toBeEnabled()
    await press("Route options")
    expect(screen.queryByText(/The office sees your position/)).toBeNull()
  })

  test("Pause goes after a held Complete; a paused route says since when, offers no stop, and continues", async () => {
    const device = await shown()
    await complete(1)
    device.door.always(`GET ${ROUTE}`, () => json(active({ session: session({ pausedAt: "2027-01-15T07:30:00.000Z" }) })))
    await press("Route options")
    await press("Pause route")
    gone(/^Undo/)
    await located(device)
    await waitFor(() => expect(sent(device).map(([kind]) => kind)).toEqual(["complete-pickup", "pause"]))
    expect(heading("Route paused")).toBeOnTheScreen()
    expect(await screen.findByText("Since 08:30")).toBeOnTheScreen()
    gone("Complete")
    await waitFor(() => expect(button("Continue route")).toBeEnabled())
    await press("Continue route")
    await waitFor(() => expect(sent(device).at(-1)).toEqual(["resume", {}]))
  })

  test("a refusal of the route's own action is said on the card until dismissed", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", rejecting("The route is already paused"))
    await press("Route options")
    await press("Pause route")
    expect(await screen.findByRole("alert")).toHaveTextContent("“Pause route” not acceptedThe route is already paused")
    await press("Dismiss")
    expect(screen.queryByRole("alert")).toBeNull()
  })

  test("End route with stops still to do says how many it closes and which come next, and takes a slide", async () => {
    const device = await shown()
    await press("Route options")
    await press("End route")
    expect(heading("End this route?")).toBeOnTheScreen()
    expect(screen.getByText("3 stops not done will be marked skipped.")).toBeOnTheScreen()
    expect(screen.getByText("Strandvejen 1")).toBeOnTheScreen()
    // Closing it goes back to the options, which it was opened from.
    await press("Close")
    expect(heading("RC-1042")).toBeOnTheScreen()
    expect(device.queue.rows()).toEqual([])
    await press("End route")
    await drag(340)
    await located(device)
    await waitFor(() => expect(sent(device)).toEqual([["end-route", HERE]]))
    expect(heading("Route ended")).toBeOnTheScreen()
  })

  test("with every stop closed the route ends with a slide, the last Complete sent before it", async () => {
    const pickups = [pickup(1, { status: "skipped", reason: "inaccessible" }), pickup(2)]
    const device = await shown(active({ pickups, progress: { planned: 1, completed: 0, skipped: 1, failed: 0, total: 2, fraction: 0.5 } }))
    await complete(2)
    expect(heading("All stops closed")).toBeOnTheScreen()
    expect(screen.getByText("1 completed, 1 skipped")).toBeOnTheScreen()
    expect(screen.getByLabelText("Not completed")).toBeOnTheScreen()
    expect(slide()).toBeDisabled()
    await waitFor(() => expect(slide()).toBeEnabled(), { timeout: 2_000 })
    await drag(200)
    expect(button(/^Undo/)).toBeOnTheScreen()
    await drag(340)
    gone(/^Undo/)
    await located(device, 2)
    await waitFor(() => expect(sent(device).map(([kind]) => kind)).toEqual(["complete-pickup", "end-route"]))
    expect(heading("Route ended")).toBeOnTheScreen()
    await press("Back to your routes")
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  test("an end waiting on the phone says so, counts the stops left as skipped and offers nothing more", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", offline)
    await act(() => device.app.tap({ kind: "end-route", routeId: ROUTE_ID, body: {} }))
    expect(heading("Route ended")).toBeOnTheScreen()
    expect(screen.getByText(ENDING_NOTE)).toBeOnTheScreen()
    expect(screen.getByText("3 skipped")).toBeOnTheScreen()
    gone("Complete")
    gone("Route options")
  })

  test("a completed route says when it ended and what became of it", async () => {
    await shown(active({ status: "completed", session: null, sessions: [session({ endedAt: "2027-01-15T07:59:00.000Z" })], pickups: [pickup(1, { status: "completed" }), pickup(2, { status: "skipped", reason: "route-ended" })], progress: { planned: 0, completed: 1, skipped: 1, failed: 0, total: 2, fraction: 1 } }))
    expect(heading("Route ended")).toBeOnTheScreen()
    expect(screen.getByText(/08:59/)).toBeOnTheScreen()
    expect(screen.getByText("1 completed")).toBeOnTheScreen()
    expect(screen.queryByText(ENDING_NOTE)).toBeNull()
    gone("Slide to end route")
  })

  test("the system's back closes what the card turned into before it leaves the route", async () => {
    const backs: Parameters<typeof BackHandler.addEventListener>[1][] = []
    const listening = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_event, handler) => {
      backs.push(handler)
      return { remove: () => void backs.splice(backs.indexOf(handler), 1) }
    })
    await shown()
    expect(backs).toEqual([])
    await press("All stops")
    await act(async () => void backs.at(-1)?.({} as never))
    at(1)
    expect(backs).toEqual([])
    listening.mockRestore()
  })
})

describe("a route not begun", () => {
  /** Presses Start route, and answers the position lookup the start carries. */
  const start = async (device: TestPhone) => {
    await press("Start route")
    await located(device)
    await waitFor(() => expect(device.door.batches()).toHaveLength(1))
  }

  test("says what it is, shows its stops, and starts on the planned vehicle with no trailer", async () => {
    const device = await shown(routeDetail())
    expect(screen.getByText("Ready to start")).toBeOnTheScreen()
    expect(screen.getByText("3 stops")).toBeOnTheScreen()
    expect(button("Vehicle")).toHaveAccessibilityValue({ text: "WH-24, planned" })
    expect(button("Trailer")).toHaveAccessibilityValue({ text: "No trailer" })
    await press("See stops")
    expect(heading("3 stops")).toBeOnTheScreen()
    await press("Close")
    await start(device)
    expect(sent(device)).toEqual([["start-route", { vehicleId: VEHICLE_ID, ...HERE }]])
    at(1)
  })

  test("a trailer picked rides with the start; a planned one is picked already, until No trailer is chosen", async () => {
    const device = await shown(routeDetail())
    await press("Trailer")
    expect(screen.getByText("Planned by the office")).toBeOnTheScreen()
    await choose("TR-03")
    await start(device)
    expect(sent(device)).toEqual([["start-route", { vehicleId: VEHICLE_ID, trailerId: TRAILER_ID, ...HERE }]])
    await screen.unmount()

    const planned = await shown(routeDetail({ planned: { ...routeDetail().planned, trailerId: TRAILER_ID } }))
    expect(button("Trailer")).toHaveAccessibilityValue({ text: "TR-03, planned" })
    await press("Trailer")
    await choose("No trailer")
    await start(planned)
    expect(sent(planned)).toEqual([["start-route", { vehicleId: VEHICLE_ID, ...HERE }]])
  })

  test("a route of jobs alone asks for no trailer, unless the office planned one", async () => {
    const jobs = [pickup(1, { service: "deliver" }), pickup(2, { service: "remove" })]
    await shown(routeDetail({ pickups: jobs }))
    expect(button("Vehicle")).toBeOnTheScreen()
    gone("Trailer")
    await screen.unmount()
    await shown(routeDetail({ pickups: jobs, planned: { ...routeDetail().planned, trailerId: TRAILER_ID } }))
    expect(button("Trailer")).toHaveAccessibilityValue({ text: "TR-03, planned" })
  })

  test("a planned vehicle not in the list falls to the first, and another can be picked; no trailers, no Trailer", async () => {
    const OTHER_VEHICLE = "01950000-0000-7000-8000-0000000000e3"
    const device = testPhone()
    device.door.always("GET /driver/me", () =>
      json(
        driverMe({
          vehicles: [
            { id: VEHICLE_ID, kind: "powered-vehicle", requiredLicenceClass: "c", label: "WH-24" },
            { id: OTHER_VEHICLE, kind: "powered-vehicle", requiredLicenceClass: "c", label: "WH-31" },
          ],
        }),
      ),
    )
    await shown(routeDetail({ planned: { ...routeDetail().planned, vehicleId: "01950000-0000-7000-8000-0000000000e9" } }), device)
    expect(button("Vehicle")).toHaveAccessibilityValue({ text: "WH-24" })
    gone("Trailer")
    await press("Vehicle")
    await choose("WH-31")
    await start(device)
    expect(sent(device)).toEqual([["start-route", { vehicleId: OTHER_VEHICLE, ...HERE }]])
  })

  test("with no vehicle to take, Start route is disabled", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => json(driverMe({ vehicles: [] })))
    await shown(routeDetail(), device)
    expect(button("Start route")).toBeDisabled()
  })

  test("where the phone keeps the position from the app the driver is told first, and may start all the same", async () => {
    const settings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined)
    const device = await shown(routeDetail(), testPhone({ positionRefused: true }))
    await press("Start route")
    expect(await screen.findByRole("header", { name: "Turn on position" })).toBeOnTheScreen()
    await press("Open settings")
    expect(settings).toHaveBeenCalledTimes(1)
    expect(device.queue.rows()).toEqual([])
    await press("Not now")
    await located(device)
    await waitFor(() => expect(sent(device).map(([kind]) => kind)).toEqual(["start-route"]))
    settings.mockRestore()
  })

  test("a start the server refused says its sentence on the card, which offers it again", async () => {
    const device = await shown(routeDetail())
    device.door.always("POST /driver/commands", rejecting("Another route of yours is still open"))
    await start(device)
    expect(await screen.findByText("Another route of yours is still open")).toBeOnTheScreen()
    expect(button("Start route")).toBeEnabled()
    await press("Dismiss")
    expect(screen.queryByText("Another route of yours is still open")).toBeNull()
  })

  test("a route the office has yet to make ready offers its stops and no start", async () => {
    await shown(routeDetail({ status: "planned" }))
    expect(screen.getByText("Not ready to drive yet")).toBeOnTheScreen()
    expect(button("See stops")).toBeEnabled()
    gone("Start route")
  })
})

describe("the office's messages", () => {
  const message = (n: number, author: RouteMessage["author"]): RouteMessage => ({ id: `01950000-0000-7000-8000-00000000060${n}`, projectId: PROJECT_ID, routeId: ROUTE_ID, author, sentBy: "01950000-0000-7000-8000-000000000701", senderName: "Line Holm", driverId: null, body: `Message ${n}`, recordedAt: "2027-01-15T07:30:00.000Z" })

  test("one not seen is on the map and counted on its button until its page has been opened", async () => {
    const device = testPhone()
    device.door.always(`GET ${ROUTE}`, () => json(active()))
    device.door.always(`GET ${ROUTE}/messages`, () => json([message(1, "driver"), message(2, "office")]))
    await renderOnPhone(<DriverRouteScreen routeId={ROUTE_ID} />, device)
    expect(await screen.findByRole("button", { name: "Messages with the office, 1 new" })).toBeOnTheScreen()
    expect(screen.getByText("Line, the office")).toBeOnTheScreen()
    await press("Read")
    expect(page("Messages").getByText("Message 2")).toBeOnTheScreen()
    expect(screen.getByLabelText("Write to the office")).toBeOnTheScreen()
    await press("Close")
    expect(button("Messages with the office")).toBeOnTheScreen()
  })
})
