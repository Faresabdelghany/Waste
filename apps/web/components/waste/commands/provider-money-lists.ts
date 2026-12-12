// The provider-money chain's lists on the Pilot (Issue #186, #148): the
// categories each module's toolbar filters by, read off the facts its adapter
// writes (lib/api/records/service-areas.ts, provider-money.ts, weights.ts),
// and what it opens on. The service areas' table lists the awards alone,
// never their assignments, which are the same module's second kind and are
// listed in an award's details; the weights open on the desk's queue.
import { singleFilterValue, splitFilterValues, type FilterValueReaders } from "@/lib/prototype/business-filters"

import type { BusinessRecord } from "@/lib/data/business-modules"
import { isServiceAreaRecord, REVIEW_LABELS } from "@/lib/data/provider-money"
import { TICKET_STATUS_LABELS } from "@/lib/data/weighbridge"

import type { ModuleList } from "./command-surfaces"

const fact = (key: string) => (record: BusinessRecord) => singleFilterValue(record.facts[key])
const status = (record: BusinessRecord) => [record.status]

export const SERVICE_AREAS_LIST: ModuleList = {
  shows: isServiceAreaRecord,
  readers: (): FilterValueReaders => ({ statuses: status, planningAreas: (record) => splitFilterValues(record.facts["Planning areas"]) }),
  initial: {},
}

export const PROVIDER_PRICES_LIST: ModuleList = {
  readers: (): FilterValueReaders => ({ statuses: status, products: fact("Product"), serviceAreas: fact("Service area") }),
  initial: {},
}

export const SETTLEMENTS_LIST: ModuleList = {
  readers: (): FilterValueReaders => ({ statuses: status, serviceAreas: fact("Service area") }),
  initial: {},
}

/** The weights list first what the desk has still to review (#148), and filter by the load on board against the project's tolerance (O9 of #290). */
export const WEIGHTS_LIST: ModuleList = {
  readers: (): FilterValueReaders => ({ statuses: status, routes: fact("Route"), wasteFractions: fact("Waste fraction"), tolerance: fact("Tolerance") }),
  initial: {},
  first: { statuses: [REVIEW_LABELS.captured] },
}

/** The scale house (M16a of #293): its tickets and its registered tares together, by status. */
export const SCALE_HOUSE_LIST: ModuleList = {
  readers: (): FilterValueReaders => ({ statuses: status }),
  initial: {},
}

/** A weighbridge's tickets (O27 of #290) list first what waits for the office, and filter by the route a ticket was matched to. */
export const WEIGHBRIDGE_LIST: ModuleList = {
  readers: (): FilterValueReaders => ({ statuses: status, routes: fact("Route") }),
  initial: {},
  first: { statuses: [TICKET_STATUS_LABELS.unmatched] },
}
