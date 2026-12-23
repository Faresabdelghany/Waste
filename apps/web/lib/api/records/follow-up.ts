// What a route command changes through the worker, after the command has
// answered: the page reads it again a few times, a bounded number, rather than
// wait for the 30 s re-read of a route still running (`whileWatched`), which a
// cancelled route no longer has. A generation run is watched by its own id
// (generation.ts); this is for work with no handle to watch, such as the
// Tickets the outbox's consumer opens from the stops a cancel closed.
import { cancellationMisses } from "@waste/domain/resolution/from-event"
import { OFFICE_CANCEL_REASON_CODES, type OfficeCancelReasonCode } from "@waste/domain/execution/vocabulary"

import { BROWSER_TIMERS, type Timers } from "@/lib/timers"

/** When, after a command answered, the page reads what the worker makes of it again: soon after the relay's first polls, then once more for a slower queue, then no more. */
export const WORKER_FOLLOW_UP_MS: readonly number[] = [3_000, 8_000, 20_000]

/** Reads `read` once after each delay, counted from now; the function answered stops those not yet run, as a page closing does. */
export function readAgainAfter(read: () => void, delays: readonly number[] = WORKER_FOLLOW_UP_MS, timer: Timers = BROWSER_TIMERS): () => void {
  const handles = delays.map((ms) => timer.set(read, ms))
  return () => {
    for (const handle of handles) timer.clear(handle)
  }
}

/**
 * Whether a route's cancel will have the worker open Tickets for the stops it
 * closed, as the worker decides it (`cancellationMisses`, #672): the route's
 * day has come on the project's clock and the code does not say the work
 * stands elsewhere.
 */
export function cancelOpensTickets(route: { serviceDate: string; operatingDate: string }, reasonCode: unknown, today: string): boolean {
  if (!(OFFICE_CANCEL_REASON_CODES as readonly unknown[]).includes(reasonCode)) return false
  return cancellationMisses({ cancelledOn: today, serviceDate: route.serviceDate, operatingDate: route.operatingDate, reasonCode: reasonCode as OfficeCancelReasonCode })
}
