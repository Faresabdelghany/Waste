// A place that still serves (served-places.ts): an active property takes a
// new reference, an inactive one refuses it in the reference's own words, and
// a row not there is the caller's to refuse.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { Refused } from "../../refusal"
import { refuseUnservedPlace } from "../served-places"

describe("refuseUnservedPlace", () => {
  test("passes an active property, and a row not there", () => {
    assert.doesNotThrow(() => refuseUnservedPlace("active", "subscription"))
    assert.doesNotThrow(() => refuseUnservedPlace(undefined, "stop"))
    assert.doesNotThrow(() => refuseUnservedPlace(null, "booking"))
  })

  test("refuses an inactive property as a conflict naming its status and what the reference needs", () => {
    const sentenceOf = (reference: Parameters<typeof refuseUnservedPlace>[1]): string => {
      try {
        refuseUnservedPlace("inactive", reference)
      } catch (error) {
        assert.ok(error instanceof Refused && error.refusal.reason === "conflict")
        return error.refusal.sentence
      }
      return assert.fail("an inactive property is refused")
    }
    assert.equal(sentenceOf("stop"), "The property is inactive; a stop needs an active property")
    assert.equal(sentenceOf("placement"), "The subscription's property is inactive; a placement needs an active property")
  })
})
