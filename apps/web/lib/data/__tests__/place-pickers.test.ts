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
import { subscriptionFormSchema, subscriptionProjectOf } from "../agreements"
import { CONTAINER_COMMAND_FORMS } from "../containers"
import { fleetAndPlaceRows, issueSubscriptionOptions, keptOptions, keptValue, optionalRowOptions, referableRows, rowOptions, STATION_PROJECTS_KEY, stationServes, statusOffered, stopContainerRows, subscriptionOptions } from "../place-pickers"
import { NO_ONE } from "../properties"
import { NO_FITTING_SUBSCRIPTION, NO_STOCKING_WAREHOUSE, SERVED_PROPERTIES, SERVING_POINTS, STOCKING_WAREHOUSES } from "../referable"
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

  test("Add subscription offers the agreement's project's active properties and open or restricted points, the project read off the agreement", () => {
    const agreement = row("agreement-cai", "CAI-AGR-001", "Active", { recordKind: "Agreement", projectIds: ["project-cairo"] })
    const values = { agreementId: "agreement-cai" }
    const project = subscriptionProjectOf(values, [agreement])
    assert.equal(project, "project-cairo")
    const properties = [
      row("property-parkvej", "Parkvej 18", "Active", { projectIds: ["project-copenhagen"] }),
      row("property-tower-a", "CAIRO Nasr Tower A", "Active", { projectIds: ["project-cairo"] }),
      row("property-tower-b", "CAIRO Nasr Tower B", "Inactive", { projectIds: ["project-cairo"] }),
    ]
    const points = [
      row("point-open", "Nasr Point", "Open", { projectIds: ["project-cairo"] }),
      row("point-draft", "Nasr Draft Point", "Draft", { projectIds: ["project-cairo"] }),
      row("point-cph", "Kongens Nytorv", "Open", { projectIds: ["project-copenhagen"] }),
    ]
    const property = fieldOf(subscriptionFormSchema, "propertyId")
    const point = fieldOf(subscriptionFormSchema, "sharedPointId")
    assert.equal(property.relation?.allowedStatuses, SERVED_PROPERTIES.allowedStatuses)
    assert.equal(point.relation?.allowedStatuses, SERVING_POINTS.allowedStatuses)
    assert.deepEqual(referableRows(property, properties, project).map((record) => record.id), ["property-tower-a"])
    assert.deepEqual(referableRows(point, points, project).map((record) => record.id), ["point-open"])
    assert.equal(subscriptionProjectOf({ agreementId: "agreement-gone" }, [agreement]), undefined, "no project where the agreement is not held: every project's then")
  })

  test("Add stop's property and point are the route's project's served ones", () => {
    const properties = [row("property-a", "A", "Active", { projectIds: ["project-cairo"] }), row("property-b", "B", "Inactive", { projectIds: ["project-cairo"] })]
    assert.deepEqual(referableRows(fieldOf(ROUTE_COMMAND_FORMS["add-stop"], "propertyId"), properties, "project-cairo").map((record) => record.id), ["property-a"])
    const points = [row("point-a", "A", "Restricted", { projectIds: ["project-cairo"] }), row("point-b", "B", "Closed", { projectIds: ["project-cairo"] })]
    assert.deepEqual(referableRows(fieldOf(ROUTE_COMMAND_FORMS["add-stop"], "sharedCollectionPointId"), points, "project-cairo").map((record) => record.id), ["point-a"])
  })

  test("a value the form opens with that no longer qualifies stays offered, by its name", () => {
    const select: Pick<BusinessFormField, "type"> = { type: "select" }
    const offered = [{ value: "warehouse-west", label: "Warehouse West · Active" }]
    assert.deepEqual(keptOptions(select, offered, "warehouse-closed", (value) => (value === "warehouse-closed" ? "Jev test · Closed" : undefined)), [...offered, { value: "warehouse-closed", label: "Jev test · Closed" }])
    assert.deepEqual(keptOptions(select, offered, "warehouse-gone", () => undefined), [...offered, { value: "warehouse-gone", label: "warehouse-gone" }], "its id where no row holds it")
  })

  test("a refused subscription is told by what it is, never by the minute it was made", () => {
    assert.equal(subscriptionFormSchema.pendingName, "The new subscription")
  })
})

describe("Issue into service's subscription picker (#754)", () => {
  const project = { projectIds: ["project-cairo"] }
  const product = (id: string, containerType?: string) => row(id, id, "Active", { ...project, submittedValues: containerType === undefined ? {} : { containerType } })
  const subscription = (id: string, productId: string, quantity: string) =>
    row(id, id, "Active", { ...project, recordKind: "Subscription", facts: { Property: "City Stars Mall" }, submittedValues: { productId, quantity } })
  const serving = (subscriptionId: string, from: string, until: string | null = null) => JSON.stringify({ asOf: "2026-12-13", periods: [{ from, until, areaIds: [], fractions: [], subscriptionId }] })
  const bin = (id: string, containerType: string, servingAt?: string) => row(id, id, "In service", { ...project, submittedValues: { containerType, ...(servingAt === undefined ? {} : { [SERVING_KEY]: servingAt }) } })

  const products = [product("product-1100", "master-1100"), product("product-any")]
  const residual = subscription("subscription-residual", "product-1100", "2")
  const anything = subscription("subscription-any", "product-any", "1")
  const issuing = bin("container-240", "master-240")

  test("offers only the subscriptions whose product takes the container's type, a product naming none taking any", () => {
    const offered = issueSubscriptionOptions([residual, anything], { products, containers: [] }, issuing, "project-cairo", "2026-12-13")
    assert.deepEqual(offered.map((option) => option.value), ["subscription-any"])
    const big = bin("container-1100", "master-1100")
    assert.deepEqual(issueSubscriptionOptions([residual, anything], { products, containers: [] }, big, "project-cairo", "2026-12-13").map((option) => option.value), ["subscription-residual", "subscription-any"])
  })

  test("lists a subscription holding its quantity from the first day disabled, saying why, and offers it again from the day a placement ends", () => {
    const big = bin("container-1100", "master-1100")
    const containers = [bin("container-a", "master-1100", serving("subscription-residual", "2026-01-01")), bin("container-b", "master-1100", serving("subscription-residual", "2026-06-01", "2027-01-01"))]
    const [full] = issueSubscriptionOptions([residual], { products, containers }, big, "project-cairo", "2026-12-13")
    assert.deepEqual(full, { value: "subscription-residual", label: "subscription-residual · City Stars Mall · full: 2 of 2 in service", disabled: true })
    const [free] = issueSubscriptionOptions([residual], { products, containers }, big, "project-cairo", "2027-01-01")
    assert.equal(free.disabled, undefined)
  })

  test("offers only the subscriptions whose product collects the fraction picked, a product naming none collecting any, and every one before a fraction is picked (#792)", () => {
    const fractioned = (id: string, wasteFraction?: string) => row(id, id, "Active", { ...project, submittedValues: wasteFraction === undefined ? {} : { wasteFraction } })
    const paper = subscription("subscription-paper", "product-paper", "2")
    const either = subscription("subscription-either", "product-either", "2")
    const read = { products: [fractioned("product-paper", "master-paper"), fractioned("product-either")], containers: [] }
    assert.deepEqual(issueSubscriptionOptions([paper, either], read, issuing, "project-cairo", "2026-12-13", "master-residual").map((option) => option.value), ["subscription-either"])
    assert.deepEqual(issueSubscriptionOptions([paper, either], read, issuing, "project-cairo", "2026-12-13", "master-paper").map((option) => option.value), ["subscription-paper", "subscription-either"])
    assert.deepEqual(issueSubscriptionOptions([paper, either], read, issuing, "project-cairo", "2026-12-13").map((option) => option.value), ["subscription-paper", "subscription-either"])
  })

  test("asks for the fraction before the subscription, so the subscriptions offered follow it", () => {
    const ids = CONTAINER_COMMAND_FORMS.issue.sections[0].fields.map((field) => field.id)
    assert.ok(ids.indexOf("wasteFractionId") < ids.indexOf("subscriptionId"))
  })

  test("says why when none takes the container", () => {
    const field = CONTAINER_COMMAND_FORMS.issue.sections[0].fields.find((candidate) => candidate.id === "subscriptionId")
    assert.equal(field?.emptyLabel, NO_FITTING_SUBSCRIPTION)
  })
})
