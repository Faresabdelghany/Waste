import { ID_RANDOM_BYTES, mintId } from "@waste/domain/ids"

import { dispatchedRouteFor } from "./dispatched-route"
import { seededDriverDoor } from "./driver-door"
import { uniqueName } from "./env"
import { expect, test } from "./fixtures"
import { answerOf, pick } from "./routes-support"

// Pickup Exceptions on the Pilot (#293 M5). A route generated on a seeded
// scheme and dispatched (dispatched-route.ts) is run by the seeded driver:
// a stop at a property failed for contamination, the day ended. The office
// tags the stop with a contaminant code of this run's through Correct
// outcome, and the property's details list the exception under it. Every
// body is the one the contracts take, read off the browser's own request.
// The code is retired at the end.

type Code = { id: string; code: string; name: string }

/** One command as the Driver App queues it: an id the device mints, the route, the instant, the device. */
const commandOf = (kind: string, routeId: string, body: Record<string, unknown>, at: Date) => ({
  id: mintId(at.getTime(), crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES))),
  kind,
  routeId,
  occurredAt: at.toISOString(),
  deviceId: "e2e-pickup-exceptions",
  body,
})

test("the office tags a contaminated stop with a contaminant code, and the property lists the exception under it", async ({ api, page, browser }) => {
  test.setTimeout(180_000)
  const { route } = await dispatchedRouteFor(api)
  if (route.planned.vehicleId === null) throw new Error(`${route.label} was dispatched with no vehicle`)
  const stop = route.pickups.find((pickup) => pickup.propertyId !== null)
  if (stop === undefined || stop.propertyId === null) throw new Error(`${route.label} has no stop at a property`)
  const propertyId = stop.propertyId

  const slug = `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const madeCode = await api.post("/contaminant-codes", { data: { code: slug, name: uniqueName("E2E Paint tins") } })
  expect(madeCode.status(), await madeCode.text()).toBe(201)
  const code = (await madeCode.json()) as Code

  try {
    const asDriver = await seededDriverDoor(browser)
    try {
      const start = Date.now() - 60_000
      const commands = [
        commandOf("start-route", route.id, { vehicleId: route.planned.vehicleId }, new Date(start)),
        commandOf("fail-pickup", route.id, { pickupId: stop.id, reason: "contamination" }, new Date(start + 1_000)),
        commandOf("end-route", route.id, {}, new Date(start + 2_000)),
      ]
      const sent = await asDriver.post("/driver/commands", { data: { commands } })
      expect(sent.status(), await sent.text()).toBe(200)
      expect(((await sent.json()) as { outcomes: { outcome: string }[] }).outcomes.map((outcome) => outcome.outcome)).toEqual(["applied", "applied", "applied"])
    } finally {
      await asDriver.dispose()
    }

    await page.goto(`/route-studio?module=pickups&record=pickup-${stop.id}`)
    const stopDetails = page.getByRole("dialog").filter({ has: page.getByTestId("pickup-commands") })
    const correctButton = stopDetails.getByTestId("pickup-commands").getByRole("button", { name: "Correct outcome" })
    await expect(correctButton).toBeEnabled({ timeout: 30_000 })
    await correctButton.click()
    const correct = page.getByRole("dialog", { name: "Correct outcome" })
    await pick(correct, page, "Outcome", "Failed")
    await pick(correct, page, "Reason", "Contamination")
    await correct.getByRole("textbox", { name: /^Why it is corrected/ }).fill("Paint tins in the residual bin")
    await pick(correct, page, "Contaminant code", code.name)
    const [corrected] = await Promise.all([answerOf(page, "POST", `/pickups/${stop.id}/correct-outcome`), correct.getByRole("button", { name: "Correct outcome" }).click()])
    expect(corrected.status(), await corrected.text()).toBe(200)
    expect(corrected.request().postDataJSON()).toEqual({ outcome: "failed", reason: "contamination", note: "Paint tins in the residual bin", contaminantCodeId: code.id })
    await expect(stopDetails).toContainText(code.name)

    const history = answerOf(page, "GET", `/properties/${propertyId}/pickup-exceptions`)
    await page.goto(`/customers?module=properties&record=property-${propertyId}`)
    const sheet = page.getByRole("dialog").filter({ has: page.getByTestId("place-commands") })
    expect((await history).status()).toBe(200)
    const exception = sheet.getByTestId("pickup-exceptions").getByRole("listitem").filter({ hasText: code.name })
    await expect(exception).toContainText(`${route.serviceDate} Failed: contamination, coded ${code.name}`, { timeout: 30_000 })
    await expect(exception.getByRole("link", { name: "Open stop" })).toHaveAttribute("href", new RegExp(`record=pickup-${stop.id}`))
  } finally {
    // Retired, so the next run's pickers never offer it; the stop keeps its tag.
    expect((await api.patch(`/contaminant-codes/${code.id}`, { data: { status: "inactive" } })).status()).toBe(200)
  }
})
