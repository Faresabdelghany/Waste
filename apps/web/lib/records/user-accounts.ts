// A user account as a picker offers it (#758). `configure.access` holds the
// roles beside the users, so a field naming an account — a driver's linked
// account, a ticket's assignee, a team's members — is offered its user rows
// alone, never a role, each under its name and its role, so a user named as
// a role is told apart. A driver's account is linked to one driver: the
// accounts other drivers hold are not offered again.
import type { BusinessRecord } from "@/lib/prototype/prototype-record"

import { ofKind } from "./fields"

/** A user row of `configure.access`, by the user adapter's own rule (`userAdapter.owns`). */
export const isUserAccountRow: (record: Pick<BusinessRecord, "id" | "recordKind">) => boolean = ofKind("user", ["User", "Service provider user"])

/** Whether a field of this id names a user account: `linkedUserId`, `assignedUser`, `assigneeUserAccountId`, `memberUserAccountIds`. */
export const namesUserAccount = (fieldId: string): boolean => /user/i.test(fieldId)

/** The status a deactivated account reads, which takes no new link. */
const DEACTIVATED = "Deactivated"

/** Whether a field of this id is offered the access module's row: a role never where a user is asked for, nor a deactivated account. */
export function userAccountRowOffered(fieldId: string, record: Pick<BusinessRecord, "id" | "recordKind" | "status">): boolean {
  if (!namesUserAccount(fieldId)) return true
  return isUserAccountRow(record) && record.status !== DEACTIVATED
}

/** A user row under its name and its role (`Mads Jensen · Driver`); any other row under its name. */
export function userAccountLabel(record: Pick<BusinessRecord, "id" | "recordKind" | "name" | "facts">): string {
  const role = record.facts?.Roles
  return isUserAccountRow(record) && role !== undefined && role !== "" ? `${record.name} · ${role}` : record.name
}

/** The accounts the drivers other than `driverId` are linked to, by web id: a driver's picker offers none of them. */
export function accountsLinkedElsewhere(drivers: readonly Pick<BusinessRecord, "id" | "submittedValues">[], driverId: string | undefined): ReadonlySet<string> {
  const linked = new Set<string>()
  for (const driver of drivers) {
    if (driver.id === driverId) continue
    const values = driver.submittedValues ?? {}
    const account = values.linkedUserId
    if (values.driverAppAccess !== false && typeof account === "string" && account !== "") linked.add(account)
  }
  return linked
}
