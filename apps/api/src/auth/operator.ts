// The Platform Operator's door (ADR-0015): the one place a request reaches a
// Company other than its caller's. The caller comes in as the office does —
// `identify`'s checks, in their own company — and must be marked a Platform
// Operator there; an API Client never is. The handler then opens its
// transactions itself: `transact` in the operator's own company, where the
// two functions that read across companies ask the database again whether the
// writer is an operator (migration 0133), and `inCompany` fenced to the one
// company the path names, so each statement still meets one company's rows
// alone. Both name the operator's account as the audit trail's writer.
import { withCompany } from "@waste/db/tenant"
import { CHANGE_REASON_HEADER } from "@waste/domain/audit/vocabulary"
import type { Tx } from "@waste/db/client"
import type { MiddlewareHandler } from "hono"

import { problem } from "../problem"
import { writtenBy } from "./audit"
import { identify, type AuthenticateOptions, type IdentifiedEnv } from "./principal"

export type OperatorEnv = { Variables: IdentifiedEnv["Variables"] & { inCompany: <T>(companyId: string, work: (tx: Tx) => Promise<T>) => Promise<T> } }

export const NOT_AN_OPERATOR = "This account is not a platform operator"

export function operatorDoor(options: AuthenticateOptions): MiddlewareHandler<OperatorEnv> {
  const identified = identify(options) as unknown as MiddlewareHandler<OperatorEnv>
  return (c, next) =>
    identified(c, async () => {
      const principal = c.get("principal")
      if (!principal.platformOperator) throw problem(403, { detail: NOT_AN_OPERATOR })
      c.set("inCompany", (companyId, work) =>
        withCompany(options.pool.db, companyId, async (tx) => {
          await writtenBy(tx, principal, c.req.header(CHANGE_REASON_HEADER))
          return await work(tx)
        }),
      )
      await next()
    })
}
