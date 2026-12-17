// A record's details offer the generic Edit where its form executes and the
// role may edit: on a rich module's row that no surface changes instead, and
// on any row a surface keeps it for, whatever the list's layout — a customer
// on Contacts & Companies' standard list among them.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { CUSTOMERS } from "@/lib/modules/customers"

import { detailsEditOffered } from "../business-view-kinds"

const standard = CUSTOMERS.modules.contacts
const rich = { view: { seededFactColumns: [] } } as const
const noRowActions = { view: { seededFactColumns: [], rowActions: false } } as const
const allowed = { formExecutes: true, editGranted: true }

describe("detailsEditOffered", () => {
  test("a customer, whose surface keeps the Edit, is edited from its details on the standard list", () => {
    assert.equal(standard.view, undefined)
    assert.equal(detailsEditOffered(standard, { ...allowed, rowSurface: true, keptBySurface: true }), true)
  })

  test("a surface that keeps no Edit for the row offers none", () => {
    assert.equal(detailsEditOffered(standard, { ...allowed, rowSurface: true, keptBySurface: false }), false)
    assert.equal(detailsEditOffered(rich, { ...allowed, rowSurface: true, keptBySurface: false }), false)
  })

  test("a rich module's row with no surface keeps it, unless its table offers no row actions", () => {
    assert.equal(detailsEditOffered(rich, { ...allowed, rowSurface: false, keptBySurface: false }), true)
    assert.equal(detailsEditOffered(noRowActions, { ...allowed, rowSurface: false, keptBySurface: false }), false)
    assert.equal(detailsEditOffered(standard, { ...allowed, rowSurface: false, keptBySurface: false }), false)
  })

  test("never without the form's execution or the edit grant", () => {
    assert.equal(detailsEditOffered(standard, { formExecutes: false, editGranted: true, rowSurface: true, keptBySurface: true }), false)
    assert.equal(detailsEditOffered(rich, { formExecutes: true, editGranted: false, rowSurface: false, keptBySurface: false }), false)
  })
})
