// A route's messages with the office (O24 of #290, ADR-0014), on a phone of
// the test's own: the thread read when it shows, every 30 s and after a send;
// a send under an id minted with the phone's randomness and kept while its
// text is; and a phone whose token ran out with no signal, which reads as a
// server out of reach until a refresh lands.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native"
import { Keyboard } from "react-native"

import type { RouteMessage } from "@waste/contracts/route-messages"
import { mintMessageId } from "@waste/driver-app/route-messages"
import { json, NOW, offline, problem, PROJECT_ID, ROUTE_ID } from "@waste/driver-app/testing/driver-fixtures"

import { renderOnPhone, SIGNED_IN, testPhone, type TestPhone } from "../../testing/render-phone"
import { DriverRouteMessages, useRouteThread } from "../route-messages"

jest.mock("expo-crypto", () => ({ getRandomValues: (bytes: Uint8Array) => bytes.fill(7), randomUUID: () => "00000000-0000-4000-8000-000000000000" }))

const THREAD = `/driver/routes/${ROUTE_ID}/messages`

const message = (n: number, overrides: Partial<RouteMessage> = {}): RouteMessage => ({
  id: `01950000-0000-7000-8000-0000000006${String(n).padStart(2, "0")}`,
  projectId: PROJECT_ID,
  routeId: ROUTE_ID,
  author: "office",
  sentBy: "01950000-0000-7000-8000-000000000701",
  senderName: "Line Holm",
  driverId: null,
  body: `Message ${n}`,
  recordedAt: "2027-01-15T07:30:00.000Z",
  ...overrides,
})

/** The id a send minted at this instant carries: the phone's randomness, which the test's expo-crypto fills with sevens. */
const idAt = (now: number) => mintMessageId(now, (bytes) => bytes.fill(7))

const reads = (device: TestPhone) => device.door.calls.filter((call) => call.method === "GET" && call.path === THREAD).length
const sends = (device: TestPhone) => device.door.calls.filter((call) => call.method === "POST" && call.path === THREAD).map((call) => call.body)

/** The thread as the route's screen shows it. */
const Thread = () => <DriverRouteMessages routeId={ROUTE_ID} timeZone="Europe/Copenhagen" thread={useRouteThread(ROUTE_ID)} />

const shown = async (device: TestPhone = testPhone()) => {
  await device.session.open()
  await renderOnPhone(<Thread />, device)
  return device
}

const box = () => screen.getByLabelText("Message to the office")
const sendButton = () => screen.getByRole("button", { name: "Send to the office" })

let clock: jest.SpiedFunction<typeof Date.now>
beforeEach(() => {
  clock = jest.spyOn(Date, "now").mockReturnValue(NOW)
})
afterEach(() => {
  clock.mockRestore()
  jest.useRealTimers()
})

describe("a route's messages", () => {
  test("says it is reading, then shows the thread oldest first, each by its author and on the project's clock", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next(`GET ${THREAD}`, () => new Promise<Response>((resolve) => (answer = resolve)))
    await shown(device)
    expect(screen.getByText("Reading the messages…")).toBeOnTheScreen()
    answer(json([message(1), message(2, { author: "driver", senderName: "Mads Jensen", driverId: "01950000-0000-7000-8000-0000000000d1", recordedAt: "2027-01-15T07:45:00.000Z" })]))

    const thread = within(await screen.findByLabelText("Messages"))
    expect(screen.queryByText("Reading the messages…")).toBeNull()
    expect(within(thread.getByTestId(`message-${message(1).id}`)).getByText("Office · Line Holm")).toBeOnTheScreen()
    expect(within(thread.getByTestId(`message-${message(1).id}`)).getByText("15 Jan, 08:30")).toBeOnTheScreen()
    expect(within(thread.getByTestId(`message-${message(2).id}`)).getByText("You")).toBeOnTheScreen()
    expect(within(thread.getByTestId(`message-${message(2).id}`)).getByText("15 Jan, 08:45")).toBeOnTheScreen()
    expect(thread.getAllByText(/^Message \d$/).map((node) => node.props.children as string)).toEqual(["Message 1", "Message 2"])
  })

  test("an empty thread says so", async () => {
    const device = testPhone()
    device.door.always(`GET ${THREAD}`, () => json([]))
    await shown(device)
    expect(await screen.findByText("No message yet.")).toBeOnTheScreen()
    expect(screen.queryByLabelText("Messages")).toBeNull()
  })

  test("a thread that cannot be read says the server's sentence", async () => {
    const device = testPhone()
    device.door.always(`GET ${THREAD}`, () => problem(404, "Route not found"))
    await shown(device)
    expect(await screen.findByRole("alert")).toHaveTextContent("Route not found")
    expect(screen.queryByText("Reading the messages…")).toBeNull()
  })

  test("reads the thread again every 30 seconds while it shows", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] })
    const device = testPhone()
    device.door.always(`GET ${THREAD}`, () => json([]))
    await shown(device)
    await waitFor(() => expect(reads(device)).toBe(1))
    device.door.always(`GET ${THREAD}`, () => json([message(1)]))
    await act(async () => {
      jest.advanceTimersByTime(29_000)
    })
    expect(reads(device)).toBe(1)
    await act(async () => {
      jest.advanceTimersByTime(1_000)
    })
    await waitFor(() => expect(reads(device)).toBe(2))
    expect(await screen.findByText("Message 1")).toBeOnTheScreen()
  })

  test("Send is offered only for something to say, within the length a message takes", async () => {
    const device = testPhone()
    device.door.always(`GET ${THREAD}`, () => json([]))
    await shown(device)
    expect(sendButton()).toBeDisabled()
    await fireEvent.changeText(box(), "   ")
    expect(sendButton()).toBeDisabled()
    await fireEvent.changeText(box(), "x".repeat(1001))
    expect(sendButton()).toBeDisabled()
    await fireEvent.changeText(box(), "x".repeat(1000))
    expect(sendButton()).toBeEnabled()
    expect(screen.getByPlaceholderText("Write to the office")).toBeOnTheScreen()
  })

  test("sends the trimmed text under an id minted on the phone, clears the box, lets the keyboard go and reads the thread again", async () => {
    const dismissed = jest.spyOn(Keyboard, "dismiss")
    const device = testPhone()
    device.door.always(`GET ${THREAD}`, () => json([]))
    device.door.always(`POST ${THREAD}`, ({ body }) => json(message(9, { author: "driver", body: (body as { body: string }).body }), 201))
    await shown(device)
    await screen.findByText("No message yet.")
    device.door.always(`GET ${THREAD}`, () => json([message(9, { author: "driver", body: "Gate is locked" })]))
    await fireEvent.changeText(box(), "  Gate is locked ")
    await fireEvent.press(sendButton())
    expect(await screen.findByText("Gate is locked")).toBeOnTheScreen()
    expect(sends(device)).toEqual([{ id: idAt(NOW), body: "Gate is locked" }])
    expect(box()).toHaveDisplayValue("")
    expect(dismissed).toHaveBeenCalledTimes(1)
    expect(reads(device)).toBe(2)
    dismissed.mockRestore()
  })

  test("a send refused says so and keeps the text; tried again it is the same message, and changed it is a new one", async () => {
    const device = testPhone()
    device.door.always(`GET ${THREAD}`, () => json([]))
    device.door.always(`POST ${THREAD}`, () => problem(409, "The route has ended"))
    await shown(device)
    await screen.findByText("No message yet.")
    await fireEvent.changeText(box(), "Running late")
    await fireEvent.press(sendButton())
    expect(await screen.findByRole("alert")).toHaveTextContent("Not sent: The route has ended")
    expect(box()).toHaveDisplayValue("Running late")

    clock.mockReturnValue(NOW + 60_000)
    await fireEvent.press(sendButton())
    await waitFor(() => expect(sends(device)).toHaveLength(2))
    await fireEvent.changeText(box(), "Running very late")
    await fireEvent.press(sendButton())
    await waitFor(() => expect(sends(device)).toHaveLength(3))
    expect(sends(device)).toEqual([
      { id: idAt(NOW), body: "Running late" },
      { id: idAt(NOW), body: "Running late" },
      { id: idAt(NOW + 60_000), body: "Running very late" },
    ])
  })

  test("a send with no signal says the server was not reached, and is not kept to send later", async () => {
    const device = testPhone()
    device.door.always(`GET ${THREAD}`, () => json([]))
    await shown(device)
    await screen.findByText("No message yet.")
    device.door.always(`POST ${THREAD}`, offline)
    await fireEvent.changeText(box(), "Running late")
    await fireEvent.press(sendButton())
    expect(await screen.findByRole("alert")).toHaveTextContent("Not sent: The API could not be reached")
    expect(box()).toHaveDisplayValue("Running late")
    expect(sendButton()).toBeEnabled()
    expect(device.queue.rows()).toEqual([])
  })

  test("a token run out with no signal reads as the server out of reach, sends nothing, and the thread is read once a refresh lands", async () => {
    const device = testPhone({ kept: { ...SIGNED_IN, expiresAt: NOW - 1 } })
    device.door.always(`GET ${THREAD}`, () => json([message(1)]))
    await shown(device)
    expect(await screen.findByRole("alert")).toHaveTextContent("The API could not be reached")
    await fireEvent.changeText(box(), "Running late")
    await fireEvent.press(sendButton())
    expect(await screen.findByText("Not sent: The API could not be reached")).toBeOnTheScreen()
    expect(reads(device)).toBe(0)
    expect(sends(device)).toEqual([])

    device.auth.push(() => json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600, user: { id: "user-1", email: "mads@kystbyen.test" } }))
    await act(() => device.session.refreshIfDue())
    expect(await screen.findByText("Message 1")).toBeOnTheScreen()
    expect(screen.queryByRole("alert")).toBeNull()
  })
})
