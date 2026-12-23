import type { Page, Request } from "@playwright/test"

import { chainLanded, expect, test } from "./fixtures"
import { listAll } from "./tester"

// One project choice across the office (insight-4 and its follow-up): the
// administrator works in every project, so the sidebar offers its project
// switcher. Choosing a project there narrows the Dashboard's reports (asked
// with the project's id), a Settings list (Areas & Zones, which says the
// project beside its count) and Map Planning (fewer markers, the project named
// in its toolbar), and survives a reload; choosing in the Dashboard's own
// Project select moves the sidebar. Nothing here dispatches a route or calls
// the public door.
type Named = { id: string; name: string }
type Me = { projects: Named[] }
type PlanningArea = { id: string; projectId: string; name: string }

const SWITCHER = '[data-testid="project-switcher"]'

/** The service report the Dashboard asks for, with the project it names. */
function serviceReport(page: Page, projectId: string | null): Promise<Request> {
  return page.waitForRequest((request) => {
    const url = new URL(request.url())
    if (request.method() !== "GET" || url.pathname !== "/waste-api/reports/service") return false
    return projectId === null ? !url.searchParams.has("projectId") : url.searchParams.get("projectId") === projectId
  })
}

async function chooseInSidebar(page: Page, name: string): Promise<void> {
  await page.locator(SWITCHER).click()
  await page.getByRole("menuitemradio", { name, exact: true }).click()
  await expect(page.locator(SWITCHER)).toHaveText(name)
}

async function openMapPlanning(page: Page): Promise<void> {
  await page.route("**/tiles.openfreemap.org/**", (route) => route.abort())
  await page.route("**/server.arcgisonline.com/**", (route) => route.abort())
  await page.goto("/plan")
  await chainLanded(page)
  await expect(page.getByTestId("map-planning")).toBeVisible()
  await expect(page.locator("[data-marker]").first()).toBeVisible()
}

async function projectsOfMe(api: import("@playwright/test").APIRequestContext): Promise<{ harbor: Named; cairo: Named }> {
  const me = (await (await api.get("/me")).json()) as Me
  const harbor = me.projects.find((project) => project.name === "Harbor Commercial")
  const cairo = me.projects.find((project) => project.name === "Cairo Operations")
  if (harbor === undefined || cairo === undefined) throw new Error("the administrator works in no Harbor Commercial or Cairo Operations: reset the stack")
  return { harbor, cairo }
}

test("choosing a project in the sidebar narrows the Dashboard's reports, a Settings list and Map Planning, and a reload keeps it", async ({ page, api }) => {
  const { harbor } = await projectsOfMe(api)
  const areas = await listAll<PlanningArea>(api, "/planning-areas")
  const harborAreas = areas.filter((area) => area.projectId === harbor.id)

  // Map Planning on every project first, to count what it draws.
  await openMapPlanning(page)
  await expect(page.locator(SWITCHER)).toHaveText("All projects")
  await expect(page.getByTestId("map-scope")).toHaveCount(0)
  const everyMarker = await page.locator("[data-marker]").count()

  // The Dashboard asks its reports for every project, then for the one chosen in the sidebar.
  const everyProject = serviceReport(page, null)
  await page.goto("/performance")
  await everyProject
  const narrowed = serviceReport(page, harbor.id)
  await chooseInSidebar(page, "Harbor Commercial")
  await narrowed
  await expect(page.getByLabel("Project", { exact: true })).toHaveText("Harbor Commercial")

  // A Settings list without a project control of its own says the project beside its count and lists that project's rows.
  await page.goto("/settings?pane=areas")
  await chainLanded(page)
  await expect(page.getByText(`${harborAreas.length} ${harborAreas.length === 1 ? "record" : "records"} · Harbor Commercial`)).toBeVisible()

  // Map Planning draws that project's alone and names it.
  await openMapPlanning(page)
  await expect(page.getByTestId("map-scope")).toHaveText("Harbor Commercial")
  await expect.poll(() => page.locator("[data-marker]").count()).toBeLessThan(everyMarker)

  // A reload keeps the choice; back on All projects, the map draws every project again.
  await page.reload()
  await chainLanded(page)
  await expect(page.locator(SWITCHER)).toHaveText("Harbor Commercial")
  await expect(page.getByTestId("map-scope")).toHaveText("Harbor Commercial")
  await chooseInSidebar(page, "All projects")
  await expect(page.getByTestId("map-scope")).toHaveCount(0)
  await expect.poll(() => page.locator("[data-marker]").count()).toBe(everyMarker)
})

test("choosing a project in the Dashboard's own select moves the sidebar's switcher", async ({ page, api }) => {
  const { cairo } = await projectsOfMe(api)
  await page.goto("/performance")
  await expect(page.locator(SWITCHER)).toHaveText("All projects")
  const narrowed = serviceReport(page, cairo.id)
  await page.getByLabel("Project", { exact: true }).click()
  await page.getByRole("option", { name: "Cairo Operations", exact: true }).click()
  await narrowed
  await expect(page.locator(SWITCHER)).toHaveText("Cairo Operations")

  // And back: All projects in the select is All projects in the sidebar.
  const everyProject = serviceReport(page, null)
  await page.getByLabel("Project", { exact: true }).click()
  await page.getByRole("option", { name: "All projects", exact: true }).click()
  await everyProject
  await expect(page.locator(SWITCHER)).toHaveText("All projects")
})
