// The Registry's closed lists: every kind, status, role, purpose, mode and
// unit the context's rows may carry, spelled once (Issue #78). The database
// reads them into its `CHECK ... in (...)` constraints (`oneOf` in
// packages/db/src/schema/checks.ts) and the contracts read them into their
// `z.enum`, so the check at the API boundary and the check in the table cannot
// drift and there is no lockstep test to write.
//
// A value is a kebab-case token, lowercase words joined by single hyphens: it
// goes into a migration as a SQL literal and onto the wire as an enum member,
// and those are the same string. Adding one is a code change and a migration,
// since the table's check names its values; the schema-drift test says so by
// failing while drizzle-kit has a statement to write for the schema.
//
// A list is exported as a `readonly` tuple with a type read off it, so a
// column, a form field and a route parameter all narrow to the same union.
// `REGISTRY_VOCABULARIES` names them all for a test that walks them.

/** What stands on the Property, which decides what may be collected there. */
export const PROPERTY_KINDS = ["residential", "commercial", "public", "mixed", "other"] as const
/** Whether the Property is served. */
export const PROPERTY_STATUSES = ["active", "inactive"] as const

/** How a Waste Fraction is treated once collected (M13 of #293), the waste hierarchy's steps: composting and digestion count as recycling, as the EU's municipal recycling target counts them; a fraction with none set is reported as not recycled. */
export const WASTE_TREATMENTS = ["reuse", "recycling", "energy-recovery", "disposal"] as const

/** Whose Container it is; `unrecorded` is what an imported registry usually says. */
export const CONTAINER_OWNERSHIPS = ["company", "customer", "unrecorded"] as const
/** What a code read off a bin names a Container by (O19 of #290): the visible label, the printed barcode, the RFID tag, or the maker's serial number. */
export const CONTAINER_IDENTIFIERS = ["label", "barcode", "rfid", "serial-number"] as const
/** What a Tank Installation is (M11 of #293): a septic tank that settles sludge before an outlet, a holding tank with no outlet that is emptied whole, a small treatment plant, or a grease separator. */
export const TANK_KINDS = ["septic-tank", "holding-tank", "small-treatment-plant", "grease-separator"] as const
/** Where a Tank Installation lets its water out: a soakaway, a sand filter, a watercourse, the sewer, or nowhere — a holding tank's. */
export const TANK_OUTLETS = ["soakaway", "sand-filter", "watercourse", "sewer", "none"] as const
/** What a Tank Inspection found: nothing to say, remarks, defects to put right, or a tank that fails. */
export const TANK_INSPECTION_OUTCOMES = ["approved", "remarks", "defects", "failed"] as const

export type PropertyKind = (typeof PROPERTY_KINDS)[number]
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number]
export type ContainerOwnership = (typeof CONTAINER_OWNERSHIPS)[number]
export type ContainerIdentifier = (typeof CONTAINER_IDENTIFIERS)[number]
export type TankKind = (typeof TANK_KINDS)[number]
export type TankOutlet = (typeof TANK_OUTLETS)[number]
export type TankInspectionOutcome = (typeof TANK_INSPECTION_OUTCOMES)[number]
export type WasteTreatment = (typeof WASTE_TREATMENTS)[number]

// The statuses that take a new reference (`@waste/domain/status-gates`): a
// place is served — a container placed, a stop added at it — while its
// property is active (`@waste/domain/registry/served-places`).

/** A Property served. */
export const SERVED_PROPERTY_STATUSES = ["active"] as const satisfies readonly PropertyStatus[]

/** Every list of this module by its name, for a test that walks them and for a reader looking for the whole vocabulary at once. */
export const REGISTRY_VOCABULARIES = {
  WASTE_TREATMENTS,
  PROPERTY_KINDS,
  PROPERTY_STATUSES,
  CONTAINER_OWNERSHIPS,
  CONTAINER_IDENTIFIERS,
  TANK_KINDS,
  TANK_OUTLETS,
  TANK_INSPECTION_OUTCOMES,
} as const satisfies Record<string, readonly [string, ...string[]]>
