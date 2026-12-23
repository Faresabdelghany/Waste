import { dispatchedRouteFor } from "./dispatched-route"
import { asSeededDriver, driverRoute, sendCommands } from "./driver-door"
import { expect, test } from "./fixtures"
import { listAll } from "./tester"

// Container identification (O19 of #290) at the driver door: the office gives
// the first stop's container a barcode and looks it up by that code, then the
// seeded driver's phone asks which stop a code names — a neighbour's names the
// neighbour's stop, the bin's own barcode this one — and arrives with it,
// which the door judges and the stop reads back as confirmed. The arrival's
// receipt carries the code.

type Container = { id: string; label: string; barcode: string | null }
type RouteStop = { id: string; position: number; sequence?: number; containerId: string | null }
type Receipt = { id: string; kind: string; outcome: string; pickupId: string | null; body: { identification?: { code: string; method: string } } }

test("a driver confirms a stop's container by its code, and another stop's code names that stop", async ({ api, browser }) => {
  test.setTimeout(120_000)
  const { route } = await dispatchedRouteFor(api)
  const detail = (await (await api.get(`/routes/${route.id}`)).json()) as { pickups: RouteStop[] }
  const stops = [...detail.pickups].sort((a, b) => (a.sequence ?? a.position) - (b.sequence ?? b.position))
  const [first, second] = stops
  if (first?.containerId == null || second?.containerId == null) throw new Error(`${route.label}'s first two stops need containers`)

  // The office tags the bin with a barcode of this run's own, and finds it again by that code, spaces and case as a reader leaves them.
  const barcode = `E2E${Date.now()}`
  const tagged = await api.patch(`/containers/${first.containerId}`, { data: { barcode } })
  expect(tagged.status(), await tagged.text()).toBe(200)
  const found = await listAll<Container>(api, "/containers", { identifier: ` ${barcode.toLowerCase()} ` })
  expect(found.map((container) => container.id)).toEqual([first.containerId])
  const neighbour = (await (await api.get(`/containers/${second.containerId}`)).json()) as Container

  const typed = barcode.toLowerCase()
  try {
    await asSeededDriver(browser, async (door) => {
      const named = async (code: string) => {
        const read = await door.get(`/driver/routes/${route.id}/identify`, { params: { code } })
        expect(read.status(), await read.text()).toBe(200)
        return ((await read.json()) as { stops: { pickupId: string }[] }).stops.map((stop) => stop.pickupId)
      }
      const confirmedAt = async () => (await driverRoute(door, route.id)).pickups.find((pickup) => pickup.id === first.id)?.containerConfirmedAt
      expect(await confirmedAt()).toBeNull()
      expect(await named(neighbour.label)).toEqual([second.id])
      expect(await named(typed)).toEqual([first.id])
      await sendCommands(door, route.id, [["start-route", { vehicleId: route.planned.vehicleId }], ["arrive", { pickupId: first.id, identification: { code: typed, method: "typed" } }]])
      expect(await confirmedAt()).not.toBeNull()
    })

    const receipts = await listAll<Receipt>(api, `/routes/${route.id}/commands`)
    const arrivals = receipts.filter((receipt) => receipt.kind === "arrive" && receipt.pickupId === first.id)
    expect(arrivals.map((receipt) => [receipt.outcome, receipt.body.identification])).toEqual([["applied", { code: typed, method: "typed" }]])
  } finally {
    await api.patch(`/containers/${first.containerId}`, { data: { barcode: null } })
    await api.post(`/routes/${route.id}/cancel`, { data: { reasonCode: "other", reason: "Container scan scenario done" } })
  }
})
