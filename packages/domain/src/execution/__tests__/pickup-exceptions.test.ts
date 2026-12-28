import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { isPickupException } from "../pickup-exceptions"

const failed = { status: "failed", reason: "contamination", contaminantCodeId: "plastic-in-organic" } as const

describe("isPickupException", () => {
  test("a stop failed or skipped for a reason caused at the property, or collected but tagged with a contaminant code", () => {
    for (const reason of ["contamination", "not-presented", "inaccessible", "other"] as const) {
      assert.equal(isPickupException({ status: "failed", reason, contaminantCodeId: null }), true, reason)
      assert.equal(isPickupException({ status: "skipped", reason, contaminantCodeId: null }), true, `skipped ${reason}`)
    }
    assert.equal(isPickupException({ ...failed, status: "completed", reason: null }), true, "collected, but the bin held the wrong waste")
  })

  test("never the operator's own miss, the system's closing of a stop, a plain collection or a stop not yet served", () => {
    for (const reason of ["capacity", "safety", "route-ended", "route-cancelled", "removed-by-dispatcher", "regeneration"] as const) {
      assert.equal(isPickupException({ status: "failed", reason, contaminantCodeId: null }), false, reason)
    }
    assert.equal(isPickupException({ status: "completed", reason: null, contaminantCodeId: null }), false)
    assert.equal(isPickupException({ status: "planned", reason: null, contaminantCodeId: null }), false)
  })
})
