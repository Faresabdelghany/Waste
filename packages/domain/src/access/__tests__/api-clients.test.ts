import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { API_KEY_PREFIX, MACHINE_WITHHELD_MODULES, machineGrants } from "../api-clients"
import { SYSTEM_ROLES } from "../system-roles"

describe("machineGrants", () => {
  test("withholds the modules that administer accounts, and keeps the rest as they were", () => {
    const administrator = SYSTEM_ROLES.find((role) => role.key === "company-administrator")
    assert.ok(administrator)
    const grants = machineGrants(administrator.grants)
    for (const withheld of MACHINE_WITHHELD_MODULES) assert.equal(grants.some((grant) => grant.moduleKey === withheld), false, withheld)
    assert.equal(grants.length, administrator.grants.length - MACHINE_WITHHELD_MODULES.length)
    assert.deepEqual(
      grants.find((grant) => grant.moduleKey === "resources.containers"),
      administrator.grants.find((grant) => grant.moduleKey === "resources.containers"),
    )
  })

  test("withholds Users, Roles & Teams, and a provider's own team", () => {
    assert.deepEqual([...MACHINE_WITHHELD_MODULES].sort(), ["configure.access", "service-providers.service-provider-workspace"])
  })

  test("leaves a grant set without them as it is", () => {
    const writer = SYSTEM_ROLES.find((role) => role.key === "integration-writer")
    assert.ok(writer)
    assert.deepEqual(machineGrants(writer.grants), [...writer.grants])
  })
})

test("a key is told from a JWT by its first characters", () => {
  assert.equal(API_KEY_PREFIX.startsWith("eyJ"), false)
  assert.match(API_KEY_PREFIX, /^[a-z]+_$/)
})
