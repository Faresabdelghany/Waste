import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { anyToAny, fromDraft, movesFrom, movesTo } from "../lifecycle"
import { AGREEMENT_LIFECYCLE, agreementTakesChanges, CUSTOMER_LIFECYCLE, PRODUCT_LIFECYCLE } from "../registry/lifecycles"
import { AGREEMENT_STATUSES, CUSTOMER_STATUSES, PRODUCT_STATUSES } from "../registry/vocabulary"
import { DEPOT_LIFECYCLE, DRIVER_LIFECYCLE, DROP_OFF_POINT_LIFECYCLE, UNLOADING_STATION_LIFECYCLE, VEHICLE_LIFECYCLE, WAREHOUSE_LIFECYCLE } from "../resources/lifecycles"
import { DEPOT_STATUSES, DRIVER_STATUSES, DROP_OFF_POINT_STATUSES, VEHICLE_STATUSES, WAREHOUSE_STATUSES } from "../resources/vocabulary"
import { SERVICE_PROVIDER_LIFECYCLE } from "../service-providers/lifecycle"
import { SERVICE_PROVIDER_STATUSES } from "../service-providers/vocabulary"

describe("a status lifecycle", () => {
  test("anyToAny moves every status to every other, never to itself", () => {
    assert.deepEqual(anyToAny(["a", "b", "c"]), { a: ["b", "c"], b: ["a", "c"], c: ["a", "b"] })
  })

  test("fromDraft leaves a draft for any status and never comes back to it", () => {
    assert.deepEqual(fromDraft(["draft", "open", "closed"]), { draft: ["open", "closed"], open: ["closed"], closed: ["open"] })
  })

  test("a status the table does not know moves nowhere", () => {
    assert.deepEqual(movesFrom(VEHICLE_LIFECYCLE, "on-route"), [])
    assert.deepEqual(movesFrom(VEHICLE_LIFECYCLE, "constructor"), [])
    assert.equal(movesTo(VEHICLE_LIFECYCLE, "active", "active"), false)
  })

  test("every table covers its vocabulary and moves only within it", () => {
    const tables = [
      [VEHICLE_LIFECYCLE, VEHICLE_STATUSES],
      [DRIVER_LIFECYCLE, DRIVER_STATUSES],
      [WAREHOUSE_LIFECYCLE, WAREHOUSE_STATUSES],
      [DEPOT_LIFECYCLE, DEPOT_STATUSES],
      [UNLOADING_STATION_LIFECYCLE, DEPOT_STATUSES],
      [DROP_OFF_POINT_LIFECYCLE, DROP_OFF_POINT_STATUSES],
      [CUSTOMER_LIFECYCLE, CUSTOMER_STATUSES],
      [PRODUCT_LIFECYCLE, PRODUCT_STATUSES],
      [AGREEMENT_LIFECYCLE, AGREEMENT_STATUSES],
      [SERVICE_PROVIDER_LIFECYCLE, SERVICE_PROVIDER_STATUSES],
    ] as const
    for (const [table, statuses] of tables) {
      assert.deepEqual(Object.keys(table).sort(), [...statuses].sort())
      for (const [from, moves] of Object.entries(table) as [string, readonly string[]][]) {
        assert.ok(!moves.includes(from), `${from} moves to itself`)
        for (const to of moves) assert.ok((statuses as readonly string[]).includes(to), `${from} → ${to} is outside the vocabulary`)
      }
    }
  })
})

describe("the lifecycles the issue names (#726)", () => {
  test("a vehicle unavailable comes back into service, goes to the workshop or is retired", () => {
    assert.deepEqual(movesFrom(VEHICLE_LIFECYCLE, "unavailable"), ["active", "maintenance", "retired"])
    assert.ok(movesTo(VEHICLE_LIFECYCLE, "retired", "active"), "a retirement is undone by a status change")
  })

  test("a warehouse or a depot in draft may be closed", () => {
    assert.deepEqual(movesFrom(WAREHOUSE_LIFECYCLE, "draft"), ["active", "restricted", "closed"])
    assert.deepEqual(movesFrom(DEPOT_LIFECYCLE, "draft"), ["active", "seasonal", "closed"])
    assert.deepEqual(movesFrom(DEPOT_LIFECYCLE, "closed"), ["active", "seasonal"])
  })

  test("an inactive customer is reactivated", () => {
    assert.deepEqual(movesFrom(CUSTOMER_LIFECYCLE, "inactive"), ["active"])
  })

  test("a cancelled agreement is final and takes no change", () => {
    assert.deepEqual(movesFrom(AGREEMENT_LIFECYCLE, "cancelled"), [])
    assert.equal(agreementTakesChanges("cancelled"), false)
    assert.equal(agreementTakesChanges("draft"), true)
    assert.equal(agreementTakesChanges("active"), true)
  })
})
