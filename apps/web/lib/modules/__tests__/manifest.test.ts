import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { MODULE_KEYS, WORKSPACE_KEYS } from "@waste/domain/access/modules"

import type { BusinessRecord } from "@/lib/prototype/prototype-record"

import { CONTROL_CENTER, MODULES, WORKSPACES, moduleAt, moduleSpecOf, moduleSpecOfKey, pageModuleIds } from "../manifest"
import { PROVIDER_PAGES, PROVIDER_WORKSPACE_PATH } from "../provider-pages"

describe("the module manifest", () => {
  test("specifies exactly the domain's modules, each once", () => {
    assert.deepEqual(Object.keys(MODULES).sort(), [...MODULE_KEYS].sort())
    const spelled = WORKSPACE_KEYS.flatMap((workspaceId) => Object.keys(WORKSPACES[workspaceId].modules).map((moduleId) => `${workspaceId}.${moduleId}`))
    assert.equal(spelled.length, MODULE_KEYS.length)
  })

  test("holds the domain's workspaces in its order, and Control Center's twin last, Configure's module under its own key", () => {
    assert.deepEqual(Object.keys(WORKSPACES), [...WORKSPACE_KEYS, CONTROL_CENTER])
    const twin = WORKSPACES[CONTROL_CENTER].modules[CONTROL_CENTER]
    assert.equal(twin.label, MODULES["configure.control-center"].label)
    assert.equal(twin.shown, "tab")
    assert.equal(MODULES["configure.control-center"].form, false)
  })

  test("heads a list's context as one fact or a column for each, never several facts under one heading", () => {
    for (const [key, spec] of Object.entries(MODULES)) {
      assert.notEqual(spec.contextLabel === undefined, spec.contextColumns === undefined, `${key} names a label or columns`)
      const labels = (spec.contextColumns ?? []).map((column) => column.label)
      assert.equal(new Set(labels).size, labels.length, key)
      if (typeof spec.view === "object") for (const seeded of spec.view.seededFactColumns) assert.ok(!labels.includes(seeded), `${key} draws ${seeded} twice`)
    }
  })

  test("names a module by its key", () => {
    assert.deepEqual(moduleAt("route-studio.routes"), { workspaceId: "route-studio", moduleId: "routes" })
    assert.deepEqual(moduleAt("service-providers.service-provider-workspace"), { workspaceId: "service-providers", moduleId: "service-provider-workspace" })
    assert.equal(moduleSpecOf(moduleAt("operate.tickets")), MODULES["operate.tickets"])
    assert.equal(moduleSpecOf({ workspaceId: "operate", moduleId: "routes" }), undefined, "the routes are Route Studio's")
  })

  test("places every Configure module in Settings, but Control Center, which is shown elsewhere", () => {
    for (const [moduleId, spec] of Object.entries(WORKSPACES.configure.modules)) {
      if (moduleId === CONTROL_CENTER) assert.equal(spec.shown, "elsewhere")
      else assert.equal(typeof spec.shown, "object", moduleId)
    }
    for (const [key, spec] of Object.entries(MODULES)) {
      if (typeof spec.shown === "object") assert.ok(key.startsWith("configure."), `${key} is in Settings but not Configure's`)
    }
  })

  test("gives a module shown elsewhere the surface it opens", () => {
    const elsewhere = Object.entries(MODULES).filter(([, spec]) => spec.shown === "elsewhere")
    assert.deepEqual(elsewhere.map(([key, spec]) => [key, spec.deepLink]), [
      ["service-providers.service-provider-workspace", "/service-provider-workspace"],
      ["configure.control-center", "/control-center"],
    ])
    assert.deepEqual(Object.entries(MODULES).flatMap(([key, spec]) => (spec.shown === "app" ? [[key, spec.deepLink]] : [])), [["operate.driver-app", undefined]])
  })

  test("keeps a module shown nowhere as a grant alone: Route Studio's live tracking", () => {
    const grants = Object.entries(MODULES).filter(([, spec]) => spec.shown === "grant")
    assert.deepEqual(grants.map(([key, spec]) => [key, spec.label]), [["route-studio.live", "Live route tracking"]])
    for (const [key, spec] of grants) assert.equal(spec.form, false, `${key} has no form`)
  })
})

describe("a workspace's page", () => {
  test("shows its tabs and its More, in the manifest's order, and nothing shown elsewhere", () => {
    assert.deepEqual(pageModuleIds("operate"), ["tickets", "exceptions", "scale-house", "inspections"])
    assert.deepEqual(pageModuleIds("customers"), ["properties"])
    assert.deepEqual(pageModuleIds("service-providers"), ["service-providers", "service-areas", "activities"])
    assert.deepEqual(pageModuleIds("route-studio"), ["schemes", "routes", "pickups", "weights", "weighbridge"], "no Live Operations: a route's live readings are its page's")
  })

  test("has a path, but Configure, whose modules are Settings'", () => {
    for (const workspaceId of Object.keys(WORKSPACES) as (keyof typeof WORKSPACES)[]) {
      if (workspaceId === "configure") assert.equal(WORKSPACES[workspaceId].path, undefined)
      else assert.match(WORKSPACES[workspaceId].path, /^\/[a-z-]+$/, workspaceId)
    }
  })
})

describe("the provider's workspace", () => {
  test("is its pages in its sidebar's order, each the modules the manifest places on it, of one workspace", () => {
    assert.deepEqual(
      PROVIDER_PAGES.map((page) => [page.path, page.workspaceId, page.moduleIds]),
      [
        [`${PROVIDER_WORKSPACE_PATH}/routes`, "route-studio", ["routes", "pickups"]],
        [`${PROVIDER_WORKSPACE_PATH}/fleet`, "fleet", ["vehicles", "drivers"]],
        [`${PROVIDER_WORKSPACE_PATH}/tickets`, "operate", ["tickets"]],
        [`${PROVIDER_WORKSPACE_PATH}/activities`, "service-providers", ["activities"]],
        [`${PROVIDER_WORKSPACE_PATH}/team`, "service-providers", ["service-provider-workspace"]],
      ],
    )
    for (const page of PROVIDER_PAGES) {
      for (const moduleId of page.moduleIds) assert.equal(moduleSpecOf({ workspaceId: page.workspaceId, moduleId })?.providerPage, page.id, `${page.id}: ${moduleId}`)
    }
  })
})

describe("a module's own rules", () => {
  const row = (id: string, extra: Partial<BusinessRecord> = {}) => ({ id, name: id, status: "Active", ...extra }) as BusinessRecord

  test("name a form's module by the form's key, and none for a command's form", () => {
    assert.equal(moduleSpecOfKey("route-studio.schemes"), MODULES["route-studio.schemes"])
    assert.equal(moduleSpecOfKey("operate.tickets.transition"), undefined)
    assert.equal(moduleSpecOfKey("operate.routes"), undefined)
  })

  test("offer a trailer field the trailers alone and a vehicle field the rest, a picked vehicle named by its callsign", () => {
    const picked = MODULES["fleet.vehicles"].picked
    const trailer = row("trailer-7")
    const truck = row("vehicle-31", { name: "WH-31 · AB 12 345" })
    assert.deepEqual([picked?.offers?.("trailerId", trailer), picked?.offers?.("trailerId", truck)], [true, false])
    assert.deepEqual([picked?.offers?.("vehicleId", trailer), picked?.offers?.("vehicleId", truck)], [false, true])
    assert.equal(picked?.named?.(truck), "WH-31")
  })

  test("keep a provider's own rows to its scope", () => {
    const operated = Object.entries(MODULES).flatMap(([key, spec]) => (spec.providerOperated ? [key] : [])).sort()
    assert.deepEqual(operated, [
      "fleet.drivers",
      "fleet.vehicles",
      "route-studio.routes",
      "service-providers.service-areas",
      "service-providers.service-provider-workspace",
      "service-providers.service-providers",
    ])
  })
})
