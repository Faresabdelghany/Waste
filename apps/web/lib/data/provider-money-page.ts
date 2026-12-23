// A Service Provider's own Prices & settlements page (the provider's side of
// `commercial.service-provider-prices` and `commercial.settlements`): what it
// is paid per unit under its awards, and the settlements the company
// calculates and closes for it. Read-only: the company sets the prices and
// settles, so nothing here writes. The rows are the API's provider-facing
// reads — `GET /service-provider-prices/standings`, each price already named
// and read on its project's day, and `GET /settlements` with `GET
// /settlements/:id/work` — fenced to the account's own provider by the API.
// This module is the page's wording and order, kept apart from the component
// so it is tested without a browser.
import type { ServiceProviderPriceStanding } from "@waste/contracts/service-provider-prices"
import type { ServiceArea, ServiceAreaAssignment } from "@waste/contracts/service-areas"
import type { Settlement, SettlementWorkLine } from "@waste/contracts/settlements"
import { lastDayIn, type PeriodStanding } from "@waste/domain/periods"

import { formatMinor } from "@/lib/commercial/money"
import { UNIT_SUFFIX } from "@/lib/data/commercial"
import { statusLabel } from "@/lib/records/fields"

/** The page's sections of prices, in the order shown: the one in force today first, then what is coming, then what has ended. */
export const PRICE_GROUPS: readonly { standing: PeriodStanding; title: string; empty: string }[] = [
  { standing: "in-force", title: "In force today", empty: "No price is in force today." },
  { standing: "upcoming", title: "Upcoming", empty: "No price starts later." },
  { standing: "ended", title: "Ended", empty: "No price has ended." },
]

/** A period as the office's pages read it: its first day and its last day in force, or open. */
export const periodLabel = (validFrom: string, validTo: string | null): string => `${validFrom} – ${validTo === null ? "open" : lastDayIn(validTo)}`

/** The prices of one standing, the newest start first and then by product. */
export function pricesStanding(prices: readonly ServiceProviderPriceStanding[], standing: PeriodStanding): ServiceProviderPriceStanding[] {
  return prices.filter((price) => price.standing === standing).sort((x, y) => y.validFrom.localeCompare(x.validFrom) || x.productName.localeCompare(y.productName))
}

/** A price's fee per its product's unit: `85,50 kr./pickup`. */
export const feeLabel = (price: Pick<ServiceProviderPriceStanding, "unitPriceMinor" | "currency" | "productUnit">): string => `${formatMinor(price.unitPriceMinor, price.currency)}${UNIT_SUFFIX[price.productUnit]}`

/** What made a fee: its indexation (`CPI +5 % on the current fee`), or the bid it started at. */
export function feeOrigin(price: Pick<ServiceProviderPriceStanding, "indexLabel" | "indexBasisPoints" | "indexBase" | "bidMinor" | "currency">): string {
  if (price.indexLabel === null || price.indexBasisPoints === null) return `Bid ${formatMinor(price.bidMinor, price.currency)}`
  const percent = price.indexBasisPoints / 100
  return `${price.indexLabel} ${percent > 0 ? "+" : ""}${percent.toLocaleString("en-GB")} % on the ${price.indexBase === "current-fee" ? "current fee" : "bid"} · bid ${formatMinor(price.bidMinor, price.currency)}`
}

/** The awards an account reads, by assignment: the area's code and name as a row names it, `CA-Ø-2 · Østerbro 2`. */
export function awardNames(assignments: readonly Pick<ServiceAreaAssignment, "id" | "serviceAreaId">[], areas: readonly Pick<ServiceArea, "id" | "code" | "name">[]): ReadonlyMap<string, string> {
  const area = new Map(areas.map((row) => [row.id, `${row.code} · ${row.name}`]))
  return new Map(assignments.flatMap((row) => {
    const name = area.get(row.serviceAreaId)
    return name === undefined ? [] : [[row.id, name] as const]
  }))
}

/** The settlements, the latest period first. */
export const settlementsLatestFirst = <Row extends Pick<Settlement, "validFrom" | "id">>(rows: readonly Row[]): Row[] => [...rows].sort((x, y) => y.validFrom.localeCompare(x.validFrom) || y.id.localeCompare(x.id))

/** A settlement's status as its vocabulary has it: Open, Calculated, Closed. */
export const settlementStatusLabel = (settlement: Pick<Settlement, "status">): string => statusLabel(settlement.status)

/** What a settlement's status tells its provider: whether its lines may still change. */
export function settlementStanding(settlement: Pick<Settlement, "status">): string {
  if (settlement.status === "closed") return "Closed: its lines stand still and its statement is issued."
  if (settlement.status === "calculated") return "Calculated: the company may calculate it again until it closes it."
  return "Open: not calculated yet."
}

/** What a line of work pays for: the product, a reversal and a weight charge marked. */
export function workLabel(line: Pick<SettlementWorkLine, "productName" | "reversal" | "weightKg">): string {
  const what = line.productName ?? "—"
  const weight = line.weightKg === null ? "" : ` · ${line.weightKg.toLocaleString("en-GB")} kg`
  return `${line.reversal ? "Reversal of " : ""}${what}${weight}`
}

/** An amount of a line, or why it has none: no provider price covered its product on its day. */
export const lineAmount = (minor: number | null, currency: string): string => (minor === null ? "No price on its day" : formatMinor(minor, currency))
