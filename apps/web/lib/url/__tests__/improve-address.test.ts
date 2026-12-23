// Improve's address (lib/url/improve-address.ts): which page each of its
// modules opens, what the Pilot says of a module no API read backs, and that
// nothing links there on the Pilot.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { resolveBusinessRelation } from "@/lib/data/business-links"
import { workspaceHref } from "@/lib/data/workspace-href"
import { moduleAt } from "@/lib/modules/keys"
import { WORKSPACES } from "@/lib/modules/manifest"
import { IMPROVE_PAGE_MODULE_IDS, improveAddress, improveModuleNotFound, moduleNotYetAvailable } from "@/lib/url/improve-address"

describe("improveAddress", () => {
  test("a bare /improve and Performance open the Dashboard, Imports its own page, in either mode", () => {
    for (const onApi of [false, true]) {
      assert.deepEqual(improveAddress(undefined, { onApi }), { kind: "page", href: "/performance" })
      assert.deepEqual(improveAddress("", { onApi }), { kind: "page", href: "/performance" })
      assert.deepEqual(improveAddress("performance", { onApi }), { kind: "page", href: "/performance" })
      assert.deepEqual(improveAddress("imports", { onApi }), { kind: "page", href: "/improve/imports" })
    }
  })

  test("Intelligence and Autopilot are the prototype's workspace in fixture mode and not available yet on the Pilot", () => {
    for (const moduleId of ["intelligence", "autopilot"]) {
      assert.deepEqual(improveAddress(moduleId, { onApi: false }), { kind: "workspace", moduleId })
      const onPilot = improveAddress(moduleId, { onApi: true })
      assert.equal(onPilot.kind, "not-yet", moduleId)
    }
  })

  test("an id Improve has no module of is not found, never the Dashboard, and an inherited name is no module", () => {
    for (const onApi of [false, true]) {
      assert.deepEqual(improveAddress("no-such-module", { onApi }), { kind: "not-found", moduleId: "no-such-module" })
      assert.deepEqual(improveAddress("toString", { onApi }), { kind: "not-found", moduleId: "toString" })
    }
  })

  test("Improve's own page offers the modules that are no page of their own", () => {
    assert.deepEqual(IMPROVE_PAGE_MODULE_IDS, ["intelligence", "autopilot"])
  })

  test("every module of Improve is either a page of its own or marked as not on the API: none shows fixtures on the Pilot", () => {
    for (const [moduleId, spec] of Object.entries(WORKSPACES.improve.modules)) {
      assert.ok(spec.page !== undefined || spec.onApi === false, moduleId)
    }
  })
})

describe("the sentences", () => {
  test("not available yet names the module and what it is", () => {
    assert.deepEqual(moduleNotYetAvailable({ label: "Autopilot", description: "Patterns, governed suggestions, and impact." }), {
      title: "Autopilot is not available yet",
      description: "Autopilot — patterns, governed suggestions, and impact — is planned but not built in this workspace yet, so there is nothing of your company's to show here.",
    })
    assert.deepEqual(improveModuleNotFound("nope"), { title: "Module not found", description: "The Dashboard has no module nope, the one this address names." })
  })
})

describe("links into Improve", () => {
  test("a module that is a page opens that page, with no ?module=", () => {
    assert.equal(workspaceHref(moduleAt("improve.imports")), "/improve/imports")
    assert.equal(workspaceHref(moduleAt("improve.performance")), "/performance")
    assert.equal(workspaceHref(moduleAt("improve.intelligence")), "/improve?module=intelligence")
  })

  test("a related item naming metrics or flows links to Intelligence or Autopilot in fixture mode only", () => {
    assert.equal(resolveBusinessRelation("Certified metrics")?.moduleId, "intelligence")
    assert.equal(resolveBusinessRelation("Certified metrics", { onApi: true }), null)
    assert.equal(resolveBusinessRelation("Automation flows")?.moduleId, "autopilot")
    assert.equal(resolveBusinessRelation("Automation flows", { onApi: true }), null)
  })

  test("a related item naming imports links to the Imports page on the Pilot; exports no longer link there", () => {
    assert.equal(resolveBusinessRelation("Customer imports", { onApi: true })?.href, "/improve/imports")
    assert.notEqual(resolveBusinessRelation("Scheduled exports")?.moduleId, "imports")
  })
})
