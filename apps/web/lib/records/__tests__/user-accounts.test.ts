// #758: a driver's "Linked user account" listed the roles of `configure.access`
// before its users, and a role picked was refused on save. A field naming a
// user account is offered the users alone, each under its name and role, and
// a driver's picker leaves out the accounts other drivers are linked to.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { accountsLinkedElsewhere, isUserAccountRow, userAccountLabel, userAccountRowOffered } from "../user-accounts"

const role = (name: string) => ({ id: `role-${name.toLowerCase()}`, name, recordKind: "Role", status: "Active", facts: { Identity: "Role", Roles: name } })
const user = (id: string, name: string, roleName: string, status = "Active") => ({ id: `user-${id}`, name, recordKind: "User", status, facts: { Email: `${id}@example.test`, Roles: roleName } })

describe("a user account as a picker offers it (#758)", () => {
  const office = role("Office")
  const officeUser = user("office", "Office", "Customer Service")
  const mads = user("mads", "Mads Jensen", "Driver")

  test("a field naming a user account is offered the users, never a role", () => {
    for (const fieldId of ["linkedUserId", "assignedUser", "assigneeUserAccountId", "memberUserAccountIds"]) {
      assert.equal(userAccountRowOffered(fieldId, office), false, fieldId)
      assert.equal(userAccountRowOffered(fieldId, mads), true, fieldId)
    }
  })

  test("a deactivated account takes no new link", () => {
    assert.equal(userAccountRowOffered("linkedUserId", user("gone", "Gone", "Driver", "Deactivated")), false)
    assert.equal(userAccountRowOffered("linkedUserId", user("new", "New", "Driver", "Invited")), true)
  })

  test("a field naming no user account keeps every row", () => {
    assert.equal(userAccountRowOffered("assignedTeam", office), true)
  })

  test("a row the store has just made is a user by its record kind", () => {
    assert.equal(isUserAccountRow({ id: "access-user-1700000000000", recordKind: "User" }), true)
    assert.equal(isUserAccountRow({ id: "access-role-1700000000000", recordKind: "Role" }), false)
  })

  test("a user reads its name and role, so a user named as a role is told apart", () => {
    assert.equal(userAccountLabel(mads), "Mads Jensen · Driver")
    assert.equal(userAccountLabel(officeUser), "Office · Customer Service")
    assert.equal(userAccountLabel(office), "Office")
  })
})

describe("the accounts other drivers are linked to (#758)", () => {
  const drivers = [
    { id: "driver-a", submittedValues: { driverAppAccess: true, linkedUserId: "user-a" } },
    { id: "driver-b", submittedValues: { driverAppAccess: true, linkedUserId: "user-b" } },
    { id: "driver-c", submittedValues: { driverAppAccess: false, linkedUserId: "" } },
    { id: "driver-d" },
  ]

  test("are every other driver's linked account", () => {
    assert.deepEqual([...accountsLinkedElsewhere(drivers, "driver-a")], ["user-b"])
  })

  test("a new driver's are every driver's", () => {
    assert.deepEqual([...accountsLinkedElsewhere(drivers, undefined)].sort(), ["user-a", "user-b"])
  })
})
