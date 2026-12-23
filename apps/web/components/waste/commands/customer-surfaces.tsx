"use client"
// A customer's details on the Pilot: the properties it is a party to, an
// organisation's Contact Persons (#291 C14), its Messages (#291 C15), its
// Statement (#291 C6), its Refunds (#429) and the export of everything held
// about it (#291 C19), each a section of its own, keyed by the customer so a
// window picked for one is not another's.
import { CustomerExportSection } from "@/components/customers/customer-export-section"
import { useModuleRecords } from "@/components/platform/business-record-store"
import type { RowSurfaceProps } from "@/components/platform/surface-props"
import { useOpenRecord } from "@/components/platform/use-command-support"
import { Button } from "@/components/ui/button"
import { problemSentence } from "@/lib/api/problem"
import { PARTY_ROLE_WORDS, propertiesOfCustomer } from "@/lib/api/records/registry"
import { PROPERTIES_MODULE } from "@/lib/data/properties"

import { ContactPersonsSurface } from "./contact-person-surfaces"
import { MessagesSurface } from "./message-surfaces"
import { CustomerStatementSurface } from "./payment-surfaces"
import { CustomerRefundsSurface } from "./refund-surfaces"

export function CustomerCommandsSurface({ record }: RowSurfaceProps) {
  return (
    <div className="space-y-6">
      <CustomerPropertiesSection key={`properties-${record.id}`} record={record} />
      <ContactPersonsSurface key={`contacts-${record.id}`} record={record} />
      <MessagesSurface key={`messages-${record.id}`} record={record} />
      <CustomerStatementSurface key={`statement-${record.id}`} record={record} />
      <CustomerRefundsSurface key={`refunds-${record.id}`} record={record} />
      <CustomerExportSection key={`export-${record.id}`} record={record} />
    </div>
  )
}

/**
 * The properties the customer is a party to, as the properties module holds
 * them — the parties in force on each project's today — each with the roles it
 * holds there and its address, opening the property's details. The list scrolls
 * past a dozen, so a housing company with hundreds keeps the details readable.
 */
function CustomerPropertiesSection({ record }: RowSurfaceProps) {
  const properties = useModuleRecords(PROPERTIES_MODULE.workspaceId, PROPERTIES_MODULE.moduleId)
  const openProperty = useOpenRecord(PROPERTIES_MODULE.moduleId)
  const held = propertiesOfCustomer(properties.records, (partyWebId) => partyWebId === record.id)
  const said = (text: string, tone = "text-muted-foreground") => <p className={`text-sm ${tone}`}>{text}</p>
  return (
    <section className="space-y-3" data-testid="customer-properties">
      <h3 className="text-sm font-semibold">Properties{properties.ready && held.length > 0 ? ` · ${held.length}` : ""}</h3>
      {properties.notGranted
        ? said("Your role does not read the properties.")
        : properties.problem !== null
          ? said(problemSentence(properties.problem), "text-destructive")
          : !properties.ready
            ? said("Reading the properties…")
            : held.length === 0
              ? said("This customer is not a party to any property yet. Connect it through a property's parties.")
              : (
                  <ol className="max-h-96 divide-y divide-border/60 overflow-y-auto border-y border-border/60 text-sm" data-testid="customer-property-rows">
                    {held.map(({ property, roles }) => (
                      <li key={property.id}>
                        <Button variant="unstyled" type="button" aria-label={`Open ${property.name}`} className="flex w-full flex-col items-start gap-0.5 py-2 text-left hover:bg-accent/50" onClick={() => openProperty(property.id)}>
                          <span className="font-medium">{property.name}</span>
                          <span className="text-muted-foreground">{[roles.map((role) => PARTY_ROLE_WORDS[role]).join(", "), property.facts.Address].filter(Boolean).join(" · ")}</span>
                        </Button>
                      </li>
                    ))}
                  </ol>
                )}
    </section>
  )
}
