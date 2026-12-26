// What the web asks the API of routing (#173): the quota Route Studio's
// banner reads (`GET /routing/quota`), one Plan with its legs (`GET
// /plans/:id`, fetched only when a map draws), and the optimise door a failed
// Plan's Retry knocks on (`POST /routes/:id/optimise`). The routing provider is the API's: no key
// and no provider request ever leaves the browser. The contracts are types
// here; a runtime zod import would land in every workspace route's bundle.
import type { OptimiseAnswer, PlanDetail } from "@waste/contracts/plans"
import type { RoutingQuota } from "@waste/contracts/routing-quota"

import { accountGrants, mayOn, type Grants, type SignedInAccount } from "@/lib/modules/grants"

import { command, get, type ApiClient } from "./client"

/** Whether a role is asked the quota at all: the API answers it under `view` on the routes, whose Plans it measures, and refuses every other role, so a Customer Service or an Integration Writer is never asked (a refusal on every Route Studio page). Fixture mode, with no grants, may. */
export function readsRoutingQuota(grants: Grants | null): boolean {
  return mayOn(grants, "route-studio.routes", "view")
}

/** Whether the banner asks the quota for the account signed in (#714): on the Pilot only once `/me` has answered — before it, the sign-in gate shows the page to a driver it is about to send to the Driver App, and grants unread would let anyone ask — and then only for a role `readsRoutingQuota` allows. Fixture mode, by its persona's role. */
export function asksRoutingQuota(account: SignedInAccount): boolean {
  if (account.apiConfigured && account.me === null) return false
  return readsRoutingQuota(accountGrants(account))
}

/** The provider's quota as the worker and the preview last read it. */
export function routingQuota(client: ApiClient): Promise<RoutingQuota> {
  return get<RoutingQuota>(client, "/routing/quota")
}

export function planDetail(client: ApiClient, planId: string, signal?: AbortSignal): Promise<PlanDetail> {
  return get<PlanDetail>(signal === undefined ? client : { ...client, signal }, `/plans/${encodeURIComponent(planId)}`)
}

/** Asks for a Plan over a route's open stops: the Plan it got, and why it is a baseline when it is. */
export function optimiseRoute(client: ApiClient, routeServerId: string): Promise<OptimiseAnswer> {
  return command<OptimiseAnswer>(client, `/routes/${encodeURIComponent(routeServerId)}/optimise`)
}
