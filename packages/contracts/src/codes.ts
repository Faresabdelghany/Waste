// The coded fields on the wire, each held to the domain's shape
// (@waste/domain/codes): a country, a currency, a language, a timezone, and
// on a write a phone number. A module of their own, so a money module reads the currency without reading
// the organisation's.
import { COUNTRY_PATTERN, COUNTRY_SHAPE, CURRENCY_PATTERN, CURRENCY_SHAPE, LANGUAGE_PATTERN, LANGUAGE_SHAPE, PHONE_PATTERN, PHONE_SHAPE, TIMEZONE_PATTERN, TIMEZONE_SHAPE, TIMEZONE_UNKNOWN, isKnownTimezone } from "@waste/domain/codes"
import * as z from "zod"

/** ISO 3166-1 alpha-2, uppercase (`DK`). */
export const Country = z.string().regex(new RegExp(COUNTRY_PATTERN), COUNTRY_SHAPE)

/** ISO 4217, uppercase (`DKK`). A project prices in one, and an Agreement is billed in one. */
export const Currency = z.string().regex(new RegExp(CURRENCY_PATTERN), CURRENCY_SHAPE)

/** A BCP 47 language tag by shape (`da`, `en-GB`, `zh-Hans-CN`). */
export const Language = z.string().regex(new RegExp(LANGUAGE_PATTERN), LANGUAGE_SHAPE)

/** An IANA timezone name by shape (`Europe/Copenhagen`, `Etc/GMT+2`), or `UTC`. */
export const Timezone = z.string().regex(new RegExp(TIMEZONE_PATTERN), TIMEZONE_SHAPE)

/** A timezone on a write: of the shape, and a zone Intl knows (`isKnownTimezone`), since every read of the project's clock goes through Intl. A read keeps what is stored. */
// The zone is asked only of a name of the shape (`abort`), so a field is refused once, by the one sentence that fits.
export const KnownTimezone = z.string().regex(new RegExp(TIMEZONE_PATTERN), { error: TIMEZONE_SHAPE, abort: true }).refine(isKnownTimezone, TIMEZONE_UNKNOWN)

/** A phone number by shape (`+45 33 11 22 33`), held on a write; a read keeps what is stored, since rows written before the shape was held stand. */
export const Phone = z.string().regex(new RegExp(PHONE_PATTERN), PHONE_SHAPE)
