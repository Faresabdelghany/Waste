// Signing in on the phone (ADR-0014).
import { fireEvent, screen, waitFor } from "@testing-library/react-native"

import { json } from "@waste/driver-app/testing/driver-fixtures"

import { renderOnPhone, testPhone } from "../../testing/render-phone"
import { SignInScreen } from "../sign-in-screen"

describe("the sign-in screen", () => {
  test("signs in with e-mail and password, and the phone keeps the session", async () => {
    const device = testPhone({ kept: null })
    await renderOnPhone(<SignInScreen />, device)
    expect(screen.getByRole("header", { name: "Sign in to drive" })).toBeOnTheScreen()
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled()
    await fireEvent.changeText(screen.getByLabelText("E-mail"), " mads@kystbyen.test ")
    await fireEvent.changeText(screen.getByLabelText("Password"), "secret")
    device.auth.push(() => json({ access_token: "access-9", refresh_token: "refresh-9", expires_in: 3600, user: { id: "user-1", email: "mads@kystbyen.test" } }))
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }))
    await waitFor(() => expect(device.session.store.getSnapshot().session?.accessToken).toBe("access-9"))
    expect(device.authCalls[0]).toEqual({ path: "POST /auth/v1/token?grant_type=password", body: { email: "mads@kystbyen.test", password: "secret" } })
    await device.session.kept()
    expect(device.stored()?.refreshToken).toBe("refresh-9")
  })

  test("says what to check where Auth refuses them, and signs nobody in", async () => {
    const device = testPhone({ kept: null })
    await renderOnPhone(<SignInScreen />, device)
    await fireEvent.changeText(screen.getByLabelText("E-mail"), "mads@kystbyen.test")
    await fireEvent.changeText(screen.getByLabelText("Password"), "wrong")
    device.auth.push(() => json({ error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400))
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong e-mail or password. Check both.")
    expect(device.session.store.getSnapshot().session).toBeNull()
  })

  test("with no signal the sign-in says so rather than hanging", async () => {
    const device = testPhone({ kept: null })
    await renderOnPhone(<SignInScreen />, device)
    await fireEvent.changeText(screen.getByLabelText("E-mail"), "mads@kystbyen.test")
    await fireEvent.changeText(screen.getByLabelText("Password"), "secret")
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("No connection. Try again when you have signal.")
    expect(screen.getByRole("button", { name: "Sign in" })).not.toBeBusy()
  })

  test("says why the last session ended where the account was refused", async () => {
    const device = testPhone()
    await renderOnPhone(<SignInScreen />, device)
    await waitFor(() => expect(device.session.store.getSnapshot().opened).toBe(true))
    device.session.client()?.onRefused?.({ type: "urn:waste:problem:no-active-account", title: "No active account", status: 403, detail: "This account is deactivated" })
    expect(await screen.findByText("This account is deactivated")).toBeOnTheScreen()
  })

  test("a build that names no API says so and offers no form", async () => {
    await renderOnPhone(<SignInScreen />, testPhone({ kept: null, configured: false }))
    expect(screen.getByText("This app is not connected to a Waste API.")).toBeOnTheScreen()
    expect(screen.queryByLabelText("E-mail")).toBeNull()
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull()
  })
})
