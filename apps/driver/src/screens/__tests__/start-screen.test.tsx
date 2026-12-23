// The start screen (#145, ADR-0014), on a phone of the test's own: the routes
// there is something to drive on, the one underway first, what the phone has
// to say of the server, and what stands there while there is no day to show.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native"
import { router } from "expo-router"

import { whoOf } from "@waste/client/auth"
import { driverMe, json, offline, pickupId, problem, route, routeDetail, ROUTE_ID, settle } from "@waste/driver-app/testing/driver-fixtures"

import { renderOnPhone, SIGNED_IN, testPhone, type TestPhone } from "../../testing/render-phone"
import { TYPE } from "../../ui/theme"
import { StartScreen } from "../start-screen"

jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() } }))

const SECOND_ID = "01950000-0000-7000-8000-000000000002"

const shown = async (device: TestPhone = testPhone()) => {
  await renderOnPhone(<StartScreen />, device)
  await screen.findByRole("button", { name: "Refresh" })
  return device
}
const button = (name: string | RegExp) => screen.getByRole("button", { name })
const press = (name: string | RegExp) => fireEvent.press(button(name))
const card = (label: string) => within(button(`Route ${label}`))
const note = (device: TestPhone) => act(() => device.app.tap({ kind: "add-note", routeId: ROUTE_ID, body: { pickupId: pickupId(1), note: "Gate code 4711" } }))

beforeEach(() => jest.mocked(router.push).mockClear())

describe("the start screen", () => {
  test("says it is loading until the routes have been read, then names the driver", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next("GET /driver/me", () => new Promise<Response>((resolve) => (answer = resolve)))
    await renderOnPhone(<StartScreen />, device)
    await waitFor(() => expect(device.door.calls.map((call) => `${call.method} ${call.path}`)).toContain("GET /driver/me"))
    expect(button("Loading your routes")).toBeBusy()
    answer(json(driverMe()))
    expect(await screen.findByRole("button", { name: "Route RC-1042" })).toBeOnTheScreen()
    expect(screen.getByText("Mads Jensen")).toBeOnTheScreen()
  })

  test("the route underway comes first, with how far it has come, and Continue route opens it", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => json(driverMe({ routes: [route(), route({ id: SECOND_ID, label: "RC-2001", number: 2001, status: "active", progress: { planned: 1, completed: 2, skipped: 0, failed: 0, total: 3, fraction: 0.66 } })] })))
    device.door.always(`GET /driver/routes/${SECOND_ID}`, () => json(routeDetail({ id: SECOND_ID, status: "active" })))
    await shown(device)
    expect(screen.getAllByRole("button", { name: /^Route / }).map((node) => node.props.accessibilityLabel as string)).toEqual(["Route RC-2001", "Route RC-1042"])
    expect(card("RC-2001").getByText("You are on")).toBeOnTheScreen()
    expect(card("RC-2001").getByText("2 of 3 stops done")).toBeOnTheScreen()
    expect(card("RC-2001").getByLabelText("Stops done")).toHaveAccessibilityValue({ min: 0, max: 3, now: 2 })
    expect(card("RC-1042").queryByText("You are on")).toBeNull()
    // The number of the one underway is the larger.
    expect(card("RC-2001").getByText("RC-2001")).toHaveStyle({ fontSize: TYPE.address.fontSize })
    expect(card("RC-2001").getByText("2 of 3 stops done")).toHaveStyle({ fontSize: TYPE.label.fontSize })
    expect(card("RC-1042").getByText("RC-1042")).toHaveStyle({ fontSize: TYPE.title.fontSize })
    await press("Continue route")
    expect(router.push).toHaveBeenLastCalledWith({ pathname: "/routes/[id]", params: { id: SECOND_ID } })
    await press("Route RC-1042")
    expect(router.push).toHaveBeenLastCalledWith({ pathname: "/routes/[id]", params: { id: ROUTE_ID } })
  })

  test("with none underway the first is opened from the foot, and an ended one is not listed", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => json(driverMe({ routes: [route({ id: SECOND_ID, label: "RC-2001", status: "completed" }), route()] })))
    await shown(device)
    expect(screen.queryByRole("button", { name: "Route RC-2001" })).toBeNull()
    await press("Open RC-1042")
    expect(router.push).toHaveBeenCalledWith({ pathname: "/routes/[id]", params: { id: ROUTE_ID } })
  })

  test("with no route dispatched says so, and Refresh reads again", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => json(driverMe({ routes: [] })))
    await shown(device)
    expect(screen.getByText("When the office dispatches a route to you, it appears here.")).toBeOnTheScreen()
    device.door.always("GET /driver/me", () => json(driverMe()))
    await press("Refresh")
    expect(await screen.findByRole("button", { name: "Route RC-1042" })).toBeOnTheScreen()
  })

  test("the account is opened from the top", async () => {
    await shown()
    await press("Your account")
    expect(screen.getByRole("header", { name: "Mads Jensen" })).toBeOnTheScreen()
  })
})

describe("what stands in the routes' place", () => {
  test("a login that drives nothing is told so and signs in as someone else", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => problem(403, "This account is not an active driver's login"))
    await renderOnPhone(<StartScreen />, device)
    expect(await screen.findByRole("header", { name: "This login does not drive" })).toBeOnTheScreen()
    expect(screen.getByText(/mads@kystbyen\.test/)).toBeOnTheScreen()
    device.auth.push(() => json({}, 204))
    await press("Sign in as someone else")
    await waitFor(() => expect(device.session.store.getSnapshot().session).toBeNull())
  })

  test("a first read that found no server says so, and Try again reads again", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", offline)
    await renderOnPhone(<StartScreen />, device)
    expect(await screen.findByRole("header", { name: "Can’t reach the server" })).toBeOnTheScreen()
    device.door.always("GET /driver/me", () => json(driverMe()))
    await press("Try again")
    expect(await screen.findByRole("button", { name: "Route RC-1042" })).toBeOnTheScreen()
  })
})

describe("what the phone has to say", () => {
  test("a server out of reach stands over the routes, with what waits kept on the phone", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", offline)
    await note(device)
    expect(await screen.findByText("No connection")).toBeOnTheScreen()
    expect(screen.getByText("1 action saved on this phone")).toBeOnTheScreen()
    expect(button("Route RC-1042")).toBeOnTheScreen()
  })

  test("a batch the server refused whole is said, and discarded only once confirmed", async () => {
    const device = await shown()
    device.door.always("POST /driver/commands", () => problem(422, "The batch is not one this door takes"))
    await note(device)
    expect(await screen.findByText("1 action not accepted")).toBeOnTheScreen()
    expect(screen.getByText("The batch is not one this door takes")).toBeOnTheScreen()
    await press("See it")
    expect(screen.getByRole("header", { name: "Discard this action?" })).toBeOnTheScreen()
    // What would never be sent is named.
    expect(within(screen.getByLabelText("Actions")).getByText("RC-1042")).toBeOnTheScreen()
    await press("Keep it")
    expect(device.queue.rows()).toHaveLength(1)
    await press("See it")
    await press("Discard")
    await waitFor(() => expect(device.queue.rows()).toHaveLength(0))
    await waitFor(() => expect(screen.queryByText("1 action not accepted")).toBeNull())
  })

  test("routes the phone kept say when the server gave them", async () => {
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
    expect(await screen.findByTestId("offline-copy")).toHaveTextContent(/Your routes as of 09:00/)
    expect(button("Route RC-1042")).toBeOnTheScreen()
  })

  test("counts a message not sent yet among what the phone has saved, and says what became of one refused until it is dismissed", async () => {
    const device = testPhone()
    await shown(device)
    device.door.always("GET /driver/me", offline)
    device.door.always(`POST /driver/routes/${ROUTE_ID}/messages`, offline)
    await act(() => device.phone.messages.send({ id: ROUTE_ID, label: "RC-1042" }, "Gate is locked"))
    await press("Refresh")
    expect(await screen.findByText("1 message saved on this phone")).toBeOnTheScreen()

    device.door.always("GET /driver/me", () => json(driverMe({ routes: [] })))
    device.door.always(`POST /driver/routes/${ROUTE_ID}/messages`, () => problem(404, "No such route"))
    await press("Retry")
    const alert = await screen.findByRole("alert")
    expect(within(alert).getByText("Message about RC-1042 not sent: No such route")).toBeOnTheScreen()
    expect(within(alert).getByText("Gate is locked")).toBeOnTheScreen()
    await press("Dismiss")
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    expect(device.words.rows()).toEqual([])
  })
})
