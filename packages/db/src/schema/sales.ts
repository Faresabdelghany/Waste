// The sales pipeline (M9 of #293, @waste/domain/sales/quotations): a Lead,
// what the office did about it, and the Quotation offered to it.
//
// `lead` is current state, moved by command (LEAD_MOVES): who the prospect is,
// as the Customer made from it will carry it, where it came from, and the
// Customer it is — one the company already had for a further sale, or the one
// the acceptance made. A won lead names its customer and a lost one says why;
// both are held here. `number` is the company's running count (`L-4`), taken
// as the highest plus one under the company's row lock, as an application's.
//
// `lead_activity` is a ledger: a call, an e-mail, a meeting, a site visit or a
// note, appended once with who recorded it.
//
// `quotation` is current state, moved by command (QUOTATION_MOVES): the offer
// to a lead, in its project's currency, under the list the agreement would be
// priced under (null the project's default), with the cadence it would bill at
// and the day it would start. The offer's validity is `offered_from` (the day
// it was sent) and `offered_to` (the first day it no longer stands), never
// `valid_from`: that name is an effective-dated row's, one in force per key
// under an exclusion constraint, where two quotations of a lead are
// alternatives that may stand at once (the wire calls them validFrom and
// validTo, the half-open period of ADR-0005). A sent quotation carries its
// send and its validity; an accepted one carries who accepted, when and how,
// and the Customer and Agreement its conversion wrote — each held here.
//
// `quotation_line` is a draft's set, replaced whole while the quotation is a
// draft and frozen once it is sent: a product of the project at one place,
// how many, and the price the Price Engine gave on the day service would
// start — the unit price, the net, the rate and the VAT, or the block reason
// where it gave none — with the question it was asked (the list, the day,
// the planning area) and its explanation (the row that won, what it matched).
import { BLOCK_REASONS } from "@waste/domain/finance/vocabulary"
import { BILLING_CADENCES, CUSTOMER_KINDS } from "@waste/domain/registry/vocabulary"
import { ACCEPTANCE_CHANNELS, LEAD_ACTIVITY_KINDS, LEAD_SOURCES, LEAD_STATUSES, QUOTATION_STATUSES } from "@waste/domain/sales/vocabulary"
import { sql } from "drizzle-orm"
import { check, date, index, integer, text, timestamp, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { userAccount } from "./access"
import { agreement } from "./agreements"
import { product } from "./catalogue"
import { exactlyOne, lowercase, oneOf, positive } from "./checks"
import { id, projectScoped, recorded, timestamps } from "./columns"
import { customer, property, sharedCollectionPoint } from "./customers"
import { priceList, priceListRow } from "./finance"
import { company, project } from "./organisation"
import { planningArea } from "./planning-areas"
import { policies } from "./policies"
import { companyReference, projectKey, projectReference, tenantIndex, tenantReference, tenantUnique } from "./references"
import { wms } from "./wms"

export const lead = wms.table(
  "lead",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The company's running count: `L-4`. */
    number: integer().notNull(),
    kind: text({ enum: CUSTOMER_KINDS }).notNull(),
    name: text().notNull(),
    registrationNumber: text(),
    email: text(),
    phone: text(),
    billingAddress: text(),
    source: text({ enum: LEAD_SOURCES }).notNull(),
    status: text({ enum: LEAD_STATUSES }).notNull().default("open"),
    /** The Customer it is: one the company had for a further sale, or the one the acceptance made. */
    customerId: uuid(),
    notes: text(),
    lostReason: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    tenantReference(t, [t.customerId], customer),
    projectKey(t),
    tenantUnique(t, t.number),
    oneOf(t.kind),
    oneOf(t.source),
    oneOf(t.status),
    lowercase(t.email),
    check(tableObjectName(t.id.table, "name_given", "lead"), sql`length(btrim(${t.name})) > 0`),
    // A lost lead says why, and only a lost one; a won lead names the customer its acceptance made or named.
    check(tableObjectName(t.id.table, "lost_shape", "lead"), sql`(${t.status} = 'lost') = (${t.lostReason} is not null)`),
    check(tableObjectName(t.id.table, "won_shape", "lead"), sql`${t.status} <> 'won' or ${t.customerId} is not null`),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.customerId),
  ],
)

export const leadPolicies = policies(lead, { audited: {} })

export const leadActivity = wms.table(
  "lead_activity",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    leadId: uuid().notNull(),
    kind: text({ enum: LEAD_ACTIVITY_KINDS }).notNull(),
    occurredAt: timestamp({ withTimezone: true }).notNull(),
    summary: text().notNull(),
    recordedBy: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.leadId], lead),
    tenantReference(t, [t.recordedBy], userAccount),
    oneOf(t.kind),
    check(tableObjectName(t.id.table, "summary_given", "leadActivity"), sql`length(btrim(${t.summary})) > 0`),
    // A lead's activities in the order they were recorded.
    index(tableObjectName(t.companyId.table, "lead_id_idx", "leadActivity")).on(t.companyId, t.leadId, t.id),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.recordedBy),
  ],
)

export const quotation = wms.table(
  "quotation",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The company's running count: `Q-17`. */
    number: integer().notNull(),
    leadId: uuid().notNull(),
    status: text({ enum: QUOTATION_STATUSES }).notNull().default("draft"),
    /** The project's currency, copied when it was made: its lines are priced and its agreement billed in it. */
    currency: text().notNull(),
    /** The list the agreement would be priced under; null is the project's default list. */
    priceListId: uuid(),
    billingCadence: text({ enum: BILLING_CADENCES }).notNull(),
    /** The day the agreement and its subscriptions would start, which the lines are priced on. */
    serviceStartsOn: date(),
    /** The offer's first day, the day it was sent; null for a draft. */
    offeredFrom: date(),
    /** The first day the offer no longer stands. */
    offeredTo: date(),
    notes: text(),
    sentAt: timestamp({ withTimezone: true }),
    sentBy: uuid(),
    /** The address it went to, copied at the send. */
    sentTo: text(),
    /** The Message the send queued, where it named a template. No foreign key: the delivery log carries no tenant key a reference could name (`message` is keyed by its id alone), and adding one is the messaging lane's change, not this slice's. */
    messageId: uuid(),
    /** The name of the person who accepted it, the day, how it reached the office, and who recorded it. */
    acceptedBy: text(),
    acceptedOn: date(),
    acceptanceChannel: text({ enum: ACCEPTANCE_CHANNELS }),
    acceptanceRecordedBy: uuid(),
    /** What the acceptance made or named. */
    customerId: uuid(),
    agreementId: uuid(),
    /** Why it was declined or withdrawn, where a reason was given. */
    closedReason: text(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.leadId], lead),
    projectReference(t, [t.priceListId], priceList),
    tenantReference(t, [t.sentBy], userAccount),
    tenantReference(t, [t.acceptanceRecordedBy], userAccount),
    tenantReference(t, [t.customerId], customer),
    projectReference(t, [t.agreementId], agreement),
    projectKey(t),
    tenantUnique(t, t.number),
    oneOf(t.status),
    oneOf(t.billingCadence),
    oneOf(t.acceptanceChannel),
    // The offer's period is half-open: its first day out comes after its first day (ADR-0005).
    check(tableObjectName(t.id.table, "offer_shape", "quotation"), sql`${t.offeredFrom} is null or ${t.offeredTo} is null or ${t.offeredTo} > ${t.offeredFrom}`),
    // A draft was never sent; a quotation sent, accepted or declined carries its send and its whole validity. A withdrawn one may have been either.
    check(
      tableObjectName(t.id.table, "sent_shape", "quotation"),
      sql`case ${t.status} when 'draft' then ${t.sentAt} is null and ${t.sentBy} is null and ${t.offeredFrom} is null when 'withdrawn' then (${t.sentAt} is null) = (${t.offeredFrom} is null) else ${t.sentAt} is not null and ${t.sentBy} is not null and ${t.offeredFrom} is not null and ${t.offeredTo} is not null and ${t.serviceStartsOn} is not null end`,
    ),
    // An accepted quotation carries its acceptance and what it made, and nothing else does.
    check(
      tableObjectName(t.id.table, "acceptance_shape", "quotation"),
      sql`(${t.status} = 'accepted') = (${t.acceptedBy} is not null and ${t.acceptedOn} is not null and ${t.acceptanceChannel} is not null and ${t.acceptanceRecordedBy} is not null and ${t.customerId} is not null and ${t.agreementId} is not null)`,
    ),
    tenantIndex(t, t.projectId),
    tenantIndex(t, t.leadId),
    tenantIndex(t, t.priceListId),
    tenantIndex(t, t.customerId),
    tenantIndex(t, t.agreementId),
    tenantIndex(t, t.messageId),
  ],
)

export const quotationPolicies = policies(quotation, { audited: {} })

export const quotationLine = wms.table(
  "quotation_line",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    quotationId: uuid().notNull(),
    /** Its place in the quotation, from one. */
    position: integer().notNull(),
    productId: uuid().notNull(),
    quantity: integer().notNull(),
    propertyId: uuid(),
    sharedCollectionPointId: uuid(),
    note: text(),
    /** The price, per the product's unit, frozen when it was priced; null together, with the block reason, where the engine gave none. */
    unitPriceMinor: integer(),
    netMinor: integer(),
    vatPercent: integer(),
    vatMinor: integer(),
    blockReason: text({ enum: BLOCK_REASONS }),
    /** The question it was priced on: the list (null where none was in force), the day, the place's planning area. */
    priceListId: uuid(),
    pricedOn: date().notNull(),
    planningAreaId: uuid(),
    /** The explanation: the row that won, and what it matched. */
    priceListRowId: uuid(),
    matched: text().array().notNull().default(sql`'{}'::text[]`),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.quotationId], quotation),
    projectReference(t, [t.productId], product),
    projectReference(t, [t.propertyId], property),
    projectReference(t, [t.sharedCollectionPointId], sharedCollectionPoint),
    projectReference(t, [t.priceListId], priceList),
    projectReference(t, [t.planningAreaId], planningArea),
    projectReference(t, [t.priceListRowId], priceListRow),
    tenantUnique(t, t.quotationId, t.position),
    oneOf(t.blockReason),
    positive(t.position),
    positive(t.quantity),
    exactlyOne(t, "place", [t.propertyId, t.sharedCollectionPointId]),
    // Priced is unblocked: the five price columns are given together with no block reason, or none of them with one.
    check(
      tableObjectName(t.id.table, "priced_shape", "quotationLine"),
      sql`case when ${t.blockReason} is null then ${t.unitPriceMinor} is not null and ${t.netMinor} is not null and ${t.vatPercent} is not null and ${t.vatMinor} is not null and ${t.priceListRowId} is not null else ${t.unitPriceMinor} is null and ${t.netMinor} is null and ${t.vatPercent} is null and ${t.vatMinor} is null and ${t.priceListRowId} is null end`,
    ),
    tenantIndex(t, t.productId),
    tenantIndex(t, t.propertyId),
    tenantIndex(t, t.sharedCollectionPointId),
    tenantIndex(t, t.priceListId),
    tenantIndex(t, t.planningAreaId),
    tenantIndex(t, t.priceListRowId),
  ],
)

export const quotationLinePolicies = policies(quotationLine, { audited: { parent: quotationLine.quotationId } })
