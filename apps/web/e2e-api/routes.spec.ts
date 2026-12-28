import { formatShortDay } from "@waste/domain/days"

import { dayIn, dispatchedRouteFor, driverNamed, SEEDED_DRIVER } from "./dispatched-route"
import { asSeededDriver, driverRoute, sendCommands } from "./driver-door"
import { E2E, uniqueName } from "./env"
import { expect, freshContext, signIn, test } from "./fixtures"
import { answerOf, dispatchFromPage, onCopenhagenClock, openRoute, PAST_THE_SEEDED_ROUTES, pick, routeCommand, routeMenu, routePage, routeRead, routeWithCrewFree, schemeWithRoutes, stopRows, toasts } from "./routes-support"
import { ensureTester, listAll, roleNamed } from "./tester"

// Route Studio's routes, stops and Live board on the API (Issue #179, slice
// 6 of #81). A generated route is the API's row under the server's id, its
// details the generic view with its commands; the dispatcher's five
// commands go out as the contracts' bodies and a refusal is the API's own
// sentence; a stop is removed or its outcome corrected; the Live board reads
// what the driver's device reports, and the office's cancel ends the
// driver's session; a route the office moved is handed back to its scheme by
// Release hold, the run it asks bringing back the scheme's start (#226).
// The routes are a scheme's made for the run
// (routes-support.ts), or the Driver App's dispatched route for today.

type Container = { id: string; label: string }
type Pickup = { id: string; status: string; reason: string | null; note: string | null }
type LiveRoute = { id: string }

/** Where the driver's phone stands, as a located command says it. */
const STOOD = { location: { type: "Point", coordinates: [12.5701, 55.6867] }, accuracyM: 12 }

const labels = async (api: Parameters<typeof listAll>[0]) => new Map((await listAll<Container>(api, "/containers")).map((container) => [container.id, container.label]))

test("a generated route is the API's row: listed under its label, opened under the server's id, its stops in their sequence", async ({ api, page }) => {
  const { scheme, routes } = await schemeWithRoutes(api, uniqueName("E2E Routes"))
  const [route] = routes
  const [detail, label] = await Promise.all([routeRead(api, route.id), labels(api)])

  const listed = page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === "/waste-api/routes")
  await page.goto("/route-studio?module=routes")
  expect((await listed).status()).toBe(200)
  // The Pilot's create is the office's New route (#111, ad-hoc-routes.spec.ts), never the fixtures' Create route.
  await expect(page.getByRole("button", { name: "Create route" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "New route" })).toBeVisible()
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(route.label)
  await page.getByRole("main").getByText(route.label, { exact: true }).first().click()
  await expect(page).toHaveURL(new RegExp(`record=route-${route.id}`))

  const details = routePage(page, route)
  await expect(details).toContainText(scheme.name)
  await expect(details).toContainText("Indre By Operations")
  await expect(details).toContainText("06:30")
  const stops = stopRows(details)
  await expect(stops).toHaveCount(detail.pickups.length)
  for (const cell of ["1", label.get(detail.pickups[0].containerId) ?? "", "Planned"]) await expect(stops.first()).toContainText(cell)
  await expect(details.getByTestId("route-sessions")).toHaveCount(0)
  await expect(details).toContainText("Not started: no driver has started this route.")

  await page.goto(`/route-studio?module=schemes&record=scheme-${scheme.id}`)
  // The scheme's page stands in for the workspace once the schemes are read; before it does, "Routes" is the workspace's module tab.
  await expect(page.getByRole("tab", { name: "Details" })).toBeVisible()
  await page.getByRole("tab", { name: "Routes" }).click()
  await page.getByRole("button", { name: `Open ${route.label}` }).click()
  await expect(page).toHaveURL(new RegExp(`module=routes&record=route-${route.id}`))
  await expect(routePage(page, route)).toBeVisible()
})

test("the Timeline is read a day at a time: it opens on today, a route stands on the day it runs alone, a day with none leads to one that has some, and the count is the day's", async ({ api, page }) => {
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Timeline"))
  const [route] = routes
  const listed = answerOf(page, "GET", "/routes")
  await page.goto("/route-studio?module=routes")
  expect((await listed).status()).toBe(200)
  // The search leaves the one route, so every other day is empty.
  await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(route.label)
  await page.getByRole("button", { name: "View options" }).click()
  await page.getByRole("dialog").getByText("Timeline", { exact: true }).click()
  await page.keyboard.press("Escape")

  const today = dayIn("Europe/Copenhagen")
  const day = page.getByRole("group", { name: "Timeline day" })
  const bar = page.getByRole("button", { name: `Open ${route.label}` })
  await expect(day.getByLabel("Day", { exact: true })).toHaveValue(today)
  await expect(day.getByRole("button", { name: "Today" })).toBeDisabled()
  await expect(bar).toHaveCount(0)
  await expect(page.getByText(`No records on ${formatShortDay(today)}`)).toBeVisible()

  await page.getByRole("button", { name: `Go to ${formatShortDay(route.operatingDate)}` }).click()
  await expect(day.getByLabel("Day", { exact: true })).toHaveValue(route.operatingDate)
  await expect(bar).toBeVisible()
  await expect(page.getByText(/^1 of \d+ records$/)).toBeVisible()

  await day.getByRole("button", { name: "Next day" }).click()
  await expect(bar).toHaveCount(0)
  await day.getByLabel("Day", { exact: true }).fill(route.operatingDate)
  await expect(bar).toBeVisible()
  await day.getByRole("button", { name: "Today" }).click()
  await expect(day.getByLabel("Day", { exact: true })).toHaveValue(today)
})

test("an address naming a route that is not there says so over the routes, rather than showing them as if it named none (#674)", async ({ page }) => {
  const listed = answerOf(page, "GET", "/routes")
  await page.goto("/route-studio?module=routes&record=routes-route-1795096955801")
  expect((await listed).status()).toBe(200)
  const missing = page.getByRole("alert").filter({ hasText: "Route not found" })
  await expect(missing).toContainText("No route shown here is routes-route-1795096955801, the one this address names.")
  await missing.getByRole("button", { name: "Show the list" }).click()
  await expect(page).not.toHaveURL(/record=/)
  await expect(missing).toHaveCount(0)
})

test("the dispatcher's commands: Dispatch waits on a planned driver, assign names the driver and the vehicle, reschedule moves the start, dispatch asks and makes it Ready, and cancel's reason is its deviation", async ({ api, page }) => {
  // WH-24 is a rear loader: the scheme's rule asks for one, so its routes hold no container WH-24 cannot lift (O7 of #290).
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Dispatch"), PAST_THE_SEEDED_ROUTES, { vehicleType: "Rear loader" })
  const driver = await driverNamed(api, SEEDED_DRIVER.name)
  const vehicle = (await listAll<{ id: string; callsign: string | null }>(api, "/vehicles")).find((row) => row.callsign === "WH-24")
  const route = await routeWithCrewFree(api, routes, { driverId: driver.id, vehicleId: vehicle?.id })
  const details = await openRoute(page, route)
  const commands = details.getByTestId("route-commands")

  // A route goes to its planned driver: with none, Dispatch waits and says so, rather than meeting the API's 409 (#678).
  await expect(commands.getByRole("button", { name: "Dispatch" })).toBeDisabled()
  await expect(commands.getByTestId("route-dispatch-held-back")).toHaveText(`${route.label} has no planned driver: assign one, then dispatch it.`)

  await (await routeCommand(page, details, "Assign")).click()
  const assign = page.getByRole("dialog", { name: "Assign" })
  await pick(assign, page, "Vehicle", "WH-24 CN 42 018 Active")
  await pick(assign, page, "Driver", "Mads Jensen Active")
  // The seeded crew runs today's other routes, untimed: planned beside them knowingly (O7 of #290).
  await assign.getByRole("checkbox", { name: /^Plan the crew beside another route of the day/ }).check()
  const [assigned] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/assign`), assign.getByRole("button", { name: "Assign" }).click()])
  expect(assigned.status()).toBe(200)
  expect(assigned.request().postDataJSON()).toEqual({ vehicleId: vehicle?.id, driverId: driver.id, acceptSameDay: true })
  await expect(assign).toBeHidden()
  await expect(details).toContainText("Mads Jensen")

  await (await routeCommand(page, details, "Reschedule")).click()
  const reschedule = page.getByRole("dialog", { name: "Reschedule" })
  await expect(reschedule.getByRole("textbox", { name: /^Operating date/ })).toHaveValue(route.operatingDate)
  await reschedule.getByRole("textbox", { name: /^Planned start/ }).fill("07:15")
  const [moved] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/reschedule`), reschedule.getByRole("button", { name: "Reschedule" }).click()])
  expect(moved.status()).toBe(200)
  expect(moved.request().postDataJSON()).toEqual({ plannedStartTime: "07:15" })
  await expect(details).toContainText("07:15")

  await expect(commands.getByTestId("route-dispatch-held-back")).toHaveCount(0)
  const dispatched = await dispatchFromPage(page, details, route)
  expect(dispatched.status()).toBe(200)
  await expect(toasts(page)).toContainText(`${route.label} dispatched`)
  await expect(details).toContainText("Dispatched at")
  // A ready route is dispatched already: Dispatch is not offered again.
  await expect(commands.getByRole("button", { name: "Dispatch" })).toHaveCount(0)

  await (await routeCommand(page, details, "Cancel route")).click()
  const cancel = page.getByRole("dialog", { name: "Cancel route" })
  const reason = uniqueName("Road closed")
  await pick(cancel, page, "Why", "Road closure")
  await cancel.getByRole("textbox", { name: /^Reason/ }).fill(reason)
  const [cancelled] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/cancel`), cancel.getByRole("button", { name: "Cancel route" }).click()])
  expect(cancelled.status()).toBe(200)
  expect(cancelled.request().postDataJSON()).toEqual({ reasonCode: "road-closure", reason })
  await expect(details).toContainText(reason)
  // The code beside the free reason (O5 of #290).
  await expect(details).toContainText("Cancel reasonRoad closure")
  for (const cell of ["Skipped", "Route cancelled"]) await expect(stopRows(details).first()).toContainText(cell)
  // A cancelled route does not change: no command is offered on it (#678).
  await expect(commands.getByRole("button", { name: "Dispatch" })).toHaveCount(0)
  await expect(routeMenu(details)).toHaveCount(0)

  const read = await routeRead(api, route.id)
  expect({ status: read.status, note: read.note, plannedStartTime: read.plannedStartTime, driverId: read.planned.driverId, vehicleId: read.planned.vehicleId }).toEqual({
    status: "cancelled",
    note: reason,
    plannedStartTime: "07:15",
    driverId: driver.id,
    vehicleId: vehicle?.id,
  })
  expect(read.pickups.every((pickup) => pickup.status === "skipped")).toBe(true)
})

test("Release hold hands a route the office moved back to its scheme, and the generation run it asks brings back the scheme's start (#226)", async ({ api, page }) => {
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Hand back"))
  const [route] = routes
  const details = await openRoute(page, route)
  await routeMenu(details).click()
  await expect(page.getByRole("menuitem", { name: "Release hold" })).toHaveCount(0)
  await page.keyboard.press("Escape")

  // The office moves the start by hand: the route is held.
  await (await routeCommand(page, details, "Reschedule")).click()
  const reschedule = page.getByRole("dialog", { name: "Reschedule" })
  await reschedule.getByRole("textbox", { name: /^Planned start/ }).fill("07:45")
  const [moved] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/reschedule`), reschedule.getByRole("button", { name: "Reschedule" }).click()])
  expect(moved.status()).toBe(200)
  await expect(details).toContainText("Held by the office since")
  await expect(details.getByText("07:45", { exact: true }).filter({ visible: true })).toBeVisible()

  const releaseHold = await routeCommand(page, details, "Release hold")
  const [released] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/release-hold`), releaseHold.click()])
  expect(released.status()).toBe(200)
  expect(released.request().postDataJSON()).toEqual({})
  expect(((await released.json()) as { heldAt: string | null }).heldAt).toBeNull()
  await expect(toasts(page)).toContainText(`${route.label} handed back to its scheme`)
  await expect(toasts(page)).toContainText("The next generation run brings back the scheme's day, start and assignment.")
  await routeMenu(details).click()
  await expect(page.getByRole("menuitem", { name: "Release hold" })).toHaveCount(0)
  await page.keyboard.press("Escape")

  // The answer says the hold is gone, and the page shows it at once, from the answer.
  await expect(details).not.toContainText("Held by the office since")
  // The run the hand-back asked over the route's service date brings back the start the scheme gave it, and the page, which watches that run, shows it once the run has finished: well inside the 30 s re-read, with no reload.
  await expect.poll(async () => (await routeRead(api, route.id)).plannedStartTime, { timeout: 30_000 }).toBe(route.plannedStartTime)
  await expect(details.getByText(route.plannedStartTime?.slice(0, 5) ?? "", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: 8_000 })
  // The Activity tab, kept mounted while hidden, still logs the reschedule to 07:45; the page shows it nowhere else.
  await expect(details.getByText("07:45", { exact: true }).filter({ visible: true })).toHaveCount(0)
})

test("reorder stops: the open stops are PUT whole in their new order, which the route then reads as its manual Plan", async ({ api, page }) => {
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Reorder"))
  const route = routes.find((candidate) => candidate.progress.total >= 2)
  if (route === undefined) throw new Error("the run's scheme generated no route of two stops")
  const [before, label] = await Promise.all([routeRead(api, route.id), labels(api)])
  const [first, second, ...rest] = before.pickups
  const reordered = [second.id, first.id, ...rest.map((pickup) => pickup.id)]

  const details = await openRoute(page, route)
  await (await routeCommand(page, details, "Reorder stops")).click()
  const dialog = page.getByRole("dialog", { name: "Reorder stops" })
  await dialog.getByRole("button", { name: `Move ${label.get(second.containerId)} up` }).click()
  const [put] = await Promise.all([answerOf(page, "PUT", `/routes/${route.id}/pickup-order`), dialog.getByRole("button", { name: "Save order" }).click()])
  expect(put.status()).toBe(200)
  expect(put.request().postDataJSON()).toEqual({ pickupIds: reordered })
  await expect(dialog).toBeHidden()
  await expect(stopRows(details).first()).toContainText(label.get(second.containerId) ?? "")

  const after = await routeRead(api, route.id)
  expect(after.activePlan?.solver).toBe("manual")
  expect(after.pickups.map((pickup) => pickup.id)).toEqual(reordered)
})

test("a stop's details: no correction before its route has run, and remove takes the stop off, skipped by the dispatcher, after which it takes neither", async ({ api, page }) => {
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Stops"))
  const [route] = routes
  const { pickups } = await routeRead(api, route.id)
  const stop = pickups[0]

  const details = await openRoute(page, route)
  await details.getByTestId("route-stops").getByRole("button", { name: "Open stop" }).first().click()
  await expect(page).toHaveURL(new RegExp(`module=pickups&record=pickup-${stop.id}`))
  const stopDetails = page.getByRole("dialog", { name: /^Stop 1 · / })
  const commands = stopDetails.getByTestId("pickup-commands")
  await expect(commands.getByRole("button", { name: "Remove stop" })).toBeEnabled({ timeout: 30_000 })
  // A planned stop has no outcome to correct, and the route has not run (#678).
  await expect(commands.getByRole("button", { name: "Correct outcome" })).toHaveCount(0)

  await commands.getByRole("button", { name: "Remove stop" }).click()
  const remove = page.getByRole("dialog", { name: "Remove stop" })
  const reason = uniqueName("Blocked by roadworks")
  await remove.getByRole("textbox", { name: /^Reason/ }).fill(reason)
  const [removed] = await Promise.all([answerOf(page, "POST", `/pickups/${stop.id}/remove`), remove.getByRole("button", { name: "Remove stop" }).click()])
  expect(removed.status()).toBe(200)
  expect(removed.request().postDataJSON()).toEqual({ reason })
  await expect(stopDetails).toContainText("Removed by dispatcher")
  await expect(stopDetails).toContainText(reason)
  // A decided stop is not removed again, and a route that has not run corrects no outcome: the stop says why (#678).
  await expect(commands.getByRole("button", { name: "Remove stop" })).toHaveCount(0)
  await expect(commands.getByRole("button", { name: "Correct outcome" })).toHaveCount(0)
  await expect(commands.getByTestId("pickup-held-back")).toHaveText(`Route ${route.label} has not run.`)
  const read = (await (await api.get(`/pickups/${stop.id}`)).json()) as Pickup
  expect({ status: read.status, reason: read.reason, note: read.note }).toEqual({ status: "skipped", reason: "removed-by-dispatcher", note: reason })
})

test("a route's page reads what the driver's device reports, the old Live Operations address leads there, and the office's cancel ends the driver's session", async ({ api, browser, page }) => {
  test.setTimeout(180_000)
  const { route } = await dispatchedRouteFor(api)

  await asSeededDriver(browser, async (door) => {
    const [first] = (await driverRoute(door, route.id)).pickups
    await sendCommands(door, route.id, [["start-route", { vehicleId: route.planned.vehicleId, ...STOOD }], ["complete-pickup", { pickupId: first.id, ...STOOD }]])
  })

  // What the device did, as the API stamped it: the session's start on the project's clock is what the route's page shows.
  // Live Operations is gone from Route Studio: its old address, a route named, opens that route's page in Routes.
  const started = onCopenhagenClock((await routeRead(api, route.id)).session?.startedAt ?? "")
  await page.goto(`/route-studio?module=live&record=route-${route.id}`)
  await expect(page).toHaveURL(new RegExp(`module=routes&record=route-${route.id}`))
  const details = routePage(page, route)
  await expect(details.getByText(/^\d+ stops?, \d+ open$/)).toBeVisible({ timeout: 30_000 })
  await details.getByRole("tab", { name: /^Sessions/ }).click()
  await expect(details.getByTestId("route-sessions").locator("li")).toHaveCount(1)
  await expect(details.getByTestId("route-sessions")).toContainText(`${started} → open Mads Jensen WH-24`)
  // The track and the estimates the Live board's details read are the route page's, under the same grant.
  await expect(details.getByTestId("route-live")).toBeVisible()
  await expect(details.getByText("Reading the route's track…")).toHaveCount(0, { timeout: 30_000 })
  await expect(details.getByText("Reading the route's estimates…")).toHaveCount(0, { timeout: 30_000 })

  // The office reads the device's log on the route's page, and its cancel ends the session.
  await details.getByRole("tab", { name: /^Activity/ }).click()
  const log = details.getByTestId("route-command-log")
  await expect(log).toContainText("Start route Applied")
  await expect(log).toContainText("Complete pickup Applied")
  // The route's commands head its stops, on Overview.
  await details.getByRole("tab", { name: "Overview", exact: true }).click()
  await (await routeCommand(page, details, "Cancel route")).click()
  const cancel = page.getByRole("dialog", { name: "Cancel route" })
  await pick(cancel, page, "Why", "Vehicle breakdown")
  await cancel.getByRole("textbox", { name: /^Reason/ }).fill("Vehicle breakdown on the way to the second stop")
  const [cancelled] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/cancel`), cancel.getByRole("button", { name: "Cancel route" }).click()])
  expect(cancelled.status()).toBe(200)

  const ended = await routeRead(api, route.id)
  expect(ended.status).toBe("cancelled")
  expect(ended.session).toBeNull()
  expect(ended.sessions.map((session) => session.endedAt)).toEqual([ended.cancelledAt])
  expect((await listAll<LiveRoute>(api, "/routes/live", { projectId: route.projectId })).some((candidate) => candidate.id === route.id)).toBe(false)
})

test("Route Studio offers no Live Operations, and a route's page reads the route's live readings again every 30 s while it is shown (#213's re-read)", async ({ api, page }) => {
  test.setTimeout(120_000)
  // Its old address opens Routes, and no tab of the workspace is Live Operations.
  await page.goto("/route-studio?module=live")
  await expect(page).toHaveURL(/module=routes(?:&|$)/)
  await expect(page.getByRole("tab", { name: "Routes", exact: true })).toBeVisible()
  await expect(page.getByRole("tab", { name: "Live Operations" })).toHaveCount(0)
  await expect(page.getByText("Module not found")).toHaveCount(0)

  // A route not done is read again on one interval while its page is open: its track with it. A route of
  // the test's own scheme: the seeded scheme's routes are counted out, one to each spec that runs one.
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Live readings"))
  const route = routes[0]
  const track = (response: { url: () => string; request: () => { method: () => string } }) => response.request().method() === "GET" && new URL(response.url()).pathname === `/waste-api/routes/${route.id}/positions`
  const first = page.waitForResponse(track)
  await openRoute(page, route)
  expect((await first).status()).toBe(200)
  const again = await page.waitForResponse(track, { timeout: 45_000 })
  expect(again.status()).toBe(200)
})

test("a Dispatcher, who views neither the organisation nor the depots, sees the routes of their project and assigns one (#217)", async ({ api, browser }) => {
  const { routes } = await schemeWithRoutes(api, uniqueName("E2E Dispatcher"), PAST_THE_SEEDED_ROUTES)
  const { user } = await ensureTester(api, E2E.testerEmail)
  const dispatcher = await roleNamed(api, "Dispatcher")
  const moved = await api.patch(`/users/${user.id}`, { data: { roleId: dispatcher.id } })
  expect(moved.status(), await moved.text()).toBe(200)
  const driver = await driverNamed(api, SEEDED_DRIVER.name)
  const route = await routeWithCrewFree(api, routes, { driverId: driver.id })
  const context = await freshContext(browser)
  try {
    const page = await context.newPage()
    await signIn(page, E2E.testerEmail, E2E.loginPassword)
    const listed = page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === "/waste-api/routes")
    await page.goto("/route-studio?module=routes")
    expect((await listed).status()).toBe(200)
    // The rows name their project through /me's projects, so the pinned scope keeps them.
    await page.getByRole("main").getByRole("textbox", { name: /^Search .+/ }).fill(route.label)
    await page.getByRole("main").getByText(route.label, { exact: true }).first().click()
    const details = routePage(page, route)
    await expect(details).toContainText("Copenhagen Central")
    // The depots are not the Dispatcher's to view: Assign does not wait for them.
    await expect(routeMenu(details)).toBeVisible({ timeout: 30_000 })
    const assign = await routeCommand(page, details, "Assign")
    await expect(assign).toBeEnabled({ timeout: 30_000 })
    await assign.click()
    const dialog = page.getByRole("dialog", { name: "Assign" })
    await pick(dialog, page, "Driver", "Mads Jensen Active")
    await dialog.getByRole("checkbox", { name: /^Plan the crew beside another route of the day/ }).check()
    const [assigned] = await Promise.all([answerOf(page, "POST", `/routes/${route.id}/assign`), dialog.getByRole("button", { name: "Assign" }).click()])
    expect(assigned.status()).toBe(200)
    expect(assigned.request().postDataJSON()).toEqual({ driverId: driver.id, acceptSameDay: true })
  } finally {
    await context.close()
    // Back to the tester's own shape, which the other specs stand on.
    await ensureTester(api, E2E.testerEmail)
  }
})
