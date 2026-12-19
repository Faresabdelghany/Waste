// The frame around both screens (ADR-0014), on a phone of the test's own:
// what stands in front of the screens, the banner, the header's two buttons.
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native"

import { driverMe, json, offline, pickupId, problem, ROUTE_ID } from "@waste/driver-app/testing/driver-fixtures"

import { renderOnPhone, testPhone } from "../../testing/render-phone"
import { Txt } from "../../ui/kit"
import { DriverFrame } from "../driver-frame"

const framed = (device = testPhone()) =>
  renderOnPhone(
    <DriverFrame>
      <Txt>The screen</Txt>
    </DriverFrame>,
    device,
  )

describe("the Driver App's frame", () => {
  test("says it is loading, then shows the screen under the driver's name", async () => {
    const device = testPhone()
    let answer: (response: Response) => void = () => undefined
    device.door.next("GET /driver/me", () => new Promise<Response>((resolve) => (answer = resolve)))
    await framed(device)
    expect(await screen.findByText("Loading your routes…")).toBeOnTheScreen()
    expect(screen.queryByText("The screen")).toBeNull()
    answer(json(driverMe()))
    expect(await screen.findByText("The screen")).toBeOnTheScreen()
    expect(screen.getByText("Mads Jensen")).toBeOnTheScreen()
    expect(screen.queryByText("Loading your routes…")).toBeNull()
  })

  test("a login the door does not take is told the door's sentence, and shown no screen", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", () => problem(403, "This account is not an active driver's login"))
    await framed(device)
    expect(await screen.findByRole("alert")).toHaveTextContent("This login does not driveThis account is not an active driver's login")
    expect(screen.queryByText("The screen")).toBeNull()
  })

  test("a first read that found no server shows the count of what waits and Retry, which reads again", async () => {
    const device = testPhone()
    device.door.always("GET /driver/me", offline)
    await framed(device)
    expect(await screen.findByText("Can't reach the server · 0 actions waiting")).toBeOnTheScreen()
    expect(screen.queryByText("The screen")).toBeNull()
    device.door.always("GET /driver/me", () => json(driverMe()))
    await fireEvent.press(screen.getByRole("button", { name: "Retry" }))
    expect(await screen.findByText("The screen")).toBeOnTheScreen()
  })

  test("once read, a server out of reach is a banner over the screen, with what waits kept on the phone", async () => {
    const device = testPhone()
    await framed(device)
    await screen.findByText("The screen")
    device.door.always("POST /driver/commands", offline)
    await act(() => device.app.tap({ kind: "add-note", routeId: ROUTE_ID, body: { pickupId: pickupId(1), note: "Gate code 4711" } }))
    expect(await screen.findByText("Can't reach the server · 1 action waiting")).toBeOnTheScreen()
    expect(screen.getByText("Your actions are kept on this phone and sent when the connection returns.")).toBeOnTheScreen()
    expect(screen.getByText("The screen")).toBeOnTheScreen()
  })

  test("a batch the server refused whole is said, and Discard waiting actions empties the queue only once confirmed", async () => {
    const device = testPhone()
    await framed(device)
    await screen.findByText("The screen")
    device.door.always("POST /driver/commands", () => problem(422, "The batch is not one this door takes"))
    await act(() => device.app.tap({ kind: "add-note", routeId: ROUTE_ID, body: { pickupId: pickupId(1), note: "Gate code 4711" } }))
    expect(await screen.findByText("The server refused the waiting action")).toBeOnTheScreen()
    expect(screen.getByText("The batch is not one this door takes")).toBeOnTheScreen()

    await fireEvent.press(screen.getByRole("button", { name: "Discard waiting actions" }))
    expect(screen.getByText("The action waiting on this phone will never reach the server. This cannot be undone.")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Keep them" }))
    expect(device.queue.rows()).toHaveLength(1)

    await fireEvent.press(screen.getByRole("button", { name: "Discard waiting actions" }))
    await fireEvent.press(screen.getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(device.queue.rows()).toHaveLength(0))
    await waitFor(() => expect(screen.queryByText("The server refused the waiting action")).toBeNull())
  })

  test("Sign out forgets the driver's day and ends the session on the phone", async () => {
    const device = testPhone()
    await framed(device)
    await screen.findByText("The screen")
    device.auth.push(() => json({}, 204))
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }))
    await waitFor(() => expect(device.session.store.getSnapshot().session).toBeNull())
    await device.session.kept()
    expect(device.stored()).toBeNull()
    expect(device.app.store.getSnapshot().me).toBeNull()
  })

  test("Change password verifies the current one at Auth, sets the new one and says so", async () => {
    const device = testPhone()
    await framed(device)
    await screen.findByText("The screen")
    await fireEvent.press(screen.getByRole("button", { name: "Change password" }))
    await fireEvent.changeText(screen.getByLabelText("Current password"), "old-secret")
    await fireEvent.changeText(screen.getByLabelText("New password"), "new-secret")
    await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "new-secrat")
    const change = () => screen.getAllByRole("button", { name: "Change password" }).at(-1)!
    await fireEvent.press(change())
    expect(screen.getByText("The new password and its confirmation are not the same")).toBeOnTheScreen()
    expect(device.authCalls).toHaveLength(0)

    await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "new-secret")
    device.auth.push(
      () => json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600, user: { id: "user-1", email: "mads@kystbyen.test" } }),
      () => json({ id: "user-1" }),
    )
    await fireEvent.press(change())
    expect(await screen.findByText("Password changed")).toBeOnTheScreen()
    expect(device.authCalls.map((call) => [call.path, call.body])).toEqual([
      ["POST /auth/v1/token?grant_type=password", { email: "mads@kystbyen.test", password: "old-secret" }],
      ["PUT /auth/v1/user", { password: "new-secret" }],
    ])
    expect(screen.queryByLabelText("Current password")).toBeNull()
  })
})
