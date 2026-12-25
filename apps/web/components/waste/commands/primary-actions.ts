// The actions a module's primary surface holds where not all are its create,
// each the grant its API route checks. Apart from the surfaces, whose chunks
// load when they are drawn: the registry reads these before that, to say
// whether the surface is offered at all (`primaryGranted`).
import { PRICE_ROWS_MODULE } from "@/lib/data/commercial"
import { PICKUPS_MODULE, ROUTES_MODULE } from "@/lib/data/routes"
import type { ModuleAction } from "@/lib/modules/grants"

/** The routes module's primary actions, each under the grant its API route checks: Dispatch day's `POST /routes/dispatch`, Balance day's `/routes/balance-preview` and `/routes/balance`, New route's `POST /routes`. */
export const ROUTES_PRIMARY_ACTIONS = {
  dispatchDay: { module: ROUTES_MODULE, action: "edit" },
  balanceDay: { module: PICKUPS_MODULE, action: "edit" },
  newRoute: { module: ROUTES_MODULE, action: "create" },
} as const satisfies Record<string, ModuleAction>

/** Price rows' primary actions, each under the grant its API route checks: Explain price's `GET /price-lists/:id/resolve`, Add price's create. */
export const PRICE_ROWS_PRIMARY_ACTIONS = {
  explainPrice: { module: PRICE_ROWS_MODULE, action: "view" },
  addPrice: { module: PRICE_ROWS_MODULE, action: "create" },
} as const satisfies Record<string, ModuleAction>
