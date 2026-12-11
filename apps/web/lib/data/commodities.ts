// Commodity sales at a sorting facility (M25 of #293, #413), part a: the
// words and forms the office reads Bales and Sales Contracts in, beside their
// adapters (lib/api/records/bales.ts, sales-contracts.ts). A Grade is a kind
// of Master data (`commodity-grade`, lib/data/master-data-kinds.ts). Both
// modules are on the API only, so neither has fixture records. The statuses
// and the commands each status offers are the domain's
// (@waste/domain/commodities/rules); the sentences a person reads for them
// are here.
import { baleVoid, contractCancel } from "@waste/domain/commodities/rules"
import type { BaleStatus, SalesContractStatus } from "@waste/domain/commodities/vocabulary"

import type { BusinessRecord } from "@/lib/data/business-modules"
import { moduleAt } from "@/lib/modules/keys"
import type { BusinessFormSchema } from "@/lib/data/business-form-types"

export const BALES_MODULE = moduleAt("resources.bales")
export const SALES_CONTRACTS_MODULE = moduleAt("commercial.sales-contracts")

export const BALE_PREFIX = "bale"
export const SALES_CONTRACT_PREFIX = "sales-contract"
export const BALE_RECORD_KIND = "Bale"
export const SALES_CONTRACT_RECORD_KIND = "Sales contract"

/** A bale's station field: a transfer station alone, since bales are pressed only where material is held. */
export const BALE_STATION_FIELD = "transferStationId"
export const NO_TRANSFER_STATION = "No transfer station in this project"
export const TRANSFER_STATION_WHERE = "Only a transfer station is offered: an unloading station with Transfer station ticked under Assets & Inventory › Depots & Unloading."

export const BALE_STATUS_LABELS: Readonly<Record<BaleStatus, string>> = { "in-stock": "In stock", voided: "Voided" }
export const SALES_CONTRACT_STATUS_LABELS: Readonly<Record<SalesContractStatus, string>> = { open: "Open", cancelled: "Cancelled" }

/** The commands a bale's details offer, by the names its adapter sends. */
export const VOID_BALE = "void"
/** The commands a contract's details offer. */
export const CHANGE_PRICE = "change-price"
export const CANCEL_CONTRACT = "cancel"

/** A bale in stock offers Void; a voided one nothing. */
export const baleCommandsOffered = (status: BaleStatus): string[] => (baleVoid(status).kind === "move" ? [VOID_BALE] : [])

/** An open contract offers a price change and Cancel; a cancelled one nothing. */
export const contractCommandsOffered = (status: SalesContractStatus): string[] => (contractCancel(status).kind === "move" ? [CHANGE_PRICE, CANCEL_CONTRACT] : [])

export const VOID_BALE_FORM: BusinessFormSchema = {
  key: "resources.bales",
  mode: "action",
  recordKind: BALE_RECORD_KIND,
  title: "Void bale",
  description: "A bale that should never have been — pressed on the wrong grade, counted twice. Its kilograms go back to the station's loose stock; the bale and its number stay.",
  submitLabel: "Void bale",
  sections: [{ id: "void", title: "Void bale", fields: [{ id: "reason", label: "Why", type: "textarea", required: true }] }],
  execution: { kind: "append-event", completionMessage: "Bale voided." },
}

export const CHANGE_PRICE_FORM: BusinessFormSchema = {
  key: "commercial.sales-contracts",
  mode: "action",
  recordKind: SALES_CONTRACT_RECORD_KIND,
  title: "Change price",
  description: "The price per tonne from a day inside the contract: the price in force ends there. A price changes only after the last change.",
  submitLabel: "Change price",
  sections: [
    {
      id: "price",
      title: "Change price",
      fields: [
        { id: "validFrom", label: "From", type: "date", required: true },
        { id: "price", label: "Price per tonne", type: "text", required: true, placeholder: "850.00", description: "In the contract's currency." },
      ],
    },
  ],
  execution: { kind: "append-event", completionMessage: "Price changed." },
}

export const CANCEL_CONTRACT_FORM: BusinessFormSchema = {
  key: "commercial.sales-contracts",
  mode: "action",
  recordKind: SALES_CONTRACT_RECORD_KIND,
  title: "Cancel contract",
  description: "A contract that should never have been. One that ends early has its last day moved instead. A cancelled contract does not change.",
  submitLabel: "Cancel contract",
  sections: [{ id: "cancel", title: "Cancel contract", fields: [{ id: "reason", label: "Why", type: "textarea", required: true }] }],
  execution: { kind: "append-event", completionMessage: "Contract cancelled." },
}

/** Whole kilograms a person typed, or undefined for anything else. */
export function wholeKilograms(text: string | undefined): number | undefined {
  if (text === undefined || !/^\d+$/.test(text.trim())) return undefined
  const kg = Number(text.trim())
  return Number.isSafeInteger(kg) && kg >= 1 && kg <= 2_147_483_647 ? kg : undefined
}

/** What a bale's or a contract's command toast adds: its new status where the command moved it (Void), nothing where it stays (Change price keeps a contract open). */
export function commandMovedSentence(before: Pick<BusinessRecord, "status">, after: Pick<BusinessRecord, "name" | "status">): string | undefined {
  return after.status === before.status ? undefined : `${after.name} is now ${after.status.toLowerCase()}.`
}
