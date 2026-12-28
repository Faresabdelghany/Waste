// What a property is served with (#753): the containers standing there today,
// and the Containers column's summary of them.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../business-modules"
import { containersAt, SERVES_AT_KEY, servicesSummary } from "../place-services"

const row = (id: string, fields: Partial<BusinessRecord>): BusinessRecord => ({ id, name: id, context: "", status: "Active", owner: "", value: "", updated: "", description: "", facts: {}, related: [], ...fields }) as BusinessRecord

const PROPERTY = "property-1"
const ANOTHER = "property-2"
const bin = (id: string, propertyId: string | undefined, fraction: string) =>
  row(id, { facts: { "Waste fractions": fraction }, submittedValues: propertyId === undefined ? {} : { [SERVES_AT_KEY]: propertyId } })

describe("a property's containers", () => {
  test("are those whose placement serves there today, never another property's nor one standing nowhere", () => {
    const rows = [bin("container-1", PROPERTY, "Residual"), bin("container-2", ANOTHER, "Residual"), bin("container-3", undefined, "Paper")]
    assert.deepEqual(containersAt(rows, PROPERTY).map((record) => record.id), ["container-1"])
  })

  test("read in the Containers column as each waste fraction with how many take it", () => {
    assert.equal(servicesSummary([bin("container-1", PROPERTY, "Residual"), bin("container-2", PROPERTY, "Paper"), bin("container-3", PROPERTY, "Residual")]), "Residual ×2 · Paper ×1")
    assert.equal(servicesSummary([]), "")
  })
})
