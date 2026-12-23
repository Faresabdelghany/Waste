// The Sales Contracts a sorting facility sells its grades under, on the
// prototype's records (M25 of #293, #413): `commercial.sales-contracts`,
// `sales-contract-<uuid>` from the start, read from `GET /sales-contracts`
// (apps/api/src/routes/sales-contracts.ts). The wire shapes are the
// contracts' (`@waste/contracts/commodities`), imported as types.
//
// A contract is made through the generic form — its project, the buyer (a
// Customer), the grade (a Master data row of the `commodity-grade` kind), the
// kilograms, its first day and last day in force, and the first price per
// tonne typed in the project's currency and sent as its minor units — and its
// edit changes the kilograms, the buyer's reference, the terms and the last
// day, which the last price follows. Every period is spelled to a person as
// its last day in force where the wire's `validTo` is the first day out
// (`lastDayIn`/`firstDayOut`). A price changes from a day through the
// contract's details (Change price), never its edit, and a contract that
// should never have been is cancelled there, saying why.
import type { SalesContract, SalesContractPrice } from "@waste/contracts/commodities"
import { salesContractLabel } from "@waste/domain/numbering"
import { firstDayOut, lastDayIn } from "@waste/domain/periods"

import { formatMinor, majorOf, minorOf } from "@/lib/commercial/money"
import { CANCEL_CONTRACT, CHANGE_PRICE, SALES_CONTRACT_PREFIX, SALES_CONTRACT_RECORD_KIND, SALES_CONTRACT_STATUS_LABELS, SALES_CONTRACTS_MODULE, wholeKilograms } from "@/lib/data/commodities"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { MASTER_DATA_KIND_DETAILS } from "@/lib/data/master-data-kinds"
import { kilograms } from "@/lib/format/measures"
import { isLocalRefusal, ofKind, typed, type LocalRefusal } from "@/lib/records/fields"

import { command, create, get, listAll, patch } from "../client"
import { commandOf, patchOf, said, type CommandInput, type MappingContext, type RecordFields, type ResourceAdapter, type ServerModule } from "./adapter"
import { todayIn } from "./clock"
import { projectMoved, projectServerIdOf, referenced, refusal } from "./places"
import { nameVia, typedReference, webIdVia } from "./references"

const CUSTOMER_PREFIX = "customer"
const GRADE_PREFIX = MASTER_DATA_KIND_DETAILS["commodity-grade"].prefix

export const PICK_A_BUYER = "Pick the buyer, one of the company's customers"
export const PICK_A_GRADE = "Pick the grade sold"
export const GIVE_THE_QUANTITY = "Give the kilograms the buyer takes, in whole kilograms"
export const GIVE_THE_FIRST_DAY = "Give the contract's first day"
export const priceRefusal = (currency: string) => `Give the price per tonne as an amount in ${currency}, such as 850.00`
/** What an edit that moves what the contract is told. */
export const CONTRACT_SET_ONCE = "The project, buyer, grade and first day are the contract's: cancel it and make another"
/** What an edit of the price is told: the price changes from a day, through the contract's details. */
export const PRICE_BY_CHANGE = "The price changes from a day: use Change price"

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** "From 2026-10-01 to 2026-11-14: 850.00 DKK/t", the end the last day in force. */
export function priceLine(price: Pick<SalesContractPrice, "validFrom" | "validTo" | "pricePerTonneMinor">, currency: string): string {
  const period = price.validTo === null ? `From ${price.validFrom}` : `From ${price.validFrom} to ${lastDayIn(price.validTo)}`
  return `${period}: ${formatMinor(price.pricePerTonneMinor, currency)}/t`
}

/** The price in force on a day, of a chain that covers its contract. */
const priceOn = (prices: readonly SalesContractPrice[], day: string) => prices.find((price) => price.validFrom <= day && (price.validTo === null || day < price.validTo))

export function toSalesContractRecord(contract: SalesContract, context: MappingContext): RecordFields {
  const project = referenced(context, "project", contract.projectId)
  const buyer = nameVia(context, CUSTOMER_PREFIX, contract.customerId)
  const grade = nameVia(context, GRADE_PREFIX, contract.gradeId)
  const projectRecord = context.resolve.byServerId(contract.projectId)
  const today = todayIn(context, projectRecord === undefined ? undefined : typed(projectRecord, "timezone"))
  const current = priceOn(contract.prices, today) ?? contract.prices.at(-1)
  const first = contract.prices[0]
  const period = contract.validTo === null ? `From ${contract.validFrom}` : `${contract.validFrom} to ${lastDayIn(contract.validTo)}`
  return {
    name: salesContractLabel(contract.number),
    context: `${buyer} · ${grade}`,
    status: SALES_CONTRACT_STATUS_LABELS[contract.status],
    value: current === undefined ? "—" : `${formatMinor(current.pricePerTonneMinor, contract.currency)}/t`,
    description: contract.status === "cancelled" ? `Cancelled: ${contract.cancelReason ?? ""}` : (contract.terms ?? ""),
    facts: {
      Buyer: buyer,
      Grade: grade,
      Quantity: kilograms(contract.quantityKg),
      Period: period,
      Prices: contract.prices.map((price) => priceLine(price, contract.currency)).join("; "),
      ...(contract.reference === null ? {} : { Reference: contract.reference }),
      Currency: contract.currency,
      ...(project.name === undefined ? {} : { Project: project.name }),
    },
    related: [buyer, grade],
    allowedTransitions: [],
    projectIds: [project.webId],
    recordKind: SALES_CONTRACT_RECORD_KIND,
    submittedValues: {
      projectId: project.webId,
      customerId: webIdVia(context, CUSTOMER_PREFIX, contract.customerId),
      gradeId: webIdVia(context, GRADE_PREFIX, contract.gradeId),
      quantityKg: String(contract.quantityKg),
      validFrom: contract.validFrom,
      lastDay: contract.validTo === null ? "" : lastDayIn(contract.validTo),
      // The first price, which the create typed; a later one is a change from its day.
      price: first === undefined ? "" : majorOf(first.pricePerTonneMinor, contract.currency),
      currency: contract.currency,
      reference: contract.reference ?? "",
      terms: contract.terms ?? "",
      status: contract.status,
    },
  }
}

/** The project's currency, which every price of a contract is in; the record's where it was read with one. */
function currencyOf(record: Pick<BusinessRecord, "submittedValues" | "projectIds">, context: MappingContext): string {
  const known = typed(record, "currency")
  if (known !== undefined) return known
  const webId = typed(record, "projectId") ?? record.projectIds?.[0]
  const serverId = webId === undefined ? undefined : context.resolve.serverIdOf(webId)
  const project = serverId === undefined ? undefined : context.resolve.byServerId(serverId)
  return (project === undefined ? undefined : typed(project, "currency")) ?? "DKK"
}

/** The last day in force a person typed, as the wire's first day out: null for blank, a refusal for no date. */
function validToOf(record: Pick<BusinessRecord, "submittedValues">): string | null | LocalRefusal {
  const last = typed(record, "lastDay")
  if (last === undefined) return null
  return DAY.test(last) ? firstDayOut(last) : refusal("lastDay", "Give the last day as a date, or leave it blank")
}

export const salesContractAdapter: ResourceAdapter<SalesContract> = {
  prefix: SALES_CONTRACT_PREFIX,
  auditTable: "sales_contract",
  // The generic create mints `<module>-<kind>-<now>`: the row is ours by its kind until the server answers.
  owns: ofKind(SALES_CONTRACT_PREFIX, [SALES_CONTRACT_RECORD_KIND]),
  // The New sales contract form's labels, by its field ids and the wire's paths (`validTo` is its last day, `pricePerTonneMinor` its price).
  labels: {
    projectId: "Project",
    customerId: "Buyer",
    gradeId: "Grade",
    quantityKg: "Quantity",
    reference: "Buyer's reference",
    terms: "Terms",
    price: "Price per tonne",
    pricePerTonneMinor: "Price per tonne",
    validFrom: "First day in force",
    lastDay: "Last day in force",
    validTo: "Last day in force",
  },
  // A contract's status moves by its cancel alone.
  statuses: undefined,
  list: (client) => listAll<SalesContract>(client, "/sales-contracts"),
  read: (client, serverId) => get<SalesContract>(client, `/sales-contracts/${serverId}`),
  toRecord: toSalesContractRecord,
  toCreateBody: (record, context) => {
    const projectId = projectServerIdOf(record, context)
    if (isLocalRefusal(projectId)) return projectId
    const customerId = typedReference(record, "customerId", CUSTOMER_PREFIX, context, PICK_A_BUYER) ?? refusal("customerId", PICK_A_BUYER)
    if (isLocalRefusal(customerId)) return customerId
    const gradeId = typedReference(record, "gradeId", GRADE_PREFIX, context, PICK_A_GRADE) ?? refusal("gradeId", PICK_A_GRADE)
    if (isLocalRefusal(gradeId)) return gradeId
    const quantityKg = wholeKilograms(typed(record, "quantityKg"))
    if (quantityKg === undefined) return refusal("quantityKg", GIVE_THE_QUANTITY)
    const validFrom = typed(record, "validFrom")
    if (validFrom === undefined || !DAY.test(validFrom)) return refusal("validFrom", GIVE_THE_FIRST_DAY)
    const validTo = validToOf(record)
    if (isLocalRefusal(validTo)) return validTo
    const currency = currencyOf(record, context)
    const pricePerTonneMinor = minorOf(typed(record, "price") ?? "", currency)
    if (Number.isNaN(pricePerTonneMinor) || pricePerTonneMinor < 0) return refusal("price", priceRefusal(currency))
    const reference = typed(record, "reference")
    const terms = typed(record, "terms")
    return {
      projectId,
      customerId,
      gradeId,
      quantityKg,
      pricePerTonneMinor,
      validFrom,
      ...(validTo === null ? {} : { validTo }),
      ...(reference === undefined ? {} : { reference }),
      ...(terms === undefined ? {} : { terms }),
    }
  },
  toPatchBody: (before, after) => {
    if (projectMoved(before, after)) return refusal("projectId", CONTRACT_SET_ONCE)
    for (const key of ["customerId", "gradeId", "validFrom"]) {
      if (typed(before, key) !== typed(after, key)) return refusal(key, CONTRACT_SET_ONCE)
    }
    if (typed(before, "price") !== typed(after, "price")) return refusal("price", PRICE_BY_CHANGE)
    if (wholeKilograms(typed(after, "quantityKg")) === undefined) return refusal("quantityKg", GIVE_THE_QUANTITY)
    const validTo = validToOf(after)
    if (isLocalRefusal(validTo)) return validTo
    return patchOf(before, after, (record) => ({
      quantityKg: wholeKilograms(typed(record, "quantityKg")),
      reference: typed(record, "reference") ?? null,
      terms: typed(record, "terms") ?? null,
      validTo: isLocalRefusal(validToOf(record)) ? undefined : (validToOf(record) as string | null),
    }))
  },
  create: (client, body) => create<SalesContract>(client, "/sales-contracts", body).then((created) => created.body),
  update: (client, serverId, body) => patch<SalesContract>(client, `/sales-contracts/${serverId}`, body),
  commands: {
    [CHANGE_PRICE]: commandOf({
      toBody: (input: CommandInput, record) => {
        const validFrom = said(input, "validFrom")
        if (validFrom === undefined || !DAY.test(validFrom)) return refusal("validFrom", "Give the day the price changes from")
        const currency = typed(record, "currency") ?? "DKK"
        const pricePerTonneMinor = minorOf(said(input, "price") ?? "", currency)
        if (Number.isNaN(pricePerTonneMinor) || pricePerTonneMinor < 0) return refusal("price", priceRefusal(currency))
        return { validFrom, pricePerTonneMinor }
      },
      run: (client, serverId, body) => command<SalesContract>(client, `/sales-contracts/${serverId}/prices`, body),
      refused: (record) => `${record.name}'s price was not changed`,
      // Change price's labels, by its field ids and the wire's paths.
      labels: { validFrom: "From", price: "Price per tonne", pricePerTonneMinor: "Price per tonne" },
    }),
    [CANCEL_CONTRACT]: {
      toBody: (input) => {
        const reason = said(input, "reason")
        return reason === undefined ? refusal("reason", "Say why the contract is cancelled") : { reason }
      },
      run: (client, serverId, body) => command<SalesContract>(client, `/sales-contracts/${serverId}/cancel`, body),
      refused: (record) => `${record.name} was not cancelled`,
    },
  },
}

/** Commercial › Sales contracts: read after the customers and the master data its contracts name. */
export const salesContractsModule = { ...SALES_CONTRACTS_MODULE, resources: [salesContractAdapter] } satisfies ServerModule
