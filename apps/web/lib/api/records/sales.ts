// Customers › Sales on the API (M9 of #293, #397): the leads and the
// quotations offered to them, the two kinds of `customers.sales`, `lead-<uuid>`
// and `quotation-<uuid>` from the start — the leads listed first, so a
// quotation names its lead through the rows loaded just before it. A lead
// names its project and the Customer it is (one the company had, or the one an
// acceptance made) through the store's resolver; a quotation its lead, its
// price list, and each line's product, place, list and planning area, the
// line's frozen price and what the engine matched riding on the record as
// JSON (`LINES_KEY`) for its details and its lines' editor.
//
// Both statuses move by command alone (`LEAD_MOVES`, `QUOTATION_MOVES`), so
// neither adapter lists statuses. A patch corrects a lead not won, or a draft
// quotation's terms; a draft's lines are replaced whole by `set-lines`, which
// answers the quotation priced. Two requests answer another resource and are
// actions: an activity appended to a lead's ledger, and an acceptance, which
// answers what it made — the customer, the agreement, the subscriptions —
// after which the surface reads the modules it wrote to again. The words and
// forms are lib/data/sales.ts'; the routes are apps/api/src/routes/leads.ts
// and quotations.ts.
import type { Lead, LeadActivity, LeadActivityHistory, LeadCreate, LeadPatch, Quotation, QuotationAccept, QuotationAccepted, QuotationCreate, QuotationLines, QuotationPatch, QuotationSend } from "@waste/contracts/sales"
import { leadLabel, quotationLabel } from "@waste/domain/numbering"
import { firstDayOut } from "@waste/domain/periods"
import { BILLING_CADENCES, CUSTOMER_KINDS } from "@waste/domain/registry/vocabulary"
import { quotationReading } from "@waste/domain/sales/quotations"
import { LEAD_SOURCES, LEAD_STATUSES, QUOTATION_STATUSES } from "@waste/domain/sales/vocabulary"

import { formatMinor } from "@/lib/commercial/money"
import { PROPERTY_PREFIX, SHARED_POINT_PREFIX } from "@/lib/data/agreements"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { CUSTOMER_KIND_LABELS, isPriceListRecord, isProductRecord, PRICE_LIST_PREFIX, PRODUCT_PREFIX } from "@/lib/data/commercial"
import { isPropertyRecord, isSharedPointRecord, NO_ONE } from "@/lib/data/properties"
import {
  acceptanceOf,
  activityBodyOf,
  cadenceLabel,
  channelLabel,
  CURRENCY_KEY,
  dayOf,
  declineBodyOf,
  DEFAULT_LIST,
  isLeadRecord,
  LEAD_PREFIX,
  LEAD_RECORD_KIND,
  linesRefusal,
  LINES_KEY,
  loseBodyOf,
  offerLastDayOf,
  QUOTATION_PREFIX,
  QUOTATION_RECORD_KIND,
  SALES_MODULE,
  SALES_STATUS_KEY,
  sourceLabel,
  TOTALS_KEY,
  withdrawBodyOf,
  type LineDraft,
  type RecordedLine,
} from "@/lib/data/sales"
import { isLocalRefusal, ofKind, statusLabel, typed, type LocalRefusal } from "@/lib/records/fields"

import { command, create, get, listAll, patch, post, put, type ApiClient } from "../client"
import { actionOf, commandOf, patchOf, said, type CommandInput, type MappingContext, type RecordAction, type RecordCommand, type RecordFields, type ResourceAdapter, type ServerModule } from "./adapter"
import { projectTimezoneOf, todayIn } from "./clock"
import { projectMoved, projectServerIdOf, refusal, tokenOf } from "./places"
import { nameVia, referencedServerId, webIdVia } from "./references"
import { customerAdapter } from "./registry"
import type { ActionOutcome, SendAction } from "./server-records"

const CUSTOMER_PREFIX = "customer"
const AREA_PREFIX = "area"
const PROJECT_PREFIX = "project"

// Leads.

export function toLeadRecord(lead: Lead, context: MappingContext): RecordFields {
  const project = context.resolve.byServerId(lead.projectId)
  const projectWebId = project?.id ?? webIdVia(context, PROJECT_PREFIX, lead.projectId)
  const label = leadLabel(lead.number)
  const customer = lead.customerId === null ? undefined : nameVia(context, CUSTOMER_PREFIX, lead.customerId)
  const facts: Record<string, string> = {
    Kind: LEAD_RECORD_KIND,
    Number: label,
    Prospect: CUSTOMER_KIND_LABELS[lead.kind],
    Source: sourceLabel(lead.source),
    ...(lead.registrationNumber === null ? {} : { "Registration number": lead.registrationNumber }),
    ...(lead.email === null ? {} : { Email: lead.email }),
    ...(lead.phone === null ? {} : { Phone: lead.phone }),
    ...(lead.billingAddress === null ? {} : { "Billing address": lead.billingAddress }),
    ...(customer === undefined ? {} : { Customer: customer }),
    ...(lead.lostReason === null ? {} : { "Lost because": lead.lostReason }),
    ...(project?.name === undefined ? {} : { Project: project.name }),
  }
  return {
    name: `${label} · ${lead.name}`,
    context: sourceLabel(lead.source),
    status: statusLabel(lead.status),
    // The module's value is a gross total, which only a quotation has; the customer a lead names is its facts'.
    value: "",
    description: lead.notes ?? "",
    facts,
    projectIds: [projectWebId],
    recordKind: LEAD_RECORD_KIND,
    submittedValues: {
      projectId: projectWebId,
      number: label,
      kind: lead.kind,
      name: lead.name,
      registrationNumber: lead.registrationNumber ?? "",
      email: lead.email ?? "",
      phone: lead.phone ?? "",
      billingAddress: lead.billingAddress ?? "",
      source: lead.source,
      customerId: lead.customerId === null ? "" : webIdVia(context, CUSTOMER_PREFIX, lead.customerId),
      notes: lead.notes ?? "",
      [SALES_STATUS_KEY]: lead.status,
    },
  }
}

/** The customer a lead's or a payer's pick names, by server id: null for None or blank, a refusal for a row the API does not hold. */
function customerIdOf(webId: string | undefined, key: string, context: MappingContext): string | null | LocalRefusal {
  if (webId === undefined || webId === NO_ONE) return null
  return referencedServerId(webId, CUSTOMER_PREFIX, context, { owns: customerAdapter.owns }) ?? refusal(key, "Pick a customer the API holds")
}

/** What a lead's form says of the prospect, each nullable field null where it is blank: the body a create sends and a patch compares. */
function leadFieldsOf(record: BusinessRecord, context: MappingContext): Omit<LeadCreate, "projectId"> | LocalRefusal {
  const kind = tokenOf(record, "kind", CUSTOMER_KINDS, "kind", "a lead") ?? refusal("kind", "Say whether the prospect is a person or an organisation")
  if (isLocalRefusal(kind)) return kind
  const name = typed(record, "name")
  if (name === undefined) return refusal("name", "A lead needs the prospect's name")
  const source = tokenOf(record, "source", LEAD_SOURCES, "source", "a lead") ?? refusal("source", "Pick where the lead came from")
  if (isLocalRefusal(source)) return source
  const customerId = customerIdOf(typed(record, "customerId"), "customerId", context)
  if (isLocalRefusal(customerId)) return customerId
  return {
    kind: kind as LeadCreate["kind"],
    name,
    // A person carries no registration number: the form hides the field for one, and what it held is not sent.
    registrationNumber: kind === "organisation" ? (typed(record, "registrationNumber") ?? null) : null,
    email: typed(record, "email") ?? null,
    phone: typed(record, "phone") ?? null,
    billingAddress: typed(record, "billingAddress") ?? null,
    source: source as LeadCreate["source"],
    customerId,
    notes: typed(record, "notes") ?? null,
  }
}

export function toLeadCreateBody(record: BusinessRecord, context: MappingContext): LeadCreate | LocalRefusal {
  const projectId = projectServerIdOf(record, context)
  if (isLocalRefusal(projectId)) return projectId
  const fields = leadFieldsOf(record, context)
  if (isLocalRefusal(fields)) return fields
  // A create leaves out what is blank, as the contracts' optional members.
  const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null)) as Omit<LeadCreate, "projectId">
  return { projectId, ...given }
}

export function toLeadPatchBody(before: BusinessRecord, after: BusinessRecord, context: MappingContext): LeadPatch | null | LocalRefusal {
  if (projectMoved(before, after)) return refusal("projectId", "A lead stays in its project: record another lead in the other project")
  const read = leadFieldsOf(after, context)
  if (isLocalRefusal(read)) return read
  return patchOf<LeadPatch>(before, after, (record) => {
    const fields = record === after ? read : leadFieldsOf(record, context)
    return isLocalRefusal(fields) ? {} : fields
  })
}

export const QUALIFY_LEAD = "qualify"
export const LOSE_LEAD = "lose"
export const REOPEN_LEAD = "reopen"
export const RECORD_ACTIVITY = "record-activity"

export const LEAD_COMMANDS: Readonly<Record<string, RecordCommand<Lead>>> = {
  [QUALIFY_LEAD]: { run: (client, serverId) => command<Lead>(client, `/leads/${serverId}/qualify`), refused: (record) => `${record.name} was not qualified` },
  [LOSE_LEAD]: commandOf<Lead, unknown>({
    toBody: (input) => loseBodyOf(input as Record<string, string>),
    run: (client, serverId, body) => command<Lead>(client, `/leads/${serverId}/lose`, body),
    refused: (record) => `${record.name} was not lost`,
  }),
  [REOPEN_LEAD]: { run: (client, serverId) => command<Lead>(client, `/leads/${serverId}/reopen`), refused: (record) => `${record.name} was not reopened` },
}

/** An activity appended to the lead's ledger: it answers the activity, never the lead, which stays as it is. */
const recordActivity: RecordAction<LeadActivity> = {
  toBody: (input, record, context) => activityBodyOf(input as Record<string, string>, projectTimezoneOf(record, context)),
  run: (client, serverId, body) => post<LeadActivity>(client, `/leads/${serverId}/activities`, body).then((answer) => answer.body),
  refused: (record) => `No activity was recorded on ${record.name}`,
}

/** Record activity through the store's `sendAction`: the one way a surface asks for it. */
export const recordLeadActivity = (sendAction: SendAction, recordId: string, input: CommandInput): Promise<ActionOutcome<LeadActivity>> =>
  sendAction(SALES_MODULE.workspaceId, SALES_MODULE.moduleId, recordId, RECORD_ACTIVITY, input) as Promise<ActionOutcome<LeadActivity>>

/** A lead's activities, in the order they were recorded. */
export const leadActivities = (client: ApiClient, serverId: string): Promise<LeadActivity[]> => get<LeadActivityHistory>(client, `/leads/${serverId}/activities`).then((history) => history.items)

export const leadAdapter: ResourceAdapter<Lead, LeadCreate, LeadPatch> = {
  prefix: LEAD_PREFIX,
  auditTable: "lead",
  // A row the workspace has just made is `sales-lead-<clock>` until the server answers: owned by its recordKind.
  owns: isLeadRecord,
  statuses: undefined,
  states: LEAD_STATUSES,
  list: (client) => listAll<Lead>(client, "/leads"),
  toRecord: toLeadRecord,
  toCreateBody: toLeadCreateBody,
  toPatchBody: toLeadPatchBody,
  create: (client, body) => create<Lead>(client, "/leads", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Lead>(client, `/leads/${serverId}`, body),
  read: (client, serverId) => get<Lead>(client, `/leads/${serverId}`),
  commands: LEAD_COMMANDS,
  actions: { [RECORD_ACTIVITY]: recordActivity as RecordAction<unknown> },
}

// Quotations.

function lineOf(line: Quotation["lines"][number], context: MappingContext): RecordedLine {
  const place = line.propertyId !== null ? nameVia(context, PROPERTY_PREFIX, line.propertyId) : line.sharedCollectionPointId !== null ? nameVia(context, SHARED_POINT_PREFIX, line.sharedCollectionPointId) : ""
  return {
    position: line.position,
    productId: webIdVia(context, PRODUCT_PREFIX, line.productId),
    product: nameVia(context, PRODUCT_PREFIX, line.productId),
    quantity: line.quantity,
    propertyId: line.propertyId === null ? null : webIdVia(context, PROPERTY_PREFIX, line.propertyId),
    sharedCollectionPointId: line.sharedCollectionPointId === null ? null : webIdVia(context, SHARED_POINT_PREFIX, line.sharedCollectionPointId),
    place,
    note: line.note,
    unitPriceMinor: line.unitPriceMinor,
    netMinor: line.netMinor,
    vatPercent: line.vatPercent,
    vatMinor: line.vatMinor,
    blockReason: line.blockReason,
    priceListId: line.priceListId === null ? null : webIdVia(context, PRICE_LIST_PREFIX, line.priceListId),
    pricedOn: line.pricedOn,
    planningAreaId: line.planningAreaId === null ? null : webIdVia(context, AREA_PREFIX, line.planningAreaId),
    matched: line.matched,
  }
}

export function toQuotationRecord(quotation: Quotation, context: MappingContext): RecordFields {
  const project = context.resolve.byServerId(quotation.projectId)
  const projectWebId = project?.id ?? webIdVia(context, PROJECT_PREFIX, quotation.projectId)
  const timezone = project === undefined ? undefined : typed(project, "timezone")
  const label = quotationLabel(quotation.number)
  const lead = context.resolve.byServerId(quotation.leadId)
  const leadName = lead === undefined ? webIdVia(context, LEAD_PREFIX, quotation.leadId) : lead.name
  const prospect = lead === undefined ? leadName : (typed(lead, "name") ?? lead.name)
  const reading = quotationReading(quotation.status, quotation.validTo, todayIn(context, timezone))
  const gross = formatMinor(quotation.totals.grossMinor, quotation.currency)
  const blocked = quotation.lines.filter((line) => line.blockReason !== null).length
  const facts: Record<string, string> = {
    Kind: QUOTATION_RECORD_KIND,
    Number: label,
    Lead: leadName,
    Reading: reading,
    "Price list": quotation.priceListId === null ? "The project's default list" : nameVia(context, PRICE_LIST_PREFIX, quotation.priceListId),
    "Billing cadence": cadenceLabel(quotation.billingCadence),
    ...(quotation.serviceStartsOn === null ? {} : { "Service starts on": quotation.serviceStartsOn }),
    ...(quotation.validFrom === null ? {} : { "Sent on": quotation.validFrom }),
    ...(quotation.validTo === null ? {} : { "Offer stands until": offerLastDayOf(quotation.validTo) }),
    Lines: blocked === 0 ? String(quotation.lines.length) : `${quotation.lines.length}, ${blocked} without a price`,
    Net: formatMinor(quotation.totals.netMinor, quotation.currency),
    VAT: formatMinor(quotation.totals.vatMinor, quotation.currency),
    Gross: gross,
    ...(quotation.sentTo === null ? {} : { "Sent to": quotation.sentTo }),
    ...(quotation.acceptedBy === null ? {} : { "Accepted by": quotation.acceptedBy }),
    ...(quotation.acceptedOn === null ? {} : { "Accepted on": quotation.acceptedOn }),
    ...(quotation.acceptanceChannel === null ? {} : { "Accepted by way of": channelLabel(quotation.acceptanceChannel) }),
    ...(quotation.customerId === null ? {} : { Customer: nameVia(context, CUSTOMER_PREFIX, quotation.customerId) }),
    ...(quotation.agreementId === null ? {} : { Agreement: nameVia(context, "agreement", quotation.agreementId) }),
    ...(quotation.closedReason === null ? {} : { Reason: quotation.closedReason }),
    ...(project?.name === undefined ? {} : { Project: project.name }),
  }
  return {
    name: `${label} · ${prospect}`,
    context: reading,
    status: statusLabel(quotation.status),
    value: gross,
    description: quotation.notes ?? "",
    facts,
    related: [leadName],
    projectIds: [projectWebId],
    recordKind: QUOTATION_RECORD_KIND,
    submittedValues: {
      projectId: projectWebId,
      number: label,
      leadId: lead?.id ?? webIdVia(context, LEAD_PREFIX, quotation.leadId),
      priceListId: quotation.priceListId === null ? DEFAULT_LIST : webIdVia(context, PRICE_LIST_PREFIX, quotation.priceListId),
      billingCadence: quotation.billingCadence,
      serviceStartsOn: quotation.serviceStartsOn ?? "",
      offerLastDay: offerLastDayOf(quotation.validTo),
      notes: quotation.notes ?? "",
      [SALES_STATUS_KEY]: quotation.status,
      [CURRENCY_KEY]: quotation.currency,
      [LINES_KEY]: JSON.stringify(quotation.lines.map((line) => lineOf(line, context))),
      [TOTALS_KEY]: JSON.stringify(quotation.totals),
    },
  }
}

/** A quotation's terms as its form says them, each nullable one null where blank: what a create sends and a patch compares. */
function termsOf(record: BusinessRecord, context: MappingContext): Omit<QuotationCreate, "leadId"> | LocalRefusal {
  const listWebId = typed(record, "priceListId")
  let priceListId: string | null = null
  if (listWebId !== undefined && listWebId !== DEFAULT_LIST) {
    const id = referencedServerId(listWebId, PRICE_LIST_PREFIX, context, { owns: isPriceListRecord })
    if (id === undefined) return refusal("priceListId", "Pick a price list the API holds")
    priceListId = id
  }
  const billingCadence = tokenOf(record, "billingCadence", BILLING_CADENCES, "billing cadence", "a quotation") ?? "monthly"
  if (isLocalRefusal(billingCadence)) return billingCadence
  const startText = typed(record, "serviceStartsOn")
  const serviceStartsOn = dayOf(startText) ?? null
  if (startText !== undefined && serviceStartsOn === null) return refusal("serviceStartsOn", "Pick the day service would start from the calendar")
  const lastText = typed(record, "offerLastDay")
  const lastDay = dayOf(lastText)
  if (lastText !== undefined && lastDay === undefined) return refusal("offerLastDay", "Pick the offer's last day from the calendar")
  return {
    priceListId,
    billingCadence: billingCadence as QuotationCreate["billingCadence"],
    serviceStartsOn,
    // The last day the offer stands, as the form spells it, is the wire's first day out (ADR-0005).
    validTo: lastDay === undefined ? null : firstDayOut(lastDay),
    notes: typed(record, "notes") ?? null,
  }
}

const LEAD_REFUSED = "Pick a lead the API holds, open or qualified"

export function toQuotationCreateBody(record: BusinessRecord, context: MappingContext): QuotationCreate | LocalRefusal {
  const leadWebId = typed(record, "leadId")
  const leadId = leadWebId === undefined ? undefined : referencedServerId(leadWebId, LEAD_PREFIX, context, { owns: isLeadRecord })
  if (leadId === undefined) return refusal("leadId", LEAD_REFUSED)
  const terms = termsOf(record, context)
  if (isLocalRefusal(terms)) return terms
  const given = Object.fromEntries(Object.entries(terms).filter(([, value]) => value !== null)) as Omit<QuotationCreate, "leadId">
  return { leadId, ...given }
}

export function toQuotationPatchBody(before: BusinessRecord, after: BusinessRecord, context: MappingContext): QuotationPatch | null | LocalRefusal {
  if ((typed(after, "leadId") ?? "") !== (typed(before, "leadId") ?? "")) return refusal("leadId", "A quotation stays with its lead: draft another for the other lead")
  const read = termsOf(after, context)
  if (isLocalRefusal(read)) return read
  return patchOf<QuotationPatch>(before, after, (record) => {
    const terms = record === after ? read : termsOf(record, context)
    return isLocalRefusal(terms) ? {} : terms
  })
}

/** A draft's lines as the editor holds them, the body `PUT …/lines` takes: every pick by server id, or the first line the API would refuse. */
export function linesBodyOf(drafts: readonly LineDraft[], context: MappingContext): QuotationLines | LocalRefusal {
  const refused = linesRefusal(drafts)
  if (refused !== null) return refused
  const lines: QuotationLines["lines"] = []
  for (const [index, draft] of drafts.entries()) {
    const productId = referencedServerId(draft.productId, PRODUCT_PREFIX, context, { owns: isProductRecord })
    if (productId === undefined) return refusal(`lines.${index}.productId`, "Pick a product the API holds")
    const at = draft.propertyId !== "" ? { key: "propertyId", prefix: PROPERTY_PREFIX, webId: draft.propertyId, owns: isPropertyRecord } : { key: "sharedCollectionPointId", prefix: SHARED_POINT_PREFIX, webId: draft.sharedCollectionPointId, owns: isSharedPointRecord }
    const placeId = referencedServerId(at.webId, at.prefix, context, { owns: at.owns })
    if (placeId === undefined) return refusal(`lines.${index}.${at.key}`, at.key === "propertyId" ? "Pick a property the API holds" : "Pick a shared collection point the API holds")
    const note = draft.note.trim()
    lines.push({ productId, quantity: Number(draft.quantity), [at.key]: placeId, ...(note === "" ? {} : { note }) } as QuotationLines["lines"][number])
  }
  return { lines }
}

export const SET_LINES = "set-lines"
export const SEND_QUOTATION = "send"
export const DECLINE_QUOTATION = "decline"
export const WITHDRAW_QUOTATION = "withdraw"
export const ACCEPT_QUOTATION = "accept"

/** Send's body: the template picked, by the server's id the client read it under; none sends it without one. */
export function sendBodyOf(input: CommandInput): QuotationSend {
  const templateId = typeof input.templateId === "string" && input.templateId !== "" && input.templateId !== NO_ONE ? input.templateId : undefined
  return templateId === undefined ? {} : { templateId }
}

export const QUOTATION_COMMANDS: Readonly<Record<string, RecordCommand<Quotation>>> = {
  [SET_LINES]: commandOf<Quotation, unknown>({
    toBody: (input, _record, context) => linesBodyOf(Array.isArray(input.lines) ? (input.lines as LineDraft[]) : [], context),
    run: (client, serverId, body) => put<Quotation>(client, `/quotations/${serverId}/lines`, body),
    refused: (record) => `${record.name}'s lines were not saved`,
  }),
  [SEND_QUOTATION]: commandOf<Quotation, unknown>({
    toBody: (input) => sendBodyOf(input),
    run: (client, serverId, body) => command<Quotation>(client, `/quotations/${serverId}/send`, body),
    refused: (record) => `${record.name} was not sent`,
  }),
  [DECLINE_QUOTATION]: commandOf<Quotation, unknown>({
    toBody: (input) => declineBodyOf(input as Record<string, string>),
    run: (client, serverId, body) => command<Quotation>(client, `/quotations/${serverId}/decline`, body),
    refused: (record) => `${record.name} was not recorded declined`,
  }),
  [WITHDRAW_QUOTATION]: commandOf<Quotation, unknown>({
    toBody: (input) => withdrawBodyOf(input as Record<string, string>),
    run: (client, serverId, body) => command<Quotation>(client, `/quotations/${serverId}/withdraw`, body),
    refused: (record) => `${record.name} was not withdrawn`,
  }),
}

/** The acceptance's body: who, when and how, the agreement's number, and the payer by server id where one is picked. */
export function acceptBodyOf(input: CommandInput, context: MappingContext): QuotationAccept | LocalRefusal {
  const acceptance = acceptanceOf(input as Record<string, string>)
  if (isLocalRefusal(acceptance)) return acceptance
  const payer = customerIdOf(said(input, "payerCustomerId"), "payerCustomerId", context)
  if (isLocalRefusal(payer)) return payer
  return payer === null ? acceptance : { ...acceptance, payerCustomerId: payer }
}

/** The acceptance answers what it made, never the quotation alone: an action, after which the surface reads the modules it wrote to again. */
const acceptAction = actionOf<QuotationAccepted, QuotationAccept>({
  toBody: (input, _record, context) => acceptBodyOf(input, context),
  run: (client, serverId, body) => post<QuotationAccepted>(client, `/quotations/${serverId}/accept`, body).then((answer) => answer.body),
  refused: (record) => `${record.name} was not accepted`,
})

/** Accept through the store's `sendAction`: the one way a surface asks for it. */
export const acceptQuotation = (sendAction: SendAction, recordId: string, input: CommandInput): Promise<ActionOutcome<QuotationAccepted>> =>
  sendAction(SALES_MODULE.workspaceId, SALES_MODULE.moduleId, recordId, ACCEPT_QUOTATION, input) as Promise<ActionOutcome<QuotationAccepted>>

export const quotationAdapter: ResourceAdapter<Quotation, QuotationCreate, QuotationPatch> = {
  prefix: QUOTATION_PREFIX,
  auditTable: "quotation",
  // A row the workspace has just made is `sales-quotation-<clock>` until the server answers: owned by its recordKind.
  owns: ofKind(QUOTATION_PREFIX, [QUOTATION_RECORD_KIND]),
  statuses: undefined,
  states: QUOTATION_STATUSES,
  list: (client) => listAll<Quotation>(client, "/quotations"),
  toRecord: toQuotationRecord,
  toCreateBody: toQuotationCreateBody,
  toPatchBody: toQuotationPatchBody,
  create: (client, body) => create<Quotation>(client, "/quotations", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Quotation>(client, `/quotations/${serverId}`, body),
  read: (client, serverId) => get<Quotation>(client, `/quotations/${serverId}`),
  commands: QUOTATION_COMMANDS,
  actions: { [ACCEPT_QUOTATION]: acceptAction as RecordAction<unknown> },
}

/** Customers › Sales: the leads, then the quotations that name them; read after the customers, the products, the price lists and the places they name. */
export const salesModule = {
  ...SALES_MODULE,
  resources: [leadAdapter, quotationAdapter],
} satisfies ServerModule
