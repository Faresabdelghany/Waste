// Finance & invoicing through `configure.finance` (#291 C4, C5, C17): the
// pane's rows are the company's and its projects', which are
// `configure.organization`'s, and a payment reminder names a billing message
// template, which is `configure.templates`'. A role that holds the finance
// grant and not the other — the Finance Specialist — reads the company, the
// projects it works in and their billing templates under its own grant, and
// changes the invoice identity and the payment terms and nothing else of
// either: a body naming another field is the grant's 403, as it is for a role
// without the finance grant. A role with the other grant goes through it, as
// before, and a role with neither is refused naming the other grant.
import type { Action, ModuleKey } from "@waste/domain/access/modules"

import { problem } from "../problem"
import type { Principal } from "./principal"
import { allows } from "./require"

const FINANCE = "configure.finance"

/** The grant a route two modules open asks of this account: the route's own module, unless the account holds the finance grant for the action and not that one. */
export const orFinance = (moduleKey: ModuleKey, action: Action) => (principal: Principal): ModuleKey =>
  !allows(principal.grants, moduleKey, action) && allows(principal.grants, FINANCE, action) ? FINANCE : moduleKey

/** Whether the request came in under the finance grant alone: what the handler then holds it to. */
export function underFinance(principal: Principal, moduleKey: ModuleKey, action: Action): boolean {
  return orFinance(moduleKey, action)(principal) === FINANCE
}

/** The company's fields a finance role changes: its invoice identity and the address an invoice prints. */
export const COMPANY_FINANCE_FIELDS = ["vatNumber", "bankIban", "bankBic", "fikCreditorNumber", "postalAddress"] as const

/** A project's fields a finance role changes: the terms, the reference scheme and the hold of what its runs invoice. */
export const PROJECT_FINANCE_FIELDS = ["paymentTermsDays", "paymentReferenceScheme", "holdForReview"] as const

/** The 403 of a patch, under the finance grant alone, naming a field the finance settings do not hold. */
export function requireFinanceFields(principal: Principal, moduleKey: ModuleKey, patch: object, fields: readonly string[]): void {
  if (!underFinance(principal, moduleKey, "edit")) return
  const beyond = Object.keys(patch).filter((key) => !fields.includes(key))
  if (beyond.length === 0) return
  throw problem(403, { detail: `This account's role does not allow edit on ${moduleKey}: under ${FINANCE} it changes ${fields.join(", ")} and not ${beyond.join(", ")}` })
}

/** The 403 sentence of a route opened by its module or by the finance grant. */
export const forbiddenOrFinance = (moduleKey: ModuleKey, action: Action) =>
  `No active account here, or the caller's role allows \`${action}\` on neither \`${moduleKey}\` nor \`${FINANCE}\``
