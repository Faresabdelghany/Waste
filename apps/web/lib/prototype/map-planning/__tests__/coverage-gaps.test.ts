import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../../prototype-record"
import { coverageGaps, coverageInSelection } from "../coverage-gaps"

function record(id: string, extra: Partial<BusinessRecord> = {}): BusinessRecord {
  return {
    id,
    name: id,
    context: "",
    status: "Available",
    owner: "",
    value: "",
    updated: "",
    description: "",
    facts: {},
    related: [],
    source: "",
    freshness: "",
    ...extra,
  }
}

const container = (id: string, status: string, areaId: string) =>
  record(id, {
    status,
    facts: {
      "Container ID": id.toUpperCase(),
      "Waste fractions": "Residual",
      "Container type": "Two-wheel bin · 240 L",
    },
    submittedValues: { planningAreaId: areaId },
  })

const containers = [
  container("a", "Available", "area-x"),
  container("b", "Available", "area-x"),
  container("c", "Available", "area-y"),
  container("d", "Defect", "area-x"),
  container("e", "In storage", "area-x"),
]

const scheme = (id: string, status: string, values: Record<string, string | boolean>) =>
  record(id, {
    status,
    submittedValues: {
      frequency: "weekly",
      serviceDays: "monday",
      effectiveFrom: "2026-01-05",
      effectiveTo: "",
      sameAllDays: true,
      ...values,
    },
  })

const schemes = [
  // Rule-based, generating: every Residual container in area-x.
  scheme("s-rule", "Scheduled", { planningAreaId: "area-x", stopSelection: "rule", matchFractions: "Residual", lastGeneratedAt: "2026-06-01T05:00:00.000Z" }),
  // A draft says nothing about coverage yet.
  scheme("s-draft", "Draft", { planningAreaId: "area-y", stopSelection: "rule", matchFractions: "Residual" }),
  // Manual, validated: picks two containers that cannot be served.
  scheme("s-manual", "Validated", { containerIds: "d,e" }),
  // Expired: no longer covers anything.
  scheme("s-expired", "Scheduled", { planningAreaId: "area-y", stopSelection: "rule", matchFractions: "Residual", effectiveTo: "2026-01-31", lastGeneratedAt: "2026-01-05T05:00:00.000Z" }),
]

const sorted = (set: ReadonlySet<string>) => [...set].sort()

describe("coverageGaps", () => {
  const gaps = coverageGaps(containers, schemes, "2026-09-16")

  test("covered means listed by a validated, scheduled, or effective scheme; drafts and expired schemes do not count", () => {
    assert.deepEqual(sorted(gaps.needing), ["a", "b", "c"])
    assert.deepEqual(sorted(gaps.covered), ["a", "b"])
    assert.deepEqual(sorted(gaps.uncovered), ["c"])
    assert.equal(gaps.schemesConsidered, 2)
  })

  test("a scheme stop on a container that does not need service is unservable", () => {
    assert.deepEqual(sorted(gaps.unservable), ["d", "e"])
  })

  test("a selection is summed up from the sets", () => {
    assert.deepEqual(coverageInSelection(gaps, new Set(["a", "c", "e", "zz"])), {
      needing: 2,
      covered: 1,
      uncovered: 1,
      unservable: 1,
    })
  })
})
