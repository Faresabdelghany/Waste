// What the API says when it refuses, as the web reads it (Issue #81). Every
// non-2xx body of `apps/api` is an RFC 9457 problem (`@waste/contracts/problem`):
// a status, a title, one sentence of `detail`, and on a 400 the `errors` the
// validator refused, each a `path` into the request and the validator's own
// `message` — which, for an unknown body member, names the members the body
// accepts (Issue #74). The shape is read structurally and not through the
// contracts' zod schema: the store that reads it sits in the root layout, so
// a runtime zod import would land in every route's client bundle, and the web
// meets zod only through the contracts in its tests (CLAUDE.md, contracts).
// The type is the contracts' own, imported as a type, so the two cannot drift
// in shape without the type check saying so.
import type { Problem, ProblemFieldError } from "@waste/contracts/problem"
import { NO_ACTIVE_ACCOUNT } from "@waste/domain/access/accounts"

export type { Problem, ProblemFieldError }

/** Whether a problem refuses the account itself (Issue #150): the one kind that ends the session, where a permission 403 (`about:blank`) never does. */
export function isAccountRefusal(problem: Problem): boolean {
  return problem.type === NO_ACTIVE_ACCOUNT.type
}

/** The reason phrases the web falls back on when a body carries no title of its own. */
const REASON_PHRASES: Readonly<Record<number, string>> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
}

function isFieldError(value: unknown): value is ProblemFieldError {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ProblemFieldError).path === "string" &&
    typeof (value as ProblemFieldError).message === "string"
  )
}

/**
 * A problem read off a parsed body, or null when the body is not one. The
 * status in the body is trusted over the response's only when it is a
 * 4xx/5xx number, since the body is what the API wrote for this refusal.
 */
export function problemOf(body: unknown): Problem | null {
  if (typeof body !== "object" || body === null) return null
  const candidate = body as Record<string, unknown>
  if (typeof candidate.type !== "string" || typeof candidate.title !== "string") return null
  if (typeof candidate.status !== "number" || candidate.status < 400 || candidate.status > 599) return null
  const errors = Array.isArray(candidate.errors) ? candidate.errors.filter(isFieldError) : undefined
  return {
    type: candidate.type,
    title: candidate.title,
    status: candidate.status,
    ...(typeof candidate.detail === "string" ? { detail: candidate.detail } : {}),
    ...(errors === undefined ? {} : { errors }),
  }
}

/** The problem a response that carried no readable problem body stands for: its status and nothing more. */
export function genericProblem(status: number, detail?: string): Problem {
  return {
    type: "about:blank",
    title: REASON_PHRASES[status] ?? `HTTP ${status}`,
    status,
    ...(detail === undefined ? {} : { detail }),
  }
}

/** The detail of a request the API never answered (`unansweredProblem`), written for a person. */
export const UNANSWERED_DETAIL = "The API could not be reached"

/**
 * The problem a request stands for when the API did not answer it (#679):
 * it never got there (no connection, a refused port), or something in
 * between — a proxy, a gateway — answered in its place with a body that is
 * not a problem, since the API writes one for every refusal. The status
 * stays, so a 5xx is still asked again, but the proxy's own text
 * ("upstream connect error or disconnect/reset before headers…") is never
 * the detail: nobody reading the page could act on it.
 */
export function unansweredProblem(status: number): Problem {
  return genericProblem(status, UNANSWERED_DETAIL)
}

/** Whether a problem is a request the API did not answer (`unansweredProblem`), rather than a refusal it wrote. */
export function isUnanswered(problem: Problem): boolean {
  return problem.type === "about:blank" && problem.detail === UNANSWERED_DETAIL
}

/** Whether a problem is the API refusing a role's grant (403 of `about:blank`), which ends nothing (`isAccountRefusal`, the account's, does). */
export function isGrantRefusal(problem: Problem): boolean {
  return problem.status === 403 && problem.type === "about:blank"
}

/**
 * A refused request, thrown by the client with the problem the API answered.
 * `status` repeats the problem's so a caller can branch without reading the
 * body, and `fields` is `errors` keyed by path for a form that wants to put
 * a message beside the field it refused.
 */
export class ApiProblem extends Error {
  readonly status: number
  readonly problem: Problem

  constructor(problem: Problem) {
    super(problemSentence(problem))
    this.name = "ApiProblem"
    this.status = problem.status
    this.problem = problem
  }

  get fields(): Readonly<Record<string, string>> {
    return Object.fromEntries((this.problem.errors ?? []).map((error) => [error.path, error.message]))
  }
}

/** The problem an unknown failure is reported as; a thrown `ApiProblem` is reported as itself. */
export function problemOfError(error: unknown): Problem {
  if (error instanceof ApiProblem) return error.problem
  return genericProblem(0, error instanceof Error ? error.message : "The request failed")
}

export function isApiProblem(error: unknown): error is ApiProblem {
  return error instanceof ApiProblem
}

/** The detail of a 400 that refuses a body, the API's and the store's own: its field errors say what, so a person is told those alone. */
export const BODY_INVALID = "The request body is invalid"

/** The words a person reads a body's paths by: the form's own label of each, keyed by the wire's path or the form's field id. */
export type FieldLabels = Readonly<Record<string, string>>

/** A problem carrying the labels its refused paths are told by, where the adapter that sent the body knows its form. Still a problem. */
export type LabelledProblem = Problem & { labels?: FieldLabels }

/** The problem with the labels its paths are told by; as it is where there are none, or no field errors to name. */
export function labelled(problem: Problem, labels: FieldLabels | undefined): LabelledProblem {
  return labels === undefined || problem.errors === undefined || problem.errors.length === 0 ? problem : { ...problem, labels }
}

/**
 * A wire path in words, for a path no form labels: `validTo` is "Valid to",
 * `lines.2.wasteFractionId` "Lines 3 waste fraction", an index counted from one, a
 * reference's `Id` dropped and a segment that repeats the one before said
 * once (`boundary.boundary`), as a person names the thing and not its key.
 */
export function pathWords(path: string): string {
  const words = path
    .split(".")
    .map((segment) => (/^\d+$/.test(segment) ? String(Number(segment) + 1) : segment.replace(/Ids$/, "s").replace(/Id$/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase()))
    .filter((word, at, all) => word !== "" && word !== all[at - 1])
    .join(" ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * One sentence for a person: the detail when there is one, else the title,
 * with the refused fields appended as `field: message`, each field by its
 * form's label where the problem carries one (`labelled`) and in words
 * otherwise (`pathWords`), the request as a whole (`path` "") by its message
 * alone. A body refused for its fields (`BODY_INVALID`) is told by those
 * alone: the lead adds nothing a person acts on. A field error saying what
 * the lead already says (a 409 told at its entry) is not said again. This is
 * the text the store's toast shows and the message of the thrown error.
 */
export function problemSentence(problem: LabelledProblem): string {
  const lead = problem.detail ?? problem.title
  const errors = (problem.errors ?? []).filter((error) => error.message !== lead).map((error) => (error.path === "" ? error.message : `${problem.labels?.[error.path] ?? pathWords(error.path)}: ${error.message}`))
  if (errors.length === 0) return lead
  return lead === BODY_INVALID ? errors.join("; ") : `${lead} — ${errors.join("; ")}`
}

/** What a person is told when a save failed on the server's side or on the way: nothing they typed was wrong, and the same save may go again (#727). */
export const SERVER_UNREACHED = "The server could not be reached; try again"

/** Whether a problem is the server's failure, not a refusal of what was sent: a 5xx, or a request the API never answered (`isUnanswered`). */
export function isServerFailure(problem: Problem): boolean {
  return problem.status >= 500 || isUnanswered(problem)
}

/**
 * The one sentence a failed save, command or read is told by (#727): the
 * API's own sentence for a refusal it wrote (`problemSentence`), and
 * `SERVER_UNREACHED` for a 5xx, no answer, or an answer that was no problem —
 * a proxy's plain text is never the reason, and neither is a 500's title.
 */
export function failureSentence(problem: LabelledProblem): string {
  return isServerFailure(problem) ? SERVER_UNREACHED : problemSentence(problem)
}
