import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { roleDeletionRefusal, systemRoleNotDeleted, type RoleHolders } from "../role-deletion"

const none: RoleHolders = { people: 0, invitations: 0, apiClients: 0, ticketTypes: 0 }
const custom = { name: "Weekend crew", system: false }

describe("whether a role may be deleted", () => {
  test("a custom role nothing stands on may go", () => {
    assert.equal(roleDeletionRefusal(custom, none), null)
  })

  test("a system role never goes, whatever holds it", () => {
    assert.equal(roleDeletionRefusal({ name: "Dispatcher", system: true }, none), systemRoleNotDeleted("Dispatcher"))
    assert.match(systemRoleNotDeleted("Dispatcher"), /^Dispatcher is a system role/)
  })

  test("the accounts holding it are counted, and told to move first", () => {
    assert.equal(roleDeletionRefusal(custom, { ...none, people: 3 }), "3 people hold Weekend crew: give them another role first")
    assert.equal(roleDeletionRefusal(custom, { ...none, people: 1 }), "1 person holds Weekend crew: give them another role first")
    assert.equal(roleDeletionRefusal(custom, { ...none, invitations: 1 }), "1 pending invitation holds Weekend crew: give it another role first")
    assert.equal(roleDeletionRefusal(custom, { ...none, people: 2, invitations: 1, apiClients: 1 }), "2 people, 1 pending invitation and 1 API client hold Weekend crew: give them another role first")
  })

  test("a ticket type's permissions naming it are a refusal of their own", () => {
    assert.equal(roleDeletionRefusal(custom, { ...none, ticketTypes: 2 }), "Weekend crew is named in the permissions of 2 ticket types: take it out there first")
    assert.equal(
      roleDeletionRefusal(custom, { ...none, people: 1, ticketTypes: 1 }),
      "1 person holds Weekend crew: give them another role first; Weekend crew is named in the permissions of 1 ticket type: take it out there first",
    )
  })
})
