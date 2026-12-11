// The pickers the Pilot's forms name a place-bound row by (#184): a
// subscription named with the place it is delivered at, since a placement
// serves where its subscription is; a customer or a property with its status
// beside its name, since a status gates a new reference and the picker hides
// no row (#79); and a value the form opens with kept as an option, each pick
// of a multiselect on its own, so an existing reference is never refused.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessFormField } from "../business-form-types"
import type { BusinessRecord } from "../business-modules"
import { fleetAndPlaceRows, keptOptions, keptValue, optionalRowOptions, rowOptions, stopContainerRows, subscriptionOptions } from "../place-pickers"
import { NO_ONE } from "../properties"
import { SERVING_KEY } from "../../prototype/route-schemes/matching"

const row = (id: string, name: string, status: string, over: Partial<BusinessRecord> = {}): BusinessRecord => ({
  id,
  name,
  context: "",
  status,
  owner: "",
  value: "",
  updated: "",
  description: "",
  facts: {},
  related: [],
  source: "Waste API",
  freshness: "",
  ...over,
})

describe("the subscription picker", () => {
  const atParkvej = row("subscription-1", "AGR-2408 · Residual 240 L", "Active", { recordKind: "Subscription", projectIds: ["project-copenhagen"], facts: { Property: "Parkvej 18" } })
  const atPoint = row("subscription-2", "AGR-2408 · Cardboard 660 L", "Pending", { recordKind: "Subscription", projectIds: ["project-copenhagen"], facts: { "Shared collection point": "Kongens Nytorv Shared Point" } })
  const elsewhere = row("subscription-3", "AGR-2512 · Residual 240 L", "Active", { recordKind: "Subscription", projectIds: ["project-harbor"], facts: { Property: "Dock 4" } })
  const agreement = row("agreement-2408", "AGR-2408 · Østerbro Housing", "Active", { recordKind: "Agreement", projectIds: ["project-copenhagen"] })

  test("offers the project's subscriptions alone, each with its place, and its status where it is not in force", () => {
    assert.deepEqual(subscriptionOptions([agreement, atParkvej, atPoint, elsewhere], "project-copenhagen"), [
      { value: "subscription-1", label: "AGR-2408 · Residual 240 L · Parkvej 18" },
      { value: "subscription-2", label: "AGR-2408 · Cardboard 660 L · Kongens Nytorv Shared Point · Pending" },
    ])
  })

  test("offers every subscription where the form names no project", () => {
    assert.equal(subscriptionOptions([atParkvej, elsewhere], undefined).length, 2)
  })
})

describe("a row picker", () => {
  test("names a row, and its status beside it where it is not Active", () => {
    assert.deepEqual(rowOptions([row("property-1", "Parkvej 18", "Active"), row("property-2", "Dock 4", "Inactive")]), [
      { value: "property-1", label: "Parkvej 18" },
      { value: "property-2", label: "Dock 4 · Inactive" },
    ])
  })
})

describe("the value a form opens with", () => {
  const offered = [{ value: "contact-mikkel", label: "Mikkel Sørensen" }]
  const select: BusinessFormField = { id: "responsibleCustomerId", label: "Responsible customer", type: "select" }
  const multiselect: BusinessFormField = { id: "ownerIds", label: "Owners", type: "multiselect" }

  test("stays offered as its id chip where no loaded row holds it", () => {
    assert.deepEqual(keptOptions(select, offered, "customer-01a0d2a4-a280-700b-8000-000000000009"), [...offered, { value: "customer-01a0d2a4-a280-700b-8000-000000000009", label: "customer-01a0d2a4-a280-700b-8000-000000000009" }])
    assert.deepEqual(keptOptions(select, offered, "contact-mikkel"), offered)
    assert.deepEqual(keptOptions(select, offered, ""), offered)
  })

  test("keeps each pick of a multiselect on its own", () => {
    assert.deepEqual(keptOptions(multiselect, offered, "contact-mikkel, customer-01a0d2a4-a280-700b-8000-000000000009"), [...offered, { value: "customer-01a0d2a4-a280-700b-8000-000000000009", label: "customer-01a0d2a4-a280-700b-8000-000000000009" }])
  })

  test("is the value the dialog opened with, not a pick made since: a member ticked before the project changed is flagged, not kept", () => {
    const opened = { memberPropertyIds: "property-a" }
    const now = { memberPropertyIds: "property-a, property-b" }
    assert.equal(keptValue(multiselect.id, now, opened), undefined, "no such field opened")
    assert.equal(keptValue("memberPropertyIds", now, opened), "property-a")
    assert.equal(keptValue("memberPropertyIds", now, {}), undefined, "a create opens with nothing to keep")
    assert.equal(keptValue("memberPropertyIds", now, undefined), "property-a, property-b", "a dialog that says nothing of its opening keeps what it holds, as before")
  })
})

describe("an optional single pick", () => {
  test("offers None first, so a responsible customer picked can be taken back", () => {
    assert.deepEqual(optionalRowOptions([row("contact-mikkel", "Mikkel Sørensen", "Active")]), [
      { value: NO_ONE, label: "None" },
      { value: "contact-mikkel", label: "Mikkel Sørensen" },
    ])
  })
})

describe("the fleet and the places a route names (#673)", () => {
  const cairo = "project-cairo"
  const copenhagen = "project-copenhagen"
  const truck = row("vehicle-1", "WH-24", "Active", { projectIds: [cairo], submittedValues: { resourceKind: "powered-vehicle" } })
  const trailer = row("vehicle-2", "TR-3", "Active", { projectIds: [cairo], submittedValues: { resourceKind: "trailer" } })
  const truckElsewhere = row("vehicle-3", "WH-11", "Active", { projectIds: [copenhagen], submittedValues: { resourceKind: "powered-vehicle" } })
  const trailerElsewhere = row("vehicle-4", "TR-9", "Active", { projectIds: [copenhagen], submittedValues: { resourceKind: "trailer" } })
  const driver = row("driver-1", "Freja Holm", "Active", { projectIds: [cairo] })
  const driverElsewhere = row("driver-2", "Mads Jensen", "Active", { projectIds: [copenhagen] })
  const depot = row("depot-1", "Cairo Yard", "Active", { projectIds: [cairo] })
  const depotElsewhere = row("depot-2", "Copenhagen Central Yard", "Active", { projectIds: [copenhagen] })
  const station = row("station-1", "ARC Amager", "Active")
  const rows = { fleet: [truck, trailer, truckElsewhere, trailerElsewhere], drivers: [driver, driverElsewhere], depots: [depot, depotElsewhere], stations: [station] }
  const ids = (fieldId: string, projectId: string | undefined) => fleetAndPlaceRows(fieldId, rows, projectId)?.map((record) => record.id)

  test("offers the project's powered vehicles, trailers, drivers and depots alone, each field its own kind", () => {
    assert.deepEqual(ids("vehicleId", cairo), ["vehicle-1"])
    assert.deepEqual(ids("trailerId", cairo), ["vehicle-2"])
    assert.deepEqual(ids("driverId", cairo), ["driver-1"])
    assert.deepEqual(ids("depotId", cairo), ["depot-1"])
  })

  test("offers the company's unloading stations in every project, since a station names none", () => {
    assert.deepEqual(ids("unloadingStationId", cairo), ["station-1"])
    assert.deepEqual(ids("unloadingStationId", copenhagen), ["station-1"])
  })

  test("follows the project: another one picked offers its own", () => {
    assert.deepEqual(ids("vehicleId", copenhagen), ["vehicle-3"])
    assert.deepEqual(ids("driverId", copenhagen), ["driver-2"])
    assert.deepEqual(ids("depotId", copenhagen), ["depot-2"])
  })

  test("offers every row of the kind before a project is picked", () => {
    assert.deepEqual(ids("vehicleId", undefined), ["vehicle-1", "vehicle-3"])
    assert.deepEqual(ids("trailerId", ""), ["vehicle-2", "vehicle-4"])
  })

  test("hides no row by status: a retired vehicle of the project is offered, and the API says why it is refused", () => {
    const retired = row("vehicle-5", "WH-99", "Retired", { projectIds: [cairo], submittedValues: { resourceKind: "powered-vehicle" } })
    assert.deepEqual(fleetAndPlaceRows("vehicleId", { ...rows, fleet: [truck, retired] }, cairo)?.map((record) => record.id), ["vehicle-1", "vehicle-5"])
  })

  test("answers nothing for a field of another kind", () => {
    assert.equal(fleetAndPlaceRows("containerId", rows, cairo), undefined)
  })
})

describe("the containers Add stop offers", () => {
  const serving = (periods: readonly { from: string; until: string | null }[]) => ({
    submittedValues: { [SERVING_KEY]: JSON.stringify({ asOf: "2026-12-11", periods: periods.map((period) => ({ ...period, areaIds: [], areaNames: [], fractions: ["Glass"] })) }) },
  })
  const placed = row("container-1", "BIN-91005", "No stock record", serving([{ from: "2026-01-01", until: null }]))
  const servesLater = row("container-2", "BIN-91006", "No stock record", serving([{ from: "2027-01-04", until: null }]))
  const inStock = row("container-3", "BIN-91002", "No stock record", serving([]))
  const ended = row("container-4", "BIN-91007", "No stock record", serving([{ from: "2026-01-01", until: "2026-12-11" }]))

  test("a stop that empties a container offers only those a placement serves today or later, which the API can collect", () => {
    assert.deepEqual(stopContainerRows([placed, servesLater, inStock, ended], "empty").map((record) => record.name), ["BIN-91005", "BIN-91006"])
    assert.deepEqual(stopContainerRows([placed, inStock], "swap").map((record) => record.name), ["BIN-91005"])
  })

  test("a delivery brings a container from stock, so every container is offered", () => {
    assert.deepEqual(stopContainerRows([placed, inStock, ended], "deliver").map((record) => record.name), ["BIN-91005", "BIN-91002", "BIN-91007"])
  })
})
