/** How the records join several values in one string, as data: never shown as it is. */
export const PART_SEPARATOR = " · "

/** The values of a joined string, in order, without blanks. */
export function partsOf(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(PART_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean)
}
