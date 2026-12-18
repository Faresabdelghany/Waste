// The recycling-centre check-in through the client (#393, M4 of #293): the
// sites and the addresses the attendant's /check-in picks from, and the
// check-in itself. The office has no page of the visits since Tickets' Site
// visits was removed; the API's ledger, its Void and its likely trades are
// read by nothing on the web.
import type { SiteVisitCheckIn, SiteVisitCheckInAnswer, VisitAddress, VisitAddresses, VisitSite, VisitSites } from "@waste/contracts/site-visits"

import { create, get, withQuery, type ApiClient } from "./client"

/** `GET /site-visits/sites`: the project's active recycling centres, each with the fractions it takes by name. */
export function readVisitSites(client: ApiClient, projectId: string): Promise<VisitSite[]> {
  return get<VisitSites>(client, withQuery("/site-visits/sites", { projectId })).then((answer) => answer.items)
}

/** `GET /site-visits/addresses`: the project's Properties whose name or address holds `q`, at most twenty. */
export function searchVisitAddresses(client: ApiClient, projectId: string, q: string): Promise<VisitAddress[]> {
  return get<VisitAddresses>(client, withQuery("/site-visits/addresses", { projectId, q })).then((answer) => answer.items)
}

/** `POST /site-visits`: the attendant's check-in; answers the visit as recorded and, for an admitted one, what it costs. */
export function checkInVisit(client: ApiClient, body: SiteVisitCheckIn): Promise<SiteVisitCheckInAnswer> {
  return create<SiteVisitCheckInAnswer>(client, "/site-visits", body).then((answer) => answer.body)
}
