// The coded fields on the wire, each held to the domain's shape
// (@waste/domain/codes): a country, a language and a timezone.
import { COUNTRY_PATTERN, COUNTRY_SHAPE, LANGUAGE_PATTERN, LANGUAGE_SHAPE, TIMEZONE_PATTERN, TIMEZONE_SHAPE, TIMEZONE_UNKNOWN, isKnownTimezone } from "@waste/domain/codes"
import * as z from "zod"

/** ISO 3166-1 alpha-2, uppercase (`DK`). */
export const Country = z.string().regex(new RegExp(COUNTRY_PATTERN), COUNTRY_SHAPE)

/** A BCP 47 language tag by shape (`da`, `en-GB`, `zh-Hans-CN`). */
export const Language = z.string().regex(new RegExp(LANGUAGE_PATTERN), LANGUAGE_SHAPE)

/** An IANA timezone name by shape (`Europe/Copenhagen`, `Etc/GMT+2`), or `UTC`. */
export const Timezone = z.string().regex(new RegExp(TIMEZONE_PATTERN), TIMEZONE_SHAPE)

/** A timezone on a write: of the shape, and a zone Intl knows (`isKnownTimezone`), since every read of the project's clock goes through Intl. A read keeps what is stored. */
// The zone is asked only of a name of the shape (`abort`), so a field is refused once, by the one sentence that fits.
export const KnownTimezone = z.string().regex(new RegExp(TIMEZONE_PATTERN), { error: TIMEZONE_SHAPE, abort: true }).refine(isKnownTimezone, TIMEZONE_UNKNOWN)
