// What the Price Engine's pickers offer on the Pilot (Issues #185, #186): the
// pure half of `useCommercialPickers` (components/waste/commands/
// commercial-pickers.ts) for the fields the money chains add — a price list,
// a product, a planning area, an agreement; a provider, an award's planning
// areas and fractions, a service area and an assignment; the invoice a payment
// pays (#291 C6), an invoice and never a credit note. Every row is offered,
// its status beside its name (#79: a status gates a new reference, and the
// API's 409 says so), but a product and a planning area only of the project
// the dialog names: through its price list, its agreement or its project
// field, else the surface's own — each project keeps a catalogue of its own
// under the same names, and a row of another project is one the API refuses.

import { isAgreementRecord } from "./agreements"
import type { BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { invoiceOwes, isInvoiceDocument, isPriceListRecord } from "./commercial"
import { masterDataKindOf } from "./master-data-kinds"
import { isPlanningAreaRecord } from "./planning-areas"
import { isAssignmentRecord, isServiceAreaRecord, providerTakesNewWork } from "./provider-money"

export type CommercialPickerRows = {
  products: readonly BusinessRecord[]
  priceRows: readonly BusinessRecord[]
  areas: readonly BusinessRecord[]
  agreements: readonly BusinessRecord[]
  /** The provider-money chain's (#186): the service providers, the master data, and the service areas module's areas and assignments. */
  providers?: readonly BusinessRecord[]
  master?: readonly BusinessRecord[]
  serviceAreas?: readonly BusinessRecord[]
  /** The invoices a payment pays (#291 C6). */
  invoices?: readonly BusinessRecord[]
}

const picked = (values: BusinessFormValues, key: string) => (typeof values[key] === "string" && values[key] !== "" ? (values[key] as string) : undefined)

function projectOf(values: BusinessFormValues, rows: CommercialPickerRows, projectId: string | undefined): string | undefined {
  const named = (key: string, among: readonly BusinessRecord[] | undefined) => {
    const id = picked(values, key)
    return id === undefined ? undefined : among?.find((record) => record.id === id)?.projectIds?.[0]
  }
  return named("priceListId", rows.priceRows) ?? named("agreementId", rows.agreements) ?? named("serviceAreaAssignmentId", rows.serviceAreas) ?? picked(values, "projectId") ?? projectId
}

/** A row of the project, or of any where the dialog names none; a row of no project is everyone's. */
const ofProject = (project: string | undefined) => (record: BusinessRecord) => project === undefined || !record.projectIds?.length || record.projectIds.includes(project)

/** The rows a chain field offers, or undefined for a field the command surfaces' own pickers answer. */
export function commercialRowsFor(fieldId: string, values: BusinessFormValues, rows: CommercialPickerRows, projectId?: string): readonly BusinessRecord[] | undefined {
  switch (fieldId) {
    case "priceListId":
      return rows.priceRows.filter(isPriceListRecord)
    case "agreementId":
      return rows.agreements.filter(isAgreementRecord)
    case "productId":
      return rows.products.filter(ofProject(projectOf(values, rows, projectId)))
    case "planningAreaId":
    case "zoneIds":
      return rows.areas.filter(isPlanningAreaRecord).filter(ofProject(projectOf(values, rows, projectId)))
    case "serviceProviderId":
      // An award goes to a provider the company still works with (#739); the one a dialog opens with stays offered (`keptOptions`).
      return (rows.providers ?? []).filter(providerTakesNewWork)
    case "wasteFractionIds":
      return (rows.master ?? []).filter((record) => masterDataKindOf(record) === "waste-fraction")
    case "serviceAreaId":
      return (rows.serviceAreas ?? []).filter(isServiceAreaRecord).filter(ofProject(projectOf(values, rows, projectId)))
    case "invoiceId":
      // An invoice that owes something still: a paid or credited one takes no payment.
      return (rows.invoices ?? []).filter((record) => isInvoiceDocument(record) && record.submittedValues?.kind === "invoice" && invoiceOwes(record)).filter(ofProject(projectOf(values, rows, projectId)))
    case "serviceAreaAssignmentId":
      return (rows.serviceAreas ?? []).filter(isAssignmentRecord).filter(ofProject(projectOf(values, rows, projectId)))
    default:
      return undefined
  }
}
