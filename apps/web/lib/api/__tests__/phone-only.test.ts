// Whose work is the phone app's alone (ADR-0014).
import assert from "node:assert/strict"
import { test } from "node:test"

import { SYSTEM_ROLES } from "@waste/domain/access/system-roles"

import { worksOnThePhoneAlone } from "../phone-only"

test("the Driver role is the phone's, and no other system role is", () => {
  assert.deepEqual(SYSTEM_ROLES.filter((role) => worksOnThePhoneAlone({ role })).map((role) => role.key), ["driver"])
})

test("a role of the Company's own is the phone's only where the Driver App is all it grants", () => {
  const driving = { moduleKey: "operate.driver-app" as const, actions: ["view" as const, "edit" as const] }
  assert.equal(worksOnThePhoneAlone({ role: { key: null, grants: [driving] } }), true)
  assert.equal(worksOnThePhoneAlone({ role: { key: null, grants: [driving, { moduleKey: "fleet.vehicles", actions: ["view"] }] } }), false)
  assert.equal(worksOnThePhoneAlone({ role: { key: null, grants: [] } }), false, "a role that grants nothing is told so by the office")
  assert.equal(worksOnThePhoneAlone({}), false)
})
