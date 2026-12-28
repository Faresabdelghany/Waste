// A place's Pickup Exceptions as its details read them (M5 of #293): the
// grants that read them, and the sentences a stop is told in.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { PickupException } from "@waste/contracts/pickup-exceptions"
import type { Grant } from "@waste/domain/access/grants"

import { exceptionSentence, historyReadable, historySummary } from "../pickup-exception-history"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const CODE = "01a0d3a5-e5e0-7000-8000-0000000000c1"

const item = (values: Partial<PickupException> = {}): PickupException => ({
  pickupId: ID,
  routeId: ID,
  projectId: ID,
  serviceDate: "2026-03-04",
  status: "skipped",
  reason: "contamination",
  contaminantCodeId: null,
  origin: "generation",
  service: "empty",
  propertyId: ID,
  evidenceProofId: null,
  ...values,
})

const names: Record<string, string> = { [CODE]: "Glass in residual" }
const name = (id: string) => names[id] ?? id

describe("the grants", () => {
  test("is the role's where it views the properties and the stops, the API's two grants", () => {
    const stops: Grant = { moduleKey: "route-studio.pickups", actions: ["view"] }
    assert.equal(historyReadable([{ moduleKey: "customers.properties", actions: ["view"] }, stops]), true)
    assert.equal(historyReadable([{ moduleKey: "customers.properties", actions: ["view"] }]), false)
    assert.equal(historyReadable([]), false)
  })
})

describe("the sentences", () => {
  test("say what happened at the stop", () => {
    assert.equal(exceptionSentence(item(), name), "Skipped: contamination")
    assert.equal(exceptionSentence(item({ status: "failed", reason: "not-presented" }), name), "Failed: not presented")
    assert.equal(exceptionSentence(item({ contaminantCodeId: CODE }), name), "Skipped: contamination, coded Glass in residual")
    assert.equal(exceptionSentence(item({ status: "completed", reason: null, contaminantCodeId: CODE }), name), "Collected, tagged Glass in residual")
    assert.equal(exceptionSentence(item({ reason: null }), name), "Skipped")
  })

  test("count the history, and say where only the latest were read", () => {
    assert.equal(historySummary({ items: [], truncated: false }), "No exceptions in the year before today.")
    assert.equal(historySummary({ items: [item()], truncated: false }), "One exception in the year before today.")
    assert.equal(historySummary({ items: [item(), item()], truncated: false }), "2 exceptions in the year before today.")
    assert.equal(historySummary({ items: [item(), item()], truncated: true }), "2 exceptions in the year before today: the latest 2 are shown.")
  })
})
