// The reads a Service Provider's own Prices & settlements page is drawn from
// (lib/data/provider-money-page.ts): its prices already named and read on
// their project's day, its settlements, the awards that name them, and one
// settlement's lines as the work they pay for. Through the client and never
// the record store, since the page reads what the office's modules map in
// another shape; the API fences every row to the account's own provider. The
// contracts are types only, so no zod reaches the bundle.
import type { ServiceArea, ServiceAreaAssignment } from "@waste/contracts/service-areas"
import type { ServiceProviderPriceStanding } from "@waste/contracts/service-provider-prices"
import type { Settlement, SettlementWork } from "@waste/contracts/settlements"

import { get, listAll, type ApiClient } from "./client"

/** `GET /service-provider-prices/standings`: every price the account reaches, named and read on its project's day. */
export const providerPriceStandings = (client: ApiClient): Promise<ServiceProviderPriceStanding[]> => listAll<ServiceProviderPriceStanding>(client, "/service-provider-prices/standings")

/** `GET /settlements`: every settlement the account reaches, its lines left aside. */
export const providerSettlements = (client: ApiClient): Promise<Settlement[]> => listAll<Settlement>(client, "/settlements")

/** The awards the account reaches, to name a price's and a settlement's assignment by its area. */
export const providerAwards = (client: ApiClient): Promise<[ServiceAreaAssignment[], ServiceArea[]]> =>
  Promise.all([listAll<ServiceAreaAssignment>(client, "/service-area-assignments"), listAll<ServiceArea>(client, "/service-areas")])

/** `GET /settlements/:id/work`: one settlement's lines as the work they pay for. */
export const settlementWork = (client: ApiClient, settlementId: string): Promise<SettlementWork> => get<SettlementWork>(client, `/settlements/${settlementId}/work`)
