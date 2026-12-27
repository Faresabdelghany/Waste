import { isUnanswered, problemSentence, type Problem } from "./api/problem"

export function recordCountLabel(shown: number, total: number = shown): string {
  const noun = total === 1 ? "record" : "records"
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`
}

/** A list's count above its table, none while its read has not answered: a zero is an answer (#655). */
export function listCountLabel(shown: number, total: number, answered: boolean): string | null {
  return answered ? recordCountLabel(shown, total) : null
}

/** The range a paged table shows beneath it; its empty label once it has answered with no rows, nothing before (#655). */
export function pageRangeLabel({ page, pageSize, totalCount, emptyLabel, answered }: { page: number; pageSize: number; totalCount: number; emptyLabel: string; answered: boolean }): string | null {
  if (!answered) return null
  if (totalCount === 0) return emptyLabel
  return `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, totalCount)} of ${totalCount}`
}

/**
 * What an empty table says beneath its message when its search or filters hide every row it has, and only then:
 * a table with no rows at all is not helped by another search.
 */
export const NARROWED_HINT = "Try a different search or filter."

/** The line beneath an empty table's message: the narrowed hint while a search or filter hides its rows, the module's own when it has none at all, none while its rows are awaited. */
export function emptyTableHint({ narrowed, waiting, moduleHint }: { narrowed: boolean; waiting: string | null; moduleHint?: string }): string | null {
  if (waiting !== null) return null
  return narrowed ? NARROWED_HINT : (moduleHint ?? null)
}

/** What a list says while its rows are on their way: drawn as empty rows, and read aloud. */
export const LOADING_RECORDS = "Loading records…"

type ModuleRead = { readonly status: string; readonly problem: Problem | null }

/**
 * Why a read failed, after "could not be read": the API's own sentence where it refused, and where it
 * never answered — down, or a proxy answering in its place — that it could not be reached, never the
 * proxy's text (#679).
 */
function unreadBecause(problem: Problem | null): string {
  if (problem === null) return ""
  return isUnanswered(problem) ? " because the server could not be reached" : ` (${problemSentence(problem)})`
}

/**
 * What an empty table says in place of "No records yet" while a module on the API has not answered:
 * its rows loading, its read failed and why, or no API configured to keep them. Null once they are
 * here, for a module the role does not view, and for one on the browser's own path (null).
 */
export function awaitedRowsSentence(state: ModuleRead | null): string | null {
  if (state === null) return null
  if (state.status === "kept-on-api") return state.problem === null ? null : problemSentence(state.problem)
  if (state.status === "idle" || state.status === "loading") return LOADING_RECORDS
  if (state.status === "failed") return `The records could not be read${unreadBecause(state.problem)}. Reload the page to try again.`
  return null
}
