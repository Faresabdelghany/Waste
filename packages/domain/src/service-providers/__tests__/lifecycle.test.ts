import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { Refused } from "../../refusal"
import { movesFrom } from "../../lifecycle"
import { holdsNoWork, providerHoldsWork, providerIsInactive, refuseInactiveProvider, SERVICE_PROVIDER_LIFECYCLE } from "../lifecycle"

const none = { openRoutes: 0, groups: 0, allocations: 0, awards: 0 }

describe("a service provider's standing (#739)", () => {
  test("active and inactive each undo the other", () => {
    assert.deepEqual(movesFrom(SERVICE_PROVIDER_LIFECYCLE, "active"), ["inactive"])
    assert.deepEqual(movesFrom(SERVICE_PROVIDER_LIFECYCLE, "inactive"), ["active"])
  })

  test("an inactive provider named afresh is a conflict naming it and what needs an active one", () => {
    assert.doesNotThrow(() => refuseInactiveProvider("active", "NordRen ApS", "a route"))
    assert.throws(
      () => refuseInactiveProvider("inactive", "NordRen ApS", "a vehicle"),
      (error: unknown) => error instanceof Refused && error.refusal.reason === "conflict" && error.message === providerIsInactive("NordRen ApS", "a vehicle"),
    )
    assert.equal(providerIsInactive("NordRen ApS", "a collection group"), "NordRen ApS is inactive; a collection group needs an active service provider")
  })

  test("a provider holding no live work holds none of the four", () => {
    assert.equal(holdsNoWork(none), true)
    for (const key of Object.keys(none) as (keyof typeof none)[]) assert.equal(holdsNoWork({ ...none, [key]: 1 }), false)
  })

  test("the refusal counts each kind held, and only those", () => {
    assert.equal(providerHoldsWork("NordRen ApS", { ...none, openRoutes: 1 }), "NordRen ApS still holds live work: 1 open route; end or hand it over first")
    assert.equal(
      providerHoldsWork("NordRen ApS", { ...none, openRoutes: 2, groups: 1 }),
      "NordRen ApS still holds live work: 2 open routes and 1 collection group of a route scheme in force; end or hand them over first",
    )
    assert.equal(
      providerHoldsWork("CityHaul A/S", { openRoutes: 1, groups: 2, allocations: 3, awards: 1 }),
      "CityHaul A/S still holds live work: 1 open route, 2 collection groups of a route scheme in force, 3 live allocations of its vehicles or drivers and 1 service area award running today or later; end or hand them over first",
    )
  })
})
