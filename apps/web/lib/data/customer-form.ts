/**
 * The customer form (Customers › Contacts & Companies) as the API takes it.
 * A Customer on the wire is its kind, its name and its own details —
 * `customerFields` in lib/api/records/registry.ts — and belongs to the
 * company, not to a project. The registry's form also asks a data scope, a
 * project, a source and an initial relationship to a property, which the API
 * has no home for: on the Pilot they were asked, some of them required, and
 * dropped, and an Edit asked them again. A customer is connected to a
 * property through the property's parties instead.
 */
import { moduleAt } from "@/lib/modules/keys"

import type { BusinessFormSchema } from "./business-form-types"

export const CUSTOMERS_MODULE = moduleAt("customers.contacts")

/** The form's fields a Customer keeps on the wire. */
export const CUSTOMER_FIELDS_ON_API: ReadonlySet<string> = new Set([
  "partyType",
  "displayName",
  "organizationId",
  "email",
  "phone",
  "billingAddress",
  "paymentTermsDays",
  "serviceMessagesAllowed",
])

/**
 * The customer form's label of each path a refused create or patch names —
 * the form's field ids and the wire's own — kept here rather than read off
 * the registry's schema, which the record store would otherwise carry into
 * every page; the test holds the two to one another.
 */
export const CUSTOMER_LABELS: Readonly<Record<string, string>> = {
  partyType: "Party type",
  kind: "Party type",
  displayName: "Display or legal name",
  name: "Display or legal name",
  organizationId: "Organization identifier",
  registrationNumber: "Organization identifier",
  email: "Email",
  phone: "Phone",
  billingAddress: "Billing or correspondence address",
  paymentTermsDays: "Payment terms (days)",
  serviceMessagesAllowed: "Allow required service messages",
}

export function customerFormSchemaOnApi(schema: BusinessFormSchema): BusinessFormSchema {
  return {
    ...schema,
    description: "A person or an organisation the company serves or bills. Connect it to a property through the property's parties.",
    contextFieldIds: schema.contextFieldIds?.filter((fieldId) => CUSTOMER_FIELDS_ON_API.has(fieldId)),
    sections: schema.sections.flatMap((section) => {
      const fields = section.fields.filter((field) => CUSTOMER_FIELDS_ON_API.has(field.id))
      if (fields.length === 0) return []
      if (fields.length === section.fields.length) return [section]
      return [{ id: section.id, title: section.id === "relationship" ? "Service messages" : section.title, fields }]
    }),
  }
}
