// On the Pilot the customer form asks what a Customer keeps on the wire and
// nothing else: no data scope, project, source or initial relationship, which
// the API has no home for and the form required anyway.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { getBusinessFormSchema } from "../business-form-schemas"
import { CUSTOMER_FIELDS_ON_API, CUSTOMERS_MODULE, customerFormSchemaOnApi } from "../customer-form"

const registered = getBusinessFormSchema(CUSTOMERS_MODULE.workspaceId, CUSTOMERS_MODULE.moduleId)

const fieldIds = (sections: readonly { readonly fields: readonly { id: string }[] }[]) => sections.flatMap((section) => section.fields.map((field) => field.id))

describe("customerFormSchemaOnApi", () => {
  test("keeps the customer's kind, name and details, in the registry's order", () => {
    assert.ok(registered)
    const onApi = customerFormSchemaOnApi(registered)
    assert.deepEqual(fieldIds(onApi.sections), ["partyType", "displayName", "organizationId", "email", "phone", "billingAddress", "paymentTermsDays", "serviceMessagesAllowed"])
  })

  test("asks nothing the API drops, so no required field goes unsent", () => {
    assert.ok(registered)
    const dropped = fieldIds(registered.sections).filter((id) => !CUSTOMER_FIELDS_ON_API.has(id))
    assert.ok(dropped.includes("projectId") && dropped.includes("relationshipRole") && dropped.includes("effectiveFrom"))
    const onApi = customerFormSchemaOnApi(registered)
    for (const id of dropped) assert.equal(fieldIds(onApi.sections).includes(id), false, id)
    assert.deepEqual(onApi.contextFieldIds, ["partyType"])
  })

  test("the service messages flag stands under its own heading, and the form's own rules stay", () => {
    assert.ok(registered)
    const onApi = customerFormSchemaOnApi(registered)
    const messages = onApi.sections.find((section) => section.fields.some((field) => field.id === "serviceMessagesAllowed"))
    assert.equal(messages?.title, "Service messages")
    assert.deepEqual(onApi.validationRules, registered.validationRules)
    assert.equal(onApi.execution, registered.execution)
  })
})
