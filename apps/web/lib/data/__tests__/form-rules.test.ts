import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { subscriptionFormSchema } from "../agreements"
import { withFormRules } from "../business-form-schemas"
import type { BusinessFormSchema } from "../business-form-types"

// A form a surface builds outside the registry — the workspace's
// `schemaOverride` — is held to the rules every registry form has, and a
// pair it already rules keeps its own words.
const dated: BusinessFormSchema = {
  ...subscriptionFormSchema,
  validationRules: undefined,
  execution: { kind: "create-record", completionMessage: "Subscription added." },
}

describe("an override form's rules", () => {
  test("a form that orders none of its dates is given the registry's date order", () => {
    const rules = withFormRules(dated).validationRules ?? []
    assert.ok(rules.some((rule) => rule.type === "date-order" && rule.startField === "validFrom" && rule.endField === "validTo"))
  })

  test("its fields and its execution stand as written", () => {
    const ruled = withFormRules(dated)
    assert.equal(ruled.sections, dated.sections)
    assert.deepEqual(ruled.execution, dated.execution)
  })

  test("a pair the form orders itself is not ruled twice", () => {
    const own = subscriptionFormSchema.validationRules ?? []
    const pairs = (withFormRules(subscriptionFormSchema).validationRules ?? []).filter((rule) => rule.type === "date-order" && rule.startField === "validFrom" && rule.endField === "validTo")
    assert.deepEqual(pairs, own.filter((rule) => rule.type === "date-order" && rule.startField === "validFrom"))
  })
})
