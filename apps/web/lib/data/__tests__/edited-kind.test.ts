import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { editedKindOf } from "../edited-kind"

// An edit's toast names the kind the saved row is, where its form serves several.
describe("the kind an edit names", () => {
  test("a depot or a station edited through the locations' form is named as what it is", () => {
    assert.equal(editedKindOf("Depot or Unloading Station", { facts: { Kind: "Depot" } }), "Depot")
    assert.equal(editedKindOf("Depot or Unloading Station", { facts: { Kind: "Unloading station" } }), "Unloading Station")
  })

  test("a form of one kind keeps its own, whatever the row's Kind fact says", () => {
    assert.equal(editedKindOf("Customer", { facts: { Kind: "Person" } }), "Customer")
  })

  test("a row that says no kind, or one the form does not list, keeps the form's", () => {
    assert.equal(editedKindOf("Vehicle or trailer", { facts: {} }), "Vehicle or trailer")
    assert.equal(editedKindOf("Depot or Unloading Station", { facts: { Kind: "Warehouse" } }), "Depot or Unloading Station")
  })
})
