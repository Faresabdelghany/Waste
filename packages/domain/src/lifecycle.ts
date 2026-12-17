// A status lifecycle as data (#726): for each status of a closed list, the
// statuses a row in it may be moved to by a plain status change. A context
// spells its tables beside its vocabulary (registry/lifecycles,
// resources/lifecycles), and every surface that offers a status change reads
// the table, so a menu offers exactly the moves the domain allows from where
// the row stands, never "the next two" of a fixed list.
//
// A move a table offers is still a write the API judges: a rule over other
// rows (a vehicle retired under a live allocation, a driver taken out of
// service under one) is the API's 409, said in its words.

/** The statuses a row in each status may move to; a status mapped to none is final. */
export type Lifecycle<Status extends string> = { readonly [From in Status]: readonly Status[] }

/** The moves a row in `status` may make: none for a status the table does not know. */
export function movesFrom<Status extends string>(lifecycle: Lifecycle<Status>, status: string): readonly Status[] {
  return Object.hasOwn(lifecycle, status) ? lifecycle[status as Status] : []
}

/** Whether a row in `from` may be moved to `to`. */
export const movesTo = <Status extends string>(lifecycle: Lifecycle<Status>, from: string, to: string): boolean => (movesFrom(lifecycle, from) as readonly string[]).includes(to)

/** Every status to every other: the lifecycle of a list whose statuses carry no order. */
export function anyToAny<const Status extends string>(statuses: readonly Status[]): Lifecycle<Status> {
  return Object.fromEntries(statuses.map((from) => [from, statuses.filter((to) => to !== from)])) as unknown as Lifecycle<Status>
}

/**
 * A list whose first status is a draft: a draft goes to any other status, and
 * a row past its draft moves among the rest but never back, since a draft is
 * a row not yet in use and a row once used has been.
 */
export function fromDraft<const Status extends string>(statuses: readonly [Status, ...Status[]]): Lifecycle<Status> {
  const [draft, ...rest] = statuses
  return Object.fromEntries([[draft, rest], ...rest.map((from) => [from, rest.filter((to) => to !== from)])]) as unknown as Lifecycle<Status>
}
