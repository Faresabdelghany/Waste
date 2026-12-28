// The status menus on the Pilot (#726): a switched module offers exactly the
// moves its adapter's domain lifecycle allows from the status a row has —
// never the fixture lifecycle's next two. Each move offered is a status the adapter spells, so
// the store sends it rather than refusing it before the API.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../../data/business-modules"
import { relationshipCount } from "../read-state"
import { dropOffPointsModule } from "../records/drop-off-points"
import { fleetDriversModule, fleetVehiclesModule } from "../records/fleet"
import { serviceProvidersModule } from "../records/organisation"
import { placesModule, warehousesModule } from "../records/places"
import { lifecycleTransitions, spellsStatus } from "../records/server-records"
import type { ServerModule } from "../records/adapter"

const UUID = "01a0d2a4-a280-7002-8000-000000000001"

const row = (id: string, status: string, more: Partial<BusinessRecord> = {}): BusinessRecord => ({
  id,
  name: id,
  context: "",
  status,
  owner: "",
  value: "",
  updated: "",
  description: "",
  facts: {},
  related: [],
  source: "",
  freshness: "",
  ...more,
})

/** What the menu offers a row, every move a status the store will send. */
function offered(module: ServerModule, record: BusinessRecord): string[] | undefined {
  const moves = lifecycleTransitions(module, record)
  for (const move of moves ?? []) assert.ok(spellsStatus(module, record, move), `${record.status} → ${move} is not a status the store sends`)
  return moves
}

describe("a status menu offers the domain's moves from where the row stands (#726)", () => {
  test("a vehicle unavailable comes back into service, goes to the workshop or is retired", () => {
    const vehicle = (status: string) => row(`vehicle-${UUID}`, status)
    assert.deepEqual(offered(fleetVehiclesModule, vehicle("Unavailable")), ["Active", "Maintenance", "Retired"])
    assert.deepEqual(offered(fleetVehiclesModule, vehicle("Active")), ["Unavailable", "Maintenance", "Retired"])
    assert.deepEqual(offered(fleetVehiclesModule, vehicle("Retired")), ["Active", "Unavailable", "Maintenance"])
  })

  test("a driver moves among its three", () => {
    assert.deepEqual(offered(fleetDriversModule, row(`driver-${UUID}`, "Suspended")), ["Active", "Inactive"])
  })

  test("a warehouse, a depot and an unloading station in draft may be closed, and never go back to draft", () => {
    assert.deepEqual(offered(warehousesModule, row(`warehouse-${UUID}`, "Draft")), ["Active", "Restricted", "Closed"])
    assert.deepEqual(offered(warehousesModule, row(`warehouse-${UUID}`, "Closed")), ["Active", "Restricted"])
    assert.deepEqual(offered(placesModule, row(`depot-${UUID}`, "Draft")), ["Active", "Seasonal", "Closed"])
    assert.deepEqual(offered(placesModule, row(`station-${UUID}`, "Seasonal")), ["Active", "Closed"])
    assert.deepEqual(offered(dropOffPointsModule, row(`drop-off-${UUID}`, "Draft")), ["Active", "Closed"])
  })

  test("a status the wire does not know offers nothing, and a kind with no lifecycle keeps its record's own", () => {
    assert.deepEqual(offered(fleetVehiclesModule, row(`vehicle-${UUID}`, "On route")), [])
    assert.equal(lifecycleTransitions(serviceProvidersModule, row(`service-provider-${UUID}`, "Active")), undefined)
  })
})

describe("a relationship's count on a record's page (#726)", () => {
  test("a number once read, null only while on the way, a dash where the rows will not arrive", () => {
    assert.equal(relationshipCount(3, { status: "ready" }), 3)
    assert.equal(relationshipCount(0, null), 0)
    assert.equal(relationshipCount(0, { status: "loading" }), null)
    assert.equal(relationshipCount(0, { status: "not-granted" }), "—")
    assert.equal(relationshipCount(0, { status: "failed" }), "—")
    assert.equal(relationshipCount(0, { status: "kept-on-api" }), "—")
  })
})
