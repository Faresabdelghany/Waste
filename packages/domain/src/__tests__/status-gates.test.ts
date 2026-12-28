import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { Refused } from "../refusal"
import { SERVED_PROPERTY_STATUSES, type PropertyStatus } from "../registry/vocabulary"
import { ACTIVE_TEAM_STATUSES, type TeamStatus } from "../resolution/vocabulary"
import { PLANNABLE_VEHICLE_STATUSES, type VehicleStatus } from "../resources/vocabulary"
import { refuseUnless, takesReference } from "../status-gates"

describe("a status gates a new reference", () => {
  const served = (status: PropertyStatus) => takesReference(status, SERVED_PROPERTY_STATUSES)
  const plannable = (status: VehicleStatus) => takesReference(status, PLANNABLE_VEHICLE_STATUSES)
  const waitsWith = (status: TeamStatus | undefined, sentence: string | ((status: "inactive") => string)) => () => refuseUnless(status, ACTIVE_TEAM_STATUSES, sentence)

  test("a row in a status the vocabulary names takes one; any other does not", () => {
    assert.equal(served("active"), true)
    assert.equal(served("inactive"), false)
    assert.equal(plannable("maintenance"), true, "a vehicle in the workshop is planned with")
    assert.equal(plannable("retired"), false)
  })

  test("refuseUnless passes a status that takes the reference, and nothing named", () => {
    assert.doesNotThrow(waitsWith("active", "never said"))
    assert.doesNotThrow(waitsWith(undefined, "never said"))
  })

  test("refuseUnless refuses any other status as a conflict, in the family's sentence, which may name the status", () => {
    assert.throws(
      waitsWith("inactive", "The team takes no tickets"),
      (error: unknown) => error instanceof Refused && error.refusal.reason === "conflict" && error.refusal.sentence === "The team takes no tickets",
    )
    assert.throws(
      waitsWith("inactive", (status) => `The team is ${status}`),
      (error: unknown) => error instanceof Refused && error.refusal.sentence === "The team is inactive",
    )
  })
})
