// What a place is served with (#753): the subscriptions delivered there and
// the containers serving there today, and the Services column's summary.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../business-modules"
import { containersAt, SERVES_AT_KEY, servicesSummary, subscriptionsAt } from "../place-services"

const row = (id: string, fields: Partial<BusinessRecord>): BusinessRecord => ({ id, name: id, context: "", status: "Active", owner: "", value: "", updated: "", description: "", facts: {}, related: [], ...fields }) as BusinessRecord

const PROPERTY = "property-1"
const ANOTHER = "property-2"
const residual = row("subscription-1", { recordKind: "Subscription", facts: { Product: "Residual 1,100 L", Quantity: "3" }, submittedValues: { propertyId: PROPERTY } })
const paper = row("subscription-2", { recordKind: "Subscription", facts: { Product: "Paper 660 L", Quantity: "1" }, submittedValues: { propertyId: PROPERTY } })
const expired = row("subscription-3", { recordKind: "Subscription", status: "Expired", facts: { Product: "Glass", Quantity: "1" }, submittedValues: { propertyId: PROPERTY } })
const atAnother = row("subscription-4", { recordKind: "Subscription", facts: { Product: "Food", Quantity: "2" }, submittedValues: { propertyId: ANOTHER } })
const agreement = row("agreement-1", { recordKind: "Agreement", submittedValues: { propertyId: PROPERTY } })

describe("a place's services", () => {
  test("are the subscriptions delivered there, never an agreement nor another place's", () => {
    assert.deepEqual(subscriptionsAt([residual, paper, expired, atAnother, agreement], PROPERTY).map((record) => record.id), ["subscription-1", "subscription-2", "subscription-3"])
    assert.deepEqual(subscriptionsAt([residual, atAnother], ANOTHER).map((record) => record.id), ["subscription-4"])
  })

  test("read in the Services column as each in force with its quantity", () => {
    assert.equal(servicesSummary([residual, paper, expired]), "Residual 1,100 L ×3 · Paper 660 L ×1")
    assert.equal(servicesSummary([expired]), "")
  })

  test("place the containers serving there today", () => {
    const bin = row("container-1", { submittedValues: { [SERVES_AT_KEY]: PROPERTY } })
    const elsewhere = row("container-2", { submittedValues: { [SERVES_AT_KEY]: ANOTHER } })
    const nowhere = row("container-3", { submittedValues: {} })
    assert.deepEqual(containersAt([bin, elsewhere, nowhere], PROPERTY).map((record) => record.id), ["container-1"])
  })
})
