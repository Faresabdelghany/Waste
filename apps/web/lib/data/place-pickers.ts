// What the command surfaces' pickers offer for place-bound rows (Issue #184):
// the pure half of `useRelationPickers` (components/platform/
// use-command-support.ts) for the fields slice 9b adds. A picker hides no row
// by status — a status gates a new reference and never an existing one, and
// the API's 409 says why one is refused (#79) — so a row not Active shows its
// status beside its name. A subscription is named with the place it is
// delivered at, since a container put into service under it serves there.
// The fleet and the places a route or an allocation names are its project's
// (#673), as the API judges them, and so are the warehouses, properties and
// shared points a new reference names (#746, #748), in the statuses the API
// takes a new one in (`referableRows`), and so are a route's crew and
// station (#759).
import { servesProject } from "@waste/domain/resources/places"

import { isTrailerRecord } from "@/lib/modules/fleet"
import { statusToken, typed } from "@/lib/records/fields"
import { splitList } from "@/lib/prototype/record-values"
import { containerServesAhead, servingReadingOf } from "@/lib/prototype/route-schemes/matching"
import { peakInForce, productCollects, productTakes } from "@waste/domain/registry/subscription-fit"

import { isSubscriptionRecord } from "./agreements"
import type { BusinessFormField, BusinessFormOption, BusinessFormValues, BusinessRelationTarget } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { recordsForProject } from "./project-scope"
import { NO_ONE } from "./properties"

const optionOf = (record: BusinessRecord, label = record.name): BusinessFormOption => ({ value: record.id, label: record.status === "Active" ? label : `${label} · ${record.status}` })

export const rowOptions = (records: readonly BusinessRecord[]): BusinessFormOption[] => records.map((record) => optionOf(record))

/** The rows of a single optional pick, None first: a select cannot be emptied, so taking a pick back is picking None (`NO_ONE`). */
export const optionalRowOptions = (records: readonly BusinessRecord[]): BusinessFormOption[] => [{ value: NO_ONE, label: "None" }, ...rowOptions(records)]

/**
 * The value a picker keeps offered although no row holds it: the one the
 * dialog opened with — a create opens with nothing (`{}`), an edit with the
 * row's values — so a pick made since and no longer offered, a member ticked
 * before the project changed, is flagged by the dialog and never kept. A
 * dialog that says nothing of its opening keeps what it holds, as before.
 */
export const keptValue = (fieldId: string, values: BusinessFormValues, opened: BusinessFormValues | undefined): BusinessFormValues[string] | undefined =>
  opened === undefined ? values[fieldId] : opened[fieldId]

/**
 * Whether a row's status is one its field takes a new reference to: one of
 * the relation's `allowedStatuses`, spelt as the domain's tokens or as the
 * labels a row shows alike; every status where the relation names none.
 */
export function statusOffered(relation: Pick<BusinessRelationTarget, "allowedStatuses"> | undefined, record: Pick<BusinessRecord, "status">): boolean {
  const allowed = relation?.allowedStatuses
  return allowed === undefined || allowed.some((status) => statusToken(status) === statusToken(record.status))
}

/**
 * The rows a picker offers for a new reference (#746, #748): the form's
 * project's and the company-wide ones (`recordsForProject`), in a status the
 * field's relation allows (`statusOffered`). The API refuses any other —
 * another project's warehouse or property with "Not a … of this project"
 * (400), a draft or a closed warehouse or point, an inactive property (409) —
 * so offering one is offering a refusal. Every row before a project is known;
 * the value a form opens with is kept apart (`keptOptions`).
 */
export function referableRows<T extends Pick<BusinessRecord, "projectIds" | "status">>(field: Pick<BusinessFormField, "relation">, records: readonly T[], projectId: string | undefined): T[] {
  return recordsForProject(records, projectId).filter((record) => statusOffered(field.relation, record))
}

export function subscriptionOptions(records: readonly BusinessRecord[], projectId: string | undefined): BusinessFormOption[] {
  return subscriptionsOf(records, projectId).map((record) => optionOf(record, subscriptionLabel(record)))
}

const subscriptionsOf = (records: readonly BusinessRecord[], projectId: string | undefined) =>
  records
    .filter(isSubscriptionRecord)
    .filter((record) => projectId === undefined || record.projectIds === undefined || record.projectIds.length === 0 || record.projectIds.includes(projectId))

function subscriptionLabel(record: BusinessRecord): string {
  const place = record.facts.Property ?? record.facts["Shared collection point"]
  return place === undefined ? record.name : `${record.name} · ${place}`
}

/** What a subscription holding its quantity says beside its name, disabled: the containers in service at the fullest and the quantity. */
export const fullLabel = (inService: number, quantity: number) => `full: ${inService} of ${quantity} in service`

/**
 * Whether a subscription's product takes a container of the type and
 * collects the fraction (#754, #779, #792), as the API judges an issue and a
 * move: a product naming neither takes any, one the store holds no product of
 * is offered for the API to judge, and so is a type or a fraction not known.
 */
export function productFits(subscription: BusinessRecord, products: readonly BusinessRecord[], containerType: string | undefined, fraction: string | undefined): boolean {
  const productId = typed(subscription, "productId")
  const sold = productId === undefined ? undefined : products.find((candidate) => candidate.id === productId)
  if (sold === undefined) return true
  return (containerType === undefined || productTakes(typed(sold, "containerType") ?? null, containerType)) && (fraction === undefined || productCollects(typed(sold, "wasteFraction") ?? null, fraction))
}

/**
 * The subscriptions Issue into service offers a container (#754), as the API
 * judges them: the project's, whose product takes the container's type and
 * collects the fraction the form picks (#792) — a product naming none takes
 * any, and one the role reads no product of is offered for the API to judge —
 * and, of those, the ones already holding their quantity from `from` on
 * listed but disabled, saying so. The containers in service are counted off
 * the other containers' serving (`SERVING_KEY`), the placements the store
 * read, at the fullest day from `from` (`peakInForce`, the API's own count).
 */
export function issueSubscriptionOptions(
  records: readonly BusinessRecord[],
  read: { products: readonly BusinessRecord[]; containers: readonly BusinessRecord[] },
  issuing: BusinessRecord,
  projectId: string | undefined,
  from: string,
  fraction?: string,
): BusinessFormOption[] {
  const containerType = typed(issuing, "containerType")
  const servings = read.containers.filter((record) => record.id !== issuing.id).flatMap((record) => servingReadingOf(record)?.periods ?? [])
  return subscriptionsOf(records, projectId)
    .filter((subscription) => productFits(subscription, read.products, containerType, fraction === "" ? undefined : fraction))
    .map((subscription) => {
      const option = optionOf(subscription, subscriptionLabel(subscription))
      const quantity = Number(typed(subscription, "quantity") ?? "1")
      if (!Number.isInteger(quantity) || quantity < 1) return option
      const placed = servings.filter((period) => period.subscriptionId === subscription.id).map((period) => ({ validFrom: period.from, validTo: period.until }))
      const inService = peakInForce(placed, from)
      return inService < quantity ? option : { ...option, label: `${option.label} · ${fullLabel(inService, quantity)}`, disabled: true }
    })
}

/** The form's multiselect of the projects an unloading station serves (#759), by web id, on the station's record; empty is every project. */
export const STATION_PROJECTS_KEY = "servedProjectIds"

/** What a station naming no project reads as. */
export const EVERY_PROJECT = "Every project"

/**
 * Whether a station's record serves the project a form names (#759,
 * `servesProject` in @waste/domain/resources/places): one naming no project
 * serves every one; every station before a project is known.
 */
export function stationServes(record: Pick<BusinessRecord, "submittedValues">, projectId: string | undefined): boolean {
  if (projectId === undefined || projectId === "") return true
  const served = splitList(typeof record.submittedValues?.[STATION_PROJECTS_KEY] === "string" ? record.submittedValues[STATION_PROJECTS_KEY] : undefined)
  return servesProject(served, projectId)
}

/** The fleet's rows and the places', the depots apart from the unloading stations: what a crew or a route's ends are picked from. */
export type FleetAndPlaces = {
  /** The fleet module's rows, powered vehicles and trailers alike. */
  fleet: readonly BusinessRecord[]
  drivers: readonly BusinessRecord[]
  depots: readonly BusinessRecord[]
  stations: readonly BusinessRecord[]
}

/**
 * The rows a vehicle, trailer, driver, depot or unloading station field
 * offers, each of its own kind (#179) and of the form's project (#673): the
 * one the route runs in, or the one the form picked. The API takes a vehicle,
 * a trailer, a driver and a depot of the route's project alone ("Not a
 * powered vehicle of this project"), and an unloading station of the
 * company that serves the project — names it, or names none (`stationServes`,
 * #759). A field whose relation names the statuses the API
 * takes a new reference in offers those alone (`statusOffered`, #759): a
 * route's vehicle, trailer and driver active, its station active or seasonal
 * (`ROUTE_VEHICLES`, `ROUTE_DRIVERS`, `RECEIVING_STATIONS`), the value a form
 * opens with kept apart (`keptOptions`). Every row before a project is known;
 * undefined for any other field.
 */
export function fleetAndPlaceRows(field: Pick<BusinessFormField, "id" | "relation">, rows: FleetAndPlaces, projectId: string | undefined): BusinessRecord[] | undefined {
  const ofProject = (records: readonly BusinessRecord[]) => recordsForProject(records, projectId).filter((record) => statusOffered(field.relation, record))
  switch (field.id) {
    case "vehicleId":
      return ofProject(rows.fleet.filter((record) => !isTrailerRecord(record)))
    case "trailerId":
      return ofProject(rows.fleet.filter(isTrailerRecord))
    case "driverId":
      return ofProject(rows.drivers)
    case "depotId":
      return ofProject(rows.depots)
    case "unloadingStationId":
      return ofProject(rows.stations).filter((record) => stationServes(record, projectId))
    default:
      return undefined
  }
}

/**
 * The containers Add stop offers for a stop at a container (#111): a stop
 * empties, repairs or takes away a container where its placement serves on
 * the route's service date, so a container no placement serves today or
 * later is left out — the API refuses it as having no place to collect it
 * at. A delivery brings a container from stock, which serves nowhere yet, so
 * it is offered every container.
 */
export function stopContainerRows(records: readonly BusinessRecord[], service: unknown): BusinessRecord[] {
  return service === "deliver" ? [...records] : records.filter(containerServesAhead)
}

/**
 * The options with the value a form opens with kept among them — by the name
 * `labelOf` gives it where no offered row holds it (another project's, or one
 * whose status takes no new reference), else as its id chip, each pick of a
 * multiselect on its own — so an existing reference is never refused as no
 * longer permitted.
 */
export function keptOptions(
  field: Pick<BusinessFormField, "type">,
  offered: readonly BusinessFormOption[],
  current: unknown,
  labelOf: (value: string) => string | undefined = () => undefined,
): readonly BusinessFormOption[] {
  if (typeof current !== "string" || current.trim() === "") return offered
  const values = field.type === "multiselect" ? splitList(current) : [current]
  const missing = values.filter((value) => !offered.some((option) => option.value === value))
  return missing.length === 0 ? offered : [...offered, ...missing.map((value) => ({ value, label: labelOf(value) ?? value }))]
}
