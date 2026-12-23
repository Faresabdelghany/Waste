// The formats a text field is held to as it is typed (#728): what the
// adapters would refuse after Submit — a ticket's point that is no
// "lat, lng", operating hours that are not two times — said at the field
// instead, in the same sentence. The adapters read the same rules from
// here, so the field and the write cannot disagree.
import { CURRENCY_PATTERN, CURRENCY_SHAPE, PHONE_PATTERN, PHONE_SHAPE } from "@waste/domain/codes"
import { BOTH_HOURS_OR_NEITHER } from "@waste/domain/resources/places"

import { A_POINT, pointFromText } from "./ticket-location"

/** The formats a field may name (`BusinessFormField.format`). */
export type FieldFormat = "point" | "hours" | "phone" | "currency"

/** What a currency of another shape is told: checked by shape, as the contracts check it (#747), never against a list. */
export const A_CURRENCY = `A currency is ${CURRENCY_SHAPE}`

const CURRENCY = new RegExp(CURRENCY_PATTERN)

/** Why a currency code will not be taken, or undefined where it is ISO 4217's shape. */
export const currencyRefusal = (text: string): string | undefined => (CURRENCY.test(text.trim()) ? undefined : A_CURRENCY)

/** What operating hours that are not two times are told. */
export const TWO_TIMES_OR_NOTHING = "Give the opening and the closing time as HH:MM, such as 05:00–22:00, or leave the hours out"

/** The API keeps one opening and one closing time for every day, so a text naming days is refused rather than cut to its times. */
export const HOURS_EVERY_DAY = "The hours are one opening and one closing time, the same every day, such as 05:00–22:00: leave out days such as Mon–Fri"

/** What a phone of another shape is told: the contract's shape (`@waste/domain/codes`), which the API refuses a write by (#749). */
export const A_PHONE = `Give ${PHONE_SHAPE}`
const PHONE = new RegExp(PHONE_PATTERN)

const TIME = /\b(\d{1,2}):(\d{2})\b/g

/** The `HH:MM` times a text carries, in order, each padded to two hour digits. */
export const timesIn = (text: string): string[] => [...text.matchAll(TIME)].map((match) => `${match[1].padStart(2, "0")}:${match[2]}`)

/**
 * Why operating hours will not read, or undefined where they do: two times,
 * opening then closing, and nothing else but a dash between them; one time is
 * the contract's own refusal, any other count the adapter's, and days around
 * the times ("Mon–Fri 05:00–22:00") are refused rather than dropped.
 */
export function hoursRefusal(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed === "") return undefined
  const count = timesIn(trimmed).length
  if (count === 1) return BOTH_HOURS_OR_NEITHER
  if (count !== 2) return TWO_TIMES_OR_NOTHING
  if (trimmed.replace(TIME, "").replace(/[\s\-–—]/g, "") !== "") return HOURS_EVERY_DAY
  // A closing time before the opening one is an overnight window, which the API keeps; a time past 23:59 is none.
  return timesIn(trimmed).every(isTimeOfDay) ? undefined : TIMES_OF_DAY
}

/** What operating hours with a time no clock shows (25:00, 12:75) are told. */
export const TIMES_OF_DAY = "Each time is a time of day, from 00:00 to 23:59, such as 05:00–22:00"

const isTimeOfDay = (time: string): boolean => Number(time.slice(0, 2)) <= 23 && Number(time.slice(3, 5)) <= 59

/** Why a field's text breaks its format, or undefined where it holds; a blank holds every format, which `required` judges. */
export function formatRefusal(format: FieldFormat, text: string): string | undefined {
  if (text.trim() === "") return undefined
  switch (format) {
    case "point":
      return pointFromText(text) === undefined ? A_POINT : undefined
    case "hours":
      return hoursRefusal(text)
    case "phone":
      return PHONE.test(text.trim()) ? undefined : A_PHONE
    case "currency":
      return currencyRefusal(text)
  }
}

/** Why a number has more decimals than the field takes ("18.505" for money in øre), or undefined; a comma is a decimal mark, as a person in Denmark types it. */
export function decimalsRefusal(text: string, decimals: number): string | undefined {
  const fraction = /^[^.,]*[.,](\d+)$/.exec(text.trim())?.[1]
  if (fraction === undefined || fraction.length <= decimals) return undefined
  return decimals === 0 ? "Give a whole number." : `Give at most ${decimals} decimal${decimals === 1 ? "" : "s"}.`
}
