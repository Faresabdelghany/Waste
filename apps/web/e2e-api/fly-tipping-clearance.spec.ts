import type { Locator, Page } from "@playwright/test"

import { dispatchedRouteFor, SEEDED_DRIVER } from "./dispatched-route"
import { E2E, uniqueName } from "./env"
import { expect, freshContext, signIn, test } from "./fixtures"
import { answerOf } from "./routes-support"
import { listAll } from "./tester"

// Fly-tipping cleared as a stop on a route (M12 of #293, part 2 of #400).
// The office opens a fly-tipping ticket and books a clearance from it on a
// dispatched route, giving the point it lies at in that dialog — the one
// place a point is asked, the details holding no row for it. The ticket is
// given the point, then the stop is added: its body is the ticket, the
// fraction and the note, and the stop stands at the ticket's point. The
// driver's phone shows it as a Clearance
// with Open in Maps over the point, and its completion services the ticket.
// The ticket is made for the run, uniquely named and never cleaned up.

type Named = { id: string; name: string }
type ApiTicket = { id: string; label: string; status: string; resolution: string | null; location: { type: "Point"; coordinates: [number, number] } | null; bookedRouteId: string | null; bookedPickupId: string | null }
type AddedPickup = { id: string; service: string; containerId: string | null; propertyId: string | null; location: { type: "Point"; coordinates: [number, number] } | null }

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

async function pickMatching(within: Locator, page: Page, label: string, option: RegExp) {
  await within.getByRole("combobox", { name: new RegExp(`^${label}`) }).click()
  await page.getByRole("option", { name: option }).click()
}

test("a fly-tipping ticket's clearance is booked at the point its dialog asks for, saved on the ticket as it is booked, and the driver's completion services the ticket (M12 of #293)", async ({ api, browser, page }) => {
  test.setTimeout(180_000)
  const { route } = await dispatchedRouteFor(api)
  const residual = (await listAll<Named>(api, "/waste-fractions")).find((row) => row.name === "Residual")
  expect(residual, "the seed holds Residual").toBeTruthy()
  const subject = uniqueName("E2E Mattress by the bus stop")
  const opened = await api.post("/tickets", { data: { projectId: route.projectId, kind: "fly-tipping", subject, description: "Dumped overnight" } })
  expect(opened.status(), await opened.text()).toBe(201)
  const ticket = (await opened.json()) as ApiTicket

  await page.goto(`/tickets?module=tickets&record=ticket-${ticket.id}`)
  const details = page.getByRole("dialog", { name: subject })
  // The details hold no row for the point: Book a clearance asks for it, the one place it is needed.
  const book = details.getByTestId("ticket-booking").getByRole("button", { name: "Book a clearance" })
  await expect(book).toBeEnabled({ timeout: 30_000 })
  await expect(details.getByTestId("ticket-location")).toHaveCount(0)
  await expect(details.getByRole("button", { name: "Change Location" })).toHaveCount(0)
  await book.click()
  const dialog = page.getByRole("dialog", { name: "Book a clearance" })
  await pickMatching(dialog, page, "Route", new RegExp(`^${escaped(route.label)} · `))
  await dialog.getByRole("textbox", { name: /^Location/ }).fill("55.6889, 12.5531")
  await expect(dialog.getByRole("combobox", { name: /^Service/ })).toContainText("Clearance")
  await pickMatching(dialog, page, "Waste fraction", /^Residual/)
  await dialog.getByRole("textbox", { name: /^Note/ }).fill("A mattress and two bags")
  // The ticket is given the point first, since the API books a clearance at the ticket's point alone; then the stop is added.
  const [patched, added] = await Promise.all([answerOf(page, "PATCH", `/tickets/${ticket.id}`), answerOf(page, "POST", `/routes/${route.id}/pickups`), dialog.getByRole("button", { name: "Book clearance" }).click()])
  expect(patched.status(), await patched.text()).toBe(200)
  expect(patched.request().postDataJSON()).toEqual({ location: { type: "Point", coordinates: [12.5531, 55.6889] } })
  expect(added.status(), await added.text()).toBe(201)
  expect(added.request().postDataJSON()).toEqual({ service: "clear", ticketId: ticket.id, wasteFractionId: residual?.id, note: "A mattress and two bags" })
  const clearance = (await added.json()) as AddedPickup
  expect({ service: clearance.service, containerId: clearance.containerId, propertyId: clearance.propertyId, location: clearance.location }).toEqual({ service: "clear", containerId: null, propertyId: null, location: { type: "Point", coordinates: [12.5531, 55.6889] } })
  await expect(details.getByTestId("ticket-booking")).toContainText("Booked stop", { timeout: 30_000 })

  const context = await freshContext(browser, { viewport: { width: 390, height: 844 } })
  try {
    const phone = await context.newPage()
    await signIn(phone, SEEDED_DRIVER.email, E2E.loginPassword)
    await expect(phone).toHaveURL(/\/driver$/)
    const card = phone.getByRole("article", { name: `Route ${route.label}` })
    await card.getByRole("button", { name: "Start route" }).click()
    await expect(card.getByText("Active", { exact: true })).toBeVisible()
    await phone.goto(`/driver/routes/${route.id}`)
    const clearCard = phone.getByRole("article").filter({ has: phone.locator('[data-slot="badge"]', { hasText: /^Clearance$/ }) })
    await expect(clearCard).toHaveCount(1, { timeout: 30_000 })
    await expect(clearCard).toContainText("55.68890, 12.55310")
    await expect(clearCard.getByRole("link", { name: /Open in Maps/ })).toHaveAttribute("href", /query=55\.6889%2C12\.5531/)
    await clearCard.getByRole("button", { name: "Complete" }).click()
    await expect(clearCard.getByText("Completed", { exact: true })).toBeVisible()
    await phone.getByRole("button", { name: "End route" }).click()
    await phone.getByRole("dialog").getByRole("button", { name: "End route" }).click()
    await expect(phone.getByRole("region", { name: `Route ${route.label}` }).getByText("Completed", { exact: true })).toBeVisible()
  } finally {
    await context.close()
  }

  const after = await api.get(`/tickets/${ticket.id}`)
  expect(after.status()).toBe(200)
  const served = (await after.json()) as ApiTicket
  expect({ status: served.status, resolution: served.resolution, bookedRouteId: served.bookedRouteId, bookedPickupId: served.bookedPickupId }).toEqual({ status: "completed", resolution: "serviced", bookedRouteId: route.id, bookedPickupId: clearance.id })
})
