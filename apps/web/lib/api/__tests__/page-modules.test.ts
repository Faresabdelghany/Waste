import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { moduleKeyOf } from "@/lib/modules/keys"
import { MAP_PLANNING_LOAD_FIRST, modulesAtAddress } from "@/lib/api/records/page-modules"

const at = (pathname: string, search = "") => modulesAtAddress(pathname, search).map((module) => moduleKeyOf(module.workspaceId, module.moduleId))

describe("the modules an address shows, before its page has mounted", () => {
  test("a workspace's page: the module it opens on", () => {
    assert.equal(at("/customers").at(-1), "customers.properties")
    assert.deepEqual(at("/customers/"), at("/customers"))
    assert.deepEqual(at("/tickets"), ["operate.tickets"], "a page that opens its workspace on another module")
    assert.deepEqual(at("/routes"), ["route-studio.routes"])
  })

  test("the module the address names, where the page offers it", () => {
    assert.deepEqual(at("/customers", "?module=agreements&record=agreement-1"), ["customers.agreements"])
    assert.deepEqual(at("/tickets", "?module=exceptions"), ["operate.exceptions"])
    assert.deepEqual(at("/tickets", "?module=no-such-module"), ["operate.tickets"], "as the page shows its landing")
  })

  test("a list whose columns read other modules: those first, so its rows land whole", () => {
    assert.deepEqual(at("/customers"), ["commercial.products", "customers.contacts", "customers.agreements", "customers.properties"])
  })

  test("Map Planning: every module the map is drawn from", () => {
    assert.deepEqual(modulesAtAddress("/plan", ""), MAP_PLANNING_LOAD_FIRST)
  })

  test("any other page names none", () => {
    for (const pathname of ["/", "/login", "/performance", "/settings", "/p/kystbyen/calendar", "/portal"]) assert.deepEqual(at(pathname), [], pathname)
  })
})
