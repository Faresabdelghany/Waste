// The pickers the Pilot's forms name a row by (#184): a property with its
// status beside its name; a value the form opens with kept as an option, each
// pick of a multiselect on its own, so an existing reference is never refused.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessFormField } from "../business-form-types"
import type { BusinessRecord } from "../business-modules"
import { CONTAINER_COMMAND_FORMS } from "../containers"
import { fleetAndPlaceRows, frequencyOptions, keptOptions, keptValue, referableRows, rowOptions, STATION_PROJECTS_KEY, stationServes, statusOffered, stopContainerRows } from "../place-pickers"
import { NO_ONE } from "../form-values"
import { NO_SERVED_PROPERTY, NO_STOCKING_WAREHOUSE, STOCKING_WAREHOUSES } from "../referable"
import { ROUTE_COMMAND_FORMS, ROUTE_CREATE_FORM } from "../routes"
import { SERVING_KEY } from "../../prototype/route-schemes/matching"

const fieldOf = (schema: { sections: readonly { fields: readonly BusinessFormField[] }[] }, id: string): BusinessFormField => {
  const found = schema.sections.flatMap((section) => section.fields).find((field) => field.id === id)
  assert.ok(found, id)
  return found
}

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

describe("a row picker", () => {
  test("names a row, and its status beside it where it is not Active", () => {
    assert.deepEqual(rowOptions([row("property-1", "Parkvej 18", "Active"), row("property-2", "Dock 4", "Inactive")]), [
      { value: "property-1", label: "Parkvej 18" },
      { value: "property-2", label: "Dock 4 · Inactive" },
    ])
  })
})

describe("the value a form opens with", () => {
  const offered = [{ value: "depot-nordhavn", label: "Nordhavn Depot" }]
  const select: BusinessFormField = { id: "homeDepotId", label: "Home depot", type: "select" }
  const multiselect: BusinessFormField = { id: "zoneIds", label: "Planning areas", type: "multiselect" }

  test("stays offered as its id chip where no loaded row holds it", () => {
    assert.deepEqual(keptOptions(select, offered, "depot-01a0d2a4-a280-7010-8000-000000000009"), [...offered, { value: "depot-01a0d2a4-a280-7010-8000-000000000009", label: "depot-01a0d2a4-a280-7010-8000-000000000009" }])
    assert.deepEqual(keptOptions(select, offered, "depot-nordhavn"), offered)
    assert.deepEqual(keptOptions(select, offered, ""), offered)
  })

  test("keeps each pick of a multiselect on its own", () => {
    assert.deepEqual(keptOptions(multiselect, offered, "depot-nordhavn, depot-01a0d2a4-a280-7010-8000-000000000009"), [...offered, { value: "depot-01a0d2a4-a280-7010-8000-000000000009", label: "depot-01a0d2a4-a280-7010-8000-000000000009" }])
  })

  test("is the value the dialog opened with, not a pick made since: a pick made before the project changed is flagged, not kept", () => {
    const opened = { projectIds: "project-a" }
    const now = { projectIds: "project-a, project-b" }
    assert.equal(keptValue(multiselect.id, now, opened), undefined, "no such field opened")
    assert.equal(keptValue("projectIds", now, opened), "project-a")
    assert.equal(keptValue("projectIds", now, {}), undefined, "a create opens with nothing to keep")
    assert.equal(keptValue("projectIds", now, undefined), "project-a, project-b", "a dialog that says nothing of its opening keeps what it holds, as before")
  })
})

describe("a container's service frequency", () => {
  test("offers none first, so a frequency picked can be taken back", () => {
    assert.deepEqual(frequencyOptions([{ value: "frequency-weekly", label: "Weekly" }]), [
      { value: NO_ONE, label: "Not emptied on a schedule" },
      { value: "frequency-weekly", label: "Weekly" },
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
  // A field named by its id alone, its relation naming no statuses: the shape the allocations' and the tickets' fields have.
  const ids = (fieldId: string, projectId: string | undefined) => fleetAndPlaceRows({ id: fieldId }, rows, projectId)?.map((record) => record.id)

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

  test("offers a station naming projects on a route of those projects alone, one naming none in every project, and every station before a project is known (#759)", () => {
    const copenhagens = row("station-5", "Prøvestenen", "Active", { submittedValues: { [STATION_PROJECTS_KEY]: `${copenhagen},project-harbor` } })
    const served = { ...rows, stations: [station, copenhagens] }
    const offered = (projectId: string | undefined) => fleetAndPlaceRows({ id: "unloadingStationId" }, served, projectId)?.map((record) => record.id)
    assert.deepEqual(offered(cairo), ["station-1"], "Cairo is not offered Copenhagen's station")
    assert.deepEqual(offered(copenhagen), ["station-1", "station-5"])
    assert.deepEqual(offered(undefined), ["station-1", "station-5"])
    assert.equal(stationServes(copenhagens, "project-harbor"), true)
    assert.equal(stationServes(station, cairo), true, "a station naming none serves every project")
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

  test("hides no row by status where the field's relation names none: a retired vehicle of the project is offered, and the API says why it is refused", () => {
    const retired = row("vehicle-5", "WH-99", "Retired", { projectIds: [cairo], submittedValues: { resourceKind: "powered-vehicle" } })
    assert.deepEqual(fleetAndPlaceRows({ id: "vehicleId" }, { ...rows, fleet: [truck, retired] }, cairo)?.map((record) => record.id), ["vehicle-1", "vehicle-5"])
  })

  test("a route's Assign and New route offer an active crew and a station that receives loads alone (#759)", () => {
    const retiredTrailer = row("vehicle-6", "TR-0", "Retired", { projectIds: [cairo], submittedValues: { resourceKind: "trailer" } })
    const inMaintenance = row("vehicle-7", "WH-30", "Maintenance", { projectIds: [cairo], submittedValues: { resourceKind: "powered-vehicle" } })
    const inactive = row("driver-3", "Omar Said", "Inactive", { projectIds: [cairo] })
    const suspended = row("driver-4", "Karim Adel", "Suspended", { projectIds: [cairo] })
    const seasonal = row("station-2", "Nordkaj", "Seasonal")
    const draft = row("station-3", "Sydkaj", "Draft")
    const closed = row("station-4", "Østkaj", "Closed")
    const wider = { fleet: [truck, trailer, retiredTrailer, inMaintenance], drivers: [driver, inactive, suspended], depots: [depot], stations: [station, seasonal, draft, closed] }
    for (const [name, schema] of [["Assign", ROUTE_COMMAND_FORMS.assign], ["New route", ROUTE_CREATE_FORM]] as const) {
      const offered = (fieldId: string) => fleetAndPlaceRows(fieldOf(schema, fieldId), wider, cairo)?.map((record) => record.id)
      assert.deepEqual(offered("vehicleId"), ["vehicle-1"], `${name}: no vehicle in maintenance`)
      assert.deepEqual(offered("driverId"), ["driver-1"], `${name}: no inactive or suspended driver`)
      assert.deepEqual(offered("unloadingStationId"), ["station-1", "station-2"], `${name}: no draft or closed station`)
    }
    assert.deepEqual(fleetAndPlaceRows(fieldOf(ROUTE_COMMAND_FORMS.assign, "trailerId"), wider, cairo)?.map((record) => record.id), ["vehicle-2"], "no retired trailer")
    const kept = keptOptions(fieldOf(ROUTE_COMMAND_FORMS.assign, "driverId"), rowOptions(fleetAndPlaceRows(fieldOf(ROUTE_COMMAND_FORMS.assign, "driverId"), wider, cairo) ?? []), "driver-3", () => "Omar Said · Inactive")
    assert.deepEqual(kept.map((option) => option.value), ["driver-1", "driver-3"], "the driver a route already names stays offered")
  })

  test("answers nothing for a field of another kind", () => {
    assert.equal(fleetAndPlaceRows({ id: "containerId" }, rows, cairo), undefined)
  })
})

describe("the containers Add stop offers", () => {
  const serving = (periods: readonly { from: string; until: string | null }[]) => ({
    submittedValues: { [SERVING_KEY]: JSON.stringify({ asOf: "2026-12-11", periods: periods.map((period) => ({ ...period, areaIds: [], areaNames: [], fractions: ["Glass"] })) }) },
  })
  const placed = row("container-1", "BIN-91005", "No stock movement", serving([{ from: "2026-01-01", until: null }]))
  const servesLater = row("container-2", "BIN-91006", "No stock movement", serving([{ from: "2027-01-04", until: null }]))
  const inStock = row("container-3", "BIN-91002", "No stock movement", serving([]))
  const ended = row("container-4", "BIN-91007", "No stock movement", serving([{ from: "2026-01-01", until: "2026-12-11" }]))

  test("a stop that empties a container offers only those a placement serves today or later, which the API can collect", () => {
    assert.deepEqual(stopContainerRows([placed, servesLater, inStock, ended], "empty").map((record) => record.name), ["BIN-91005", "BIN-91006"])
    assert.deepEqual(stopContainerRows([placed, inStock], "swap").map((record) => record.name), ["BIN-91005"])
  })

  test("a delivery brings a container from stock, so every container is offered", () => {
    assert.deepEqual(stopContainerRows([placed, inStock, ended], "deliver").map((record) => record.name), ["BIN-91005", "BIN-91002", "BIN-91007"])
  })
})

describe("a new reference's picker (#746, #748): the form's project's rows, in a status the API takes a new one in", () => {
  test("a status allowed as the domain's token matches the label a row shows", () => {
    assert.equal(statusOffered(STOCKING_WAREHOUSES, { status: "Restricted" }), true)
    assert.equal(statusOffered(STOCKING_WAREHOUSES, { status: "Draft" }), false)
    assert.equal(statusOffered(undefined, { status: "Closed" }), true, "a relation naming no statuses offers every row")
    assert.equal(statusOffered({ allowedStatuses: ["Upcoming", "Active"] }, { status: "Active" }), true, "labels allowed as before")
  })

  test("Receive, Return, Transfer and Adjust offer the container's project's active and restricted warehouses alone, and say why when none is", () => {
    const warehouses = [
      row("warehouse-west", "Warehouse West", "Active", { projectIds: ["project-copenhagen"] }),
      row("warehouse-satellite", "Harbor Satellite Warehouse", "Restricted", { projectIds: ["project-cairo"] }),
      row("warehouse-cairo", "CAIRO Nasr City Bin Store", "Draft", { projectIds: ["project-cairo"] }),
      row("warehouse-closed", "Jev test", "Closed", { projectIds: ["project-cairo"] }),
      row("warehouse-cairo-2", "CAIRO Heliopolis Store", "Active", { projectIds: ["project-cairo"] }),
    ]
    for (const name of ["receive", "return", "transfer", "adjust"] as const) {
      const field = fieldOf(CONTAINER_COMMAND_FORMS[name], "warehouseId")
      assert.deepEqual(referableRows(field, warehouses, "project-cairo").map((record) => record.id), ["warehouse-satellite", "warehouse-cairo-2"], name)
      assert.deepEqual(referableRows(field, warehouses.slice(0, 4).filter((record) => record.id !== "warehouse-satellite"), "project-cairo"), [], `${name}: none to offer`)
      assert.equal(field.emptyLabel, NO_STOCKING_WAREHOUSE, name)
    }
    assert.deepEqual(referableRows(fieldOf(ROUTE_COMMAND_FORMS["add-stop"], "warehouseId"), warehouses, "project-copenhagen").map((record) => record.id), ["warehouse-west"], "a stop's warehouse it goes back to")
  })

  test("Issue into service, a delivery and Add stop offer the project's active properties alone, and say why when none is", () => {
    const properties = [row("property-a", "A", "Active", { projectIds: ["project-cairo"] }), row("property-b", "B", "Inactive", { projectIds: ["project-cairo"] })]
    for (const field of [fieldOf(CONTAINER_COMMAND_FORMS.issue, "propertyId"), fieldOf(ROUTE_COMMAND_FORMS["add-stop"], "deliveryPropertyId"), fieldOf(ROUTE_COMMAND_FORMS["add-stop"], "propertyId")]) {
      assert.deepEqual(referableRows(field, properties, "project-cairo").map((record) => record.id), ["property-a"], field.id)
      assert.equal(field.emptyLabel, NO_SERVED_PROPERTY, field.id)
    }
  })

  test("a value the form opens with that no longer qualifies stays offered, by its name", () => {
    const select: Pick<BusinessFormField, "type"> = { type: "select" }
    const offered = [{ value: "warehouse-west", label: "Warehouse West · Active" }]
    assert.deepEqual(keptOptions(select, offered, "warehouse-closed", (value) => (value === "warehouse-closed" ? "Jev test · Closed" : undefined)), [...offered, { value: "warehouse-closed", label: "Jev test · Closed" }])
    assert.deepEqual(keptOptions(select, offered, "warehouse-gone", () => undefined), [...offered, { value: "warehouse-gone", label: "warehouse-gone" }], "its id where no row holds it")
  })

})
