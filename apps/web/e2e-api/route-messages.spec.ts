import type { RouteMessage } from "@waste/contracts/route-messages"

import { dayIn, driverNamed, SEEDED_DRIVER } from "./dispatched-route"
import { asSeededDriver, deviceId7 } from "./driver-door"
import { uniqueName } from "./env"
import { expect, test } from "./fixtures"
import { answerOf, openRoute } from "./routes-support"
import { projectNamed, TESTER_PROJECT } from "./tester"

// Driver messaging on the Pilot (O24 of #290). The office makes a route of
// its own for the seeded driver and writes to him from the route's details;
// the POST carries the text alone. The driver reads the
// office's message at the driver door and answers it under an id their device
// minted. The office's details, read again, show
// the thread: the office's message, then the driver's, under his name. The
// route is made for the run and never cleaned up.

test("the office writes to a route's driver from its details, the driver reads it at the driver door and answers, and the office reads the answer", async ({ api, browser, page: office }) => {
  test.setTimeout(150_000)
  const project = await projectNamed(api, TESTER_PROJECT)
  const driver = await driverNamed(api, SEEDED_DRIVER.name)
  const made = await api.post("/routes", { data: { projectId: project.id, operatingDate: dayIn("Europe/Copenhagen"), driverId: driver.id, acceptSameDay: true } })
  expect(made.status(), await made.text()).toBe(201)
  const route = (await made.json()) as { id: string; label: string }

  const officeText = uniqueName("Gate code at the depot is 4711")
  const details = await openRoute(office, route)
  await details.getByRole("tab", { name: "Messages" }).click()
  const section = details.getByTestId("route-messages")
  await expect(section.getByText("No message yet between the office and the driver.")).toBeVisible()
  await section.getByLabel("Message to the driver").fill(officeText)
  const [sent] = await Promise.all([answerOf(office, "POST", `/routes/${route.id}/messages`), section.getByRole("button", { name: "Send to driver" }).click()])
  expect(sent.status(), await sent.text()).toBe(201)
  expect(sent.request().postDataJSON()).toEqual({ body: officeText })
  await expect(section.getByText(officeText)).toBeVisible()

  const driverText = uniqueName("Thanks, on my way")
  await asSeededDriver(browser, async (door) => {
    const thread = await door.get(`/driver/routes/${route.id}/messages`)
    expect(thread.status(), await thread.text()).toBe(200)
    expect(((await thread.json()) as RouteMessage[]).map((message) => message.body)).toEqual([officeText])
    const answered = await door.post(`/driver/routes/${route.id}/messages`, { data: { id: deviceId7(), body: driverText } })
    expect(answered.status(), await answered.text()).toBe(201)
  })

  const read = (await (await api.get(`/routes/${route.id}/messages`)).json()) as RouteMessage[]
  expect(read.map((message) => [message.author, message.body, message.senderName])).toEqual([
    ["office", officeText, expect.any(String)],
    ["driver", driverText, SEEDED_DRIVER.name],
  ])
  const again = await openRoute(office, route)
  await again.getByRole("tab", { name: "Messages" }).click()
  await expect(again.getByTestId("route-messages").getByText(`${SEEDED_DRIVER.name} (driver)`)).toBeVisible()
  await expect(again.getByTestId("route-messages").getByText(driverText)).toBeVisible()
})
