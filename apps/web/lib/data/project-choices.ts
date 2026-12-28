// What a project's Kind, Timezone and Language are chosen from
// (Settings › Company & projects). The wire takes any kind, zone or language
// of its shape, so a value a project holds already that no list names
// is offered beside them (`choicesWith`) and never lost by an edit.
export type Choice = { value: string; label: string }

export const PROJECT_KINDS = ["Municipality", "Business unit", "Contract", "Region"] as const

const LANGUAGE_TAGS: readonly string[] = (
  "ar bg bn bs ca cs cy da de el en es et eu fa fi fr ga gl he hi hr hu hy id is it ja ka kk ko lt lv mk ms mt nb nl nn pl pt " +
  "ro ru sk sl sq sr sv sw th tr uk ur uz vi zh"
).split(" ")

const byLabel = (a: Choice, b: Choice) => a.label.localeCompare(b.label)

/** The English name of a language tag, or the tag where the runtime has none. */
function languageNameOf(tag: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag
  } catch {
    return tag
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
export const languageChoices = (): Choice[] => LANGUAGE_TAGS.map((tag) => ({ value: tag, label: languageNameOf(tag) })).sort(byLabel)

/** `choices`, led by the value a record holds that they do not name. */
export function choicesWith(choices: readonly Choice[], held: string, labelOf: (value: string) => string = (value) => value): readonly Choice[] {
  return held === "" || choices.some((choice) => choice.value === held) ? choices : [{ value: held, label: labelOf(held) }, ...choices]
}
