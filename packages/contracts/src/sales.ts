// The sales pipeline on the wire (M9 of #293, @waste/domain/sales/quotations):
// a Lead, its activities, and the Quotation offered to it. The routes are
// apps/api/src/routes/leads.ts and quotations.ts.
//
// A Lead is a prospect of one project: who they are, as a Customer would
// carry it, where they came from and where the office's work on them stands.
// It may name a Customer the company already has, for a further sale; the
// acceptance of one of its quotations makes one from it otherwise and names
// it there. Its activities are a ledger: a call, an e-mail, a meeting, a site
// visit or a note, appended and never rewritten.
//
// A Quotation is an offer to a lead: lines of the project's products, each at
// a place, priced by the Price Engine on the day service would start under the
// list the agreement would be priced under (null is the project's default),
// the price frozen on the line with the row that won and what it matched —
// the explanation, which the price list's resolve read answers in full on the
// line's question. Its validity is half-open (ADR-0005): `validFrom` is the
// day it was sent, `validTo` the first day the offer no longer stands; expired
// is a reading, never a status. A draft's lines are replaced whole; sending
// freezes it. Accepting records who accepted, when and how, and converts it in
// the same request into a Customer (where the lead names none), an Agreement
// and one Subscription per line.
import { placesNamed } from "@waste/domain/registry/served-places"
import { CUSTOMER_KINDS } from "@waste/domain/registry/vocabulary"
import { eachOnce } from "@waste/domain/requests"
import { QUOTATION_LINES_MAX } from "@waste/domain/sales/quotations"
import { ACCEPTANCE_CHANNELS, LEAD_ACTIVITY_KINDS, LEAD_SOURCES, LEAD_STATUSES, QUOTATION_STATUSES } from "@waste/domain/sales/vocabulary"
import * as z from "zod"

import { Agreement, BillingCadence, Subscription } from "./agreements"
import { Currency } from "./codes"
import { Customer } from "./customers"
import { IsoDate, IsoDateTime } from "./dates"
import { BlockReason } from "./finance"
import { Id } from "./ids"
import { ProjectScopedListQuery } from "./queries"
import { Minor, NonNegativeInt, PositiveInt, recorded, resourceBodies, stamped } from "./resource"
import { Label, Paragraph } from "./text"

export const LeadSource = z.enum(LEAD_SOURCES)
export type LeadSource = z.infer<typeof LeadSource>
export const LeadStatus = z.enum(LEAD_STATUSES)
export type LeadStatus = z.infer<typeof LeadStatus>
export const LeadActivityKind = z.enum(LEAD_ACTIVITY_KINDS)
export type LeadActivityKind = z.infer<typeof LeadActivityKind>
export const QuotationStatus = z.enum(QUOTATION_STATUSES)
export type QuotationStatus = z.infer<typeof QuotationStatus>
export const AcceptanceChannel = z.enum(ACCEPTANCE_CHANNELS)
export type AcceptanceChannel = z.infer<typeof AcceptanceChannel>

const ProspectKind = z.enum(CUSTOMER_KINDS)

export const Lead = z.object({
  ...stamped,
  projectId: Id,
  /** The company's running count: `L-4`. */
  number: PositiveInt,
  /** A person or an organisation, as the Customer made from it will be. */
  kind: ProspectKind,
  name: Label,
  registrationNumber: Label.nullable(),
  /** Stored lowercase. */
  email: z.email().nullable(),
  phone: Label.nullable(),
  /** Where an invoice would go. */
  billingAddress: Paragraph.nullable(),
  source: LeadSource,
  status: LeadStatus,
  /** The Customer the lead is: one the company had already, or the one an acceptance made; null for a prospect not yet a customer. */
  customerId: Id.nullable(),
  notes: Paragraph.nullable(),
  /** Why it was lost; null unless it is. */
  lostReason: Paragraph.nullable(),
})
export type Lead = z.infer<typeof Lead>

const leadBodies = resourceBodies(
  {
    projectId: Id,
    kind: ProspectKind,
    name: Label,
    registrationNumber: Label.nullable().optional(),
    email: z.email().nullable().optional(),
    phone: Label.nullable().optional(),
    billingAddress: Paragraph.nullable().optional(),
    source: LeadSource,
    customerId: Id.nullable().optional().describe("A Customer the company already has, for a further sale; absent or null for a prospect."),
    notes: Paragraph.nullable().optional(),
  },
  { createOnly: { projectId: true } },
)

export const LeadCreate = leadBodies.create
export type LeadCreate = z.infer<typeof LeadCreate>
export const LeadPatch = leadBodies.patch
export type LeadPatch = z.infer<typeof LeadPatch>

/** `POST /leads/{id}/lose`: why. */
export const LeadLose = z.strictObject({ reason: Paragraph })
export type LeadLose = z.infer<typeof LeadLose>

export const LeadListQuery = ProjectScopedListQuery.extend({
  status: LeadStatus.optional(),
  source: LeadSource.optional(),
  customerId: Id.optional(),
})
export type LeadListQuery = z.infer<typeof LeadListQuery>

export const LeadActivity = z.object({
  ...recorded,
  leadId: Id,
  kind: LeadActivityKind,
  /** When it happened; the office may record a call after it. */
  occurredAt: IsoDateTime,
  summary: Paragraph,
  recordedBy: Id,
})
export type LeadActivity = z.infer<typeof LeadActivity>

export const LeadActivityCreate = z.strictObject({
  kind: LeadActivityKind,
  occurredAt: IsoDateTime.optional().describe("Absent: now."),
  summary: Paragraph,
})
export type LeadActivityCreate = z.infer<typeof LeadActivityCreate>

/** `GET /leads/{id}/activities`: every activity, oldest first. */
export const LeadActivityHistory = z.object({ items: z.array(LeadActivity) })
export type LeadActivityHistory = z.infer<typeof LeadActivityHistory>

/** What a line names: the product, how many, the place — exactly one of a property and a shared collection point — and a note. */
const lineFields = {
  productId: Id,
  quantity: PositiveInt.default(1).describe("Defaults to one."),
  propertyId: Id.nullable().optional(),
  sharedCollectionPointId: Id.nullable().optional(),
  note: Paragraph.nullable().optional(),
}

export const ONE_PLACE_A_LINE = "A line is delivered at one place: a property or a shared collection point"

export const QuotationLineInput = z.strictObject(lineFields).refine((line) => placesNamed(line) === 1, { message: ONE_PLACE_A_LINE, path: ["propertyId"] })
export type QuotationLineInput = z.infer<typeof QuotationLineInput>

export const QuotationLine = z.object({
  id: Id,
  /** Its place in the quotation, from one. */
  position: PositiveInt,
  productId: Id,
  quantity: PositiveInt,
  propertyId: Id.nullable(),
  sharedCollectionPointId: Id.nullable(),
  note: Paragraph.nullable(),
  /** What it is priced at, per the product's unit, frozen when it was priced; null with the block reason where the engine gave no price. */
  unitPriceMinor: Minor.nullable(),
  netMinor: Minor.nullable(),
  vatPercent: NonNegativeInt.nullable(),
  vatMinor: Minor.nullable(),
  blockReason: BlockReason.nullable(),
  /** The question it was priced on, which the price list's resolve read answers in full: the list (null where none was in force), the day, and the conditions. */
  priceListId: Id.nullable(),
  pricedOn: IsoDate,
  planningAreaId: Id.nullable(),
  /** The row that won, and what it matched — the engine's explanation, frozen beside the price. */
  priceListRowId: Id.nullable(),
  matched: z.array(z.string()),
})
export type QuotationLine = z.infer<typeof QuotationLine>

export const Quotation = z.object({
  ...stamped,
  projectId: Id,
  /** The company's running count: `Q-17`. */
  number: PositiveInt,
  leadId: Id,
  status: QuotationStatus,
  /** The project's currency, which its lines are priced and its agreement billed in. */
  currency: Currency,
  /** The list the agreement would be priced under, one of the project's in its currency; null is the project's default list. */
  priceListId: Id.nullable(),
  billingCadence: BillingCadence,
  /** The day the agreement and its subscriptions would start, which the lines are priced on. */
  serviceStartsOn: IsoDate.nullable(),
  /** The day it was sent: its offer's first day. Null for a draft. */
  validFrom: IsoDate.nullable(),
  /** The first day its offer no longer stands. */
  validTo: IsoDate.nullable(),
  notes: Paragraph.nullable(),
  sentAt: IsoDateTime.nullable(),
  sentBy: Id.nullable(),
  /** The address it went to, copied at the send; null where the lead has none. */
  sentTo: z.string().nullable(),
  /** The Message queued on the delivery log where the send named a template; null where none was. */
  messageId: Id.nullable(),
  /** The name of whoever accepted it, the day they did and how it reached the office; null until accepted. */
  acceptedBy: Label.nullable(),
  acceptedOn: IsoDate.nullable(),
  acceptanceChannel: AcceptanceChannel.nullable(),
  acceptanceRecordedBy: Id.nullable(),
  /** What the acceptance made or named. */
  customerId: Id.nullable(),
  agreementId: Id.nullable(),
  /** Why it was declined or withdrawn, where a reason was given. */
  closedReason: Paragraph.nullable(),
  lines: z.array(QuotationLine),
  /** The priced lines summed. */
  totals: z.object({ netMinor: Minor, vatMinor: Minor, grossMinor: Minor }),
})
export type Quotation = z.infer<typeof Quotation>

const quotationBodies = resourceBodies(
  {
    leadId: Id,
    priceListId: Id.nullable().optional().describe("Absent or null: the project's default list."),
    billingCadence: BillingCadence.default("monthly").describe("Defaults to monthly."),
    serviceStartsOn: IsoDate.nullable().optional(),
    validTo: IsoDate.nullable().optional(),
    notes: Paragraph.nullable().optional(),
  },
  { createOnly: { leadId: true } },
)

export const QuotationCreate = quotationBodies.create
export type QuotationCreate = z.infer<typeof QuotationCreate>
export const QuotationPatch = quotationBodies.patch
export type QuotationPatch = z.infer<typeof QuotationPatch>

export const EACH_LINE_ONCE = "Name each product at a place once: the agreement would subscribe to it once there"

/** `PUT /quotations/{id}/lines`: a draft's lines, whole, in the order they read. */
export const QuotationLines = z.strictObject({
  lines: z
    .array(QuotationLineInput)
    .max(QUOTATION_LINES_MAX)
    .refine((lines) => eachOnce(lines, (line) => `${line.productId}|${line.propertyId ?? ""}|${line.sharedCollectionPointId ?? ""}`), { message: EACH_LINE_ONCE }),
})
export type QuotationLines = z.infer<typeof QuotationLines>

/** `POST /quotations/{id}/send`: optionally a template, which queues the offer as a Message where the lead names a customer. */
export const QuotationSend = z.strictObject({
  templateId: Id.optional(),
  contactId: Id.optional(),
})
export type QuotationSend = z.infer<typeof QuotationSend>

export const QuotationDecline = z.strictObject({ reason: Paragraph })
export type QuotationDecline = z.infer<typeof QuotationDecline>

export const QuotationWithdraw = z.strictObject({ reason: Paragraph.optional() })
export type QuotationWithdraw = z.infer<typeof QuotationWithdraw>

/** `POST /quotations/{id}/accept`: the office records the prospect's acceptance, and the conversion it makes. */
export const QuotationAccept = z.strictObject({
  /** The day it was accepted, within the offer's validity and no later than today. */
  acceptedOn: IsoDate,
  /** The name of the person who accepted, as they signed or said it. */
  acceptedBy: Label,
  channel: AcceptanceChannel,
  /** The agreement's number, which a person quotes: `AGR-2408`. */
  agreementNumber: Label,
  payerCustomerId: Id.optional().describe("Absent: the customer pays."),
})
export type QuotationAccept = z.infer<typeof QuotationAccept>

/** What an acceptance made: the quotation accepted, its lead won, the customer, the agreement and its subscriptions. */
export const QuotationAccepted = z.object({
  quotation: Quotation,
  lead: Lead,
  customer: Customer,
  /** Whether the customer was made by this acceptance, or was the lead's already. */
  customerCreated: z.boolean(),
  agreement: Agreement,
  subscriptions: z.array(Subscription),
})
export type QuotationAccepted = z.infer<typeof QuotationAccepted>

export const QuotationListQuery = ProjectScopedListQuery.extend({
  leadId: Id.optional(),
  status: QuotationStatus.optional(),
})
export type QuotationListQuery = z.infer<typeof QuotationListQuery>
