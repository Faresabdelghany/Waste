import { Fragment } from "react"

import { cn } from "@/lib/utils"

/** How the records join several values in one string, as data: never shown as it is. */
export const PART_SEPARATOR = " · "

/** The values of a joined string, in order, without blanks. */
export function partsOf(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(PART_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean)
}

/**
 * Several values on one line, set apart by space rather than a separator
 * character. Give `value`, a string the records joined with " · ", or
 * `items`, the values themselves. Each value is its own span, and a real
 * space stands between two, so the line copies and reads aloud as words
 * and still truncates as one line of text.
 */
export function Parts({
  value,
  items,
  className,
  partClassName,
}: {
  value?: string | null
  items?: ReadonlyArray<string | number | null | undefined | false>
  className?: string
  /** Classes for every value but the first, to quieten the rest of the line. */
  partClassName?: string
}) {
  const parts = items === undefined ? partsOf(value) : items.filter((item): item is string | number => item !== null && item !== undefined && item !== false && item !== "").map(String)
  if (parts.length === 0) return null
  return (
    <span className={className}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && " "}
          <span className={cn(index > 0 && "ms-2", index > 0 && partClassName)}>{part}</span>
        </Fragment>
      ))}
    </span>
  )
}
