// The Customer mapping (Issue #81): the prototype's two customer prefixes,
// and the create and patch bodies held against the contracts'
// `CustomerCreate` and `CustomerPatch`.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { CustomerCreate, CustomerPatch, type Customer } from "@waste/contracts/customers"

import type { BusinessRecord } from "../../data/business-modules"
import { isInProjectScope } from "../../data/project-scope"
import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "../records/adapter"
import { webIdOf } from "@/lib/records/fields"
import { CUSTOMER_PREFIXES, customerAdapter, customerKindOf, customersModule, propertiesOfCustomer } from "../records/registry"

const NOW = new Date("2026-09-25T12:00:00Z")
const STAMPS = { createdAt: "2026-09-24T09:00:00.000Z", updatedAt: "2026-09-25T09:30:00.000Z" }

const context: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }

// The seeded rows as the API answers them (packages/db/src/seed/registry.ts).
const mikkel: Customer = { id: "01a0d2a4-a280-700b-8000-000000000001", ...STAMPS, kind: "person", name: "Mikkel Sørensen", registrationNumber: null, email: "mikkel.sorensen@example.dk", phone: "+45 20 11 88 04", billingAddress: null, serviceMessagesAllowed: true, paymentTermsDays: null, status: "active" }
const osterbro: Customer = { id: "01a0d2a4-a280-700b-8000-000000000002", ...STAMPS, kind: "organisation", name: "Østerbro Housing", registrationNumber: "38112009", email: "service@osterbro-housing.example", phone: null, billingAddress: null, serviceMessagesAllowed: true, paymentTermsDays: null, status: "active" }
const kab: Customer = { ...osterbro, id: "01a0d2a4-a280-700b-8000-000000000004", name: "KAB Bolig", registrationNumber: null, email: null, status: "inactive" }

describe("a customer on the prototype's record", () => {
  test("a seeded person is a contact- record under its server id, with the wire's fields as its facts", () => {
    const record = recordFrom(customerAdapter, mikkel, context)
    assert.equal(record.id, webIdOf("contact", mikkel.id))
    assert.equal(record.name, "Mikkel Sørensen")
    assert.equal(record.context, "Person", "a customer party to no property is said by its kind alone")
    assert.equal(record.status, "Active")
    assert.equal(record.facts.Kind, "Person")
    assert.equal(record.facts.Email, "mikkel.sorensen@example.dk")
    assert.equal(record.facts.Phone, "+45 20 11 88 04")
    assert.equal(record.facts.CVR, undefined, "a null on the wire names no fact")
    assert.equal(record.submittedValues?.partyType, "person")
    assert.equal(record.updated, "Today")
    assert.ok(isInProjectScope(record, "project-copenhagen"))
    assert.ok(isInProjectScope(record, "project-cairo"), "the company's customer shows in every scope")
  })

  test("a seeded organisation is a company- record under its server id", () => {
    const record = recordFrom(customerAdapter, osterbro, context)
    assert.equal(record.id, webIdOf("company", osterbro.id))
    assert.equal(record.facts.CVR, "38112009")
    assert.equal(record.facts.Kind, "Organisation")
    assert.equal(record.submittedValues?.partyType, "company")
    assert.equal(record.submittedValues?.organizationId, "38112009")
  })

  test("a customer takes its kind's prefix, and no owner or project of its own", () => {
    const record = recordFrom(customerAdapter, kab, context)
    assert.equal(record.id, `${CUSTOMER_PREFIXES.organisation}-${kab.id}`)
    assert.equal(record.status, "Inactive")
    assert.equal(record.owner, "")
    assert.equal(record.context, "Organisation")
    assert.equal(record.facts.Consent, "Service messages")
    assert.equal(record.projectIds, undefined)
  })

  test("names the properties the customer is a party to, as the properties module holds them, with its roles there", () => {
    const property = (id: string, name: string, values: Record<string, string>): BusinessRecord =>
      ({ id: webIdOf("property", id), name, recordKind: "Property", submittedValues: values }) as unknown as BusinessRecord
    const mikkelWebId = webIdOf("contact", mikkel.id)
    const osterbroWebId = webIdOf("company", osterbro.id)
    const properties = [
      property("p1", "Parkvej 18", { ownerIds: `${mikkelWebId},${osterbroWebId}`, payerIds: mikkelWebId, tenantIds: "" }),
      property("p2", "Parkvej 20", { tenantIds: mikkelWebId }),
      property("p3", "Istedgade 31", { ownerIds: osterbroWebId }),
    ]
    const serverIds = new Map([[mikkelWebId, mikkel.id], [osterbroWebId, osterbro.id]])
    const scanned: string[] = []
    const resolve = { ...NOTHING_RESOLVED, serverIdOf: (webId: string) => serverIds.get(webId), filter: (key: string, holds: (record: BusinessRecord) => boolean) => (scanned.push(key), properties.filter(holds)) }
    const record = recordFrom(customerAdapter, mikkel, { resolve, now: NOW })
    assert.deepEqual(scanned, ["customers.properties"])
    assert.equal(record.context, "Person · Owner, Payer, Tenant · 2 properties")
    assert.equal(recordFrom(customerAdapter, osterbro, { resolve, now: NOW }).context, "Organisation · Owner · 2 properties")
    assert.deepEqual(
      propertiesOfCustomer(properties, (webId) => webId === mikkelWebId).map(({ property, roles }) => [property.name, roles]),
      [["Parkvej 18", ["owner", "payer"]], ["Parkvej 20", ["tenant"]]],
    )
    assert.deepEqual(propertiesOfCustomer(properties, (webId) => webId === webIdOf("contact", kab.id)), [], "a customer party to none has none")
  })

  test("the kind is read off the party type first and the id prefix otherwise", () => {
    assert.equal(customerKindOf({ id: "contact-x", submittedValues: {} }), "person")
    assert.equal(customerKindOf({ id: "company-x" }), "organisation")
    assert.equal(customerKindOf({ id: "contacts-contact-or-customer-organization-1", submittedValues: { partyType: "company" } }), "organisation")
    assert.equal(customerKindOf({ id: "agreement-2408" }), undefined)
    assert.ok(customerAdapter.owns({ id: "contact-mikkel" } as BusinessRecord))
    assert.ok(!customerAdapter.owns({ id: "property-parkvej-18" } as BusinessRecord))
  })

  test("the form's record becomes a CustomerCreate the contracts accept, saying only what the form gave", () => {
    const record: BusinessRecord = {
      ...recordFrom(customerAdapter, kab, context),
      id: "contacts-contact-or-customer-organization-1700000000000",
      name: "Nørrebro Boligselskab",
      status: "Active",
      submittedValues: { partyType: "company", displayName: "Nørrebro Boligselskab", organizationId: "12345670", email: "", phone: "", billingAddress: "Nørrebrogade 1", serviceMessagesAllowed: false, relationshipRole: "owner", projectScope: "company" },
    }
    const body = customerAdapter.toCreateBody?.(record, context)
    assert.deepEqual(body, { kind: "organisation", name: "Nørrebro Boligselskab", registrationNumber: "12345670", billingAddress: "Nørrebrogade 1", serviceMessagesAllowed: false })
    const parsed = CustomerCreate.safeParse(body)
    assert.ok(parsed.success, JSON.stringify(parsed.error))
  })

  test("a create without a kind or a name is refused here, naming the field", () => {
    const record = { ...recordFrom(customerAdapter, kab, context), id: "contacts-x", submittedValues: { displayName: "Someone" } }
    assert.deepEqual(customerAdapter.toCreateBody?.(record, context), { path: "partyType", message: "Say whether this is a person or an organisation" })
  })

  test("a patch says what moved, an emptied nullable field as null, and the contracts accept it", () => {
    const before = recordFrom(customerAdapter, mikkel, context)
    const after = { ...before, status: "Inactive", submittedValues: { ...before.submittedValues, phone: "", email: "mikkel@example.dk" } }
    const body = customerAdapter.toPatchBody?.(before, after, context)
    assert.deepEqual(body, { email: "mikkel@example.dk", phone: null, status: "inactive" })
    const parsed = CustomerPatch.safeParse(body)
    assert.ok(parsed.success, JSON.stringify(parsed.error))
    assert.equal(customerAdapter.toPatchBody?.(before, before, context), null)
  })

  test("a customer's own payment terms (#291 C4) read back as a fact, a patch sets them, and a blank gives the project's back", () => {
    const before = recordFrom(customerAdapter, osterbro, context)
    assert.equal(before.facts["Payment terms"], undefined, "no terms of its own, no fact")
    assert.equal(before.submittedValues?.paymentTermsDays, "")
    const set = { ...before, submittedValues: { ...before.submittedValues, paymentTermsDays: "8" } }
    const body = customerAdapter.toPatchBody?.(before, set, context)
    assert.deepEqual(body, { paymentTermsDays: 8 })
    assert.ok(CustomerPatch.safeParse(body).success)
    const read = recordFrom(customerAdapter, { ...osterbro, paymentTermsDays: 8 }, context)
    assert.equal(read.facts["Payment terms"], "8 days")
    assert.equal(read.submittedValues?.paymentTermsDays, "8")
    const cleared = { ...read, submittedValues: { ...read.submittedValues, paymentTermsDays: "" } }
    assert.deepEqual(customerAdapter.toPatchBody?.(read, cleared, context), { paymentTermsDays: null })
    const refused = { ...read, submittedValues: { ...read.submittedValues, paymentTermsDays: "400" } }
    assert.deepEqual(customerAdapter.toPatchBody?.(read, refused, context), { path: "paymentTermsDays", message: "Payment terms are a whole number of days from 0 to 365" })
  })

  test("a create says the customer's terms only where the form gave them", () => {
    const made = { ...recordFrom(customerAdapter, kab, context), id: "contacts-x", status: "Active", submittedValues: { partyType: "company", displayName: "Nørrebro Boligselskab", paymentTermsDays: "14" } }
    const body = customerAdapter.toCreateBody?.(made, context)
    assert.deepEqual(body, { kind: "organisation", name: "Nørrebro Boligselskab", paymentTermsDays: 14 })
    assert.ok(CustomerCreate.safeParse(body).success)
    assert.deepEqual(customerAdapter.toCreateBody?.({ ...made, submittedValues: { ...made.submittedValues, paymentTermsDays: "" } }, context), { kind: "organisation", name: "Nørrebro Boligselskab" })
  })

  test("the module is Customers → Customers", () => {
    assert.equal(customersModule.workspaceId, "customers")
    assert.equal(customersModule.moduleId, "contacts")
  })
})
