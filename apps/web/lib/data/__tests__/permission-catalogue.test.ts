// The permission matrix: a row per module key of @waste/domain/access/modules,
// the vocabulary the API checks and the database stores (Issue #70), read off
// the module manifest (lib/modules) by workspace, and the grants each seeded
// role starts with.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { ACTIONS, MODULE_KEYS } from "@waste/domain/access/modules"
import { SYSTEM_ROLES } from "@waste/domain/access/system-roles"

import { offersGrant } from "@/lib/modules/manifest"

import {
  changedAccess,
  defaultAccessForRole,
  rolePermissionSections,
} from "../role-permissions"

const webKeys = rolePermissionSections.flatMap((section) => section.items.map((item) => item.key))

/** The modules no API read backs yet (`onApi: false`), which a person is never offered to grant. */
const NOT_AVAILABLE = ["improve.autopilot", "improve.intelligence"]

describe("what a person is offered to grant", () => {
  test("every module of the manifest an API read backs, never one marked not available yet, nor a key outside it", () => {
    for (const key of NOT_AVAILABLE) assert.equal(offersGrant(key), false, key)
    // Placed `grant` (no page of their own), and still granted.
    assert.equal(offersGrant("route-studio.live"), true)
    assert.equal(offersGrant("operate.site-visits"), true)
    assert.equal(offersGrant("improve.imports"), true)
    assert.equal(offersGrant("improve.nope"), false)
    assert.deepEqual(MODULE_KEYS.filter((key) => !offersGrant(key)).sort(), NOT_AVAILABLE)
  })
})

describe("the permission catalogue", () => {
  test("is a row for each module key a person is offered, once, under its workspace", () => {
    assert.deepEqual([...webKeys].sort(), MODULE_KEYS.filter(offersGrant).sort())
    assert.ok(webKeys.includes("route-studio.live") && webKeys.includes("operate.site-visits"), "the grant-placed modules stay")
    for (const section of rolePermissionSections) {
      for (const item of section.items) assert.ok(item.key.startsWith(`${section.id}.`), item.key)
    }
  })
})

describe("the seeded defaults the matrix starts from", () => {
  test("each system role's grants arrive under its fixture role id", () => {
    for (const role of SYSTEM_ROLES) {
      const access = defaultAccessForRole(`role-${role.key}`)
      assert.deepEqual(
        Object.keys(access).sort(),
        role.grants.map((grant) => grant.moduleKey),
        role.key,
      )
      for (const grant of role.grants) assert.deepEqual(access[grant.moduleKey], [...grant.actions], `${role.key} ${grant.moduleKey}`)
    }
  })

  test("the Company Administrator starts with every row of the matrix granted, and keeps its charter's grants the matrix does not show", () => {
    const access = defaultAccessForRole("role-company-administrator")
    assert.deepEqual(Object.keys(access).sort(), [...MODULE_KEYS].sort())
    for (const key of webKeys) assert.deepEqual(access[key], [...ACTIONS], key)
  })

  test("a custom role, or an id no seeded role carries, starts with nothing; the map handed back is the caller's own", () => {
    assert.deepEqual(defaultAccessForRole("role-weekend-supervisor"), {})
    const first = defaultAccessForRole("role-driver")
    first["operate.driver-app"] = []
    assert.deepEqual(defaultAccessForRole("role-driver")["operate.driver-app"], ["view", "edit"])
  })
})

describe("a change made in the matrix", () => {
  const held = { "operate.tickets": ["view", "edit"], "improve.intelligence": ["view", "edit"], "improve.autopilot": ["view"] } as const
  const access = () => Object.fromEntries(Object.entries(held).map(([key, actions]) => [key, [...actions]]))

  test("changes the rows it names and carries a hidden grant through untouched", () => {
    assert.deepEqual(changedAccess(access(), ["operate.tickets"], ["create"], true), { ...access(), "operate.tickets": ["view", "edit", "create"] })
    assert.deepEqual(changedAccess(access(), ["operate.tickets"], ["view"], false), { "improve.intelligence": ["view", "edit"], "improve.autopilot": ["view"] })
    // A whole section switched off or on, as the matrix does it: only its rows.
    const improve = rolePermissionSections.find((section) => section.id === "improve")
    assert.ok(improve !== undefined)
    assert.deepEqual(improve.items.map((item) => item.key).filter((key) => key === "improve.intelligence" || key === "improve.autopilot"), [], "not offered")
    const off = changedAccess(access(), improve.items.map((item) => item.key), ["view"], false)
    assert.deepEqual(off["improve.intelligence"], ["view", "edit"])
    assert.deepEqual(off["improve.autopilot"], ["view"])
    const on = changedAccess(access(), improve.items.map((item) => item.key), [...ACTIONS], true)
    assert.deepEqual(on["improve.intelligence"], ["view", "edit"], "not widened either")
  })

  test("editing implies viewing", () => {
    assert.deepEqual(changedAccess({}, ["fleet.vehicles"], ["delete"], true), { "fleet.vehicles": ["view", "delete"] })
  })
})
