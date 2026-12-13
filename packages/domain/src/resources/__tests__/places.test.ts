import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { doesNotServe, ROUTE_STATION_RULE, servesProject } from "../places"

describe("the projects a station serves (#759)", () => {
  test("a station naming no project serves every one; one naming projects serves those alone", () => {
    assert.equal(servesProject([], "cairo"), true)
    assert.equal(servesProject(["copenhagen", "harbor"], "harbor"), true)
    assert.equal(servesProject(["copenhagen", "harbor"], "cairo"), false)
  })

  test("the refusal names the station and the project, then the rule", () => {
    assert.equal(doesNotServe("Prøvestenen Transfer Station", "Cairo Operations", ROUTE_STATION_RULE), "Prøvestenen Transfer Station doesn't serve Cairo Operations; a route empties at a station that serves its project")
  })
})
