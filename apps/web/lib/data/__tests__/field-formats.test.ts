// The rules a form holds as it is typed (#728): the formats the adapters
// would refuse after Submit, told at the field in the same sentence; the
// ticket's due before it occurred; the copy an edit and a create are told by.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { CustomerCreate } from "@waste/contracts/customers"
import { BOTH_HOURS_OR_NEITHER } from "@waste/domain/resources/places"

import { hoursOf } from "../../api/records/places"
import { asEditField, dateOrderBreaks } from "../business-form-records"
import { getBusinessFormSchema } from "../business-form-schemas"
import type { BusinessFormField } from "../business-form-types"
import { A_PHONE, decimalsRefusal, formatRefusal, HOURS_EVERY_DAY, TIMES_OF_DAY, TWO_TIMES_OR_NOTHING } from "../field-formats"
import { propertyRegisteredSentence } from "../properties"
import { A_POINT, TICKET_LOCATION } from "../ticket-location"
import { DUE_BEFORE_OCCURRED, dueBeforeOccurred, TICKET_FORM } from "../tickets"

const fieldOf = (schema: { sections: readonly { fields: readonly BusinessFormField[] }[] }, id: string) => schema.sections.flatMap((section) => section.fields).find((field) => field.id === id)

describe("a field's format", () => {
  test("a ticket's Location is latitude, longitude, told at the field in the adapter's sentence", () => {
    // No form asks for it: a fly-tipping ticket's details set it, in the same format.
    assert.equal(TICKET_LOCATION.format, "point")
    assert.equal(formatRefusal("point", "55.67610, 12.56830"), undefined)
    assert.equal(formatRefusal("point", "by the school"), A_POINT)
    assert.equal(formatRefusal("point", "95, 12"), A_POINT, "a latitude out of range")
    assert.equal(formatRefusal("point", " "), undefined, "blank is none")
  })

  test("a customer's Phone is a phone number's shape, told at the field as the API refuses it (#749)", () => {
    const phone = fieldOf(getBusinessFormSchema("customers", "contacts") ?? { sections: [] }, "phone")
    assert.equal(phone?.format, "phone")
    assert.equal(formatRefusal("phone", String(phone?.placeholder)), undefined, "the placeholder is a phone the field takes")
    for (const text of ["+45 33 11 22 33", "+20 2 2345 6789", "(02) 2345-6789", " +45 20 30 40 50 ", "abc", "+45 abc", "1234", "1234567890123456"]) {
      const fieldSays = formatRefusal("phone", text)
      const apiTakes = CustomerCreate.safeParse({ kind: "person", name: "Olivia Larsen", phone: text.trim() }).success
      assert.equal(fieldSays === undefined, apiTakes, text)
      if (fieldSays !== undefined) assert.equal(fieldSays, A_PHONE)
    }
    assert.equal(formatRefusal("phone", ""), undefined, "blank is none")
  })

  test("a depot's Operating hours are two times, its placeholder one the field takes, and the field and the adapter agree", () => {
    const hours = fieldOf(getBusinessFormSchema("resources", "depots") ?? { sections: [] }, "operatingHours")
    assert.equal(hours?.format, "hours")
    assert.equal(formatRefusal("hours", hours?.placeholder ?? ""), undefined, "the placeholder is accepted")
    assert.equal(hours?.placeholder, "05:00–22:00")
    for (const text of ["05:00–22:00", "5:00-22:00", "05:00 – 22:00"]) assert.equal(formatRefusal("hours", text), undefined, text)
    assert.equal(formatRefusal("hours", "Mon–Fri 05:00–22:00"), HOURS_EVERY_DAY, "days are refused, never dropped (#725)")
    assert.equal(formatRefusal("hours", "05:00"), BOTH_HOURS_OR_NEITHER)
    assert.equal(formatRefusal("hours", "Mon–Fri 8–16"), TWO_TIMES_OR_NOTHING)
    assert.equal(formatRefusal("hours", "Mon–Fri 05:00–22:00, Sat 06:00–12:00"), TWO_TIMES_OR_NOTHING)
    for (const text of ["25:00–30:00", "05:00–24:00", "12:75–18:00"]) assert.equal(formatRefusal("hours", text), TIMES_OF_DAY, text)
    for (const text of ["18:00–06:00", "22:00–05:00", "00:00–23:59"]) assert.equal(formatRefusal("hours", text), undefined, `${text}: an overnight or a whole-day window is kept`)
    for (const text of ["05:00", "Mon–Fri 8–16", "Mon–Fri 05:00–22:00", "05:00–22:00", "25:00–30:00"]) {
      const read = hoursOf(text)
      assert.equal("message" in read ? read.message : undefined, formatRefusal("hours", text), text)
    }
  })

  test("a price takes at most two decimals, a comma as the decimal mark", () => {
    for (const text of ["18", "18.5", "18.50", "18,50"]) assert.equal(decimalsRefusal(text, 2), undefined, text)
    assert.equal(decimalsRefusal("18.505", 2), "Give at most 2 decimals.")
    assert.equal(decimalsRefusal("18,505", 2), "Give at most 2 decimals.")
    assert.equal(decimalsRefusal("18.5", 0), "Give a whole number.")
  })
})

describe("a ticket's due (#728)", () => {
  test("before it occurred is refused at the field, the same instant or later taken, and nothing judged while either is blank", () => {
    const rule = TICKET_FORM.validationRules?.find((candidate) => candidate.type === "date-order")
    assert.ok(rule !== undefined && rule.type === "date-order")
    assert.deepEqual([rule.startField, rule.endField, rule.message], ["occurredAt", "dueAt", DUE_BEFORE_OCCURRED])
    assert.equal(dateOrderBreaks(rule, { occurredAt: "2026-12-12T00:00", dueAt: "2026-12-11T08:00" }), true)
    assert.equal(dateOrderBreaks(rule, { occurredAt: "2026-12-12T08:00", dueAt: "2026-12-12T08:00" }), false)
    assert.equal(dateOrderBreaks(rule, { occurredAt: "2026-12-12T08:00", dueAt: "2026-12-13T08:00" }), false)
    assert.equal(dateOrderBreaks(rule, { occurredAt: "", dueAt: "2026-12-11T08:00" }), false)
    assert.equal(dueBeforeOccurred("2026-12-11T08:00", "2026-12-12T00:00"), true)
    assert.equal(dueBeforeOccurred("2026-12-11T08:00", ""), false)
    assert.equal(dueBeforeOccurred("", "2026-12-12T00:00"), false)
  })
})

describe("the copy a form is told by (#728)", () => {
  test("an edit labels the status a row has, never the one it starts in", () => {
    for (const label of ["Initial status", "Initial state"]) assert.equal(asEditField({ id: "status", label, type: "select" }).label, "Status")
    const name: BusinessFormField = { id: "name", label: "Warehouse name", type: "text" }
    assert.equal(asEditField(name), name)
  })

  test("a property is registered with its parties only where the form named some", () => {
    assert.equal(propertyRegisteredSentence({ name: "Nørrebrogade 12", submittedValues: { ownerIds: "contacts-1", payerIds: "" } }), "Nørrebrogade 12 is registered with its parties.")
    assert.equal(propertyRegisteredSentence({ name: "Nørrebrogade 12", submittedValues: { ownerIds: "", payerIds: "none" } }), "Nørrebrogade 12 is registered with no parties yet; connect its owner and payer through Edit.")
    assert.equal(propertyRegisteredSentence({ name: "Nørrebrogade 12" }), "Nørrebrogade 12 is registered with no parties yet; connect its owner and payer through Edit.")
  })

  test("the customer form is a Customer's, with no sentence of its own that says nothing", () => {
    const customer = getBusinessFormSchema("customers", "contacts")
    assert.equal(customer?.recordKind, "Customer")
    assert.equal(customer?.execution?.completionMessage, "")
  })

  test("the vehicle's Body, lift, or handling type offers a list of its own, not the master data's nothing", () => {
    const field = fieldOf(getBusinessFormSchema("fleet", "vehicles") ?? { sections: [] }, "bodyOrLiftType")
    assert.equal(field?.relation, undefined)
    assert.ok((field?.options?.length ?? 0) > 0)
  })
})
