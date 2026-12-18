/**
 * What a workspace's address says about its record (#674), apart from
 * React. The address is what a person copies to a colleague, so it names a
 * record by the id every session reads it under (the record store's
 * `addressIdOf`), never the one minted for a record made this session, which
 * no other session knows; and an address naming a record its module does not
 * hold says so, rather than showing the module's list as if it named none.
 */
import type { ModuleState } from "@/lib/api/records/server-records"

/**
 * The query an address is replaced with once the record it names has
 * opened, every other param kept: the record by its address id. Null where
 * the address names it so already.
 */
export function addressedQuery(params: URLSearchParams | string, addressId: string): string | null {
  const next = new URLSearchParams(params)
  if (next.get("record") === addressId) return null
  next.set("record", addressId)
  return next.toString()
}

/**
 * Whether a module's rows are all in, so a record it does not hold is not
 * there rather than still to come: a module on the browser's path once the
 * browser's own records are loaded (`module` null), a switched module once
 * read. One whose read failed, that the person's role does not view, or that
 * is kept on the API says itself why it shows no rows, and is never said to
 * miss a record.
 */
export function rowsAllIn(module: Pick<ModuleState, "status"> | null, browserRecordsLoaded: boolean): boolean {
  return module === null ? browserRecordsLoaded : module.status === "ready"
}

/** What a workspace says over its list when its address names a record the module does not hold. */
export function recordNotFound(entityLabel: string, recordId: string): { title: string; description: string } {
  return {
    title: `${entityLabel} not found`,
    description: `No ${entityLabel.toLowerCase()} shown here is ${recordId}, the one this address names. It may have been removed, or not be shown to your role.`,
  }
}

/** What a workspace says over the module it shows instead when its address names a module the workspace does not offer. */
export function moduleNotFound(workspaceLabel: string, moduleId: string, shownLabel: string): { title: string; description: string } {
  return {
    title: "Module not found",
    description: `${workspaceLabel} has no module ${moduleId} shown to your role, the one this address names. ${shownLabel} is shown instead.`,
  }
}
