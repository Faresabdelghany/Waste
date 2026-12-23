import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { PortalAccount, PortalAccountInvite, PortalMe, PortalProperty } from "../portal"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const CUSTOMER = "01a0d3a5-e5e0-7000-8000-000000000002"
const STAMPS = { createdAt: "2026-12-11T13:41:00.000Z", updatedAt: "2026-12-11T13:41:00.000Z" }

describe("the portal's sign-in contracts (#382)", () => {
  test("a Portal Account carries its customer, its address and its derived status", () => {
    const account = { id: ID, ...STAMPS, customerId: CUSTOMER, email: "ida@example.com", status: "invited", deactivatedAt: null }
    assert.deepEqual(PortalAccount.parse(account), account)
    assert.equal(PortalAccount.safeParse({ ...account, status: "pending" }).success, false)
  })

  test("an invitation is the address alone: the customer is the path's, and a member the server owns is refused by name", () => {
    assert.deepEqual(PortalAccountInvite.parse({ email: "ida@example.com" }), { email: "ida@example.com" })
    assert.equal(PortalAccountInvite.safeParse({ email: "not an address" }).success, false)
    const refused = PortalAccountInvite.safeParse({ email: "ida@example.com", customerId: CUSTOMER })
    assert.equal(refused.success, false)
    assert.match(JSON.stringify(refused.error?.issues), /customerId/)
  })

  test("`/portal/me` names the account, the customer and the company", () => {
    const me = { account: { id: ID, email: "ida@example.com" }, customer: { id: CUSTOMER, kind: "person", name: "Ida Jensen" }, company: { id: ID, name: "Kystbyen Renovation" } }
    assert.deepEqual(PortalMe.parse(me), me)
  })

  test("a portal property carries the roles held there, each a party role", () => {
    const seen = { id: ID, projectId: ID, name: "Parkvej 18", address: "Parkvej 18, 2000 Frederiksberg", roles: ["owner", "payer"] }
    assert.deepEqual(PortalProperty.parse(seen), seen)
    assert.equal(PortalProperty.safeParse({ ...seen, roles: ["occupant"] }).success, false)
  })
})
