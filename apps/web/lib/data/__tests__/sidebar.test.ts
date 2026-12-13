// The sidebar (Issue #248): an Active Route is a starred route the API
// holds, a badge a count of rows the API answered — or nothing — and the
// item a page is, its workspace's.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { SYSTEM_ROLES, type SystemRoleKey } from "@waste/domain/access/system-roles"

import { resolveActiveRouteSummaries } from "@/components/platform/active-routes-store"

import type { BusinessRecord } from "../business-modules"
import { footerItemsFor, navBadgeOf, navItemActive, navItems, type NavItem } from "../sidebar"

const route = (id: string, extra: Partial<BusinessRecord> = {}): BusinessRecord => ({
  id,
  name: "RC-1001",
  context: "",
  status: "Active",
  owner: "",
  value: "2/4 stops",
  updated: "",
  description: "",
  facts: { Area: "Indre By Operations" },
  related: [],
  source: "",
  freshness: "",
  ...extra,
})

const itemNamed = (id: NavItem["id"]): NavItem => {
  const item = navItems.find((candidate) => candidate.id === id)
  assert.ok(item, id)
  return item
}

describe("Active Routes", () => {
  test("a pin the API holds no route for is dropped (#248)", () => {
    assert.deepEqual(resolveActiveRouteSummaries(["route-1042"], [], "operator"), [])
  })

  test("a starred route the API holds is summarised from its row", () => {
    const starred = route("route-01a16bc0-54b7-75b9-9a26-2dfc2fa6015e")
    const [summary] = resolveActiveRouteSummaries([starred.id], [starred], "operator")
    assert.equal(summary?.name, "Indre By Operations · RC-1001")
    assert.equal(summary?.progress, 50)
  })
})

describe("a nav item's badge", () => {
  test("is the open tickets once read, none before, and none on an item no count is read for (#248)", () => {
    assert.equal(navBadgeOf(itemNamed("operate"), 2), 2)
    assert.equal(navBadgeOf(itemNamed("operate"), undefined), undefined)
    assert.equal(navBadgeOf(itemNamed("resources"), 2), undefined)
    assert.equal(navBadgeOf(itemNamed("commercial"), 2), undefined)
  })
})

describe("the nav item a page is", () => {
  const activeOn = (pathname: string) => navItems.filter((item) => navItemActive(item, pathname)).map((item) => item.id)

  test("its workspace's: on the workspace's page, the other pages that show it and the surfaces its modules are shown on; the root's is Operate", () => {
    const expected: Record<string, NavItem["id"][]> = {
      "/": ["operate"],
      "/tickets": ["operate"],
      "/operate": ["operate"],
      "/plan": ["plan"],
      "/route-studio": ["route-studio"],
      "/routes": ["route-studio"],
      "/fleet": ["fleet"],
      "/customers": ["customers"],
      "/portal": ["customers"],
      "/resources": ["resources"],
      "/service-providers": ["service-providers"],
      "/service-provider-workspace/routes": ["service-providers"],
      "/commercial": ["commercial"],
      "/improve/imports": ["improve"],
      "/performance": ["improve"],
      "/settings": [],
      "/driver": [],
      "/control-center": [],
    }
    for (const [pathname, items] of Object.entries(expected)) assert.deepEqual(activeOn(pathname), items, pathname)
  })
})

describe("the footer's items a role is offered", () => {
  const seeded = (key: SystemRoleKey) => SYSTEM_ROLES.find((role) => role.key === key)?.grants ?? []
  const offered = (grants: Parameters<typeof footerItemsFor>[0]) => footerItemsFor(grants).map((item) => item.label)

  test("Ticket templates only to a role that views the message templates; Settings to everyone (#778)", () => {
    for (const key of ["dispatcher", "fleet-manager", "route-planner"] as const) assert.deepEqual(offered(seeded(key)), ["Settings"], key)
    for (const key of ["company-administrator", "operations-manager", "customer-service"] as const) assert.deepEqual(offered(seeded(key)), ["Settings", "Ticket templates"], key)
    assert.deepEqual(offered([]), ["Settings"], "a role that views nothing still has its own Settings")
  })

  test("every item where nothing holds the account back: fixture mode, or the Pilot's before /me is read", () => {
    assert.deepEqual(offered(null), ["Settings", "Ticket templates"])
  })
})
