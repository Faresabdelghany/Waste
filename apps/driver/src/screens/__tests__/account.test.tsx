// The driver's account (ADR-0014), opened from the start screen on a phone of
// the test's own: whose login it is, a new password and the sign-out.
import { fireEvent, screen, waitFor } from "@testing-library/react-native"
import { Linking } from "react-native"

import { json } from "@waste/driver-app/testing/driver-fixtures"

import { renderOnPhone, testPhone } from "../../testing/render-phone"
import { AccountPage } from "../account-page"

const press = (name: string) => fireEvent.press(screen.getAllByRole("button", { name }).at(-1)!)

const shown = async (device = testPhone()) => {
  await renderOnPhone(<AccountPage onClose={() => undefined} />, device)
  await screen.findByRole("header", { name: "Mads Jensen" })
  return device
}

describe("the driver's account", () => {
  test("names the driver and their login", async () => {
    await shown()
    expect(screen.getByText("mads@kystbyen.test")).toBeOnTheScreen()
  })

  test("names the map's makers, each with the way to its licence", async () => {
    const opened = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined)
    await shown()
    await fireEvent.press(screen.getByRole("link", { name: "© OpenStreetMap contributors" }))
    expect(opened).toHaveBeenLastCalledWith("https://www.openstreetmap.org/copyright")
    expect(screen.getByRole("link", { name: "© OpenMapTiles" })).toBeOnTheScreen()
  })

  test("Sign out asks first, then forgets the driver's day and ends the session on the phone", async () => {
    const device = await shown()
    await press("Sign out")
    expect(screen.getByRole("header", { name: "Sign out?" })).toBeOnTheScreen()
    await press("Cancel")
    expect(device.session.store.getSnapshot().session).not.toBeNull()
    await press("Sign out")
    device.auth.push(() => json({}, 204))
    await press("Sign out")
    await waitFor(() => expect(device.session.store.getSnapshot().session).toBeNull())
    await device.session.kept()
    expect(device.stored()).toBeNull()
    expect(device.app.store.getSnapshot().me).toBeNull()
  })

  test("Change password verifies the current one at Auth, sets the new one and says so", async () => {
    const device = await shown()
    await press("Change password")
    await fireEvent.changeText(screen.getByLabelText("Current password"), "old-secret")
    await fireEvent.changeText(screen.getByLabelText("New password"), "new-secret")
    await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "new-secrat")
    await press("Change password")
    expect(screen.getByRole("alert")).toHaveTextContent("The two new passwords are not the same.")
    expect(device.authCalls).toHaveLength(0)

    await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "new-secret")
    device.auth.push(
      () => json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600, user: { id: "user-1", email: "mads@kystbyen.test" } }),
      () => json({ id: "user-1" }),
    )
    await press("Change password")
    expect(await screen.findByText("Your password is changed. Use the new one the next time you sign in.")).toBeOnTheScreen()
    expect(device.authCalls.map((call) => [call.path, call.body])).toEqual([
      ["POST /auth/v1/token?grant_type=password", { email: "mads@kystbyen.test", password: "old-secret" }],
      ["PUT /auth/v1/user", { password: "new-secret" }],
    ])
    expect(screen.queryByLabelText("Current password")).toBeNull()
  })
})
