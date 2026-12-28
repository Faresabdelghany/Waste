// A name another record of the kind already carries: a notice under the name with the record it names, never a refusal; a field the server keeps unique is the refusal's.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../business-modules"
import { duplicateNameNotice, NAMED_KINDS, sameName } from "../duplicate-names"
import { serverHoldsUnique } from "../form-uniqueness"

const PROVIDERS = { key: "service-providers.service-providers", nameField: "legalName", recordKind: "Service provider company" } as const
const DRIVERS = { key: "fleet.drivers", nameField: "driverName", recordKind: "Driver workforce profile" } as const
const row = (id: string, name: string, extra: Partial<BusinessRecord> = {}): BusinessRecord =>
  ({ id, name, recordKind: PROVIDERS.recordKind, status: "Active", facts: {}, ...extra }) as BusinessRecord
const onApi = { except: [], onApi: true }

describe("a duplicate name notice", () => {
  const hansen = row("service-provider-1", "Hansen ApS")

  test("names ignore case and the spaces around them, not the spaces inside", () => {
    assert.equal(sameName(" hansen aps ", "Hansen ApS"), true)
    assert.equal(sameName("Hansen  ApS", "Hansen ApS"), false)
  })

  test("a service provider named as another is told so, naming the one there, whatever case was typed", () => {
    assert.deepEqual(duplicateNameNotice(PROVIDERS, { legalName: "  HANSEN aps " }, [hansen], onApi), {
      fieldId: "legalName",
      text: "A service provider named Hansen ApS already exists.",
      recordId: "service-provider-1",
    })
  })

  test("nothing for a new name, an empty one, or in the prototype, which refuses it itself", () => {
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Jensen" }, [hansen], onApi), undefined)
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "  " }, [hansen], onApi), undefined)
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Hansen ApS" }, [hansen], { except: [], onApi: false }), undefined)
  })

  test("on edit the record's own name is not a duplicate, nor the row this form's write put in the store", () => {
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Hansen ApS" }, [hansen], { except: ["service-provider-1"], onApi: true }), undefined)
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Hansen ApS" }, [hansen, row("service-provider-2", "Hansen ApS")], { except: ["service-provider-1"], onApi: true })?.recordId, "service-provider-2")
  })

  test("a record is never a duplicate of itself: the row a create just made, held under its minted id or read back, is no namesake once excepted", () => {
    const made = row("service-providers-service-provider-company-1700000000000", "Roles Driver rd151426")
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Roles Driver rd151426" }, [made], { except: [made.id], onApi: true }), undefined)
    const driver = row("driver-9", "Roles Driver rd151426", { recordKind: DRIVERS.recordKind, projectIds: ["project-a"] })
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "Roles Driver rd151426", projectId: "project-a" }, [driver], { except: ["driver-9"], onApi: true }), undefined)
    // Only itself: a second row of the name is still named.
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "roles driver rd151426" }, [made, row("service-provider-9", "Roles Driver rd151426")], { except: [made.id], onApi: true })?.recordId, "service-provider-9")
  })

  test("a row the list hides (soft-deleted) is never named; an inactive one is", () => {
    const gone = row("service-provider-3", "Gone A/S", { status: "Archived" })
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Gone A/S" }, [gone], { ...onApi, hidden: (record) => record.id === "service-provider-3" }), undefined)
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Sleepy" }, [row("service-provider-4", "Sleepy", { status: "Inactive" })], onApi)?.recordId, "service-provider-4")
  })

  test("only the same kind: a provider's access is no provider", () => {
    assert.equal(duplicateNameNotice(PROVIDERS, { legalName: "Hansen ApS" }, [row("service-provider-access-1", "Hansen ApS", { recordKind: "Provider access" })], onApi), undefined)
  })

  test("a driver is compared inside the form's project, and across them before one is picked", () => {
    const karen = row("driver-1", "Karen Holt", { recordKind: DRIVERS.recordKind, projectIds: ["project-a"] })
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "karen holt", projectId: "project-b" }, [karen], onApi), undefined)
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "karen holt", projectId: "project-a" }, [karen], onApi)?.text, "A driver named Karen Holt already exists.")
    assert.equal(duplicateNameNotice(DRIVERS, { driverName: "karen holt", projectId: "" }, [karen], onApi)?.recordId, "driver-1")
  })

  test("a kind not judged, and every field the server keeps unique, carries no notice", () => {
    assert.equal(duplicateNameNotice({ key: "customers.properties", nameField: "displayName", recordKind: "Property" } as const, { displayName: "Hansen ApS" }, [row("p", "Hansen ApS", { recordKind: "Property" })], onApi), undefined)
    for (const [key] of Object.entries(NAMED_KINDS)) assert.equal(serverHoldsUnique(key, key === "fleet.drivers" ? "driverName" : "legalName"), false, key)
    assert.equal(serverHoldsUnique("fleet.vehicles", "registrationNumber"), true)
  })

})
