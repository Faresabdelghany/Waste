// The sales pipeline on the adapters (M9 of #293, #397): a Lead and a
// Quotation become records of `customers.sales`, `lead-<uuid>` and
// `quotation-<uuid>` — a quotation named by its lead's prospect, read on its
// project's day ("Sent · valid until …", "Sent · expired"), its gross total
// its value, its lines with their frozen prices riding on it by web id — and
// the records and dialogs the workspace writes become the bodies the API's
// contracts accept, held here against the contracts' own zod schemas. The
// commands each status offers are the domain's moves; a draft's lines, a send,
// a decline, a withdrawal and an acceptance go out as the routes take them.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  Lead as LeadSchema,
  LeadActivityCreate,
  LeadCreate,
  LeadLose,
  LeadPatch,
  Quotation as QuotationSchema,
  QuotationAccept,
  QuotationCreate,
  QuotationDecline,
  QuotationLines,
  QuotationPatch,
  QuotationSend,
  QuotationWithdraw,
  type Lead,
  type Quotation,
} from "@waste/contracts/sales"
import { EACH_LINE_ONCE, ONE_PLACE_A_LINE } from "@waste/domain/sales/quotations"

import { COMMAND_SURFACES } from "@/components/waste/commands/command-surfaces"
import { formatMinor } from "@/lib/commercial/money"

import type { BusinessRecord } from "../../data/business-modules"
import {
  acceptedSentence,
  activityBodyOf,
  BLANK_LINE,
  createLeadRecord,
  createQuotationRecord,
  declineBodyOf,
  DEFAULT_LIST,
  isLeadRecord,
  isQuotationRecord,
  leadCommandsOffered,
  leadEditable,
  leadQuotable,
  linePriceText,
  linesOf,
  loseBodyOf,
  matchedText,
  quotableLeads,
  quotationCommandsOffered,
  quotationDraft,
  QUANTITY_SENTENCE,
  SALES_MODULE,
  totalsOf,
  withdrawBodyOf,
} from "../../data/sales"
import { NO_ONE } from "../../data/properties"
import { NOTHING_RESOLVED, recordFrom, type MappingContext, type Resolver } from "../records/adapter"
import { isLocalRefusal } from "@/lib/records/fields"
import { isServerBacked } from "../records/modules"
import {
  ACCEPT_QUOTATION,
  acceptBodyOf,
  leadAdapter,
  linesBodyOf,
  quotationAdapter,
  SET_LINES,
  sendBodyOf,
  toLeadCreateBody,
  toLeadPatchBody,
  toQuotationCreateBody,
  toQuotationPatchBody,
} from "../records/sales"
import { bodyOf, clientOver, json, scripted } from "./scripted-fetch"

const NOW = new Date("2026-12-11T12:00:00Z")
const STAMPS = { createdAt: "2026-12-01T09:00:00.000Z", updatedAt: "2026-12-01T09:30:00.000Z" }
const id = (block: string, n: number) => `01a0d2a4-a280-7${block}-8000-0000000000${String(n).padStart(2, "0")}`

const PROJECT = id("002", 1)
const CUSTOMER = id("00b", 1)
const PRODUCT = id("030", 1)
const PROPERTY = id("00c", 1)
const POINT = id("010", 1)
const LIST = id("031", 1)
const AREA = id("020", 1)

/** What the store would hold of the other modules: each by `<prefix>-<uuid>`, named, of its kind. */
const rows: Record<string, BusinessRecord> = Object.fromEntries(
  [
    [PROJECT, `project-${PROJECT}`, "Copenhagen Central", "Project", { timezone: "Europe/Copenhagen", currency: "DKK" }],
    [CUSTOMER, `company-${CUSTOMER}`, "Østerbro Housing", "Company", {}],
    [PRODUCT, `product-${PRODUCT}`, "Residual 240 L weekly", "Product", {}],
    [PROPERTY, `property-${PROPERTY}`, "Parkvej 18", "Property", {}],
    [POINT, `shared-point-${POINT}`, "Strandvej bins", "Shared Collection Point", {}],
    [LIST, `price-list-${LIST}`, "Copenhagen 2027", "Price list", {}],
    [AREA, `area-${AREA}`, "Østerbro", "Planning area", {}],
  ].map(([serverId, webId, name, recordKind, values]) => [serverId as string, { id: webId, name, recordKind, status: "Active", facts: {}, projectIds: [`project-${PROJECT}`], submittedValues: values } as unknown as BusinessRecord]),
)

const lead: Lead = {
  id: id("090", 1),
  ...STAMPS,
  projectId: PROJECT,
  number: 4,
  kind: "organisation",
  name: "Acme ApS",
  registrationNumber: "DK12345678",
  email: "office@acme.example",
  phone: null,
  billingAddress: "Havnegade 1\n1058 København K",
  source: "web-form",
  status: "open",
  customerId: null,
  notes: "Wants paper and residual.",
  lostReason: null,
}

const leadRecordOf = (wire: Lead, context: MappingContext) => recordFrom(leadAdapter, wire, context)

const resolverWith = (extra: BusinessRecord[]): Resolver => {
  const all = [...Object.entries(rows), ...extra.map((record) => [record.id.replace(/^lead-/, ""), record] as const)]
  return {
    ...NOTHING_RESOLVED,
    byServerId: (serverId) => all.find(([key]) => key === serverId)?.[1],
    serverIdOf: (webId) => all.find(([, record]) => record.id === webId)?.[0],
  }
}

const bare: MappingContext = { resolve: resolverWith([]), now: NOW }
const leadRecord = leadRecordOf(lead, bare)
const context: MappingContext = { resolve: resolverWith([leadRecord]), now: NOW }

const sent: Quotation = {
  id: id("091", 1),
  ...STAMPS,
  projectId: PROJECT,
  number: 17,
  leadId: lead.id,
  status: "sent",
  currency: "DKK",
  priceListId: LIST,
  billingCadence: "quarterly",
  serviceStartsOn: "2027-01-01",
  validFrom: "2026-12-10",
  validTo: "2027-01-01",
  notes: null,
  sentAt: "2026-12-10T10:00:00.000Z",
  sentBy: id("005", 1),
  sentTo: "office@acme.example",
  messageId: null,
  acceptedBy: null,
  acceptedOn: null,
  acceptanceChannel: null,
  acceptanceRecordedBy: null,
  customerId: null,
  agreementId: null,
  closedReason: null,
  lines: [
    {
      id: id("092", 1),
      position: 1,
      productId: PRODUCT,
      quantity: 2,
      propertyId: PROPERTY,
      sharedCollectionPointId: null,
      note: "By the gate",
      unitPriceMinor: 18_500,
      netMinor: 37_000,
      vatPercent: 25,
      vatMinor: 9_250,
      blockReason: null,
      priceListId: LIST,
      pricedOn: "2027-01-01",
      planningAreaId: AREA,
      priceListRowId: id("032", 1),
      matched: ["planning area Østerbro", "organisation"],
    },
  ],
  totals: { netMinor: 37_000, vatMinor: 9_250, grossMinor: 46_250 },
}
const draft: Quotation = { ...sent, status: "draft", validFrom: null, sentAt: null, sentBy: null, sentTo: null }

const withValues = (record: BusinessRecord, values: Record<string, string>): BusinessRecord => ({ ...record, submittedValues: { ...record.submittedValues, ...values } })

describe("a lead as a record", () => {
  test("is the module's on the API, `lead-<uuid>`, numbered L- and named by its prospect", () => {
    assert.ok(isServerBacked(SALES_MODULE.workspaceId, SALES_MODULE.moduleId))
    assert.equal(leadRecord.id, `lead-${lead.id}`)
    assert.deepEqual([leadRecord.name, leadRecord.context, leadRecord.status, leadRecord.facts.Kind, leadRecord.facts.Source], ["L-4 · Acme ApS", "Web form", "Open", "Lead", "Web form"])
    assert.ok(isLeadRecord(leadRecord) && !isQuotationRecord(leadRecord))
    assert.ok(leadAdapter.owns(createLeadRecord({ projectId: `project-${PROJECT}`, name: "Acme" }, 1)), "a row New lead has just made, by its recordKind")
    assert.ok(!quotationAdapter.owns(leadRecord))
    assert.doesNotThrow(() => LeadSchema.parse(lead))
  })

  test("offers the commands its status moves it by, and its edit while not won", () => {
    const at = (status: Lead["status"]) => leadRecordOf({ ...lead, status }, bare)
    assert.deepEqual(leadCommandsOffered(at("open")).map((offer) => offer.command), ["qualify", "lose"])
    assert.deepEqual(leadCommandsOffered(at("qualified")).map((offer) => offer.command), ["lose"])
    assert.deepEqual(leadCommandsOffered(at("lost")).map((offer) => offer.label), ["Reopen"])
    assert.deepEqual(leadCommandsOffered(at("won")), [], "won is the acceptance's, and final")
    assert.deepEqual([leadEditable(at("open")), leadEditable(at("lost")), leadEditable(at("won"))], [true, true, false])
    assert.deepEqual([leadQuotable(at("open")), leadQuotable(at("qualified")), leadQuotable(at("lost"))], [true, true, false])
    assert.deepEqual(quotableLeads([at("open"), at("lost"), at("won")]).map((record) => record.status), ["Open"])
  })

  test("names the customer it is through the store, in its facts and never as its gross total", () => {
    const won = leadRecordOf({ ...lead, status: "won", customerId: CUSTOMER }, bare)
    assert.deepEqual([won.facts.Customer, won.submittedValues?.customerId, won.value], ["Østerbro Housing", `company-${CUSTOMER}`, ""])
  })
})

describe("a lead's bodies", () => {
  test("a create is the contracts' create, what is blank left out", () => {
    const body = toLeadCreateBody(withValues(leadRecord, { customerId: NO_ONE }), context)
    assert.ok(!isLocalRefusal(body))
    assert.deepEqual(LeadCreate.parse(body), {
      projectId: PROJECT,
      kind: "organisation",
      name: "Acme ApS",
      registrationNumber: "DK12345678",
      email: "office@acme.example",
      billingAddress: "Havnegade 1\n1058 København K",
      source: "web-form",
      notes: "Wants paper and residual.",
    })
    const person = toLeadCreateBody(withValues(leadRecord, { kind: "person" }), context)
    assert.ok(!isLocalRefusal(person) && person.registrationNumber === undefined, "a person carries no registration number")
    assert.deepEqual(toLeadCreateBody(withValues(leadRecord, { customerId: "customer-fixture" }), context), { path: "customerId", message: "Pick a customer the API holds" })
    assert.equal((toLeadCreateBody(withValues(leadRecord, { customerId: `company-${CUSTOMER}` }), context) as LeadCreate).customerId, CUSTOMER)
  })

  test("a patch moves what changed, clears what was emptied, and keeps the project", () => {
    assert.deepEqual(LeadPatch.parse(toLeadPatchBody(leadRecord, withValues(leadRecord, { name: "Acme Holding ApS", email: "" }), context)), { name: "Acme Holding ApS", email: null })
    assert.equal(toLeadPatchBody(leadRecord, leadRecord, context), null)
    const named = withValues(leadRecord, { customerId: `company-${CUSTOMER}` })
    assert.deepEqual(toLeadPatchBody(named, withValues(named, { customerId: NO_ONE }), context), { customerId: null }, "None takes the customer back")
    assert.ok(isLocalRefusal(toLeadPatchBody(leadRecord, withValues(leadRecord, { projectId: "project-other" }), context)))
  })

  test("a loss says why, and an activity is on the project's clock, now where blank", () => {
    assert.deepEqual(LeadLose.parse(loseBodyOf({ reason: " Went with a competitor " })), { reason: "Went with a competitor" })
    assert.ok(isLocalRefusal(loseBodyOf({ reason: " " })))
    assert.deepEqual(LeadActivityCreate.parse(activityBodyOf({ kind: "call", summary: "Asked for a price" }, "Europe/Copenhagen")), { kind: "call", summary: "Asked for a price" })
    assert.deepEqual(LeadActivityCreate.parse(activityBodyOf({ kind: "site-visit", summary: "Saw the bin store", occurredAt: "2026-12-10T09:30" }, "Europe/Copenhagen")), {
      kind: "site-visit",
      summary: "Saw the bin store",
      occurredAt: "2026-12-10T08:30:00.000Z",
    })
    assert.equal((activityBodyOf({ kind: "chat", summary: "x" }, undefined) as { path: string }).path, "kind")
    assert.equal((activityBodyOf({ kind: "note", summary: "x", occurredAt: "yesterday" }, undefined) as { path: string }).path, "occurredAt")
  })
})

describe("a quotation as a record", () => {
  const record = recordFrom(quotationAdapter, sent, context)

  test("is `quotation-<uuid>`, numbered Q- and named by its lead's prospect, its gross total its value", () => {
    assert.equal(record.id, `quotation-${sent.id}`)
    assert.deepEqual([record.name, record.status, record.value, record.facts.Kind, record.facts.Lead], ["Q-17 · Acme ApS", "Sent", formatMinor(46_250, "DKK"), "Quotation", "L-4 · Acme ApS"])
    assert.ok(isQuotationRecord(record) && quotationAdapter.owns(record) && !leadAdapter.owns(record))
    assert.ok(quotationAdapter.owns(createQuotationRecord({ leadId: leadRecord.id }, leadRecord, 1)), "a row New quotation has just made, in its lead's project")
    assert.deepEqual(createQuotationRecord({ leadId: leadRecord.id }, leadRecord, 1).projectIds, [`project-${PROJECT}`])
    assert.doesNotThrow(() => QuotationSchema.parse(sent))
  })

  test("reads a sent offer's validity on the project's day, its last day as the form spells it", () => {
    assert.equal(record.context, "Sent · valid until 2027-01-01")
    assert.equal(recordFrom(quotationAdapter, sent, { ...context, now: new Date("2027-01-01T12:00:00Z") }).context, "Sent · expired", "expired is a reading, on the first day out")
    assert.deepEqual([record.submittedValues?.offerLastDay, record.facts["Offer stands until"]], ["2026-12-31", "2026-12-31"])
  })

  test("carries its lines by web id with their frozen prices, and its totals", () => {
    const [line] = linesOf(record)
    assert.deepEqual(
      [line.productId, line.product, line.propertyId, line.place, line.priceListId, line.planningAreaId, line.unitPriceMinor],
      [`product-${PRODUCT}`, "Residual 240 L weekly", `property-${PROPERTY}`, "Parkvej 18", `price-list-${LIST}`, `area-${AREA}`, 18_500],
    )
    assert.deepEqual(totalsOf(record), sent.totals)
    assert.match(linePriceText(line, "DKK"), /^2 × .*185\.00 = .*370\.00 \+ 25% VAT .*92\.50$/)
    assert.equal(matchedText(line), "Matches planning area Østerbro, organisation")
    const blocked = { ...line, unitPriceMinor: null, netMinor: null, vatPercent: null, vatMinor: null, blockReason: "no-price-row" as const, priceListId: null, matched: [] }
    assert.deepEqual([linePriceText(blocked, "DKK"), matchedText(blocked)], ["No price: No price row", "No price list was in force"])
    assert.deepEqual(linesOf(withValues(record, { lines: "not json" })), [])
  })

  test("offers the commands its status moves it by; a draft alone is changed", () => {
    const at = (status: Quotation["status"]) => recordFrom(quotationAdapter, { ...sent, status }, context)
    assert.deepEqual(quotationCommandsOffered(at("draft")).map((offer) => offer.command), ["send", "withdraw"])
    assert.deepEqual(quotationCommandsOffered(at("sent")).map((offer) => offer.command), ["accept", "decline", "withdraw"])
    for (const closed of ["accepted", "declined", "withdrawn"] as const) assert.deepEqual(quotationCommandsOffered(at(closed)), [], closed)
    assert.deepEqual([quotationDraft(at("draft")), quotationDraft(at("sent"))], [true, false])
  })
})

describe("a quotation's bodies", () => {
  const record = recordFrom(quotationAdapter, draft, context)

  test("a create names its lead by server id, its last day the wire's first day out, the default list as no list", () => {
    const body = toQuotationCreateBody(withValues(record, { priceListId: DEFAULT_LIST }), context)
    assert.deepEqual(QuotationCreate.parse(body), { leadId: lead.id, billingCadence: "quarterly", serviceStartsOn: "2027-01-01", validTo: "2027-01-01" })
    assert.equal((toQuotationCreateBody(record, context) as QuotationCreate).priceListId, LIST)
    assert.deepEqual(toQuotationCreateBody(withValues(record, { leadId: "" }), context), { path: "leadId", message: "Pick a lead the API holds, open or qualified" })
    assert.ok(isLocalRefusal(toQuotationCreateBody(withValues(record, { offerLastDay: "31/12/2026" }), context)))
  })

  test("a patch moves a draft's terms, the default list as null, and keeps its lead", () => {
    assert.deepEqual(QuotationPatch.parse(toQuotationPatchBody(record, withValues(record, { serviceStartsOn: "2027-02-01", priceListId: DEFAULT_LIST }), context)), { priceListId: null, serviceStartsOn: "2027-02-01" })
    assert.deepEqual(toQuotationPatchBody(record, withValues(record, { offerLastDay: "2027-01-14" }), context), { validTo: "2027-01-15" })
    assert.equal(toQuotationPatchBody(record, record, context), null)
    assert.ok(isLocalRefusal(toQuotationPatchBody(record, withValues(record, { leadId: "lead-other" }), context)))
  })

  test("a draft's lines go out whole by server id, each at one place, each product at a place once", () => {
    const at = { ...BLANK_LINE, productId: `product-${PRODUCT}`, quantity: "2" }
    const body = linesBodyOf([{ ...at, propertyId: `property-${PROPERTY}`, note: " By the gate " }, { ...at, sharedCollectionPointId: `shared-point-${POINT}` }], context)
    assert.deepEqual(QuotationLines.parse(body), {
      lines: [
        { productId: PRODUCT, quantity: 2, propertyId: PROPERTY, note: "By the gate" },
        { productId: PRODUCT, quantity: 2, sharedCollectionPointId: POINT },
      ],
    })
    assert.deepEqual(QuotationLines.parse(linesBodyOf([], context)), { lines: [] }, "an empty set clears the lines")
    assert.deepEqual(linesBodyOf([at], context), { path: "lines.0.propertyId", message: ONE_PLACE_A_LINE })
    assert.deepEqual(linesBodyOf([{ ...at, propertyId: `property-${PROPERTY}`, sharedCollectionPointId: `shared-point-${POINT}` }], context), { path: "lines.0.propertyId", message: ONE_PLACE_A_LINE })
    assert.deepEqual(linesBodyOf([{ ...at, propertyId: `property-${PROPERTY}` }, { ...at, propertyId: `property-${PROPERTY}` }], context), { path: "lines.1.productId", message: EACH_LINE_ONCE })
    assert.deepEqual(linesBodyOf([{ ...at, propertyId: `property-${PROPERTY}`, quantity: "0" }], context), { path: "lines.0.quantity", message: QUANTITY_SENTENCE })
    assert.deepEqual(linesBodyOf([{ ...at, productId: "product-fixture", propertyId: `property-${PROPERTY}` }], context), { path: "lines.0.productId", message: "Pick a product the API holds" })
  })

  test("a send names its template or none, a decline why, a withdrawal why where given", () => {
    assert.deepEqual(QuotationSend.parse(sendBodyOf({ templateId: NO_ONE })), {})
    assert.deepEqual(QuotationSend.parse(sendBodyOf({ templateId: id("040", 1) })), { templateId: id("040", 1) })
    assert.deepEqual(QuotationDecline.parse(declineBodyOf({ reason: "Too dear" })), { reason: "Too dear" })
    assert.ok(isLocalRefusal(declineBodyOf({})))
    assert.deepEqual([QuotationWithdraw.parse(withdrawBodyOf({})), QuotationWithdraw.parse(withdrawBodyOf({ reason: "Price moved" }))], [{}, { reason: "Price moved" }])
  })

  test("an acceptance says who, when, how and the agreement's number, its payer by server id where one is picked", () => {
    const values = { acceptedOn: "2026-12-11", acceptedBy: "Ida Holm", channel: "signed-copy", agreementNumber: "AGR-2701" }
    assert.deepEqual(QuotationAccept.parse(acceptBodyOf({ ...values, payerCustomerId: NO_ONE }, context)), values)
    assert.deepEqual(QuotationAccept.parse(acceptBodyOf({ ...values, payerCustomerId: `company-${CUSTOMER}` }, context)), { ...values, payerCustomerId: CUSTOMER })
    assert.equal((acceptBodyOf({ ...values, agreementNumber: " " }, context) as { path: string }).path, "agreementNumber")
    assert.equal((acceptBodyOf({ ...values, channel: "fax" }, context) as { path: string }).path, "channel")
    assert.equal(acceptedSentence({ customerCreated: true, customerName: "Acme ApS", agreementNumber: "AGR-2701", subscriptions: 2 }), "Customer Acme ApS made; agreement AGR-2701 with 2 subscriptions.")
    assert.equal(acceptedSentence({ customerCreated: false, customerName: "Acme ApS", agreementNumber: "AGR-2701", subscriptions: 1 }), "Customer Acme ApS named; agreement AGR-2701 with 1 subscription.")
  })

  test("the lines are put and the acceptance posted where the routes take them", async () => {
    const fetch = scripted([() => json(draft), () => json({ quotation: { ...sent, status: "accepted" } })])
    const client = clientOver(fetch.fetch)
    const lines = { lines: [{ productId: PRODUCT, quantity: 1, propertyId: PROPERTY }] }
    await quotationAdapter.commands![SET_LINES].run(client, draft.id, lines)
    await quotationAdapter.actions![ACCEPT_QUOTATION].run(client, sent.id, { acceptedOn: "2026-12-11" })
    assert.deepEqual(
      fetch.calls.map((call) => [call.init.method, call.url]),
      [
        ["PUT", `http://api.test/quotations/${draft.id}/lines`],
        ["POST", `http://api.test/quotations/${sent.id}/accept`],
      ],
    )
    assert.deepEqual(bodyOf(fetch.calls[0]), lines)
  })
})

describe("the module's surface", () => {
  test("New lead and New quotation its primary, each row's commands in its details, its list filtered by kind", () => {
    const surface = COMMAND_SURFACES["customers.sales"]
    assert.ok(typeof surface.primary === "function" && surface.rowActions !== undefined)
    assert.equal(surface.genericEdit, undefined, "a lead and a quotation are corrected by their own dialogs")
    const readers = surface.list!.readers({ accountId: null })
    const quotation = recordFrom(quotationAdapter, sent, context)
    assert.deepEqual([readers.kinds!(leadRecord), readers.kinds!(quotation), readers.sources!(leadRecord)], [["Lead"], ["Quotation"], ["Web form"]])
  })
})
