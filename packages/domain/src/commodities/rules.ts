// Commodity sales at a sorting facility (M25 of #293, #413, row 28.6), part a:
// the Grade, the Bale and the Sales Contract.
//
// A sorting facility is a Transfer Station (M17): an Unloading Station that
// holds what is tipped there. Its loose material is read by project and
// fraction, as M17 reads it, and a Bale is made from it: so many kilograms of
// one Grade pressed at the station for a project. A Grade names the one waste
// fraction it is sorted from, so a bale's kilograms leave the station's loose
// stock of that fraction the moment the bale is made (`baledKg` in M17's
// reading) and join the station's Commodity Stock, the bales standing there.
// The material is counted once: loose, or in a bale. A bale voided stops
// counting on both sides, its kilograms back in the loose stock; a bale that
// is shipped (part b) leaves the commodity stock and stays out of the loose.
// Like M17's reading, the loose stock may read below zero, since the weighings
// at either end are evidence and not a balance the API holds.
//
// A Sales Contract sells a Grade to a buyer, a Customer, over a period: so many
// kilograms at a price per tonne in its project's currency. Its price is a
// chain of effective-dated rows that together cover the contract's period
// exactly (ADR-0005): the first from the contract's first day, each next one
// starting where the one before is cut, the last ending with the contract. A
// price changes from a day by cutting the row in force on it, never by
// rewriting a row; a contract's end moved carries its last price's end with it.
import type { Transition } from "../machine"
import { periodOn, type Period, type PeriodStanding } from "../periods"
import type { BaleStatus, SalesContractStatus } from "./vocabulary"

/** What a facility that holds nothing is told: only a transfer station sorts and bales. */
export const notASortingFacility = (name: string): string => `${name} is not a transfer station; bales are made only where material is held`

/** A voided bale, asked to change. */
export const BALE_VOIDED = "The bale is voided and does not change"

/** A bale's one command in part a: void it, saying why. Voiding a voided bale is done already. */
export function baleVoid(status: BaleStatus): Transition<BaleStatus> {
  return status === "voided" ? { kind: "stay" } : { kind: "move", to: "voided" }
}

/** A grade retired, named afresh on a bale or a contract. */
export const gradeRetired = (name: string): string => `The grade ${name} is retired; bales and contracts name an active grade`

/** A contract cancelled, asked to change. */
export const CONTRACT_CANCELLED = "The contract is cancelled and does not change"

/** A contract's one command in part a: cancel it, saying why. Cancelling a cancelled contract is done already. */
export function contractCancel(status: SalesContractStatus): Transition<SalesContractStatus> {
  return status === "cancelled" ? { kind: "stay" } : { kind: "move", to: "cancelled" }
}

/** How a contract stands on a day: cancelled, or its period read against the day. */
export function salesContractStanding(contract: Period & { status: SalesContractStatus }, day: string): "cancelled" | PeriodStanding {
  return contract.status === "cancelled" ? "cancelled" : periodOn(contract, day)
}

/** A price row of a contract: its id and its period. */
export type PricePeriod = Period & { id: string }

/** A price from a day outside the contract's period, told at `validFrom`. */
export const PRICE_OUTSIDE_CONTRACT = "A price runs inside its contract's period: give a day from the contract's first day and before its end"
/** A price from a day on or before which a later price already starts. */
export const laterPriceSet = (from: string): string => `A price from ${from} is already set; a price changes only from a day after the last change`
/** A contract's end moved to or before the day its last price starts. */
export const priceStartsAfterEnd = (from: string): string => `A price of the contract starts on ${from}; the contract ends after its last price starts`

/** What a price from a day does to the chain: refused, or the row in force cut at the day and a new row from it to that row's end. */
export type PriceChange =
  | { kind: "refuse"; status: 400 | 409; sentence: string }
  | { kind: "change"; cut: { id: string; validTo: string } | null; added: Period }

/**
 * A price from `day`: the row in force on the day is cut there, and the new
 * row runs from the day to where the cut row ran. Only the latest row may be
 * cut, so the chain is changed at its end and never rewritten in its middle:
 * a row starting on or after the day is a change already made, and refused.
 */
export function priceFrom(contract: Period, prices: readonly PricePeriod[], day: string): PriceChange {
  if (day < contract.validFrom || (contract.validTo !== null && day >= contract.validTo)) return { kind: "refuse", status: 400, sentence: PRICE_OUTSIDE_CONTRACT }
  const later = prices.filter((price) => price.validFrom >= day).sort((a, b) => a.validFrom.localeCompare(b.validFrom))[0]
  if (later !== undefined) return { kind: "refuse", status: 409, sentence: laterPriceSet(later.validFrom) }
  const inForce = prices.find((price) => price.validFrom < day && (price.validTo === null || day < price.validTo))
  if (inForce === undefined) return { kind: "change", cut: null, added: { validFrom: day, validTo: contract.validTo } }
  return { kind: "change", cut: { id: inForce.id, validTo: day }, added: { validFrom: day, validTo: inForce.validTo } }
}

/** A contract's end moved: its last price ends with it, or the move is refused where that price would start on or after the new end. */
export function lastPriceEnds(prices: readonly PricePeriod[], validTo: string | null): { kind: "refuse"; sentence: string } | { kind: "move"; id: string; validTo: string | null } | { kind: "none" } {
  const last = [...prices].sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0]
  if (last === undefined) return { kind: "none" }
  if (validTo !== null && last.validFrom >= validTo) return { kind: "refuse", sentence: priceStartsAfterEnd(last.validFrom) }
  return { kind: "move", id: last.id, validTo }
}

/** The price in force on a day, of a chain that covers its contract. */
export function priceOn<Price extends PricePeriod>(prices: readonly Price[], day: string): Price | undefined {
  return prices.find((price) => price.validFrom <= day && (price.validTo === null || day < price.validTo))
}
