// Who runs the platform itself (ADR-0015): a Platform Operator sees every
// Company and adds one. The mark is written here alone, as the owner — the
// local script (scripts/grant-operator.ts) and the Pilot's `grant-operator`
// operation (src/pilot/phases.ts) — since the API's role may not write the
// table. The account is named by its address and must be one a person has
// signed in to: an Invitation is not yet anyone. An address active in two
// companies names neither.
import { Refused } from "@waste/domain/refusal"
import { and, eq, isNotNull, isNull } from "drizzle-orm"

import type { Db } from "../client"
import { newId } from "../ids"
import { platformOperator, userAccount } from "../schema/access"
import { company } from "../schema/organisation"

export type OperatorChange = { companyName: string; changed: boolean }

/** Marks the account with this address a Platform Operator, or with `operator: false` takes the mark away; `changed` is false where it already stood so. */
export async function setPlatformOperator(db: Db, address: string, operator: boolean): Promise<OperatorChange> {
  const email = address.trim().toLowerCase()
  return await db.transaction(async (tx) => {
    const accounts = await tx
      .select({ id: userAccount.id, companyId: userAccount.companyId, companyName: company.name })
      .from(userAccount)
      .innerJoin(company, eq(company.id, userAccount.companyId))
      .where(and(eq(userAccount.email, email), eq(userAccount.kind, "person"), ...(operator ? [isNotNull(userAccount.authUserId), isNull(userAccount.deactivatedAt)] : [])))
    if (accounts.length === 0) throw Refused.conflict(operator ? `No active account has signed in as ${email}` : `No account has the address ${email}`)
    if (operator && accounts.length > 1) throw Refused.conflict(`${email} is an account in ${accounts.length} companies; an operator is one account`)
    let changed = false
    for (const account of accounts) {
      const its = and(eq(platformOperator.companyId, account.companyId), eq(platformOperator.userAccountId, account.id))
      const rows = operator
        ? await tx.insert(platformOperator).values({ id: newId(), companyId: account.companyId, userAccountId: account.id }).onConflictDoNothing().returning({ id: platformOperator.id })
        : await tx.delete(platformOperator).where(its).returning({ id: platformOperator.id })
      changed ||= rows.length > 0
    }
    return { companyName: accounts.map((account) => account.companyName).join(", "), changed }
  })
}

/** What was done, for the script's line and the operation's summary; the address is the caller's own input and is not repeated. */
export const spellOperatorChange = ({ companyName, changed }: OperatorChange, operator: boolean): string =>
  operator
    ? changed
      ? `The account in ${companyName} is a Platform Operator from its next request`
      : `The account in ${companyName} is a Platform Operator already`
    : changed
      ? `The account in ${companyName} is no longer a Platform Operator`
      : `The account in ${companyName} is not a Platform Operator`
