// A Service Provider's standing with the company (#739, `../lifecycle`):
// active or inactive, either undone by the other, moved by the API's two
// commands, `POST /service-providers/:id/deactivate` and `/reactivate`,
// never by a patch.
//
// Deactivating ends the relationship from now on, and is refused while the
// provider still holds live work, as a vehicle is not retired and a driver
// not taken out of service under it (resources/lifecycles): an open route
// planned for it, a collection group of a route scheme in force today that
// names it, a live allocation of one of its vehicles or drivers, or a Service
// Area it is awarded today or later. The refusal counts each, so the office
// knows what to end or hand over first. An inactive provider keeps every
// reference already made; it is named afresh by nothing (`refuseInactiveProvider`).
import { anyToAny, type Lifecycle } from "../lifecycle"
import { refuseUnless } from "../status-gates"
import { count } from "../text"
import { ACTIVE_SERVICE_PROVIDER_STATUSES, SERVICE_PROVIDER_STATUSES, type ServiceProviderStatus } from "./vocabulary"

export const SERVICE_PROVIDER_LIFECYCLE: Lifecycle<ServiceProviderStatus> = anyToAny(SERVICE_PROVIDER_STATUSES)

/** What names a provider afresh, as a refusal says it: "a route", "a collection group", "a vehicle", "a driver", "a service area". */
export type ProviderReference = "a route" | "a collection group" | "a vehicle" | "a driver" | "a service area"

/** What a body naming an inactive provider is told: "Nordic Haul ApS is inactive; a route needs an active service provider". */
export const providerIsInactive = (name: string, by: ProviderReference): string => `${name} is inactive; ${by} needs an active service provider`

/** A provider named afresh is active: an inactive one is refused naming it. A conflict, after every invalid value. */
export function refuseInactiveProvider(status: ServiceProviderStatus, name: string, by: ProviderReference): void {
  refuseUnless(status, ACTIVE_SERVICE_PROVIDER_STATUSES, providerIsInactive(name, by))
}

/** The live work a provider holds, counted: what a deactivation would strand. */
export type ProviderWork = { openRoutes: number; groups: number; allocations: number; awards: number }

/** Whether the provider holds no live work at all. */
export const holdsNoWork = (work: ProviderWork): boolean => work.openRoutes === 0 && work.groups === 0 && work.allocations === 0 && work.awards === 0

/**
 * What a deactivation under live work is refused with, each kind counted and
 * the kinds held named alone: "Nordic Haul ApS still holds live work: 2 open
 * routes and 1 collection group of a route scheme in force; end or hand them
 * over first".
 */
export function providerHoldsWork(name: string, work: ProviderWork): string {
  const held = [
    work.openRoutes > 0 ? count(work.openRoutes, "open route") : null,
    work.groups > 0 ? `${count(work.groups, "collection group")} of a route scheme in force` : null,
    work.allocations > 0 ? `${count(work.allocations, "live allocation")} of its vehicles or drivers` : null,
    work.awards > 0 ? `${count(work.awards, "service area award")} running today or later` : null,
  ].filter((part): part is string => part !== null)
  const listed = held.length <= 1 ? held.join("") : `${held.slice(0, -1).join(", ")} and ${held[held.length - 1]}`
  const total = work.openRoutes + work.groups + work.allocations + work.awards
  return `${name} still holds live work: ${listed}; end or hand ${total === 1 ? "it" : "them"} over first`
}
