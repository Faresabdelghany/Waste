import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { isKnownTimezone } from "../codes"

describe("isKnownTimezone", () => {
  test("takes every zone the seed, the provisioning and the Pilot name, and UTC", () => {
    for (const zone of ["Europe/Copenhagen", "Africa/Cairo", "Europe/Oslo", "Europe/London", "America/Argentina/Buenos_Aires", "America/Port-au-Prince", "Etc/GMT+2", "UTC"]) {
      assert.equal(isKnownTimezone(zone), true, zone)
    }
  })

  test("refuses a name of the shape that names no zone, and anything off the shape", () => {
    for (const zone of ["Mars/Olympus", "Europe/Atlantis", "", "Copenhagen", "+02:00", "utc"]) {
      assert.equal(isKnownTimezone(zone), false, zone)
    }
  })
})
