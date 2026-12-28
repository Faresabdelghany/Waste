import type { APIRequestContext, Browser, Locator, Page } from "@playwright/test"
import { ID_RANDOM_BYTES, mintId } from "@waste/domain/ids"

import { seededDriverDoor } from "./driver-door"
import { expect, test } from "./fixtures"
import { dispatchedRouteFor } from "./dispatched-route"
import { uniqueName } from "./env"
import { listAll } from "./tester"

// Slice 11 (#186, for #148): the service areas and the weights on the API,
// against the seeded tenant — an award edited in its details and moved
// to another provider by ending its assignment and adding the next; an
// unload the office captured on a running route, reviewed from the weights
// desk's queue — approved, rejected with why, corrected; and one the office
// records itself in Record unload, the station's refusal with it (O9 of
// #290). The map's Create
// service area is e2e-api/map-planning.spec.ts'. The seed holds no award, so
// each test makes its own through the API; records are uniquely named and
// never cleaned up.
type Project = { id: string; name: string }
type Named = { id: string; name: string }
type ServiceProvider = { id: string; legalName: string }
type PlanningArea = { id: string; name: string; projectId: string }
type ServiceAreaAssignment = { id: string; serviceAreaId: string; serviceProviderId: string; validFrom: string; validTo: string | null }
type ServiceArea = { id: string; code: string; name: string; planningAreaIds: string[]; wasteFractionIds: string[]; validFrom: string; validTo: string | null }
type ServiceAreaCreated = ServiceArea & { assignment: ServiceAreaAssignment | null }
type Unload = { id: string; netKg: number; weightReview: { status: string; correctionUnloadId: string | null } }

const answerOf = (page: Page, method: string, path: RegExp) =>
  page.waitForResponse((response) => response.request().method() === method && path.test(new URL(response.url()).pathname.replace(/^\/waste-api/, "")))

/** Picks an option of a select field in a dialog by its label and the start of the option's (a picker shows a row's status beside its name). */
async function pick(dialog: Locator, page: Page, field: RegExp, option: RegExp) {
  await dialog.getByRole("combobox", { name: field }).click()
  await page.getByRole("option", { name: option }).first().click()
}

/** An instant as the form's wall clock reads it on Copenhagen's clock, the seeded projects': `2026-10-25T09:58`. */
const copenhagenClock = (instant: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant).replace(" ", "T")

/** The seeded driver starts the dispatched route, so the office may capture a weighbridge ticket on it. */
async function startedByTheDriver(browser: Browser, route: { id: string; planned: { vehicleId: string | null } }, deviceId: string) {
  if (route.planned.vehicleId === null) throw new Error(`route ${route.id} was dispatched with no vehicle`)
  const asDriver = await seededDriverDoor(browser)
  try {
    const started = await asDriver.post("/driver/commands", { data: { commands: [{ id: mintId(Date.now(), crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES))), kind: "start-route", routeId: route.id, occurredAt: new Date().toISOString(), deviceId, body: { vehicleId: route.planned.vehicleId } }] } })
    expect(started.status()).toBe(200)
    expect(((await started.json()) as { outcomes: { outcome: string }[] }).outcomes.map((outcome) => outcome.outcome)).toEqual(["applied"])
  } finally {
    await asDriver.dispose()
  }
}

/** A dialog by its heading: the details sheet and a form dialog may both be open. */
const dialogTitled = (page: Page, title: string) => page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: title, exact: true }) })

async function copenhagen(api: APIRequestContext): Promise<Project> {
  const project = (await listAll<Project>(api, "/projects")).find((candidate) => candidate.name === "Copenhagen Central")
  if (project === undefined) throw new Error("the seed has no Copenhagen Central")
  return project
}

async function providerNamed(api: APIRequestContext, prefix: string): Promise<ServiceProvider> {
  const provider = (await listAll<ServiceProvider>(api, "/service-providers")).find((candidate) => candidate.legalName.startsWith(prefix))
  if (provider === undefined) throw new Error(`the seed has no service provider ${prefix}`)
  return provider
}

const plus = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** Eight days of this run's own, centuries ahead: a planning area is awarded once at a time, and the tenant keeps every earlier run's awards. */
function weekOfItsOwn(): string {
  return new Date(Date.UTC(2400, 0, 1) + (Math.floor(Date.now() / 1000) % 25_000) * 8 * 86_400_000).toISOString().slice(0, 10)
}

/** An award of the project made through the API with its first assignment: over planning areas only where a test edits it, since one with none never meets the one-award rule. */
async function newAward(api: APIRequestContext, project: Project, provider: ServiceProvider, period: { validFrom: string; validTo: string }, planningAreaIds: string[] = []): Promise<ServiceAreaCreated> {
  const code = `E2E-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`.toUpperCase()
  const response = await api.post("/service-areas", { data: { projectId: project.id, code, name: uniqueName("E2E award"), boundaryText: "As the e2e contract draws it", planningAreaIds, wasteFractionIds: [], ...period, assignment: { serviceProviderId: provider.id } } })
  expect(response.status(), "POST /service-areas").toBe(201)
  return (await response.json()) as ServiceAreaCreated
}

function assignmentOf(award: ServiceAreaCreated): ServiceAreaAssignment {
  if (award.assignment === null) throw new Error(`${award.code} was made without its assignment`)
  return award.assignment
}

test("Service areas: an award's details edit it and move it to another provider, its assignment ended and the next added; the table lists the awards alone", async ({ page, api }) => {
  const project = await copenhagen(api)
  const [nordren, cityhaul] = await Promise.all([providerNamed(api, "NordRen"), providerNamed(api, "CityHaul")])
  const [planningArea] = await listAll<PlanningArea>(api, "/planning-areas", { projectId: project.id })
  if (planningArea === undefined) throw new Error("the seed has no planning area in Copenhagen Central")
  const start = weekOfItsOwn()
  const award = await newAward(api, project, nordren, { validFrom: start, validTo: plus(start, 2) }, [planningArea.id])
  const held = assignmentOf(award)

  const loaded = answerOf(page, "GET", /^\/service-area-assignments$/)
  await page.goto(`/service-providers?module=service-areas&record=service-area-${award.id}`)
  expect((await loaded).status()).toBe(200)
  const details = page.getByRole("dialog").filter({ has: page.getByTestId("service-area-commands") })
  const assignments = details.getByTestId("service-area-assignments")
  await expect(assignments.getByRole("listitem")).toHaveCount(1)
  await expect(assignments).toContainText("NordRen")

  // The edit holds the code and the project, and offers no provider: who holds it is its assignments'.
  await details.getByRole("button", { name: "Edit service area" }).click()
  const edit = dialogTitled(page, "Edit service area")
  await expect(edit.getByLabel("Area code")).toHaveAttribute("readonly", "")
  await expect(edit.getByRole("combobox", { name: /^Service provider/ })).toHaveCount(0)
  const renamed = uniqueName("E2E award renamed")
  await edit.getByLabel("Service area name").fill(renamed)
  const [patched] = await Promise.all([answerOf(page, "PATCH", new RegExp(`^/service-areas/${award.id}$`)), edit.getByRole("button", { name: "Save service area" }).click()])
  expect(patched.status(), await patched.text()).toBe(200)
  expect(patched.request().postDataJSON()).toEqual({ name: renamed })
  await expect(edit).toBeHidden()

  await assignments.getByRole("button", { name: "End or note" }).click()
  const end = dialogTitled(page, "End or note the assignment")
  await expect(end.getByRole("combobox", { name: /^Service provider/ })).toBeDisabled()
  await end.getByLabel(/^Holds until/).fill(start)
  const [ended] = await Promise.all([answerOf(page, "PATCH", new RegExp(`^/service-area-assignments/${held.id}$`)), end.getByRole("button", { name: "Save assignment" }).click()])
  expect(ended.status(), await ended.text()).toBe(200)
  expect(ended.request().postDataJSON()).toEqual({ validTo: plus(start, 1) })
  await expect(end).toBeHidden()

  await details.getByRole("button", { name: "Add assignment" }).click()
  const add = dialogTitled(page, "Assign the service area")
  await pick(add, page, /^Service provider/, /^CityHaul/)
  await add.getByLabel(/^Holds from/).fill(plus(start, 1))
  const [added] = await Promise.all([answerOf(page, "POST", new RegExp(`^/service-areas/${award.id}/assignments$`)), add.getByRole("button", { name: "Add assignment" }).click()])
  expect(added.status(), await added.text()).toBe(201)
  // Left open, it ends with the award, as the field's hint says.
  expect(added.request().postDataJSON()).toEqual({ serviceProviderId: cityhaul.id, validFrom: plus(start, 1), validTo: plus(start, 2) })
  await expect(add).toBeHidden()
  await expect(assignments.getByRole("listitem")).toHaveCount(2)
  await expect(assignments.getByRole("listitem").nth(1)).toContainText("CityHaul")

  const read = await listAll<ServiceAreaAssignment>(api, "/service-area-assignments", { serviceAreaId: award.id })
  expect(read.map(({ serviceProviderId, validFrom, validTo }) => ({ serviceProviderId, validFrom, validTo })).sort((a, b) => a.validFrom.localeCompare(b.validFrom))).toEqual([
    { serviceProviderId: nordren.id, validFrom: start, validTo: plus(start, 1) },
    { serviceProviderId: cityhaul.id, validFrom: plus(start, 1), validTo: plus(start, 2) },
  ])

  // The table lists the awards, never their assignments, which are the same module's second kind.
  await page.keyboard.press("Escape")
  // Searched, since the tenant keeps every run's awards and the table pages.
  await page.getByPlaceholder("Search service areas").fill(award.code)
  const table = page.getByRole("table")
  await expect(table.getByText(renamed)).toBeVisible()
  await expect(table.getByText(`${award.code} · NordRen`)).toHaveCount(0)
})

test("Create service area in the module: the new award's details list the first assignment the server made, and stay open through its end", async ({ page, api }) => {
  const project = await copenhagen(api)
  const [planningArea] = await listAll<PlanningArea>(api, "/planning-areas", { projectId: project.id })
  if (planningArea === undefined) throw new Error("the seed has no planning area in Copenhagen Central")
  // The second half of this run's own days: the first test's award holds the planning area over the first.
  const start = plus(weekOfItsOwn(), 4)
  const loaded = answerOf(page, "GET", /^\/service-area-assignments$/)
  await page.goto("/service-providers?module=service-areas")
  expect((await loaded).status()).toBe(200)

  await page.getByRole("button", { name: "Create service area" }).click()
  const dialog = dialogTitled(page, "Create service area")
  const name = uniqueName("E2E module award")
  await dialog.getByLabel("Service area name").fill(name)
  await dialog.getByLabel("Area code").fill(`E2E-${Date.now().toString(36)}`.toUpperCase())
  await pick(dialog, page, /^Project/, /^Copenhagen Central/)
  await pick(dialog, page, /^Service provider/, /^NordRen/)
  await dialog.getByLabel("Geographic boundary").fill("As the e2e contract draws it")
  await dialog.getByRole("combobox", { name: /^Planning areas/ }).click()
  await page.getByRole("option", { name: new RegExp(`^${planningArea.name}`) }).click()
  await page.keyboard.press("Escape")
  await dialog.getByLabel(/^Starts/).fill(start)
  await dialog.getByLabel(/^Ends/).fill(plus(start, 1))
  const [created] = await Promise.all([answerOf(page, "POST", /^\/service-areas$/), dialog.getByRole("button", { name: "Create service area" }).click()])
  expect(created.status(), await created.text()).toBe(201)
  const award = (await created.json()) as ServiceAreaCreated
  const held = assignmentOf(award)
  await expect(dialog).toBeHidden()

  // The first assignment is the server's: the module is read again and the award reopened on it.
  const details = page.getByRole("dialog").filter({ has: page.getByTestId("service-area-commands") })
  const assignments = details.getByTestId("service-area-assignments")
  await expect(assignments.getByRole("listitem")).toHaveCount(1)
  await expect(assignments).toContainText("NordRen")

  await assignments.getByRole("button", { name: "End or note" }).click()
  const end = dialogTitled(page, "End or note the assignment")
  await end.getByLabel(/^Holds until/).fill(start)
  const [ended] = await Promise.all([answerOf(page, "PATCH", new RegExp(`^/service-area-assignments/${held.id}$`)), end.getByRole("button", { name: "Save assignment" }).click()])
  expect(ended.status(), await ended.text()).toBe(200)
  // The assignment's row read back: the details stay on the award.
  await expect(end).toBeHidden()
  await expect(details.getByTestId("service-area-commands")).toBeVisible()
  await expect(assignments).toContainText(`${start} – ${start}`)
})

test("Weight review: an unload captured on a running route opens in the desk's queue, is approved, rejected with why and corrected, and the corrected one names the row to review", async ({ page, api, browser }) => {
  test.setTimeout(120_000)
  const { route } = await dispatchedRouteFor(api)
  if (route.planned.vehicleId === null) throw new Error(`${route.label} was dispatched with no vehicle`)

  // The driver starts the route, so the office may capture the weighbridge ticket on it.
  const asDriver = await seededDriverDoor(browser)
  try {
    const started = await asDriver.post("/driver/commands", { data: { commands: [{ id: mintId(Date.now(), crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES))), kind: "start-route", routeId: route.id, occurredAt: new Date().toISOString(), deviceId: "e2e-weights", body: { vehicleId: route.planned.vehicleId } }] } })
    expect(started.status()).toBe(200)
    expect(((await started.json()) as { outcomes: { outcome: string }[] }).outcomes.map((outcome) => outcome.outcome)).toEqual(["applied"])
  } finally {
    await asDriver.dispose()
  }

  try {
    const [station] = await listAll<Named>(api, "/unloading-stations")
    const residual = (await listAll<Named & { key: string }>(api, "/waste-fractions")).find((fraction) => fraction.key === "residual")
    if (station === undefined || residual === undefined) throw new Error("the seed has no station or no residual fraction")
    const ticket = `WB-E2E-${Date.now().toString(36)}`.toUpperCase()
    const captured = await api.post(`/routes/${route.id}/unloads`, { data: { unloadingStationId: station.id, wasteFractionId: residual.id, netKg: 7200, grossKg: 18400, tareKg: 11200, weighbridgeTicket: ticket, occurredAt: new Date(Date.now() - 60_000).toISOString() } })
    expect(captured.status()).toBe(201)
    const unload = (await captured.json()) as Unload

    // The desk opens on what it has still to review.
    const loaded = answerOf(page, "GET", /^\/unloads$/)
    await page.goto("/route-studio?module=weights")
    expect((await loaded).status()).toBe(200)
    await page.getByPlaceholder("Search weight records").fill(ticket)
    const row = page.getByRole("table").getByText(`${ticket} · Residual`)
    await expect(row).toBeVisible()
    await row.click()
    const details = page.getByRole("dialog").filter({ has: page.getByTestId("weight-review-commands") })
    const commands = details.getByTestId("weight-review-commands")
    const offered = () => commands.getByRole("button").allInnerTexts()
    await expect.poll(offered).toEqual(["Approve", "Reject", "Correct"])

    await commands.getByRole("button", { name: "Approve" }).click()
    const [approved] = await Promise.all([answerOf(page, "POST", new RegExp(`^/unloads/${unload.id}/approve$`)), dialogTitled(page, "Approve weight").getByRole("button", { name: "Approve" }).click()])
    expect(approved.status(), await approved.text()).toBe(201)
    await expect.poll(offered).toEqual(["Reject", "Correct"])

    await commands.getByRole("button", { name: "Reject" }).click()
    const reject = dialogTitled(page, "Reject weight")
    await reject.getByLabel(/^Why/).fill("Weighed on the wrong vehicle")
    const [rejected] = await Promise.all([answerOf(page, "POST", new RegExp(`^/unloads/${unload.id}/reject$`)), reject.getByRole("button", { name: "Reject" }).click()])
    expect(rejected.status(), await rejected.text()).toBe(201)
    expect(rejected.request().postDataJSON()).toEqual({ note: "Weighed on the wrong vehicle" })
    await expect.poll(offered).toEqual(["Approve", "Correct"])

    await commands.getByRole("button", { name: "Correct" }).click()
    const correct = dialogTitled(page, "Correct weight")
    await correct.getByLabel(/^Net/).fill("7100")
    await correct.getByLabel(/^Gross/).fill("18300")
    await correct.getByLabel(/^Tare/).fill("11200")
    await correct.getByLabel(/^What was wrong/).fill("Ticket misread")
    const [corrected] = await Promise.all([answerOf(page, "POST", new RegExp(`^/unloads/${unload.id}/correct$`)), correct.getByRole("button", { name: "Correct" }).click()])
    expect(corrected.status(), await corrected.text()).toBe(201)
    expect(corrected.request().postDataJSON()).toEqual({ netKg: 7100, grossKg: 18300, tareKg: 11200, note: "Ticket misread" })
    await expect.poll(offered).toEqual([])
    await expect(details).toContainText("review that one")

    const read = (await (await api.get(`/unloads/${unload.id}`)).json()) as Unload
    expect(read.weightReview.status).toBe("corrected")
    expect(read.weightReview.correctionUnloadId).not.toBeNull()
  } finally {
    // The driver holds one open session at a time: the office ends this route for the next test.
    await api.post(`/routes/${route.id}/cancel`, { data: { reasonCode: "other", reason: "Ended by the weight review end-to-end test" } })
  }
})

test("Record unload: the office records a load the station turned away, of a fraction it does not take, and the row says why; taken, that load is refused at its fraction (O9 of #290)", async ({ page, api, browser }) => {
  test.setTimeout(120_000)
  const { route } = await dispatchedRouteFor(api)
  await startedByTheDriver(browser, route, "e2e-record-unload")
  try {
    const station = (await listAll<Named & { wasteFractionIds: string[] }>(api, "/unloading-stations")).find((candidate) => candidate.wasteFractionIds.length > 0)
    if (station === undefined) throw new Error("the seed has no station that names what it takes")
    const untaken = (await listAll<Named>(api, "/waste-fractions")).find((fraction) => !station.wasteFractionIds.includes(fraction.id))
    if (untaken === undefined) throw new Error(`${station.name} takes every fraction of the seed`)

    const loaded = answerOf(page, "GET", /^\/unloads$/)
    await page.goto("/route-studio?module=weights")
    expect((await loaded).status()).toBe(200)
    await page.getByRole("button", { name: "Record unload" }).click()
    const dialog = dialogTitled(page, "Record unload")
    await pick(dialog, page, /^Route/, new RegExp(`^${route.label}`))
    await pick(dialog, page, /^Unloading station/, new RegExp(`^${station.name}`))
    await pick(dialog, page, /^Waste fraction/, new RegExp(`^${untaken.name}$`))
    await dialog.getByLabel(/^Tipped at/).fill(copenhagenClock(new Date(Date.now() - 120_000)))
    await dialog.getByLabel(/^Net/).fill("640")

    // Taken, the load is refused at its fraction in the station's sentence, and the dialog stays open on what was typed.
    const [taken] = await Promise.all([answerOf(page, "POST", new RegExp(`^/routes/${route.id}/unloads$`)), dialog.getByRole("button", { name: "Record unload" }).click()])
    expect(taken.status(), await taken.text()).toBe(400)
    await expect(page.getByText(`Station ${station.name} does not take ${untaken.name}`).first()).toBeVisible()
    await expect(dialog).toBeVisible()

    await pick(dialog, page, /^Why it was refused/, /^Fraction not accepted/)
    await dialog.getByLabel(/^In the station's words/).fill("Glass in the residual bay")
    const [created] = await Promise.all([answerOf(page, "POST", new RegExp(`^/routes/${route.id}/unloads$`)), dialog.getByRole("button", { name: "Record unload" }).click()])
    expect(created.status(), await created.text()).toBe(201)
    expect(created.request().postDataJSON()).toMatchObject({ unloadingStationId: station.id, wasteFractionId: untaken.id, netKg: 640, refusal: { reason: "fraction-not-accepted", note: "Glass in the residual bay" } })
    const unload = (await created.json()) as Unload & { refusal: unknown; load: unknown }
    expect(unload.refusal).toEqual({ reason: "fraction-not-accepted", note: "Glass in the residual bay" })
    expect(unload.load).toBeNull()
    await expect(dialog).toBeHidden()
    const details = page.getByRole("dialog").filter({ has: page.getByTestId("weight-review-commands") })
    await expect(details).toContainText("Fraction not accepted: Glass in the residual bay")
    await expect(details).toContainText("Not measured")
  } finally {
    await api.post(`/routes/${route.id}/cancel`, { data: { reasonCode: "other", reason: "Ended by the Record unload end-to-end test" } })
  }
})
