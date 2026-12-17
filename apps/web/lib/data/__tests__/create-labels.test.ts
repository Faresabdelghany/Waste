import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { businessFormSchemas } from "../business-form-schemas"

// A create form's submit label is also the list's create button, shown
// before anything is typed (#703): it says what the button starts, never
// "Save", which promises something typed is kept.
describe("a create form's button", () => {
  test("no create form is saved before anything is typed", () => {
    const saving = businessFormSchemas.filter((schema) => schema.mode === "create" && /^Save\b/.test(schema.submitLabel)).map((schema) => `${schema.key}: ${schema.submitLabel}`)
    assert.deepEqual(saving, [])
  })

  test("the drop-off points' list creates one", () => {
    assert.equal(businessFormSchemas.find((schema) => schema.key === "resources.drop-off-points")?.submitLabel, "Create drop-off point")
  })
})
