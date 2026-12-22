// The driver's half of an office flow, over the driver door (ADR-0004): the
// screens are the phone app's (apps/driver), so a spec signs the seeded driver
// in for their token and sends what the phone would send.
import type { APIRequestContext, Browser } from "@playwright/test"
import type { DriverRouteDetail } from "@waste/contracts/driver-commands"
import { ID_RANDOM_BYTES, mintId } from "@waste/domain/ids"

import { SEEDED_DRIVER } from "./dispatched-route"
import { E2E } from "./env"
import { apiAs, expect, freshContext } from "./fixtures"

/** An id as the driver's device mints one. */
export const deviceId7 = (at = Date.now()) => mintId(at, crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES)))

/**
 * The driver door, open to the seeded driver. The web refuses a driver's
 * sign-in (lib/api/phone-only.ts), so the token is the one Auth answered the
 * attempt with, and /login's refusal is seen on the way. Dispose it after.
 */
export async function seededDriverDoor(browser: Browser): Promise<APIRequestContext> {
  const context = await freshContext(browser)
  try {
    // The web signs its own session out as it refuses: held here, so the token stays the phone's to use.
    await context.route("**/auth/v1/logout**", (route) => route.fulfill({ status: 204 }))
    const page = await context.newPage()
    await page.goto("/login")
    await page.getByLabel("E-mail").fill(SEEDED_DRIVER.email)
    await page.getByLabel("Password").fill(E2E.loginPassword)
    const [granted] = await Promise.all([page.waitForResponse((response) => response.url().includes("/auth/v1/token")), page.getByRole("button", { name: "Sign in" }).click()])
    expect(granted.status(), `Auth's answer to ${SEEDED_DRIVER.email}`).toBe(200)
    const { access_token: token } = (await granted.json()) as { access_token: string }
    await expect(page.getByRole("alert").filter({ hasText: "Drivers work in the Driver App on their phone" })).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
    return await apiAs(token)
  } finally {
    await context.close()
  }
}

/** Runs `work` with the driver door open to the seeded driver. */
export async function asSeededDriver<T>(browser: Browser, work: (door: APIRequestContext) => Promise<T>): Promise<T> {
  const door = await seededDriverDoor(browser)
  try {
    return await work(door)
  } finally {
    await door.dispose()
  }
}

/** A route as the driver's phone reads it. */
export async function driverRoute(door: APIRequestContext, routeId: string): Promise<DriverRouteDetail> {
  const read = await door.get(`/driver/routes/${routeId}`)
  expect(read.status(), await read.text()).toBe(200)
  return (await read.json()) as DriverRouteDetail
}

/** Sends the commands as one batch, a second apart and in order, and expects each applied. */
export async function sendCommands(door: APIRequestContext, routeId: string, commands: readonly (readonly [kind: string, body: Record<string, unknown>])[]): Promise<void> {
  const start = Date.now() - commands.length * 1_000
  const batch = commands.map(([kind, body], index) => {
    const at = start + index * 1_000
    return { id: deviceId7(at), kind, routeId, occurredAt: new Date(at).toISOString(), deviceId: "e2e-driver-door", body }
  })
  const sent = await door.post("/driver/commands", { data: { commands: batch } })
  expect(sent.status(), await sent.text()).toBe(200)
  const { outcomes } = (await sent.json()) as { outcomes: { outcome: string }[] }
  expect(outcomes.map((row) => row.outcome), JSON.stringify(outcomes)).toEqual(commands.map(() => "applied"))
}
