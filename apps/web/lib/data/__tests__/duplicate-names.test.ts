// A name another record of the kind already carries: a notice under the name with the record it names, never a refusal; a field the server keeps unique is the refusal's.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../business-modules"
import { duplicateNameNotice, NAMED_KINDS, sameName } from "../duplicate-names"
import { serverHoldsUnique } from "../form-uniqueness"

const CUSTOMERS = { key: "customers.contacts", nameField: "displayName", recordKind: "Customer" } as const
const DRIVERS = { key: "fleet.drivers", nameField: "driverName", recordKind: "Driver workforce profile" } as const
const row = (id: string, name: string, extra: Partial<BusinessRecord> = {}): BusinessRecord =>
  ({ id, name, recordKind: "Customer", status: "Active", facts: {}, ...extra }) as BusinessRecord
const onApi = { except: [], onApi: true }

describe("a duplicate name notice", () => {
  const hansen = row("customer-1", "Hansen ApS")

  test("names ignore case and the spaces around them, not the spaces inside", () => {
    assert.equal(sameName(" hansen aps ", "Hansen ApS"), true)
    assert.equal(sameName("Hansen  ApS", "Hansen ApS"), false)
  })

  test("a customer named as another is told so, naming the one there, whatever case was typed", () => {
    assert.deepEqual(duplicateNameNotice(CUSTOMERS, { displayName: "  HANSEN aps " }, [hansen], onApi), {
      fieldId: "displayName",
      text: "A customer named Hansen ApS already exists.",
      recordId: "customer-1",
    })
  })

  test("nothing for a new name, an empty one, or in the prototype, which refuses it itself", () => {
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Jensen" }, [hansen], onApi), undefined)
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "  " }, [hansen], onApi), undefined)
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Hansen ApS" }, [hansen], { except: [], onApi: false }), undefined)
  })

  test("on edit the record's own name is not a duplicate, nor the row this form's write put in the store", () => {
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Hansen ApS" }, [hansen], { except: ["customer-1"], onApi: true }), undefined)
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Hansen ApS" }, [hansen, row("customer-2", "Hansen ApS")], { except: ["customer-1"], onApi: true })?.recordId, "customer-2")
  })

  test("a record is never a duplicate of itself: the row a create just made, held under its minted id or read back, is no namesake once excepted", () => {
    const made = row("customers-customer-1700000000000", "Roles Driver rd151426")
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Roles Driver rd151426" }, [made], { except: [made.id], onApi: true }), undefined)
    const driver = row("driver-9", "Roles Driver rd151426", { recordKind: DRIVERS.recordKind, projectIds: ["project-a"] })
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "Roles Driver rd151426", projectId: "project-a" }, [driver], { except: ["driver-9"], onApi: true }), undefined)
    // Only itself: a second row of the name is still named.
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "roles driver rd151426" }, [made, row("contact-2", "Roles Driver rd151426")], { except: [made.id], onApi: true })?.recordId, "contact-2")
  })

  test("a row the list hides (soft-deleted) is never named; an inactive one is", () => {
    const gone = row("customer-3", "Gone A/S", { status: "Archived" })
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Gone A/S" }, [gone], { ...onApi, hidden: (record) => record.id === "customer-3" }), undefined)
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Sleepy" }, [row("customer-4", "Sleepy", { status: "Inactive" })], onApi)?.recordId, "customer-4")
  })

  test("only the same kind: a contact person of the module is no customer", () => {
    assert.equal(duplicateNameNotice(CUSTOMERS, { displayName: "Hansen ApS" }, [row("contact-1", "Hansen ApS", { recordKind: "Contact person" })], onApi), undefined)
  })

  test("a driver is compared inside the form's project, and across them before one is picked", () => {
    const karen = row("driver-1", "Karen Holt", { recordKind: DRIVERS.recordKind, projectIds: ["project-a"] })
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "karen holt", projectId: "project-b" }, [karen], onApi), undefined)
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "karen holt", projectId: "project-a" }, [karen], onApi)?.text, "A driver named Karen Holt already exists.")
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "karen holt", projectId: "" }, [karen], onApi)?.recordId, "driver-1")
  })

  test("a service provider reads with its article", () => {
    const schema = { key: "service-providers.service-providers", nameField: "legalName", recordKind: "Service provider company" } as const
    assert.equal(duplicateNameNotice(schema, { legalName: "NordRen" }, [row("service-provider-1", "NordRen", { recordKind: schema.recordKind })], onApi)?.text, "A service provider named NordRen already exists.")
  })

  test("a kind not judged, and every field the server keeps unique, carries no notice", () => {
    assert.equal(duplicateNameNotice({ key: "customers.properties", nameField: "displayName", recordKind: "Property" } as const, { displayName: "Hansen ApS" }, [row("p", "Hansen ApS", { recordKind: "Property" })], onApi), undefined)
    for (const [key] of Object.entries(NAMED_KINDS)) assert.equal(serverHoldsUnique(key, key === "fleet.drivers" ? "driverName" : key === "customers.contacts" ? "displayName" : "legalName"), false, key)
    assert.equal(serverHoldsUnique("fleet.vehicles", "registrationNumber"), true)
  })

  test("a lead is named by its name field, inside its project, the form's or the one an edit names; agreements are never judged", () => {
    const lead = row("lead-1", "L-0012 · Hansen ApS", { recordKind: "Lead", projectIds: ["project-a"], submittedValues: { name: "Hansen ApS", projectId: "project-a" } })
    const create = { key: "customers.sales.lead", nameField: "name", recordKind: "Lead" } as const
    const edit = { key: "customers.sales.lead.edit", nameField: "name", recordKind: "Lead" } as const
    assert.deepEqual(duplicateNameNotice(create, { name: " hansen aps", projectId: "project-a" }, [lead], onApi), { fieldId: "name", text: "A lead named Hansen ApS already exists.", recordId: "lead-1" })
    assert.equal(duplicateNameNotice(create, { name: "Hansen ApS", projectId: "project-b" }, [lead], onApi), undefined)
    assert.equal(duplicateNameNotice(edit, { name: "Hansen ApS" }, [lead], { ...onApi, projectId: "project-b" }), undefined)
    assert.equal(duplicateNameNotice(edit, { name: "Hansen ApS" }, [lead], { except: ["lead-1"], onApi: true, projectId: "project-a" }), undefined)
    assert.equal(NAMED_KINDS["customers.agreements"], undefined)
  })
})
