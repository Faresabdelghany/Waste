import { ID_RANDOM_BYTES, mintId } from "@waste/domain/ids"

import { dispatchedRouteFor } from "./dispatched-route"
import { seededDriverDoor } from "./driver-door"
import { uniqueName } from "./env"
import { chainLanded, expect, test } from "./fixtures"
import { answerOf, pick, toasts } from "./routes-support"
import { projectNamed } from "./tester"

// Tickets answered with evidence (#293 M6). A route generated on a seeded
// scheme and dispatched (dispatched-route.ts) is run by the seeded driver
// through the driver door: its first stop collected, its second failed
// `not-presented`, the day ended. The office's New ticket names the failed
// stop under its route, and the missed collection is answered by the record
// as it opens: completed `answered`. A ticket about the collected stop opens
// as a case and shows the stop's evidence in its details. Every body is the
// one the contracts take, read off the browser's own request.

type ApiTicket = { id: string; label: string; status: string; resolution: string | null }
type Evidence = { stop: { outcome: string; reason: string | null; answeredByRecord: boolean } | null }

/** One command as the Driver App queues it: an id the device mints, the route, the instant, the device. */
const commandOf = (kind: string, routeId: string, body: Record<string, unknown>, at: Date) => ({
  id: mintId(at.getTime(), crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES))),
  kind,
  routeId,
  occurredAt: at.toISOString(),
  deviceId: "e2e-ticket-evidence",
  body,
})

test("a missed collection against a stop recorded not-presented is answered by the record as it opens, and a ticket about another stop opens with that stop's evidence", async ({ api, page, browser }) => {
  test.setTimeout(180_000)
  const { route } = await dispatchedRouteFor(api)
  if (route.planned.vehicleId === null) throw new Error(`${route.label} was dispatched with no vehicle`)
  const stops = [...route.pickups].sort((a, b) => (a.sequence ?? a.position) - (b.sequence ?? b.position))
  expect(stops.length, `${route.label} needs two stops`).toBeGreaterThanOrEqual(2)
  const [collected, missed] = stops

  const asDriver = await seededDriverDoor(browser)
  try {
    const start = Date.now() - 60_000
    const commands = [
      commandOf("start-route", route.id, { vehicleId: route.planned.vehicleId }, new Date(start)),
      commandOf("complete-pickup", route.id, { pickupId: collected.id }, new Date(start + 1_000)),
      commandOf("fail-pickup", route.id, { pickupId: missed.id, reason: "not-presented" }, new Date(start + 2_000)),
      commandOf("end-route", route.id, {}, new Date(start + 3_000)),
    ]
    const sent = await asDriver.post("/driver/commands", { data: { commands } })
    expect(sent.status(), await sent.text()).toBe(200)
    expect(((await sent.json()) as { outcomes: { outcome: string }[] }).outcomes.map((outcome) => outcome.outcome)).toEqual(["applied", "applied", "applied", "applied"])
  } finally {
    await asDriver.dispose()
  }

  const project = await projectNamed(api, "Copenhagen Central")
  const listed = answerOf(page, "GET", "/tickets")
  await page.goto("/tickets")
  expect((await listed).status()).toBe(200)
  await chainLanded(page)

  const subject = uniqueName("E2E bin not emptied")
  await page.getByRole("button", { name: "New ticket" }).click()
  const form = page.getByRole("dialog", { name: "New ticket" })
  await pick(form, page, "Project", project.name)
  await form.getByRole("textbox", { name: /^Subject/ }).fill(subject)
  await form.getByRole("textbox", { name: /^Description/ }).fill("The resident says the bin was not emptied")
  await pick(form, page, "Kind", "Missed collection")
  await pick(form, page, "Route", `${route.label} ${route.operatingDate} Completed`)
  await form.getByRole("combobox", { name: /^Stop/ }).click()
  // The route's one failed stop: the rest were collected or closed by the day's end.
  await page.getByRole("option", { name: / Failed$/ }).click()
  const [opened] = await Promise.all([answerOf(page, "POST", "/tickets"), form.getByRole("button", { name: "Open ticket" }).click()])
  expect(opened.status(), await opened.text()).toBe(201)
  expect(opened.request().postDataJSON()).toEqual({ projectId: project.id, subject, description: "The resident says the bin was not emptied", kind: "missed-collection", priority: "none", links: { routeId: route.id, pickupId: missed.id } })
  const answered = (await opened.json()) as ApiTicket
  expect([answered.status, answered.resolution]).toEqual(["completed", "answered"])
  await expect(toasts(page)).toContainText(`${answered.label} was answered with the stop's record`)

  const evidence = (await (await api.get(`/tickets/${answered.id}/evidence`)).json()) as Evidence
  expect([evidence.stop?.outcome, evidence.stop?.reason, evidence.stop?.answeredByRecord]).toEqual(["failed", "not-presented", true])
  const details = page.getByRole("dialog", { name: subject })
  await expect(details.getByTestId("ticket-evidence")).toContainText("Failed Not presented")
  const history = details.getByTestId("ticket-history")
  await expect(history).toContainText("Completed: answered")
  await details.getByRole("button", { name: "Back to tickets" }).click()

  // A ticket about the collected stop opens as a case: the record does not answer it by itself.
  const about = await api.post("/tickets", { data: { projectId: project.id, subject: uniqueName("E2E bin emptied late"), description: "The resident asks when the bin was emptied", kind: "missed-collection", links: { routeId: route.id, pickupId: collected.id } } })
  expect(about.status(), await about.text()).toBe(201)
  const asked = (await about.json()) as ApiTicket & { subject: string }
  expect(asked.status).toBe("open")
  await page.goto(`/tickets?module=tickets&record=ticket-${asked.id}`)
  const second = page.getByRole("dialog", { name: asked.subject })
  const record = second.getByTestId("ticket-evidence")
  // The details open once the tickets module has read its rows, which a long-lived stack holds many of.
  await expect(record).toContainText("Completed", { timeout: 30_000 })
})
