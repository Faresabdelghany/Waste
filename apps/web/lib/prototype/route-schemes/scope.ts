// Scheme-level scope vocabulary (guided setup step 1): the service type a
// route scheme plans for and, defined ONCE here, the container types each
// service type collects (round 3, 2026-09-16). The waste fraction is the
// Settings master-data list and is not repeated
// here. No asset-type ↔ service-type relation exists in the data model, so
// this table is the mapping; the group editor offers only a service type's
// container types and checkCollectionGroups names a group whose types fall
// outside it. Pure data — no UI or store dependencies.
//
// The first three values are the prototype's. Round 2's five (Collection,
// Exchange, Delivery, Removal, Cleaning) mapped to nothing and are not read:
// a stored "Collection" is treated as unset. Issue #42 (2026-09-24) added
// the two kinds of work the fleet already does and no service type named:
// crane emptying (WH-31, the Glass crane) and tank emptying (the vacuum
// tanker), so every container type in the vocabulary is plannable.

import type { FixtureContainerType } from "@waste/fixtures/taxonomy"

export const SCHEME_SERVICE_TYPES = [
  "Container collection",
  "Underground collection",
  "Kerbside collection",
  "Crane collection",
  "Tank emptying",
] as const

export type SchemeServiceType = (typeof SCHEME_SERVICE_TYPES)[number]

export const isSchemeServiceType = (value: unknown): value is SchemeServiceType =>
  typeof value === "string" && (SCHEME_SERVICE_TYPES as readonly string[]).includes(value)

/**
 * Container types (display vocabulary, matching.ts) per service type. Two-
 * wheel 140 L bins are kerbside bins too — the prototype's vocabulary had no
 * 140 L. A container type may belong to several service types (240 L is a
 * container-collection bin and a kerbside bin; Underground · 5,000 L has its
 * own service type and is crane-emptied, so it is also crane work — the same
 * statement CONTAINER_VEHICLE_COMPATIBILITY makes). Every type in the
 * vocabulary belongs to at least one service type; scope.test.ts holds it.
 */
export const SERVICE_TYPE_CONTAINER_TYPES: Readonly<Record<SchemeServiceType, readonly string[]>> = {
  "Container collection": ["Two-wheel bin · 240 L", "Four-wheel bin · 660 L", "Four-wheel bin · 1,100 L"],
  "Underground collection": ["Underground · 5,000 L"],
  "Kerbside collection": ["Two-wheel bin · 140 L", "Two-wheel bin · 240 L"],
  "Crane collection": ["Igloo · 2,500 L", "Underground · 5,000 L"],
  "Tank emptying": ["Wastewater tank · 3,000 L"],
} satisfies Record<SchemeServiceType, readonly FixtureContainerType[]>

/** The container types a scheme of this service type may collect; null = no service type, no restriction. */
export function allowedContainerTypes(serviceType: string | undefined): readonly string[] | null {
  return isSchemeServiceType(serviceType) ? SERVICE_TYPE_CONTAINER_TYPES[serviceType] : null
}

/** Every container type the table above names, under any service type. */
const MAPPED_CONTAINER_TYPES: ReadonlySet<string> = new Set(Object.values(SERVICE_TYPE_CONTAINER_TYPES).flat())

/**
 * Whether a scheme of this service type may collect the container type. The
 * table speaks the demo vocabulary's names only: a company's own container
 * type (the master data's, named as the company likes) is under no service
 * type there, so no service type restricts it.
 */
export function containerTypeAllowed(containerType: string, serviceType: string | undefined): boolean {
  const allowed = allowedContainerTypes(serviceType)
  return allowed === null || !MAPPED_CONTAINER_TYPES.has(containerType) || allowed.includes(containerType)
}

export function containerTypesOutsideServiceType(
  containerTypes: readonly string[],
  serviceType: string | undefined,
): string[] {
  return containerTypes.filter((type) => !containerTypeAllowed(type, serviceType))
}
