// A period inside a period (ADR-0005), from the parent's side. A child placed
// outside its parent's period is the writer's to refuse at the bound it
// chose (apps/api's routes/periods.ts); a parent whose period moves under its
// children is refused here, counting the rows in the way, since they are not
// in the body and the caller has to end them first (`refuseStranded`).
//
// A count that refuses a write carries `company_id` and the parent's id and
// never a caller's project fence: the parent was read under the caller's
// scope and a child's project is the parent's by the composite key, so the
// count must not be the one statement that could miss a row. The rule is held
// per transaction, under the parent's row lock, which every writer of a child
// takes before it reads the parent.
import type { Period } from "@waste/domain/periods"
import { Refused } from "@waste/domain/refusal"
import { count as countRows, sql, type SQL } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"

import type { Tx } from "../client"
import type { ValidityColumns } from "../schema/columns"

/**
 * The `where` fragment matching the rows whose period leaves `parent`'s: a
 * row with no end leaves a parent that has one, which is why the null is
 * named rather than left to a comparison that would answer null.
 */
export function notWithin(columns: ValidityColumns, parent: Period): SQL {
  const leaves = [sql`${columns.validFrom} < ${parent.validFrom}`]
  if (parent.validTo !== null) {
    leaves.push(sql`${columns.validTo} is null`, sql`${columns.validTo} > ${parent.validTo}`)
  }
  return sql`(${sql.join(leaves, sql` or `)})`
}

/**
 * Counts the rows of `table` that `where` picks — the children a parent's
 * move would strand — and refuses the move with the count where there are
 * any. `where` is the caller's: which table, which parent, and what "outside"
 * means for its rows (`notWithin` for a child with a period of its own, the
 * day against the bounds for a child that is a day).
 */
export async function refuseStranded(tx: Tx, table: PgTable, where: SQL | undefined, sentence: (rows: number) => string): Promise<void> {
  const [row] = await tx.select({ rows: countRows() }).from(table).where(where)
  const strays = row?.rows ?? 0
  if (strays > 0) throw Refused.conflict(sentence(strays))
}
