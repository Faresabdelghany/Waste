// What a project's Kind, Timezone, Currency and Language are chosen from
// (Settings › Company & projects). The wire takes any kind, zone, currency or
// language of its shape, so a value a project holds already that no list names
// is offered beside them (`choicesWith`) and never lost by an edit.
export type Choice = { value: string; label: string }

export const PROJECT_KINDS = ["Municipality", "Business unit", "Contract", "Region"] as const

/** The ISO 4217 currencies in circulation, by code: the runtime's own list holds withdrawn ones too. */
const CURRENCY_CODES: readonly string[] = (
  "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC " +
  "CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR " +
  "ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK " +
  "MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE " +
  "SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER " +
  "ZAR ZMW"
).split(" ")

const LANGUAGE_TAGS: readonly string[] = (
  "ar bg bn bs ca cs cy da de el en es et eu fa fi fr ga gl he hi hr hu hy id is it ja ka kk ko lt lv mk ms mt nb nl nn pl pt " +
  "ro ru sk sl sq sr sv sw th tr uk ur uz vi zh"
).split(" ")

const byLabel = (a: Choice, b: Choice) => a.label.localeCompare(b.label)

/** The English name of a code, or the code where the runtime has none. */
function nameOf(type: "currency" | "language", code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type }).of(code) ?? code
  } catch {
    return code
  }
}

/** The IANA zones the runtime knows. */
export function timezoneChoices(): Choice[] {
  try {
    return Intl.supportedValuesOf("timeZone").map((zone) => ({ value: zone, label: zone }))
  } catch {
    return []
  }
}

export const kindChoices = (): Choice[] => PROJECT_KINDS.map((kind) => ({ value: kind, label: kind }))
export const currencyChoices = (): Choice[] => CURRENCY_CODES.map((code) => ({ value: code, label: `${code} · ${nameOf("currency", code)}` }))
export const languageChoices = (): Choice[] => LANGUAGE_TAGS.map((tag) => ({ value: tag, label: nameOf("language", tag) })).sort(byLabel)

/** `choices`, led by the value a record holds that they do not name. */
export function choicesWith(choices: readonly Choice[], held: string, labelOf: (value: string) => string = (value) => value): readonly Choice[] {
  return held === "" || choices.some((choice) => choice.value === held) ? choices : [{ value: held, label: labelOf(held) }, ...choices]
}
