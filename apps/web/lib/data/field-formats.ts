// The formats a text field is held to as it is typed (#728): what the
// adapters would refuse after Submit — a ticket's point that is no
// "lat, lng", operating hours that are not two times — said at the field
// instead, in the same sentence. The adapters read the same rules from
// here, so the field and the write cannot disagree.
import { BOTH_HOURS_OR_NEITHER } from "@waste/domain/resources/places"

import { A_POINT, pointFromText } from "./ticket-location"

/** The formats a field may name (`BusinessFormField.format`). */
export type FieldFormat = "point" | "hours"

/** What operating hours that are not two times are told. */
export const TWO_TIMES_OR_NOTHING = "Give the opening and the closing time as HH:MM, such as 05:00–22:00, or leave the hours out"

const TIME = /\b(\d{1,2}):(\d{2})\b/g

/** The `HH:MM` times a text carries, in order, each padded to two hour digits. */
export const timesIn = (text: string): string[] => [...text.matchAll(TIME)].map((match) => `${match[1].padStart(2, "0")}:${match[2]}`)

/**
 * Why operating hours will not read, or undefined where they do: two times,
 * opening then closing, whatever else the text says; one time is the
 * contract's own refusal, and any other count the adapter's.
 */
export function hoursRefusal(text: string): string | undefined {
  if (text.trim() === "") return undefined
  const count = timesIn(text).length
  if (count === 2) return undefined
  return count === 1 ? BOTH_HOURS_OR_NEITHER : TWO_TIMES_OR_NOTHING
}

/** Why a field's text breaks its format, or undefined where it holds; a blank holds every format, which `required` judges. */
export function formatRefusal(format: FieldFormat, text: string): string | undefined {
  if (text.trim() === "") return undefined
  switch (format) {
    case "point":
      return pointFromText(text) === undefined ? A_POINT : undefined
    case "hours":
      return hoursRefusal(text)
  }
}

/** Why a number has more decimals than the field takes ("18.505" for money in øre), or undefined; a comma is a decimal mark, as a person in Denmark types it. */
export function decimalsRefusal(text: string, decimals: number): string | undefined {
  const fraction = /^[^.,]*[.,](\d+)$/.exec(text.trim())?.[1]
  if (fraction === undefined || fraction.length <= decimals) return undefined
  return decimals === 0 ? "Give a whole number." : `Give at most ${decimals} decimal${decimals === 1 ? "" : "s"}.`
}
