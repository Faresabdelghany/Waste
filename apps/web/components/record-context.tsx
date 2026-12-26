// A record's context — "Østerbro Housing · Parkvej 18" — holds its facts
// joined by " · ", the one delimiter the records and the API's mappings
// share. It is never drawn that way: a cell stacks the facts, a single line
// lists them in words.

const DELIMITER = " · "

/** The facts of a record's context, in their order. */
export function contextParts(context: string): string[] {
  return context
    .split(DELIMITER)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
}

/** A record's context on one line: its facts as a list. */
export function contextText(context: string): string {
  return contextParts(context).join(", ")
}

/** A record's context in a table cell: the first fact, the rest on a quieter line beneath. */
export function ContextLines({ context }: { context: string }) {
  const [first, ...rest] = contextParts(context)
  if (first === undefined) return null
  return (
    <>
      <span className="block">{first}</span>
      {/* A space between the lines, so the cell's text reads as words to a screen reader and a copy. */}
      {rest.length > 0 && <> <span className="block text-xs">{rest.join(", ")}</span></>}
    </>
  )
}
