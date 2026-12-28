// The CSV import (#291 slice 12) over one company: its templates, the
// preview that stores nothing, and a run written a batch at a time, safe to
// send twice — for each kind, the records it makes, the ones it matches and
// changes or leaves as they stand, and the rows it refuses in the families'
// own sentences, the column first. Then the grants, per request and per row,
// and the fences: a run of a project the caller does not work in, and
// another company's, are runs that do not exist here.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { AuditEvent } from "@waste/contracts/audit"
import { ContainerType, ServiceFrequency, WasteFraction } from "@waste/contracts/catalogue"
import { CollectionCalendar } from "@waste/contracts/collection-calendars"
import { Container, ContainerServicePlacement } from "@waste/contracts/containers"
import { Driver, Vehicle } from "@waste/contracts/fleet"
import { Depot } from "@waste/contracts/places"
import { PlanningAreaBoundary } from "@waste/contracts/planning-areas"
import { Property } from "@waste/contracts/properties"
import { ImportBatchResult, ImportPreview, ImportRun, ImportRunRow, type ImportKind, type ImportRowResult } from "@waste/contracts/imports"
import { Page } from "@waste/contracts/pagination"
import { VehicleType } from "@waste/contracts/vehicle-types"
import { createDb, type Database } from "@waste/db/client"
import { CHANGE_REASON_HEADER } from "@waste/domain/audit/vocabulary"
import { IMPORT_COLUMNS } from "@waste/domain/imports/columns"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { warehouseIn } from "./stock-fixtures"
import { dropTenant, grantRole, seedTenant, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the runs' rows, a ledger `wms_api` may not delete. */
const owner = ownerUnderTest()
const ImportRunPage = Page(ImportRun)
const ImportRunRowPage = Page(ImportRunRow)
const PropertyPage = Page(Property)
const PlacementPage = Page(ContainerServicePlacement)
const AuditEventPage = Page(AuditEvent)

const JANUARY = "2026-01-01"
const JULY = "2026-07-01"

/** A property row, residential and named by its address unless `more` says otherwise. */
const home = (address: string, more: Cells = {}): Cells => ({ address, name: address, kind: "residential", ...more })

type Cells = Record<string, string>
type Schema<T> = { parse: (value: unknown) => T }

/** A file's rows as the browser sends them: the header is row 1, so the first record is row 2. */
const rowsOf = (...cells: Cells[]) => cells.map((values, index) => ({ row: index + 2, values }))

/** What a row came to, less what only the database knows. */
const outcome = (result: ImportRowResult | undefined) => (result === undefined ? undefined : { row: result.row, outcome: result.outcome, key: result.key, detail: result.detail })

describe("the import endpoints", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let a: Tenant
  let b: Tenant
  let app: ReturnType<typeof createApp>
  let olivia: Call
  /** The custom role on Copenhagen Central only: the import's grants, and `view` and `edit` on Properties and nothing more, so a new property is refused and a match written. */
  let viewer: Call
  /** The Service Provider Manager: no grant on the import at all. */
  let lars: Call
  /** Another company's administrator. */
  let other: Call
  /** Another company's viewer: the import's own grant and nothing on what it writes. */
  let ungranted: Call
  let copenhagen: string
  let harbor: string

  let parkvej: Property
  let bin: ContainerType

  const create = async <T extends { id: string }>(call: Call, path: string, values: unknown, schema: Schema<T>): Promise<T> =>
    created(call, path, await call(path, { method: "POST", body: values }), schema)

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    copenhagen = a.projects.copenhagen.id
    harbor = a.projects.harbor.id
    await grantRole(pool, a.companyId, a.roles.viewer.id, [
      { moduleKey: "improve.imports", actions: ["view", "create"] },
      { moduleKey: "customers.properties", actions: ["view", "edit"] },
    ])
    await grantRole(pool, b.companyId, b.roles.viewer.id, [{ moduleKey: "improve.imports", actions: ["view", "create"] }])
    app = createApp({ probe: pool, pool, verifier: keys.verifier })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    lars = callingAs(app, keys, a.users.lars, a.companyId)
    other = callingAs(app, keys, b.users.olivia, b.companyId)
    ungranted = callingAs(app, keys, b.users.viewer, b.companyId)

    parkvej = await create(olivia, "/properties", { projectId: copenhagen, name: "Parkvej 18", address: "Parkvej 18, 2100 København Ø", kind: "residential" }, Property)
    bin = await create(olivia, "/container-types", { name: "240 L bin", volumeLitres: 240 }, ContainerType)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    if (b) await dropTenant(pool, b.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  const preview = async (call: Call, kind: ImportKind, rows: ReturnType<typeof rowsOf>, projectId?: string): Promise<ImportPreview> => {
    const response = await call("/imports/preview", { method: "POST", body: { kind, projectId, fileName: `${kind}.csv`, rows } })
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return ImportPreview.parse(await response.json())
  }
  const startRun = (call: Call, kind: ImportKind, rowCount: number, projectId?: string): Promise<ImportRun> =>
    create(call, "/imports", { kind, projectId, fileName: `${kind}.csv`, rowCount }, ImportRun)
  const sendBatch = async (call: Call, run: ImportRun, rows: ReturnType<typeof rowsOf>): Promise<ImportBatchResult> => {
    const response = await call(`/imports/${run.id}/rows`, { method: "POST", body: { rows } })
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()))
    assert.equal(response.headers.get("location"), null, "the rows are appended to the run's ledger and read there")
    return ImportBatchResult.parse(await response.json())
  }
  const commit = async (call: Call, kind: ImportKind, rows: ReturnType<typeof rowsOf>, projectId?: string): Promise<ImportBatchResult> =>
    sendBatch(call, await startRun(call, kind, rows.length, projectId), rows)
  const propertiesNamed = async (name: string): Promise<Property[]> =>
    PropertyPage.parse(await (await olivia("/properties?limit=200")).json()).items.filter((property) => property.name === name)
  const read = async <T>(path: string, schema: Schema<T>, call: Call = olivia): Promise<T> => {
    const response = await call(path)
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
    return schema.parse(await response.json())
  }

  describe("GET /imports/templates/:kind", () => {
    test("answers each kind's header row as a UTF-8 CSV attachment, with commas or, asked, semicolons", async () => {
      for (const kind of ["properties", "containers", "waste-fractions"] as const) {
        const response = await olivia(`/imports/templates/${kind}`)
        assert.equal(response.status, 200)
        assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8")
        assert.equal(response.headers.get("content-disposition"), `attachment; filename="${kind}-import-template.csv"`)
        const bytes = new Uint8Array(await response.arrayBuffer())
        assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "the byte-order mark a spreadsheet reads UTF-8 by")
        assert.equal(new TextDecoder().decode(bytes.slice(3)), `${IMPORT_COLUMNS[kind].map((column) => column.header).join(",")}\r\n`)
      }
      const semicolons = await olivia("/imports/templates/properties?separator=semicolon")
      assert.equal((await semicolons.text()).replace(/^﻿/, ""), `${IMPORT_COLUMNS.properties.map((column) => column.header).join(";")}\r\n`)
    })

    test("refuses a kind there is no import of, and a role without the import's grant", async () => {
      assert.equal((await olivia("/imports/templates/collection-routes")).status, 400)
      assert.equal((await lars("/imports/templates/properties")).status, 403)
    })
  })

  describe("POST /imports/preview", () => {
    test("answers what each property row would become and stores nothing: made, matched and left, matched and changed, refused in the column's sentence", async () => {
      const result = await preview(
        olivia,
        "properties",
        rowsOf(
          home("Nordhavn 1"),
          home(parkvej.address, { name: parkvej.name }),
          home(parkvej.address, { name: parkvej.name, notes: "Gate code 1234" }),
          { name: "No Address", kind: "residential" },
          { address: "Nordhavn 2", name: "No Kind" },
          home("Nordhavn 3", { kind: "castle" }),
          // The first row made Nordhavn 1: this one sees it, as the commit would.
          home("nordhavn 1", { name: "Nordhavn 1", "registry id": "100023456" }),
        ),
        copenhagen,
      )
      const rows = result.rows.map(outcome)
      assert.deepEqual(rows[0], { row: 2, outcome: "created", key: "address Nordhavn 1", detail: null })
      assert.deepEqual(rows[1], { row: 3, outcome: "unchanged", key: `address ${parkvej.address}`, detail: null })
      assert.equal(result.rows[1]?.resourceId, parkvej.id)
      assert.deepEqual(rows[2], { row: 4, outcome: "updated", key: `address ${parkvej.address}`, detail: null })
      assert.deepEqual(rows[3], { row: 5, outcome: "refused", key: null, detail: "address: give it on every row" })
      assert.deepEqual(rows[4], { row: 6, outcome: "refused", key: "address Nordhavn 2", detail: "kind: give it on every row" })
      assert.match(rows[5]?.detail ?? "", /^kind: Invalid option/)
      assert.deepEqual(rows[6], { row: 8, outcome: "updated", key: "address nordhavn 1", detail: null })
      assert.deepEqual(result.counts, { created: 1, updated: 2, unchanged: 1, refused: 3 })

      assert.deepEqual(await propertiesNamed("Nordhavn 1"), [], "a preview stores nothing")
      assert.equal((await read(`/properties/${parkvej.id}`, Property)).notes, parkvej.notes)
    })

    test("refuses a cell under a header the kind does not know, at the cell, and holds the project to the kind", async () => {
      const unknown = await olivia("/imports/preview", { method: "POST", body: { kind: "properties", projectId: copenhagen, fileName: "p.csv", rows: rowsOf(home("X", { colour: "red" })) } })
      assert.equal(unknown.status, 400)
      const problem = await readProblem(unknown)
      assert.equal(problem.errors?.[0]?.path, "rows.0.values.colour")
      assert.match(problem.errors?.[0]?.message ?? "", /^Not a column of a properties import; the columns are address, name, kind/)

      const named = await olivia("/imports/preview", { method: "POST", body: { kind: "container-types", projectId: copenhagen, fileName: "t.csv", rows: rowsOf({ name: "X" }) } })
      assert.deepEqual((await readProblem(named)).errors, [{ path: "projectId", message: "These records are the company's, not a project's: an import of them names no project" }])
      const missing = await olivia("/imports/preview", { method: "POST", body: { kind: "properties", fileName: "p.csv", rows: rowsOf({ address: "X" }) } })
      assert.deepEqual((await readProblem(missing)).errors?.map((error) => error.path), ["projectId"])
      const outOfReach = await viewer("/imports/preview", { method: "POST", body: { kind: "properties", projectId: harbor, fileName: "p.csv", rows: rowsOf({ address: "X" }) } })
      assert.deepEqual((await readProblem(outOfReach)).errors, [{ path: "projectId", message: "Not a project this account works in" }])
    })

    test("asks the import's create and the target module's view of the request, and the target's create per row", async () => {
      assert.equal((await lars("/imports/preview", { method: "POST", body: { kind: "properties", projectId: copenhagen, fileName: "p.csv", rows: rowsOf(home("X")) } })).status, 403)
      const blind = await ungranted("/imports/preview", { method: "POST", body: { kind: "properties", projectId: b.projects.copenhagen.id, fileName: "p.csv", rows: rowsOf(home("X")) } })
      assert.equal(blind.status, 403)
      assert.equal((await readProblem(blind)).detail, "This account's role does not allow view on customers.properties")

      const result = await preview(viewer, "properties", rowsOf(home("Brand New 1"), home(parkvej.address, { name: parkvej.name, notes: "Ring first" })), copenhagen)
      assert.deepEqual(result.rows.map(outcome), [
        { row: 2, outcome: "refused", key: "address Brand New 1", detail: "This account's role does not allow create on customers.properties" },
        { row: 3, outcome: "updated", key: `address ${parkvej.address}`, detail: null },
      ])
    })
  })

  describe("POST /imports and POST /imports/:id/rows", () => {
    test("writes a run a batch at a time, records each row, answers a batch sent again as recorded, and refuses rows beyond the file", async () => {
      const run = await startRun(olivia, "properties", 3, copenhagen)
      assert.deepEqual([run.kind, run.projectId, run.rowCount, run.status, run.requestedBy], ["properties", copenhagen, 3, "running", a.users.olivia.id])
      assert.deepEqual(run.counts, { created: 0, updated: 0, unchanged: 0, refused: 0 })

      const first = rowsOf(home("Batch One"), { name: "No Address", kind: "residential" })
      const answered = await sendBatch(olivia, run, first)
      assert.deepEqual(answered.rows.map((row) => row.outcome), ["created", "refused"])
      assert.deepEqual(answered.run.counts, { created: 1, updated: 0, unchanged: 0, refused: 1 })
      assert.equal(answered.run.status, "running")
      const [made] = await propertiesNamed("Batch One")
      assert.equal(made?.id, answered.rows[0]?.resourceId)

      // The answer was lost and the batch is sent again whole: nothing is written twice.
      const again = await sendBatch(olivia, run, first)
      assert.deepEqual(again.rows, answered.rows)
      assert.deepEqual(again.run.counts, answered.run.counts)
      assert.equal((await propertiesNamed("Batch One")).length, 1)

      const tooMany = await olivia(`/imports/${run.id}/rows`, { method: "POST", body: { rows: [{ row: 4, values: home("Four") }, { row: 5, values: home("Five") }] } })
      assert.equal(tooMany.status, 409)
      assert.equal((await readProblem(tooMany)).detail, "The run holds 3 rows and has recorded 2; this batch would record 2 more")
      assert.deepEqual(await propertiesNamed("Four"), [], "a refused batch writes nothing")

      const last = await sendBatch(olivia, run, [{ row: 4, values: home("Batch One") }])
      assert.deepEqual(last.rows.map((row) => row.outcome), ["unchanged"])
      assert.equal(last.run.status, "completed")
      assert.deepEqual(last.run.counts, { created: 1, updated: 0, unchanged: 1, refused: 1 })

      const stored = await read(`/imports/${run.id}`, ImportRun)
      assert.deepEqual(stored.counts, last.run.counts)
      const rows = await read(`/imports/${run.id}/rows`, ImportRunRowPage)
      assert.deepEqual(rows.items.map((row) => [row.row, row.outcome]), [[2, "created"], [3, "refused"], [4, "unchanged"]])
      const refusals = await read(`/imports/${run.id}/rows?outcome=refused`, ImportRunRowPage)
      assert.deepEqual(refusals.items.map((row) => [row.row, row.detail]), [[3, "address: give it on every row"]])
    })

    test("writes properties, matching an address whatever its case and spacing", async () => {
      const result = await commit(
        olivia,
        "properties",
        rowsOf(
          { address: "Strandvejen 4, 2100 København Ø", name: "Strandvejen 4", kind: "residential" },
          { address: "  parkvej 18,   2100 København Ø ", name: "Parkvej 18", kind: "residential", "registry id": "100023456" },
          { address: "Parkvej 18, 2100 København Ø", name: "Parkvej 18", kind: "residential" },
          { address: "Søndergade 3", name: "Søndergade 3", kind: "castle" },
        ),
        copenhagen,
      )
      assert.deepEqual(result.rows.slice(0, 3).map(outcome), [
        { row: 2, outcome: "created", key: "address Strandvejen 4, 2100 København Ø", detail: null },
        // A cell is trimmed before it is read, whoever sent it.
        { row: 3, outcome: "updated", key: "address parkvej 18,   2100 København Ø", detail: null },
        { row: 4, outcome: "unchanged", key: "address Parkvej 18, 2100 København Ø", detail: null },
      ])
      assert.equal(result.rows[3]?.outcome, "refused")
      assert.match(result.rows[3]?.detail ?? "", /^kind: Invalid option/)
      assert.equal(result.rows[1]?.resourceId, parkvej.id)
      const corrected = await read(`/properties/${parkvej.id}`, Property)
      assert.equal(corrected.registryId, "100023456")
      assert.equal(corrected.address, "Parkvej 18, 2100 København Ø", "the key's own cell is never patched")
    })

    test("writes containers by label, naming the type, and refuses a label of another project and a type the company has not", async () => {
      await create(olivia, "/containers", { projectId: harbor, label: "HARBOR-1", containerTypeId: bin.id }, Container)
      const result = await commit(
        olivia,
        "containers",
        rowsOf(
          { label: "CPH-1", "container type": "240 L bin", barcode: "5701", ownership: "Customer" },
          { label: "CPH-1", "container type": "240 L bin", barcode: "5702" },
          { label: "HARBOR-1", "container type": "240 L bin" },
          { label: "CPH-2", "container type": "660 L bin" },
        ),
        copenhagen,
      )
      assert.deepEqual(result.rows.map(outcome), [
        { row: 2, outcome: "created", key: "label CPH-1", detail: null },
        { row: 3, outcome: "updated", key: "label CPH-1", detail: null },
        { row: 4, outcome: "refused", key: "label HARBOR-1", detail: "label: This company already has a container labelled HARBOR-1, in another project" },
        { row: 5, outcome: "refused", key: "label CPH-2", detail: "container type: No container type of this company is named 660 L bin" },
      ])
      const made = await read(`/containers/${result.rows[0]!.resourceId}`, Container)
      assert.deepEqual([made.projectId, made.containerTypeId, made.barcode, made.ownership], [copenhagen, bin.id, "5702", "customer"])
    })

    test("places a containers row's container at the property it names, once, corrects that placement, and refuses a place it cannot make out", async () => {
      await create(olivia, "/waste-fractions", { key: "residual-placed", name: "Residual (placed)" }, WasteFraction)
      const paper = await create(olivia, "/waste-fractions", { key: "paper-placed", name: "Paper (placed)" }, WasteFraction)
      const weekly = await create(olivia, "/service-frequencies", { projectId: copenhagen, name: "Import weekly", collectionsPerWeek: 1, weeksBetween: 1 }, ServiceFrequency)
      const standing = (label: string, more: Cells = {}): Cells => ({ label, "container type": "240 L bin", property: "parkvej 18, 2100 København Ø", "waste fraction": "Residual-Placed", "placed from": JANUARY, ...more })

      const nowhere = await commit(olivia, "containers", rowsOf(standing("PLACED-1")), copenhagen)
      assert.deepEqual(nowhere.rows.map(outcome), [
        { row: 2, outcome: "refused", key: "label PLACED-1", detail: "property: This project has no warehouse that takes stock, and a container is received into one before it is placed" },
      ])
      await warehouseIn(pool, a.companyId, copenhagen, "WH-IMPORT")

      const result = await commit(
        olivia,
        "containers",
        rowsOf(
          standing("PLACED-1"),
          standing("PLACED-1"),
          standing("PLACED-1", { "waste fraction": "paper-placed", "service frequency": "Import weekly" }),
          standing("PLACED-1", { "placed from": JULY }),
          { label: "PLACED-2", "container type": "240 L bin", "placed from": JANUARY },
          { label: "PLACED-2", "container type": "240 L bin", property: parkvej.address, "placed from": JANUARY },
          { label: "PLACED-2", "container type": "240 L bin", property: parkvej.address, "waste fraction": "residual-placed" },
          standing("PLACED-2", { property: "Nowhere 1" }),
          standing("PLACED-2", { "waste fraction": "glass-placed" }),
          standing("PLACED-2", { "service frequency": "Hourly" }),
        ),
        copenhagen,
      )
      assert.deepEqual(result.rows.slice(0, 3).map((row) => row.outcome), ["created", "unchanged", "updated"])
      assert.equal(result.rows[3]?.outcome, "refused", "it already stands somewhere, so it is not issued again")
      assert.deepEqual(result.rows.slice(4).map((row) => row.detail), [
        "property: give it with the placed from: a container is placed at a property",
        "waste fraction: give it with the property",
        "placed from: give it with the property",
        "property: No property of this project is at Nowhere 1",
        "waste fraction: No waste fraction of this company has the key glass-placed",
        "service frequency: No service frequency of this project is named Hourly",
      ])
      const placements = (await read(`/placements?containerId=${result.rows[0]!.resourceId}`, PlacementPage)).items
      assert.deepEqual(
        placements.map((placement) => [placement.propertyId, placement.wasteFractionId, placement.serviceFrequencyId, placement.validFrom, placement.validTo]),
        [[parkvej.id, paper.id, weekly.id, JANUARY, null]],
      )
    })

    test("writes the catalogue (O30 of #290): waste fractions by key, container types by name, vehicle types by key with their container types by name", async () => {
      const fractions = await commit(
        olivia,
        "waste-fractions",
        rowsOf(
          { key: "Hard-Plastic", name: "Hard plastic", "waste code": "200139", treatment: "Recycling" },
          { key: "hard-plastic", name: "Hard plastics", density: "45" },
          { key: "hard-plastic", name: "Hard plastics" },
          { key: "glass", name: "Glass", density: "9999" },
        ),
      )
      assert.deepEqual(fractions.rows.map(outcome), [
        { row: 2, outcome: "created", key: "key hard-plastic", detail: null },
        { row: 3, outcome: "updated", key: "key hard-plastic", detail: null },
        { row: 4, outcome: "unchanged", key: "key hard-plastic", detail: null },
        { row: 5, outcome: "refused", key: "key glass", detail: fractions.rows[3]!.detail },
      ])
      assert.match(fractions.rows[3]!.detail ?? "", /^density: /)
      const fraction = await read(`/waste-fractions/${fractions.rows[0]!.resourceId}`, WasteFraction)
      assert.deepEqual([fraction.key, fraction.name, fraction.wasteCode, fraction.treatment, fraction.densityKgPerCubicMetre], ["hard-plastic", "Hard plastics", "200139", "recycling", 45])

      const types = await commit(olivia, "container-types", rowsOf({ name: "660 L bin", volume: "660", "service seconds": "40" }, { name: "240 L bin", "service seconds": "25" }, { name: "Igloo", volume: "a lot" }))
      assert.deepEqual(types.rows.map(outcome), [
        { row: 2, outcome: "created", key: "name 660 L bin", detail: null },
        { row: 3, outcome: "updated", key: "name 240 L bin", detail: null },
        { row: 4, outcome: "refused", key: "name Igloo", detail: "volume: a whole number no larger than 2147483647" },
      ])
      assert.equal(types.rows[1]!.resourceId, bin.id, "matched on the name")
      assert.deepEqual([(await read(`/container-types/${bin.id}`, ContainerType)).volumeLitres, (await read(`/container-types/${bin.id}`, ContainerType)).serviceSeconds], [240, 25], "an empty cell leaves the volume")

      const vehicles = await commit(
        olivia,
        "vehicle-types",
        rowsOf(
          { key: "rear-loader", name: "Rear loader", "container types": "240 L bin; 660 L bin" },
          { key: "rear-loader", name: "Rear loader", description: "Two axles" },
          { key: "rear-loader", name: "Rear loader", "container types": "660 L bin" },
          { key: "crane", name: "Crane", "container types": "Igloo" },
        ),
      )
      assert.deepEqual(vehicles.rows.map(outcome), [
        { row: 2, outcome: "created", key: "key rear-loader", detail: null },
        { row: 3, outcome: "updated", key: "key rear-loader", detail: null },
        { row: 4, outcome: "updated", key: "key rear-loader", detail: null },
        { row: 5, outcome: "refused", key: "key crane", detail: "container types: No container type of this company is named Igloo" },
      ])
      const loader = await read(`/vehicle-types/${vehicles.rows[0]!.resourceId}`, VehicleType)
      assert.deepEqual([loader.description, loader.containerTypeIds], ["Two axles", [types.rows[0]!.resourceId]], "the set the last row named, the description an earlier one gave")
    })

    test("a catalogue file is the company's: it names no project, and the master data's grants are asked per row", async () => {
      const refused = await olivia("/imports/preview", { method: "POST", body: { kind: "container-types", projectId: copenhagen, fileName: "types.csv", rows: rowsOf({ name: "Sack" }) } })
      assert.equal(refused.status, 400)
      const response = await viewer("/imports/preview", { method: "POST", body: { kind: "container-types", fileName: "types.csv", rows: rowsOf({ name: "Sack" }) } })
      assert.equal(response.status, 403, "the viewer does not view the master data")
    })

    test("writes the fleet (O30 of #290): vehicles by registration with their type by key and compartments by fraction key, drivers by workforce reference, a depot by name", async () => {
      const residualFraction = await create(olivia, "/waste-fractions", { key: "residual-fleet", name: "Residual (fleet)" }, WasteFraction)
      const paper = await create(olivia, "/waste-fractions", { key: "paper-fleet", name: "Paper (fleet)" }, WasteFraction)
      const loader = await create(olivia, "/vehicle-types", { key: "fleet-loader", name: "Fleet loader" }, VehicleType)
      const yard = await create(olivia, "/depots", { projectId: copenhagen, code: "DEP-IMP", name: "Import yard", address: "Kajvej 1", location: { type: "Point", coordinates: [12.6, 55.7] } }, Depot)
      await create(olivia, "/vehicles", { projectId: harbor, registration: "HB 10 001", kind: "powered-vehicle", vehicleTypeId: loader.id, requiredLicenceClass: "c", compartments: [{ wasteFractionIds: [residualFraction.id] }] }, Vehicle)
      const vehicles = await commit(
        olivia,
        "vehicles",
        rowsOf(
          { registration: "CN 10 001", kind: "powered-vehicle", "vehicle type": "fleet-loader", "licence class": "C", compartments: "Left: residual-fleet; Right: paper-fleet", "home depot": "Import yard" },
          { registration: "CN 10 001", kind: "powered-vehicle", "vehicle type": "fleet-loader", "licence class": "c", compartments: "Left: residual-fleet; Right: paper-fleet", fuel: "hvo" },
          { registration: "CN 10 001", kind: "powered-vehicle", "vehicle type": "fleet-loader", "licence class": "c", compartments: "Left: residual-fleet; Right: paper-fleet" },
          { registration: "CN 10 001", kind: "trailer", "vehicle type": "fleet-loader", "licence class": "c" },
          { registration: "HB 10 001", kind: "powered-vehicle", "vehicle type": "fleet-loader", "licence class": "c" },
          { registration: "CN 10 002", kind: "powered-vehicle", "vehicle type": "fleet-loader", "licence class": "c", compartments: "glass-fleet" },
          { registration: "CN 10 003", kind: "powered-vehicle", "vehicle type": "fleet-loader", "licence class": "c", "home depot": "Nowhere" },
        ),
        copenhagen,
      )
      assert.deepEqual(vehicles.rows.map(outcome), [
        { row: 2, outcome: "created", key: "registration CN 10 001", detail: null },
        { row: 3, outcome: "updated", key: "registration CN 10 001", detail: null },
        { row: 4, outcome: "unchanged", key: "registration CN 10 001", detail: null },
        { row: 5, outcome: "refused", key: "registration CN 10 001", detail: "kind: CN 10 001 is a powered-vehicle; a vehicle's kind is set once" },
        { row: 6, outcome: "refused", key: "registration HB 10 001", detail: "registration: This company already has a vehicle registered HB 10 001, in another project" },
        { row: 7, outcome: "refused", key: "registration CN 10 002", detail: "compartments: No waste fraction of this company has the key glass-fleet" },
        { row: 8, outcome: "refused", key: "registration CN 10 003", detail: "home depot: No depot of this project is named Nowhere" },
      ])
      const made = await read(`/vehicles/${vehicles.rows[0]!.resourceId}`, Vehicle)
      assert.deepEqual([made.projectId, made.vehicleTypeId, made.requiredLicenceClass, made.fuel, made.homeDepotId], [copenhagen, loader.id, "c", "hvo", yard.id])
      assert.deepEqual(made.compartments.map((compartment) => [compartment.position, compartment.name, compartment.wasteFractionIds]), [
        [1, "Left", [residualFraction.id]],
        [2, "Right", [paper.id]],
      ])

      const drivers = await commit(
        olivia,
        "drivers",
        rowsOf(
          { "workforce reference": "EMP-9001", name: "Mads Import", employment: "Employee", "licence class": "c", "licence expiry": "2029-06-30" },
          { "workforce reference": "EMP-9001", name: "Mads Import", employment: "employee", "home depot": "Import yard" },
          { "workforce reference": "EMP-9002", name: "Kim Import", employment: "employee", "licence expiry": "30/06/2029" },
          { "workforce reference": "EMP-9003", name: "Sam Import", employment: "service-provider" },
        ),
        copenhagen,
      )
      assert.deepEqual(drivers.rows.map(outcome).slice(0, 3), [
        { row: 2, outcome: "created", key: "workforce reference EMP-9001", detail: null },
        { row: 3, outcome: "updated", key: "workforce reference EMP-9001", detail: null },
        { row: 4, outcome: "refused", key: "workforce reference EMP-9002", detail: "licence expiry: a day as YYYY-MM-DD" },
      ])
      assert.equal(drivers.rows[3]!.outcome, "refused", "service-provider employment names its provider")
      const mads = await read(`/drivers/${drivers.rows[0]!.resourceId}`, Driver)
      assert.deepEqual([mads.employment, mads.licenceClass, mads.licenceExpiry, mads.homeDepotId], ["employee", "c", "2029-06-30", yard.id])
    })

    test("writes collection calendars (O30 of #290) by name, the period a row moves; a calendar carries no holidays", async () => {
      const result = await commit(
        olivia,
        "collection-calendars",
        rowsOf(
          { calendar: "Import 2031", "valid from": "2031-01-01", "valid to": "2032-01-01" },
          { calendar: "Import 2031", "valid from": "2031-01-01", "valid to": "2032-01-01" },
          { calendar: "Import 2031", "valid from": "2031-01-01", "valid to": "2031-12-01" },
          { calendar: "Import 2031", "valid from": "2031-01-01", "valid to": "2030-01-01" },
        ),
        copenhagen,
      )
      assert.deepEqual(result.rows.map((row) => [row.row, row.outcome, row.key]), [
        [2, "created", "calendar Import 2031"],
        [3, "unchanged", "calendar Import 2031"],
        [4, "updated", "calendar Import 2031"],
        [5, "refused", "calendar Import 2031"],
      ])
      const calendar = await read(`/collection-calendars/${result.rows[0]!.resourceId}`, CollectionCalendar)
      assert.deepEqual([calendar.validFrom, calendar.validTo], ["2031-01-01", "2031-12-01"])
      assert.equal("holidays" in calendar, false)
    })

    test("writes planning areas (O30 of #290) by code, each with its boundary from a day: redrawn where a version starts that day, else a new version meeting the one before", async () => {
      const square = (offset: number) => JSON.stringify({ type: "Polygon", coordinates: [[[12.5 + offset, 55.7], [12.6 + offset, 55.7], [12.6 + offset, 55.8], [12.5 + offset, 55.8], [12.5 + offset, 55.7]]] })
      const result = await commit(
        olivia,
        "planning-areas",
        rowsOf(
          { code: "IMP-N", name: "Import North", purpose: "route-planning", boundary: square(0), "valid from": "2031-01-01" },
          { code: "IMP-N", name: "Import North", purpose: "route-planning", boundary: square(0.01), "valid from": "2031-01-01" },
          { code: "IMP-N", name: "Import North", purpose: "route-planning", boundary: square(0.02), "valid from": "2031-07-01" },
          { code: "IMP-N", name: "Import North", purpose: "Notification" },
          { code: "IMP-N", name: "Import North", purpose: "notification", boundary: square(0.02), "valid from": "2031-07-01" },
          { code: "IMP-S", name: "Import South", purpose: "route-planning", boundary: square(0) },
          { code: "IMP-X", name: "Import X", purpose: "route-planning", boundary: "not json", "valid from": "2031-01-01" },
          { code: "IMP-Y", name: "Import Y", purpose: "route-planning", boundary: JSON.stringify({ type: "Polygon", coordinates: [[[12.5, 55.7], [12.6, 55.8], [12.6, 55.7], [12.5, 55.8], [12.5, 55.7]]] }), "valid from": "2031-01-01" },
        ),
        copenhagen,
      )
      assert.deepEqual(result.rows.map((row) => [row.row, row.outcome]), [
        [2, "created"],
        [3, "updated"],
        [4, "updated"],
        [5, "updated"],
        [6, "unchanged"],
        [7, "refused"],
        [8, "refused"],
        [9, "refused"],
      ])
      assert.deepEqual([result.rows[5]!.detail, result.rows[6]!.detail, result.rows[7]!.detail], ["valid from: give the boundary's first day", "boundary: a GeoJSON Polygon", "boundary: Not a valid polygon"])
      const versions = await read(`/planning-areas/${result.rows[0]!.resourceId}/boundaries`, Page(PlanningAreaBoundary))
      assert.deepEqual(
        versions.items.map((version) => [version.validFrom, version.validTo, version.boundary.coordinates[0]![0]![0]]),
        [
          ["2031-01-01", "2031-07-01", 12.51],
          ["2031-07-01", null, 12.52],
        ],
        "the first redrawn, then ended where the second starts",
      )
    })

    test("records every row it writes in the audit log under the caller and the request's reason, or the import's own without one", async () => {
      const history = async (id: string) => (await read(`/audit-events?table=property&rowId=${id}`, AuditEventPage)).items
      const run = await startRun(olivia, "properties", 2, copenhagen)
      const plain = await sendBatch(olivia, run, [{ row: 2, values: home("Audited Without") }])
      const [without] = await history(plain.rows[0]!.resourceId!)
      assert.deepEqual([without?.action, without?.actor?.id, without?.reason], ["insert", a.users.olivia.id, "CSV import properties.csv"])

      const reasoned = await olivia(`/imports/${run.id}/rows`, {
        method: "POST",
        body: { rows: [{ row: 3, values: home("Audited With") }] },
        headers: { [CHANGE_REASON_HEADER]: encodeURIComponent("Moving from the old register") },
      })
      assert.equal(reasoned.status, 201)
      const [withReason] = await history(ImportBatchResult.parse(await reasoned.json()).rows[0]!.resourceId!)
      assert.equal(withReason?.reason, "Moving from the old register", "the request's own reason wins")
    })

    test("asks the target's grants per row on a commit too, and writes what the role may", async () => {
      const result = await commit(viewer, "properties", rowsOf(home("Viewer's New"), home(parkvej.address, { name: parkvej.name, notes: "Ring first" })), copenhagen)
      assert.deepEqual(result.rows.map((row) => row.outcome), ["refused", "updated"])
      assert.equal((await read(`/properties/${parkvej.id}`, Property)).notes, "Ring first")
      assert.deepEqual(await propertiesNamed("Viewer's New"), [])
    })
  })

  describe("GET /imports and GET /imports/:id", () => {
    test("lists the company's runs newest first, each kind and project as asked, and fences a project's run and another company's", async () => {
      const harborRun = await startRun(olivia, "containers", 1, harbor)
      const page = await read("/imports?limit=200", ImportRunPage)
      assert.equal(page.items[0]?.id, harborRun.id, "newest first")
      const ids = page.items.map((run) => run.id)
      assert.deepEqual([...ids].sort().reverse(), ids)
      assert.ok(page.items.every((run) => run.projectId === null || [copenhagen, harbor].includes(run.projectId)))
      assert.ok((await read("/imports?kind=properties", ImportRunPage)).items.every((run) => run.kind === "properties"))
      assert.deepEqual((await read(`/imports?projectId=${harbor}`, ImportRunPage)).items.map((run) => run.id), [harborRun.id])

      // The viewer works in Copenhagen Central alone: the company's runs and Copenhagen's, never Harbor's.
      const seen = await read("/imports?limit=200", ImportRunPage, viewer)
      assert.ok(seen.items.length > 0)
      assert.ok(seen.items.every((run) => run.projectId === null || run.projectId === copenhagen))
      assert.equal((await viewer(`/imports/${harborRun.id}`)).status, 404)
      // A run's ledger names the records it matched, so the viewer, who reads properties and no containers, reads no containers run, Copenhagen's included.
      assert.deepEqual([...new Set(seen.items.map((run) => run.kind))].sort(), ["properties"])
      const copenhagenContainers = page.items.find((run) => run.kind === "containers" && run.projectId === copenhagen)
      assert.ok(copenhagenContainers !== undefined)
      assert.equal((await viewer(`/imports/${copenhagenContainers.id}`)).status, 404)
      assert.equal((await viewer(`/imports/${copenhagenContainers.id}/rows`)).status, 404)
      assert.equal((await viewer(`/imports/${harborRun.id}/rows`, { method: "POST", body: { rows: rowsOf({ label: "X", "container type": "240 L bin" }) } })).status, 404)
      assert.equal((await other(`/imports/${harborRun.id}`)).status, 404)
      assert.deepEqual((await read("/imports", ImportRunPage, other)).items, [])
    })
  })
})
