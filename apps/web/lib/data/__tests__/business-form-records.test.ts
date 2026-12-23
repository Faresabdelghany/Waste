// The generic edit path merges the submitted facts over the record's, and
// deriveFormRecord writes no fact for an empty value — so before issue #22
// a field a person emptied kept its old fact (a condition, an Effective to,
// a scheduled change could not be cancelled through Edit). clearedFactKeys
// is the rule that tells a deliberate clearing apart from a field the form
// never showed with a value: only a field the form opened with a value and
// received back empty clears its fact.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { clearedFactKeys, deriveFormRecord, filledRuleBreaks, firstFieldInError } from "../business-form-records"
import { getBusinessFormSchema } from "../business-form-schemas"
import type { BusinessFormSchema, BusinessFormValidationRule, BusinessFormValues } from "../business-form-types"

const schema: BusinessFormSchema = {
  key: "commercial.price-rows",
  mode: "create",
  recordKind: "Price row",
  title: "Add price",
  description: "",
  submitLabel: "Add price",
  sections: [
    {
      id: "row",
      title: "Row",
      fields: [
        { id: "amount", label: "Amount", type: "number", required: true },
        { id: "zone", label: "Zone", type: "select", options: [{ value: "Harbor", label: "Harbor" }] },
        { id: "effectiveTo", label: "Effective to", type: "date" },
        { id: "scheduledFrom", label: "Scheduled from", type: "date" },
        { id: "serviceLevels", label: "Service levels", type: "multiselect", options: [] },
        { id: "negotiated", label: "Negotiated", type: "checkbox" },
        { id: "note", label: "Note", type: "text", visibleWhen: { fieldId: "negotiated", equals: true } },
      ],
    },
  ],
}

const omit = (values: BusinessFormValues, fieldId: string): BusinessFormValues => {
  const rest = { ...values }
  delete rest[fieldId]
  return rest
}

const initial: BusinessFormValues = {
  amount: "18.50",
  zone: "Harbor",
  effectiveTo: "2026-12-31",
  scheduledFrom: "",
  serviceLevels: "Standard kerbside, Next-day",
  negotiated: true,
  note: "Ends with the season",
}

describe("clearedFactKeys", () => {
  test("a field the form opened with a value and received back empty clears its fact", () => {
    assert.deepEqual(
      clearedFactKeys(schema, { ...initial, zone: "", effectiveTo: "   " }, initial),
      ["Zone", "Effective to"],
    )
  })

  test("a field that was empty already is not a clearing", () => {
    assert.deepEqual(clearedFactKeys(schema, { ...initial, scheduledFrom: "" }, initial), [])
  })

  test("a field the form did not submit — hidden, or not on this form — is not a clearing", () => {
    // The dialog submits visible fields only; a conditional field hidden by
    // its controlling checkbox is absent from the values altogether.
    assert.deepEqual(clearedFactKeys(schema, omit({ ...initial, negotiated: false }, "note"), initial), [])
    assert.deepEqual(clearedFactKeys(schema, omit(initial, "amount"), initial), [])
  })

  test("an emptied multiselect clears its fact, an unticked checkbox does not", () => {
    assert.deepEqual(
      clearedFactKeys(schema, { ...initial, serviceLevels: "", negotiated: false }, initial),
      ["Service levels"],
    )
  })

  test("a value the form was seeded with but the record never stored still counts as shown", () => {
    // The seed is what the person saw: a schema default they emptied is a
    // clearing of that default, whatever the record held before.
    assert.deepEqual(
      clearedFactKeys(schema, { ...initial, effectiveTo: "" }, { ...initial, effectiveTo: "2026-08-20" }),
      ["Effective to"],
    )
  })
})

describe("deriveFormRecord beside it", () => {
  test("writes no fact for an empty value, which is why the edit path needs the cleared keys", () => {
    const { facts } = deriveFormRecord(schema, { ...initial, zone: "", effectiveTo: "" })
    assert.equal(facts.Zone, undefined)
    assert.equal(facts["Effective to"], undefined)
    assert.equal(facts.Amount, "18.50")
  })
})

describe("a filled rule", () => {
  const filledRule = (workspaceId: Parameters<typeof getBusinessFormSchema>[0], moduleId: string) => {
    const rule = getBusinessFormSchema(workspaceId, moduleId)?.validationRules?.find((candidate): candidate is Extract<BusinessFormValidationRule, { type: "filled" }> => candidate.type === "filled")
    assert.ok(rule, `${workspaceId}.${moduleId}`)
    return rule
  }

  test("asks a person for an email address or a phone number, and an organisation for neither", () => {
    const rule = filledRule("customers", "contacts")
    assert.deepEqual(filledRuleBreaks(rule, { partyType: "person", email: "", phone: "" }), ["email"])
    assert.deepEqual(filledRuleBreaks(rule, { partyType: "person", phone: "+45 12 34 56 78" }), [])
    assert.deepEqual(filledRuleBreaks(rule, { partyType: "person", email: "anna@example.invalid" }), [])
    assert.deepEqual(filledRuleBreaks(rule, { partyType: "company" }), [])
  })

  test("allocates a vehicle to one route or one route scheme, never both and never neither", () => {
    const rule = filledRule("fleet", "vehicle-planning")
    assert.deepEqual(filledRuleBreaks(rule, { allocationAction: "allocate" }), ["routeId", "schemeId"])
    assert.deepEqual(filledRuleBreaks(rule, { allocationAction: "change", routeId: "route-1", schemeId: "scheme-1" }), ["routeId", "schemeId"])
    assert.deepEqual(filledRuleBreaks(rule, { allocationAction: "allocate", schemeId: "scheme-1" }), [])
    assert.deepEqual(filledRuleBreaks(rule, { allocationAction: "release" }), [], "a release names neither")
  })
})

describe("a refused submit", () => {
  const schema = {
    sections: [
      { id: "identity", title: "Identity", fields: [{ id: "name", label: "Name", type: "text" }, { id: "kind", label: "Kind", type: "select" }] },
      { id: "billing", title: "Billing", fields: [{ id: "payer", label: "Payer", type: "select" }] },
    ],
  } as const satisfies Pick<BusinessFormSchema, "sections">

  test("is shown at the first field in error in the form's order, whatever order the errors were found in", () => {
    assert.equal(firstFieldInError(schema, { payer: "Billing responsibility is required.", kind: "Kind is required." }), "kind")
    assert.equal(firstFieldInError(schema, { payer: "Billing responsibility is required." }), "payer", "one below the fold")
    assert.equal(firstFieldInError(schema, {}), undefined)
    assert.equal(firstFieldInError(schema, { elsewhere: "Not a field of the form" }), undefined)
  })
})

describe("the rules the registry gives every form", () => {
  const dateOrder = (workspace: Parameters<typeof getBusinessFormSchema>[0], moduleId: string, endField: string) =>
    getBusinessFormSchema(workspace, moduleId)?.validationRules?.find((rule) => rule.type === "date-order" && rule.endField === endField)

  test("a pair of dates ends on its last day in force, so a one-day period may end on the day it starts", () => {
    assert.deepEqual(dateOrder("customers", "agreements", "effectiveTo"), {
      type: "date-order",
      startField: "effectiveFrom",
      endField: "effectiveTo",
      allowSame: true,
      message: "Effective to must be on or after Effective from.",
    })
  })

  test("a pair of date-times is two instants: the end must come after the start", () => {
    const rule = dateOrder("fleet", "vehicle-planning", "plannedEnd")
    assert.ok(rule && rule.type === "date-order")
    assert.equal(rule.allowSame, undefined)
  })

  test("a form keeps its own completion sentence and starting status; one with none names the row made (#728)", () => {
    const inspection = getBusinessFormSchema("operate", "inspections")?.execution
    assert.equal(inspection?.completionMessage, "Inspection recorded.")
    assert.equal(inspection?.initialStatus, "Open")
    assert.equal(getBusinessFormSchema("resources", "warehouses")?.execution?.completionMessage, "")
  })
})
