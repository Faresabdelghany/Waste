// The command surfaces (Issue #181): how a switched module is operated on the
// Pilot beyond its own create and edit forms — a dialog standing in for its
// primary action, its rows' commands in their details. The workspace
// consults one registry for them, and a module that is not switched has none.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { COMMAND_SURFACES, commandSurfaceFor, initialFiltersOf, listShows, primaryGranted, primaryOf, waitingFirst, type CommandSurface, type ModuleList } from "@/components/waste/commands/command-surfaces"
import { RecordUnloadSurface } from "@/components/waste/commands/provider-money-surfaces"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { PRICE_ROWS_MODULE } from "@/lib/data/commercial"
import { SETTLEMENTS_MODULE } from "@/lib/data/provider-money"
import { SITE_VISITS_MODULE } from "@/lib/data/site-visits"
import type { Action } from "@waste/domain/access/modules"
import { emptyBusinessFilters } from "@/lib/prototype/business-filters"

import type { Grants } from "@/lib/modules/grants"
import { moduleKeyOf } from "@/lib/modules/keys"
import { ROUTES_MODULE } from "@/lib/data/routes"

describe("the command surfaces", () => {
  test("are a switched module's own, never a module the API does not back", () => {
    for (const [key, surface] of Object.entries(COMMAND_SURFACES)) {
      const [workspaceId, moduleId] = key.split(".") as [Parameters<typeof moduleKeyOf>[0], string]
      assert.equal(commandSurfaceFor(workspaceId, moduleId), surface)
    }
    assert.equal(commandSurfaceFor("improve", "insights"), undefined)
  })
})

describe("a module's list on the Pilot (#147)", () => {
  const surface: CommandSurface = {
    primary: null,
    list: {
      readers: ({ accountId }) => ({ openness: () => ["Open"], assignees: () => (accountId === null ? [] : ["Mine"]) }),
      initial: { openness: ["Open"] },
    },
  }

  test("opens the module on its initial filters, over no filter", () => {
    assert.deepEqual(initialFiltersOf(surface), { ...emptyBusinessFilters, openness: ["Open"] })
    assert.deepEqual(initialFiltersOf({ primary: null }), emptyBusinessFilters, "a surface without a list opens unfiltered")
    assert.deepEqual(initialFiltersOf(undefined), emptyBusinessFilters)
  })

  test("a work queue opens unfiltered, its waiting rows listed first, each side in the order it came", () => {
    const row = (id: string, status: string) => ({ id, status, facts: {} }) as unknown as BusinessRecord
    const rows = [row("a", "Completed"), row("b", "Open"), row("c", "Rejected"), row("d", "Open")]
    const queue: ModuleList = { readers: () => ({ statuses: (record) => [record.status] }), initial: {}, first: { statuses: ["Open"] } }
    const readers = queue.readers({ accountId: null })
    assert.deepEqual(waitingFirst(rows, queue, readers).map((r) => r.id), ["b", "d", "a", "c"])
    assert.deepEqual(waitingFirst(rows, { ...queue, first: undefined }, readers), rows, "a list that names none keeps the order")
    assert.deepEqual(waitingFirst(rows, undefined, undefined), rows)
    for (const key of ["operate.tickets", "operate.exceptions", "commercial.events", "route-studio.weights"] as const) {
      assert.deepEqual(initialFiltersOf(COMMAND_SURFACES[key]), emptyBusinessFilters, `${key} opens on every row`)
      assert.notEqual(COMMAND_SURFACES[key].list?.first, undefined, `${key} lists what waits first`)
    }
  })

  test("shows every row, unless it says which: the rows of one shape where a module holds two (#185)", () => {
    const row = { id: "price-row-1", recordKind: "Price row" } as BusinessRecord
    const list = { id: "price-list-1", recordKind: "Price list" } as BusinessRecord
    assert.equal(listShows(surface.list, list), true, "a list without `shows` shows every row")
    assert.equal(listShows(undefined, list), true, "so does a module without a list")
    const rowsOnly: ModuleList = { ...surface.list!, shows: (record) => record.recordKind === "Price row" }
    assert.equal(listShows(rowsOnly, row), true)
    assert.equal(listShows(rowsOnly, list), false)
  })

  test("the Price Engine's: the price rows' table lists the rows and never the lists, the events list the blocked and the ready first (#185)", () => {
    const priceRows = COMMAND_SURFACES["commercial.price-rows"].list
    assert.equal(listShows(priceRows, { id: "price-row-0190", recordKind: "Price row" } as BusinessRecord), true)
    assert.equal(listShows(priceRows, { id: "price-list-0190", recordKind: "Price list" } as BusinessRecord), false)
    assert.equal(listShows(priceRows, { id: "price-rows-price-list-1700000000000", recordKind: "Price list" } as BusinessRecord), false, "a list made this session, under its minted id")
    assert.deepEqual(COMMAND_SURFACES["commercial.events"].list?.first, { statuses: ["Blocked", "Ready"] })
    const event = { status: "Blocked", facts: { Kind: "Ticket", "Block reason": "No product", Agreement: "AGR-2408", Customer: "Østerbro Housing", Route: "RC-1042", "Service date": "2026-09-29" } } as unknown as BusinessRecord
    const readers = COMMAND_SURFACES["commercial.events"].list!.readers({ accountId: null })
    assert.deepEqual([readers.blockReasons!(event), readers.agreements!(event), readers.products!(event)], [["No product"], ["AGR-2408"], []])
    // An event's customers are both its agreement's parties: the customer served and the payer invoiced (#256).
    const billedElsewhere = { ...event, facts: { ...event.facts, Agreement: "AGR-2607", Customer: "KAB Bolig", Payer: "Københavns Kommune" } } as unknown as BusinessRecord
    assert.deepEqual(readers.customers!(billedElsewhere), ["KAB Bolig", "Københavns Kommune"])
    assert.deepEqual(readers.customers!({ ...event, facts: { ...event.facts, Payer: "Østerbro Housing" } } as unknown as BusinessRecord), ["Østerbro Housing"], "one party once")
  })

  test("the provider-money chain's: the service areas' table lists the awards and never their assignments, the weights list the desk's queue first (#186)", () => {
    const areas = COMMAND_SURFACES["service-providers.service-areas"].list
    assert.equal(listShows(areas, { id: "service-area-0190", recordKind: "Service area" } as BusinessRecord), true)
    assert.equal(listShows(areas, { id: "service-areas-service-area-1700000000000", recordKind: "Service area" } as BusinessRecord), true, "an award made this session, under its minted id")
    assert.equal(listShows(areas, { id: "assignment-0190", recordKind: "Service area assignment" } as BusinessRecord), false)
    assert.equal(listShows(areas, { id: "service-areas-assignment-1700000000000", recordKind: "Service area assignment" } as BusinessRecord), false)
    const award = { status: "Active", facts: { "Planning areas": "Østerbro Zone 2 · Nordhavn" } } as unknown as BusinessRecord
    assert.deepEqual(areas!.readers({ accountId: null }).planningAreas!(award), ["Østerbro Zone 2", "Nordhavn"])
    assert.deepEqual(COMMAND_SURFACES["route-studio.weights"].list?.first, { statuses: ["Needs review"] })
    // Record unload: the office's capture of a weighbridge ticket the device did not record (O9 of #290).
    assert.equal(COMMAND_SURFACES["route-studio.weights"].primary, RecordUnloadSurface)
    const weighed = { status: "Needs review", facts: { Tolerance: "Above tolerance" } } as unknown as BusinessRecord
    assert.deepEqual(COMMAND_SURFACES["route-studio.weights"].list!.readers({ accountId: null }).tolerance!(weighed), ["Above tolerance"], "the Tolerance filter reads the load on board against the project's")
  })

  test("offers a surface's own primary with the create grant alone, whatever the fixture form; the module's form only where it has one (#186)", () => {
    const own = COMMAND_SURFACES["commercial.settlements"]
    assert.equal(primaryOf(own, true, false), "surface", "Settlements' fixture form is disabled, and Open settlement stands")
    assert.equal(primaryOf(own, false, true), null, "never without the create grant")
    assert.equal(primaryOf({ primary: null }, true, true), null, "a module the wire only reads offers none")
    assert.equal(primaryOf({ primary: "form" }, true, true), "form")
    assert.equal(primaryOf(undefined, true, true), "form", "a module without a surface: its form")
    assert.equal(primaryOf(undefined, true, false), null)
  })

  test("stands a surface's own primary on any of its actions' grants, each the one its API route checks; else on the module's create", () => {
    const routes = COMMAND_SURFACES["route-studio.routes"]
    const view = (moduleKey: Grants[number]["moduleKey"]) => ({ moduleKey, actions: ["view"] as Action[] })
    const edit = (moduleKey: Grants[number]["moduleKey"]) => ({ moduleKey, actions: ["view", "edit"] as Action[] })
    assert.equal(primaryGranted(routes, ROUTES_MODULE, [edit("route-studio.routes")]), true, "Dispatch day: POST /routes/dispatch, the routes' edit")
    assert.equal(primaryGranted(routes, ROUTES_MODULE, [view("route-studio.routes"), edit("route-studio.pickups")]), true, "Balance day: /routes/balance, the stops' edit")
    assert.equal(primaryGranted(routes, ROUTES_MODULE, [view("route-studio.routes"), view("route-studio.pickups")]), false)
    assert.equal(primaryGranted(COMMAND_SURFACES["commercial.price-rows"], PRICE_ROWS_MODULE, [view("commercial.price-rows")]), true, "Explain price: GET /price-lists/:id/resolve, the price rows' view")
    assert.equal(primaryGranted(COMMAND_SURFACES["operate.site-visits"], SITE_VISITS_MODULE, [view("operate.site-visits")]), true, "Likely trades: GET /site-visits/frequent, the visits' view")
    assert.equal(primaryGranted(COMMAND_SURFACES["commercial.settlements"], SETTLEMENTS_MODULE, [edit("commercial.settlements")]), false, "a surface naming no actions stands on the create grant")
    assert.equal(primaryGranted(undefined, ROUTES_MODULE, null), true, "nothing holds the account back")
    const actions = (surface: CommandSurface) => surface.primaryActions?.map(({ module, action }) => `${moduleKeyOf(module.workspaceId, module.moduleId)}:${action}`)
    assert.deepEqual(actions(routes), ["route-studio.routes:edit", "route-studio.pickups:edit", "route-studio.routes:create"])
  })

  test("opens only on categories its readers read, so no chip filters on nothing", () => {
    for (const [key, entry] of Object.entries(COMMAND_SURFACES)) {
      if (entry.list === undefined) continue
      const read = Object.keys(entry.list.readers({ accountId: null }))
      for (const category of Object.keys(entry.list.initial)) assert.ok(read.includes(category), `${key} opens on ${category}, which it does not read`)
    }
  })
})
