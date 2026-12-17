// Customers › Sales on the web (M9 of #293, #397): the words a Lead and a
// Quotation are read in, the forms they are recorded, corrected and moved
// through, the commands each status offers, and the bodies those become —
// refused at the field where the API would refuse them, in the contracts' and
// the domain's sentences. The adapters are lib/api/records/sales.ts; the
// rules are @waste/domain/sales/quotations'; the routes are
// apps/api/src/routes/leads.ts and quotations.ts.
//
// The domain names one module, `customers.sales`, so the leads and their
// quotations are the two kinds of one module, as the agreements and their
// subscriptions are: which kind a record is — its id prefix, then its form's
// record kind — is `isLeadRecord` / `isQuotationRecord`, and the list filters
// them by its Kind fact. On the API only: the module has no fixture records.
import type { LeadActivityCreate, LeadLose, QuotationAccept, QuotationDecline, QuotationWithdraw } from "@waste/contracts/sales"
import { lastDayIn } from "@waste/domain/periods"
import { EACH_LINE_ONCE, leadMoveOf, ONE_PLACE_A_LINE, QUOTATION_LINES_MAX, quotationMoveOf, type LeadCommand, type QuotationCommand } from "@waste/domain/sales/quotations"
import { ACCEPTANCE_CHANNELS, LEAD_ACTIVITY_KINDS, LEAD_SOURCES, LEAD_STATUSES, QUOTABLE_LEAD_STATUSES, QUOTATION_STATUSES, type AcceptanceChannel, type LeadActivityKind, type LeadSource, type LeadStatus, type QuotationStatus } from "@waste/domain/sales/vocabulary"
import { BILLING_CADENCES, CUSTOMER_KINDS, type BillingCadence } from "@waste/domain/registry/vocabulary"
import type { BlockReason } from "@waste/domain/finance/vocabulary"

import { formatMinor } from "@/lib/commercial/money"
import { instantOn } from "@/lib/format/clock"
import { moduleAt } from "@/lib/modules/keys"
import { ofKind, type LocalRefusal } from "@/lib/records/fields"

import type { BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { BLOCK_REASON_LABELS, CUSTOMER_KIND_LABELS } from "./commercial"
import { mintedRecord, ORGANISATION_MODULE } from "./containers"
import { CONTACTS_MODULE, NO_ONE } from "./properties"

/** Where the leads and the quotations live: the customers' workspace, the one module the API's grant names. */
export const SALES_MODULE = moduleAt("customers.sales")

export const LEAD_PREFIX = "lead"
export const QUOTATION_PREFIX = "quotation"
export const LEAD_RECORD_KIND = "Lead"
export const QUOTATION_RECORD_KIND = "Quotation"

/** Which kind a record of the module is: the id's prefix, then the record kind the dialog stamped on a row not yet answered. */
export const isLeadRecord: (record: Pick<BusinessRecord, "id" | "recordKind">) => boolean = ofKind(LEAD_PREFIX, [LEAD_RECORD_KIND])
export const isQuotationRecord: (record: Pick<BusinessRecord, "id" | "recordKind">) => boolean = ofKind(QUOTATION_PREFIX, [QUOTATION_RECORD_KIND])

/**
 * What a record carries beside its form's values: the wire status its
 * commands are offered by, a quotation's currency, its lines and its totals
 * as JSON (the lines' editor and its details read them), and the server's id
 * of its lead's project for a picker that offers that project's rows.
 */
export const SALES_STATUS_KEY = "status"
export const LINES_KEY = "lines"
export const TOTALS_KEY = "totals"
export const CURRENCY_KEY = "currency"

/** The price list option that is no list: the wire's null, the project's default list, as the agreements spell it (`PROJECT_DEFAULT_LIST`). */
export const DEFAULT_LIST = "project-default"

// The words.

export const SOURCE_LABELS: Readonly<Record<LeadSource, string>> = { phone: "Phone", email: "Email", "web-form": "Web form", referral: "Referral", tender: "Tender", "walk-in": "Walk-in", other: "Other" }
export const ACTIVITY_KIND_LABELS: Readonly<Record<LeadActivityKind, string>> = { call: "Call", email: "Email", meeting: "Meeting", "site-visit": "Site visit", note: "Note" }
export const CHANNEL_LABELS: Readonly<Record<AcceptanceChannel, string>> = { "signed-copy": "Signed copy", email: "Email", phone: "Phone", counter: "At the counter" }
export const CADENCE_LABELS: Readonly<Record<BillingCadence, string>> = { monthly: "Monthly", quarterly: "Quarterly", annual: "Annual", manual: "Manual" }

const optionsOf = <T extends string>(tokens: readonly T[], labels: Readonly<Record<T, string>>): BusinessFormOption[] => tokens.map((token) => ({ value: token, label: labels[token] }))

export const SOURCE_OPTIONS = optionsOf(LEAD_SOURCES, SOURCE_LABELS)
export const ACTIVITY_KIND_OPTIONS = optionsOf(LEAD_ACTIVITY_KINDS, ACTIVITY_KIND_LABELS)
export const CHANNEL_OPTIONS = optionsOf(ACCEPTANCE_CHANNELS, CHANNEL_LABELS)
export const CADENCE_OPTIONS = optionsOf(BILLING_CADENCES, CADENCE_LABELS)
export const PROSPECT_KIND_OPTIONS = optionsOf(CUSTOMER_KINDS, CUSTOMER_KIND_LABELS)

const labelOf = <T extends string>(labels: Readonly<Record<T, string>>) => (token: string): string => labels[token as T] ?? token
export const sourceLabel = labelOf(SOURCE_LABELS)
export const activityKindLabel = labelOf(ACTIVITY_KIND_LABELS)
export const channelLabel = labelOf(CHANNEL_LABELS)
export const cadenceLabel = labelOf(CADENCE_LABELS)

// The registry's schema and the module's own forms.

/** The registry's schema for the module: a lead and a quotation are made through the module's own dialogs (components/waste/commands/sales-surfaces.tsx), one form each. */
export const SALES_SCHEMA: BusinessFormSchema = {
  key: "customers.sales",
  mode: "disabled",
  recordKind: LEAD_RECORD_KIND,
  title: "Leads and quotations",
  description: "A lead is recorded by New lead, and a quotation drafted for one by New quotation.",
  submitLabel: "Record",
  disabledReason: "A lead and a quotation are each recorded by their own dialog.",
  sections: [],
}

const formKey = (form: string) => `customers.sales.${form}` as const

/** A lead's prospect, as the Customer an acceptance makes from it will carry it. */
const prospectFields = [
  { id: "kind", label: "A person or an organisation", type: "select", required: true, defaultValue: "organisation", options: PROSPECT_KIND_OPTIONS },
  { id: "name", label: "Name", type: "text", required: true },
  { id: "registrationNumber", label: "Registration number", type: "text", visibleWhen: { fieldId: "kind", equals: "organisation" } },
  { id: "email", label: "Email", type: "email" },
  { id: "phone", label: "Phone", type: "text" },
  { id: "billingAddress", label: "Billing address", type: "textarea", description: "Where an invoice would go." },
] as const satisfies BusinessFormSchema["sections"][number]["fields"]

const leadOwnFields = [
  { id: "source", label: "Came by", type: "select", required: true, defaultValue: "phone", options: SOURCE_OPTIONS },
  { id: "customerId", label: "Existing customer", type: "select", relation: CONTACTS_MODULE, description: "A customer the company has already, for a further sale; None for a prospect, whose acceptance makes the customer." },
  { id: "notes", label: "Notes", type: "textarea" },
] as const satisfies BusinessFormSchema["sections"][number]["fields"]

/** New lead: the project, who the prospect is, where they came from. */
export const LEAD_FORM: BusinessFormSchema = {
  key: formKey("lead"),
  mode: "create",
  recordKind: LEAD_RECORD_KIND,
  title: "New lead",
  description: "A prospect of one project. The office qualifies it, quotes it, and an accepted quotation makes the customer, the agreement and its subscriptions.",
  submitLabel: "Record lead",
  nameField: "name",
  contextFieldIds: [],
  sections: [
    { id: "prospect", title: "Prospect", fields: [{ id: "projectId", label: "Project", type: "select", required: true, relation: ORGANISATION_MODULE }, ...prospectFields] },
    { id: "lead", title: "Lead", fields: leadOwnFields },
  ],
  execution: { kind: "create-record", initialStatus: "Open", completionMessage: "Lead recorded." },
}

/** Edit lead: what the lead says of the prospect, never its project; a won lead is the customer's now and refused by the API. */
export const LEAD_EDIT_FORM: BusinessFormSchema = {
  ...LEAD_FORM,
  key: formKey("lead.edit"),
  title: "Edit lead",
  description: "Corrects what the lead says of the prospect. A won lead is the customer it became: correct the customer instead.",
  submitLabel: "Save",
  sections: [
    { id: "prospect", title: "Prospect", fields: prospectFields },
    { id: "lead", title: "Lead", fields: leadOwnFields },
  ],
  execution: { kind: "create-record", completionMessage: "Lead saved." },
}

/** The values a lead's edit opens with. */
export function leadEditValues(record: Pick<BusinessRecord, "submittedValues">): BusinessFormValues {
  const values = record.submittedValues ?? {}
  const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "")
  return { kind: text("kind"), name: text("name"), registrationNumber: text("registrationNumber"), email: text("email"), phone: text("phone"), billingAddress: text("billingAddress"), source: text("source"), customerId: text("customerId") || NO_ONE, notes: text("notes") }
}

/** The row New lead makes before the API answers it, under the id the store mints it by until then. */
export function createLeadRecord(values: BusinessFormValues, now: number): BusinessRecord {
  const name = typeof values.name === "string" ? values.name.trim() : ""
  return mintedRecord({ id: `sales-${LEAD_PREFIX}-${now}`, name, status: "Open", recordKind: LEAD_RECORD_KIND, values })
}

/** A pick the dialog offers for a quotation: the leads still worked, and each lead's project's price lists, the default first. */
export type QuotationPicks = { leads: readonly BusinessFormOption[]; listsByLead: Readonly<Record<string, readonly BusinessFormOption[]>> }

const DEFAULT_LIST_OPTION: BusinessFormOption = { value: DEFAULT_LIST, label: "The project's default list" }

const quotationTermsFields = (lists: Pick<QuotationPicks, "listsByLead"> & { lists?: readonly BusinessFormOption[] }) =>
  [
    {
      id: "priceListId",
      label: "Price list",
      type: "select" as const,
      defaultValue: DEFAULT_LIST,
      options: lists.lists ?? [DEFAULT_LIST_OPTION],
      ...(lists.lists === undefined ? { optionsBy: { fieldId: "leadId", options: lists.listsByLead } } : {}),
      description: "The list the lines are priced under and the agreement would be: one of the lead's project's, in its currency.",
    },
    { id: "billingCadence", label: "Billing cadence", type: "select" as const, required: true, defaultValue: "monthly", options: CADENCE_OPTIONS },
    { id: "serviceStartsOn", label: "Service starts on", type: "date" as const, description: "The day the agreement and its subscriptions would start, which the lines are priced on." },
    { id: "offerLastDay", label: "Offer stands until", type: "date" as const, description: "The last day the prospect may accept it." },
    { id: "notes", label: "Notes", type: "textarea" as const },
  ] satisfies BusinessFormSchema["sections"][number]["fields"]

/** New quotation: the lead it is offered to, the list, the cadence, the start and the validity; its lines follow in its details. */
export function quotationForm(picks: QuotationPicks): BusinessFormSchema {
  return {
    key: formKey("quotation"),
    mode: "create",
    recordKind: QUOTATION_RECORD_KIND,
    title: "New quotation",
    description: "A draft offer to a lead still worked. Its lines — the products, each at a property or a shared collection point — are added in its details, each priced by the Price Engine.",
    submitLabel: "Draft quotation",
    contextFieldIds: [],
    sections: [
      { id: "quotation", title: "Quotation", fields: [{ id: "leadId", label: "Lead", type: "select", required: true, options: picks.leads }, ...quotationTermsFields(picks)] },
    ],
    execution: { kind: "create-record", initialStatus: "Draft", completionMessage: "Quotation drafted." },
  }
}

/** Edit quotation: a draft's terms, its lead its own; a changed list or start prices every line again. */
export function quotationEditForm(lists: readonly BusinessFormOption[]): BusinessFormSchema {
  return {
    key: formKey("quotation.edit"),
    mode: "create",
    recordKind: QUOTATION_RECORD_KIND,
    title: "Edit quotation",
    description: "A draft's terms. A changed price list or start day prices every line again.",
    submitLabel: "Save",
    contextFieldIds: [],
    sections: [{ id: "quotation", title: "Quotation", fields: quotationTermsFields({ listsByLead: {}, lists: [DEFAULT_LIST_OPTION, ...lists.filter((option) => option.value !== DEFAULT_LIST)] }) }],
    execution: { kind: "create-record", completionMessage: "Quotation saved." },
  }
}

/** The values a quotation's edit opens with. */
export function quotationEditValues(record: Pick<BusinessRecord, "submittedValues">): BusinessFormValues {
  const values = record.submittedValues ?? {}
  const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "")
  return { priceListId: text("priceListId") || DEFAULT_LIST, billingCadence: text("billingCadence"), serviceStartsOn: text("serviceStartsOn"), offerLastDay: text("offerLastDay"), notes: text("notes") }
}

/** The row New quotation makes before the API answers it, in its lead's project. */
export function createQuotationRecord(values: BusinessFormValues, lead: BusinessRecord | undefined, now: number): BusinessRecord {
  const projectId = lead?.projectIds?.[0] ?? ""
  return mintedRecord({ id: `sales-${QUOTATION_PREFIX}-${now}`, name: `Quotation for ${lead?.name ?? "a lead"}`, status: "Draft", recordKind: QUOTATION_RECORD_KIND, values: { ...values, projectId } })
}

/** The leads a quotation may be drafted for, of the module's rows: open or qualified, as the API takes them. */
export function quotableLeads(records: readonly BusinessRecord[]): BusinessRecord[] {
  return records.filter((record) => isLeadRecord(record) && (QUOTABLE_LEAD_STATUSES as readonly string[]).includes(String(record.submittedValues?.[SALES_STATUS_KEY])))
}

const reasonForm = (form: string, title: string, description: string, required: boolean, submitLabel: string): BusinessFormSchema => ({
  key: formKey(form),
  mode: "create",
  recordKind: "Reason",
  title,
  description,
  submitLabel,
  contextFieldIds: [],
  sections: [{ id: "reason", title: "Reason", fields: [{ id: "reason", label: required ? "Why" : "Note", type: "textarea", required }] }],
  execution: { kind: "create-record", completionMessage: `${submitLabel}.` },
})

export const LOSE_FORM = reasonForm("lose", "Lose the lead", "Its quotations stand as they are; a lost lead is quoted no more until it is reopened.", true, "Lose lead")
export const DECLINE_FORM = reasonForm("decline", "Record the quotation declined", "The prospect's no, with their reason. The lead stays where it is: another quotation may follow, or the lead is lost.", true, "Record declined")
export const WITHDRAW_FORM = reasonForm("withdraw", "Withdraw the quotation", "The office takes the offer back: a changed offer, a price that moved, a mistake. It moves no more.", false, "Withdraw")

/** Record activity: what the office did, and when, now where it is left blank. */
export const ACTIVITY_FORM: BusinessFormSchema = {
  key: formKey("activity"),
  mode: "create",
  recordKind: "Lead activity",
  title: "Record activity",
  description: "A call, an e-mail, a meeting, a site visit or a note, kept with the lead and never rewritten.",
  submitLabel: "Record activity",
  contextFieldIds: [],
  sections: [
    {
      id: "activity",
      title: "Activity",
      fields: [
        { id: "kind", label: "Kind", type: "select", required: true, defaultValue: "call", options: ACTIVITY_KIND_OPTIONS },
        { id: "summary", label: "What was said or done", type: "textarea", required: true },
        { id: "occurredAt", label: "When", type: "datetime", description: "Blank for now. On the project's clock." },
      ],
    },
  ],
  execution: { kind: "create-record", completionMessage: "Activity recorded." },
}

/** Send: optionally a message template, which queues the offer to the customer the lead names; a prospect is sent without one. */
export function sendForm(templates: readonly BusinessFormOption[]): BusinessFormSchema {
  return {
    key: formKey("send"),
    mode: "create",
    recordKind: "Send",
    title: "Send the quotation",
    description: "Its lines are priced again and frozen, and its offer stands from today until its last day. A template queues it to the customer the lead names; a prospect not yet a customer is sent without one.",
    submitLabel: "Send",
    contextFieldIds: [],
    sections: [{ id: "send", title: "Send", fields: [{ id: "templateId", label: "Message template", type: "select", defaultValue: NO_ONE, options: [{ value: NO_ONE, label: "None: send it yourself" }, ...templates] }] }],
    execution: { kind: "create-record", completionMessage: "Quotation sent." },
  }
}

/** Accept: who accepted, when and how, the agreement's number, and a payer other than the customer where there is one. */
export const ACCEPT_FORM: BusinessFormSchema = {
  key: formKey("accept"),
  mode: "create",
  recordKind: "Acceptance",
  title: "Record the quotation accepted",
  description: "Converts it at once: the customer from the lead where it names none, an agreement from the day service starts, and one subscription per line. A line whose price has moved since it was sent refuses it: withdraw it and quote again.",
  submitLabel: "Accept and convert",
  contextFieldIds: [],
  sections: [
    {
      id: "acceptance",
      title: "Acceptance",
      fields: [
        { id: "acceptedOn", label: "Accepted on", type: "date", required: true, description: "Within the offer's validity, and no later than today." },
        { id: "acceptedBy", label: "Accepted by", type: "text", required: true, description: "The name of the person who accepted, as they signed or said it." },
        { id: "channel", label: "Reached the office by", type: "select", required: true, defaultValue: "signed-copy", options: CHANNEL_OPTIONS },
      ],
    },
    {
      id: "agreement",
      title: "Agreement",
      fields: [
        { id: "agreementNumber", label: "Agreement number", type: "text", required: true, placeholder: "AGR-2408" },
        { id: "payerCustomerId", label: "Payer", type: "select", relation: CONTACTS_MODULE, description: "None: the customer pays." },
      ],
    },
  ],
  execution: { kind: "create-record", completionMessage: "Quotation accepted." },
}

// The commands a row offers.

const leadStatusOf = (record: Pick<BusinessRecord, "submittedValues">): LeadStatus | undefined => LEAD_STATUSES.find((status) => status === record.submittedValues?.[SALES_STATUS_KEY])
const quotationStatusOf = (record: Pick<BusinessRecord, "submittedValues">): QuotationStatus | undefined => QUOTATION_STATUSES.find((status) => status === record.submittedValues?.[SALES_STATUS_KEY])

/** One command a row offers: its button's words, what the toast says once the API took it, and whether a dialog asks first. */
export type SalesOffer<Command extends string> = { command: Command; label: string; done: string; asks: boolean }

const LEAD_OFFERS: Readonly<Record<Exclude<LeadCommand, "win">, Omit<SalesOffer<LeadCommand>, "command">>> = {
  qualify: { label: "Qualify", done: "Lead qualified", asks: false },
  lose: { label: "Lose", done: "Lead lost", asks: true },
  reopen: { label: "Reopen", done: "Lead reopened", asks: false },
}

/** The commands a lead's status moves it by (`LEAD_MOVES`); won is the acceptance's, never offered. */
export function leadCommandsOffered(record: Pick<BusinessRecord, "submittedValues">): SalesOffer<Exclude<LeadCommand, "win">>[] {
  const status = leadStatusOf(record)
  if (status === undefined) return []
  return (["qualify", "lose", "reopen"] as const).filter((command) => leadMoveOf(status, command) !== null).map((command) => ({ command, ...LEAD_OFFERS[command] }))
}

/** Whether a lead is corrected: any but a won one, which is the customer it became. */
export const leadEditable = (record: Pick<BusinessRecord, "submittedValues">): boolean => {
  const status = leadStatusOf(record)
  return status !== undefined && status !== "won"
}

/** Whether a quotation may be drafted for the lead now: open or qualified. */
export const leadQuotable = (record: Pick<BusinessRecord, "submittedValues">): boolean => (QUOTABLE_LEAD_STATUSES as readonly string[]).includes(leadStatusOf(record) ?? "")

const QUOTATION_OFFERS: Readonly<Record<QuotationCommand, Omit<SalesOffer<QuotationCommand>, "command">>> = {
  send: { label: "Send", done: "Quotation sent", asks: true },
  accept: { label: "Accept", done: "Quotation accepted", asks: true },
  decline: { label: "Declined", done: "Quotation recorded declined", asks: true },
  withdraw: { label: "Withdraw", done: "Quotation withdrawn", asks: true },
}

/** The commands a quotation's status moves it by (`QUOTATION_MOVES`), in the order a person reaches for them. */
export function quotationCommandsOffered(record: Pick<BusinessRecord, "submittedValues">): SalesOffer<QuotationCommand>[] {
  const status = quotationStatusOf(record)
  if (status === undefined) return []
  return (["send", "accept", "decline", "withdraw"] as const).filter((command) => quotationMoveOf(status, command) !== null).map((command) => ({ command, ...QUOTATION_OFFERS[command] }))
}

/** Whether a quotation's terms and lines are changed: a draft alone; a sent offer is frozen, and a changed one is a new quotation. */
export const quotationDraft = (record: Pick<BusinessRecord, "submittedValues">): boolean => quotationStatusOf(record) === "draft"

// The bodies.

const textOf = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined)
/** A day as a date field holds it, `YYYY-MM-DD`; undefined for anything else. */
export const dayOf = (value: unknown): string | undefined => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined)

export const REASON_NEEDED = "Say why"

export function loseBodyOf(values: BusinessFormValues): LeadLose | LocalRefusal {
  const reason = textOf(values.reason)
  return reason === undefined ? { path: "reason", message: REASON_NEEDED } : { reason }
}

export function declineBodyOf(values: BusinessFormValues): QuotationDecline | LocalRefusal {
  const reason = textOf(values.reason)
  return reason === undefined ? { path: "reason", message: "Say why the prospect declined" } : { reason }
}

export function withdrawBodyOf(values: BusinessFormValues): QuotationWithdraw {
  const reason = textOf(values.reason)
  return reason === undefined ? {} : { reason }
}

export const NOT_AN_INSTANT = "Pick a day and a time, or leave it blank for now"

/** An activity's body: its kind, what was said, and when on the project's clock, now where blank. */
export function activityBodyOf(values: BusinessFormValues, timezone: string | undefined): LeadActivityCreate | LocalRefusal {
  const kind = LEAD_ACTIVITY_KINDS.find((candidate) => candidate === values.kind)
  if (kind === undefined) return { path: "kind", message: "Pick what kind of activity it was" }
  const summary = textOf(values.summary)
  if (summary === undefined) return { path: "summary", message: "Say what was said or done" }
  const when = textOf(values.occurredAt)
  if (when === undefined) return { kind, summary }
  const occurredAt = instantOn(when, timezone)
  return occurredAt === undefined ? { path: "occurredAt", message: NOT_AN_INSTANT } : { kind, summary, occurredAt }
}

/** The acceptance's body but its payer, which names a customer by server id and is the adapter's (`acceptBodyOf` in lib/api/records/sales.ts). */
export function acceptanceOf(values: BusinessFormValues): Omit<QuotationAccept, "payerCustomerId"> | LocalRefusal {
  const acceptedOn = dayOf(values.acceptedOn)
  if (acceptedOn === undefined) return { path: "acceptedOn", message: "Pick the day it was accepted" }
  const acceptedBy = textOf(values.acceptedBy)
  if (acceptedBy === undefined) return { path: "acceptedBy", message: "Name who accepted it" }
  const channel = ACCEPTANCE_CHANNELS.find((candidate) => candidate === values.channel)
  if (channel === undefined) return { path: "channel", message: "Pick how the acceptance reached the office" }
  const agreementNumber = textOf(values.agreementNumber)
  if (agreementNumber === undefined) return { path: "agreementNumber", message: "Give the agreement its number" }
  return { acceptedOn, acceptedBy, channel, agreementNumber }
}

/** What an acceptance made, as the toast tells it. */
export function acceptedSentence(made: { customerCreated: boolean; customerName: string; agreementNumber: string; subscriptions: number }): string {
  const customer = made.customerCreated ? `Customer ${made.customerName} made` : `Customer ${made.customerName} named`
  return `${customer}; agreement ${made.agreementNumber} with ${made.subscriptions} subscription${made.subscriptions === 1 ? "" : "s"}.`
}

// The lines.

/**
 * A line as the record carries it, for its details and the lines' editor:
 * what it names by web id and name, and its frozen price or block reason,
 * with the question it was priced on for Explain price.
 */
export type RecordedLine = {
  position: number
  productId: string
  product: string
  quantity: number
  propertyId: string | null
  sharedCollectionPointId: string | null
  place: string
  note: string | null
  unitPriceMinor: number | null
  netMinor: number | null
  vatPercent: number | null
  vatMinor: number | null
  blockReason: BlockReason | null
  priceListId: string | null
  pricedOn: string
  planningAreaId: string | null
  matched: string[]
}

export type RecordedTotals = { netMinor: number; vatMinor: number; grossMinor: number }

const parsed = <T>(raw: unknown, fallback: T): T => {
  if (typeof raw !== "string" || raw === "") return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** The record's lines, in position order; none for a value this file did not write. */
export const linesOf = (record: Pick<BusinessRecord, "submittedValues">): RecordedLine[] => {
  const lines = parsed<unknown>(record.submittedValues?.[LINES_KEY], [])
  return Array.isArray(lines) ? (lines as RecordedLine[]) : []
}

export const totalsOf = (record: Pick<BusinessRecord, "submittedValues">): RecordedTotals | null => parsed<RecordedTotals | null>(record.submittedValues?.[TOTALS_KEY], null)

/** A line's price as its details read it: the unit price and VAT, or why the engine gave none. */
export function linePriceText(line: RecordedLine, currency: string): string {
  if (line.unitPriceMinor === null || line.netMinor === null) return line.blockReason === null ? "No price" : `No price: ${BLOCK_REASON_LABELS[line.blockReason] ?? line.blockReason}`
  const vat = line.vatPercent === null || line.vatMinor === null ? "" : ` + ${line.vatPercent}% VAT ${formatMinor(line.vatMinor, currency)}`
  return `${line.quantity} × ${formatMinor(line.unitPriceMinor, currency)} = ${formatMinor(line.netMinor, currency)}${vat}`
}

/** What the engine matched for a line, as its explanation reads: "Matches everyone" where it matched no condition. */
export const matchedText = (line: Pick<RecordedLine, "matched" | "priceListId">): string =>
  line.priceListId === null ? "No price list was in force" : line.matched.length === 0 ? "Matches everyone" : `Matches ${line.matched.join(", ")}`

/** A line as the editor holds it: every pick a web id, the quantity as typed. */
export type LineDraft = { productId: string; quantity: string; propertyId: string; sharedCollectionPointId: string; note: string }

export const draftOf = (line: RecordedLine): LineDraft => ({ productId: line.productId, quantity: String(line.quantity), propertyId: line.propertyId ?? "", sharedCollectionPointId: line.sharedCollectionPointId ?? "", note: line.note ?? "" })

export const BLANK_LINE: LineDraft = { productId: "", quantity: "1", propertyId: "", sharedCollectionPointId: "", note: "" }

export const QUANTITY_SENTENCE = "A quantity is a whole number, 1 or more"
export const TOO_MANY_LINES = `A quotation holds at most ${QUOTATION_LINES_MAX} lines`

/** The first line the API would refuse and why, before any web id is resolved: a product, one place, a whole quantity, each product at a place once. */
export function linesRefusal(drafts: readonly LineDraft[]): LocalRefusal | null {
  if (drafts.length > QUOTATION_LINES_MAX) return { path: "lines", message: TOO_MANY_LINES }
  const seen = new Set<string>()
  for (const [index, line] of drafts.entries()) {
    if (line.productId === "") return { path: `lines.${index}.productId`, message: "Pick the product" }
    if ((line.propertyId === "") === (line.sharedCollectionPointId === "")) return { path: `lines.${index}.propertyId`, message: ONE_PLACE_A_LINE }
    if (!/^\d+$/.test(line.quantity.trim()) || Number(line.quantity) < 1 || Number(line.quantity) > 2_147_483_647) return { path: `lines.${index}.quantity`, message: QUANTITY_SENTENCE }
    const key = `${line.productId}|${line.propertyId}|${line.sharedCollectionPointId}`
    if (seen.has(key)) return { path: `lines.${index}.productId`, message: EACH_LINE_ONCE }
    seen.add(key)
  }
  return null
}

/** The offer's last day as the form spells it, from the wire's first day out (ADR-0005). */
export const offerLastDayOf = (validTo: string | null): string => (validTo === null ? "" : lastDayIn(validTo))
