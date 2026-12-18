// Whether a role may be deleted, and the sentence that says why not. A role
// is deleted only when nothing stands on it: the rows naming it carry a
// foreign key that would refuse the delete anyway, and each kind is fixed a
// different way, so the refusal says which rows and what to do first.
//
// A system role is never deleted: every seed puts it back under its key, and
// the web, the provider's team door and the landing read it by that key. The
// accounts naming the role — people who have signed in, invitations nobody
// has accepted yet, deactivated accounts, API clients — each hold it, since
// a deactivated account given its access back gets its role back too. A
// ticket type's permissions name roles too (#545 of #544), and a command
// whose last named role went would become anyone's who works tickets, so the
// role is taken out of them by hand first, never silently.

/** What stands on a role: counted by the API inside the delete's transaction. */
export type RoleHolders = {
  /** Accounts a person has signed in as, active or deactivated. */
  people: number
  /** Accounts invited and never signed in as. */
  invitations: number
  /** API clients (machine accounts) given the role. */
  apiClients: number
  /** Ticket types whose status-command permissions name the role. */
  ticketTypes: number
}

/** What deleting a system role is refused with. */
export const systemRoleNotDeleted = (name: string): string =>
  `${name} is a system role, which every company keeps and every seed restores: it cannot be deleted`

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** The list in prose: "a", "a and b", "a, b and c". */
function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("")
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
}

/**
 * Null when the role may go; otherwise the one sentence the API answers (409)
 * and the web shows in the delete dialog: what holds it, and what to do first.
 */
export function roleDeletionRefusal(role: { name: string; system: boolean }, holders: RoleHolders): string | null {
  if (role.system) return systemRoleNotDeleted(role.name)
  const holding = [
    holders.people > 0 ? counted(holders.people, "person", "people") : null,
    holders.invitations > 0 ? counted(holders.invitations, "pending invitation", "pending invitations") : null,
    holders.apiClients > 0 ? counted(holders.apiClients, "API client", "API clients") : null,
  ].filter((part): part is string => part !== null)
  const total = holders.people + holders.invitations + holders.apiClients
  const sentences: string[] = []
  if (holding.length > 0) {
    const verb = total === 1 ? "holds" : "hold"
    const them = total === 1 ? (holders.people === 1 ? "them" : "it") : "them"
    sentences.push(`${listed(holding)} ${verb} ${role.name}: give ${them} another role first`)
  }
  if (holders.ticketTypes > 0) {
    sentences.push(`${role.name} is named in the permissions of ${counted(holders.ticketTypes, "ticket type", "ticket types")}: take it out there first`)
  }
  return sentences.length === 0 ? null : sentences.join("; ")
}
