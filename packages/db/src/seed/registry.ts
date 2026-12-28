// The Registry's demo rows (2026-09-25): what `pnpm db:seed` writes into the
// Registry's tables (Issue #78). They were derived from the web prototype's
// fixtures, which went once these modules read the API alone: the seed is the
// demo tenant's one source, and local development and e2e read it through the
// API.
//
// The explicit rows are literals here. The two generated sets — the fifty
// seeded properties and the hundred seeded containers — are
// `@waste/fixtures/seeded-registry`'s (issue #99), its tables and
// arithmetic.
// `__tests__/seed-registry-generator.test.ts` holds these rows to it.
// REGISTRY_IDS keys every row by the prototype's record id (`asset-82014`,
// `property-seed-101`).
//
// Where a fixture value is read into a column it does not spell exactly, the
// rule is written beside the table it applies to, and every such rule is
// listed in the pull request that added it. The ones that shape the picture:
//
//   Scope. Waste fractions and container types are the company's; everything
//   else is a project's. The prototype scopes its frequencies to Copenhagen
//   Central AND Harbor Commercial, so both carry a row per cadence; Cairo Operations has no Registry
//   fixture and gets nothing here.
//
//   Statuses and kinds. A closed list here is
//   `@waste/domain/registry/vocabulary`. A property the prototype calls Active
//   or Data issue is `active`; Prospect and On hold are `inactive` (not served
//   today). A property's kind is the fixture's
//   Property type; Sundbyvej 91's own record carries none, and the one fixture
//   fact that names it is its container BIN-44831's "Property type:
//   Commercial", so it is `commercial`. Every other status maps by name.
//
//   Placements. The demo office has placed its residual, paper, cardboard and
//   glass containers (`PLACED_AS`): each in service stands at its property
//   from 2026-01-01, or from the day its record says it is installed, open
//   ended, with the fraction it takes and how often it is emptied. Paper is
//   placed as Cardboard, the one fraction the prototype's "Paper & cardboard"
//   can name, and a placed container is of the type its fraction is collected
//   in — a 240 L bin for residual, a 660 L bin for cardboard, an igloo for
//   glass — whatever type the fixture's rotation gives it. A container of any
//   other fraction is seeded and stands unplaced, BIN-82014 among them, so the
//   demo has containers to place; so does one in storage, in transit, ended,
//   or at a property that is not a fixture (BIN-66420).
//
//   Points. A property on a gazetteer street is located where the map places
//   it: `knownAddressLocation` from @waste/fixtures over its FIXTURE_GAZETTEER,
//   the table the web's map places through, rounded to six decimals (about a
//   decimetre), so the stored point is the derived one. Dock 4's own service
//   address is not on a gazetteer street; it is placed as its container
//   BIN-77104 is, by the container's Address fact "Harbor Offices, Dock 4"
//   with the container's Property fact, "Harbor Offices", as the seed — not
//   the property's name.
//
//   Map places (Issue #156). A container's Planning area, Address and
//   Property facts are copied as where the prototype's map places it
//   (`mapped`): no Registry column holds them — a container carries no
//   location and no area — and Planning's seed draws each planning area's
//   boundary around them (planning.ts).
//
//   Left out, having no column: a property's PropertyID (P-88014) — its
//   Property number (CPH-001882) is the `registry_id` — a container's calendar
//   and route scheme (Planning's and Resources' own rows say those), and every
//   metric and free-text count ("24 records", "118 properties").
//
// Every reference from one row to another goes through `required` or
// `requiredSpec`, so a key misspelled here is this file's own sentence and
// not a 23502 from the database or a TypeError from a Map.
import type { Point } from "@waste/contracts/geojson"
import type { ContainerOwnership, PropertyKind, PropertyStatus } from "@waste/domain/registry/vocabulary"
import { FIXTURE_GAZETTEER } from "@waste/fixtures/gazetteer"
import { knownAddressLocation } from "@waste/fixtures/positions"
import {
  SEEDED_CONTAINER_COUNT,
  SEEDED_PROPERTY_COUNT,
  seededContainer,
  seededProperty,
  type SeededContainer,
  type SeededOwnership,
  type SeededPropertyStatus,
  type SeededPropertyType,
} from "@waste/fixtures/seeded-registry"
import { SERVICE_FREQUENCIES, type ServiceFrequencyId } from "@waste/fixtures/service-frequencies"
import type { FixtureContainerType } from "@waste/fixtures/taxonomy"

import type { Tx } from "../client"
import { containerType, serviceFrequency, wasteFraction } from "../schema/catalogue"
import { container, containerServicePlacement } from "../schema/containers"
import { property } from "../schema/properties"
import { counted, DEMO_COMPANY_ID, DEMO_PROJECT_IDS, keyed, required, type DemoKind } from "./ids"
import { upsertOwned } from "./upsert"

const COMPANY_ID = DEMO_COMPANY_ID

/** The projects the Registry fixtures scope to; Cairo Operations has none. */
const REGISTRY_PROJECTS = ["copenhagen", "harbor"] as const
/** A project the catalogue is in. */
export type RegistryProject = (typeof REGISTRY_PROJECTS)[number]
const projectIdOf = (project: RegistryProject): string => DEMO_PROJECT_IDS[project]

// The seven fractions the seeded containers rotate through, then the two only
// the explicit containers carry (BIN-66420 takes "Residual · Mixed", BIN-11862
// wastewater). The key is the container form's option value where the form
// has one; the name is the display vocabulary the fixtures spell. The waste
// code (#291 slice 29) is the European List of Waste's entry a household
// collection of the fraction is reported under — mixed municipal waste,
// separately collected kitchen waste, paper, and the packaging codes of
// chapter 15 where the fraction is packaging — which the seed owns as it
// owns the name, so a seeded database migrated past the column gains the
// codes on its next seed; "Mixed" and "Wastewater" have none.
// Each with its treatment (M13 of #293): residual waste to an
// energy-from-waste plant, organic to biogas or compost, the dry recyclables recycled; a mixed
// load and wastewater carry none, since how they are treated depends on where they go.
// And a density, kg per cubic metre as it lies in a container (O10 of #290): typical figures,
// not measurements — the company sets its own, so the seed writes them on insert alone and
// never over a figure the company set or cleared.
const WASTE_FRACTIONS = [
  ["residual", "Residual", "200301", "energy-recovery", 150],
  ["organic", "Organic", "200108", "recycling", 400],
  ["paper", "Paper", "200101", "recycling", 80],
  ["cardboard", "Cardboard", "150101", "recycling", 50],
  ["glass", "Glass", "150107", "recycling", 300],
  ["plastic", "Plastic", "150102", "recycling", 40],
  ["metal", "Metal", "150104", "recycling", 80],
  ["mixed", "Mixed", null, null, 120],
  ["wastewater", "Wastewater", null, null, 1000],
] as const
type WasteFractionKey = (typeof WASTE_FRACTIONS)[number][0]

// The demo tenant's container types (`FIXTURE_CONTAINER_TYPES`,
// @waste/fixtures/taxonomy), with the volume read off the name. The key
// follows the container form's enum ids (`two-wheel-240`, `four-wheel-660`,
// `four-wheel-1100`, `wastewater-3000`) and spells the rest the same way.
// And the seconds an emptying takes at the kerb (O10 of #290): typical figures — a bin wheeled
// to the lift, a crane over an igloo or an underground container, a tank pumped — which the
// company sets its own over, written on insert alone like the densities.
const CONTAINER_TYPES = [
  ["two-wheel-140", "Two-wheel bin · 140 L", 140, 30],
  ["two-wheel-240", "Two-wheel bin · 240 L", 240, 30],
  ["four-wheel-660", "Four-wheel bin · 660 L", 660, 75],
  ["four-wheel-1100", "Four-wheel bin · 1,100 L", 1100, 75],
  ["igloo-2500", "Igloo · 2,500 L", 2500, 180],
  ["underground-5000", "Underground · 5,000 L", 5000, 300],
  ["wastewater-3000", "Wastewater tank · 3,000 L", 3000, 900],
] as const satisfies readonly (readonly [string, FixtureContainerType, number, number])[]
type ContainerTypeKey = (typeof CONTAINER_TYPES)[number][0]

/** A container type's key by the name the taxonomy spells it in: `Two-wheel bin · 240 L` is `two-wheel-240`. */
export const CONTAINER_TYPE_KEYS: Readonly<Record<string, ContainerTypeKey>> = Object.fromEntries(CONTAINER_TYPES.map(([key, name]) => [name, key]))

/**
 * What a container of a fraction is placed as: the fraction its placement
 * names and the type it is. A fraction absent here is not placed, and its
 * containers stand unplaced by design — the one lookup in this file whose miss
 * is a meaning and not a mistake.
 */
const PLACED_AS: Partial<Record<WasteFractionKey, { fraction: WasteFractionKey; containerType: ContainerTypeKey }>> = {
  residual: { fraction: "residual", containerType: "two-wheel-240" },
  paper: { fraction: "cardboard", containerType: "four-wheel-660" },
  cardboard: { fraction: "cardboard", containerType: "four-wheel-660" },
  glass: { fraction: "glass", containerType: "igloo-2500" },
}

const round6 = (value: number): number => Math.round(value * 1e6) / 1e6

/** Where the map places an address, as the point the column stores; null off the gazetteer. */
function placedAt(address: string, seed: string): Point | null {
  const at = knownAddressLocation(address, FIXTURE_GAZETTEER, seed)
  return at ? { type: "Point", coordinates: [round6(at.lng), round6(at.lat)] } : null
}

type PropertySpec = {
  key: string
  project: RegistryProject
  name: string
  address: string
  /** Where the map places it when that is not its own address: Dock 4 is placed as its container is. */
  placedAs?: { address: string; seed: string }
  registryId: string
  kind: PropertyKind
  status: PropertyStatus
  notes: string | null
}

const PARKVEJ_18: PropertySpec = {
  key: "property-parkvej-18",
  project: "copenhagen",
  name: "Parkvej 18",
  address: "Parkvej 18, 2100 København Ø",
  registryId: "CPH-001882",
  kind: "residential",
  status: "active",
  notes: "Multi-unit residential property with locked-yard access and organic, paper, and residual services.",
}

// A Prospect: not served yet, so `inactive`. Placed by
// BIN-77104's Address and Property facts, since "Dock 4, Nordhavn" is on no
// gazetteer street.
const DOCK_4: PropertySpec = {
  key: "property-dock-4",
  project: "harbor",
  name: "Dock 4 · Harbor Offices",
  address: "Dock 4, Nordhavn",
  placedAs: { address: "Harbor Offices, Dock 4", seed: "Harbor Offices" },
  registryId: "CPH-004201",
  kind: "commercial",
  status: "inactive",
  notes: "Commercial property awaiting container capacity review.",
}

// A Data issue in the prototype: still served, so `active`. Its record names
// no type; its container BIN-44831 says "Property type: Commercial".
const SUNDBYVEJ_91: PropertySpec = {
  key: "property-sundbyvej-91",
  project: "copenhagen",
  name: "Sundbyvej 91",
  address: "Sundbyvej 91, 2300 København S",
  registryId: "CPH-009114",
  kind: "commercial",
  status: "active",
  notes: "Registry synchronization found a duplicate service address and conflicting building identifier.",
}

const EXPLICIT_PROPERTIES: readonly PropertySpec[] = [PARKVEJ_18, DOCK_4, SUNDBYVEJ_91]

// The seeded properties, read from @waste/fixtures' generator: the type the
// prototype shows is the kind by name, and a status is read as "Statuses and
// kinds" above says — Active is active, Prospect and On hold inactive.
const SEEDED_PROPERTY_KINDS = {
  Residential: "residential",
  Commercial: "commercial",
  "Mixed use": "mixed",
} as const satisfies Record<SeededPropertyType, PropertyKind>
const SEEDED_PROPERTY_STATUSES = {
  Active: "active",
  Prospect: "inactive",
  "On hold": "inactive",
} as const satisfies Record<SeededPropertyStatus, PropertyStatus>

function seededPropertySpec(index: number): PropertySpec {
  const seeded = seededProperty(index)
  return {
    key: seeded.recordId,
    project: seeded.project,
    name: seeded.name,
    address: seeded.address,
    registryId: seeded.propertyNumber,
    kind: SEEDED_PROPERTY_KINDS[seeded.propertyType],
    status: SEEDED_PROPERTY_STATUSES[seeded.status],
    notes: null,
  }
}

const PROPERTIES: readonly PropertySpec[] = [...EXPLICIT_PROPERTIES, ...Array.from({ length: SEEDED_PROPERTY_COUNT }, (_, index) => seededPropertySpec(index))]

/** The first day a seeded container stands at its property, unless its record says a later one. */
const PLACED_FROM = "2026-01-01"
/** The first day of a container the prototype marks Future, and of one at a Prospect. */
const FUTURE_PLACEMENT_FROM = "2026-10-01"

type StandsSpec = {
  property: string
  fraction: WasteFractionKey
  frequency: ServiceFrequencyId | null
  /** The first day it stands there. */
  from: string
}
/**
 * Where the prototype's map places a container, and the planning area its
 * record files it under: its Address fact, placed with its Property fact as
 * the seed, and its planning-area link — the typed `planningAreaId` the
 * stop-match resolver read, a prototype record id. Nothing of it is a
 * Registry column (a container carries no location and no area); Planning's
 * seed draws each area's boundary around these (planning.ts).
 */
type MappedSpec = { area: string; address: string; seed: string }
type ContainerSpec = {
  key: string
  project: RegistryProject
  label: string
  containerType: ContainerTypeKey
  barcode: string
  rfid: string | null
  serialNumber: string
  ownership: ContainerOwnership
  /** Where the prototype says it stands, or null for one in storage, in transit or ended. */
  stands: StandsSpec | null
  /** Where its map places it, or null for one the map does not place: in storage, in transit or ended. */
  mapped: MappedSpec | null
}

const EXPLICIT_CONTAINERS: readonly ContainerSpec[] = [
  {
    key: "asset-82014",
    project: "copenhagen",
    label: "BIN-82014",
    containerType: "two-wheel-240",
    barcode: "WH82014",
    rfid: "E2003412",
    serialNumber: "OTTO-24-82014",
    ownership: "company",
    stands: { property: PARKVEJ_18.key, fraction: "organic", frequency: "freq-every-2-weeks", from: PLACED_FROM },
    mapped: { area: "area-osterbro-contract", address: "Parkvej 18, 2100 Copenhagen Ø", seed: "Parkvej 18" },
  },
  {
    key: "asset-44831",
    project: "copenhagen",
    label: "BIN-44831",
    // Glass is collected in an igloo (`PLACED_AS`), not in the fixture's 1,100 L bin.
    containerType: "igloo-2500",
    barcode: "WH44831",
    rfid: null,
    serialNumber: "SULO-22-44831",
    ownership: "customer",
    stands: { property: SUNDBYVEJ_91.key, fraction: "glass", frequency: "freq-monthly", from: PLACED_FROM },
    mapped: { area: "area-amager-1", address: "Sundbyvej 91, 2300 Copenhagen S", seed: "Sundbyvej 91" },
  },
  {
    key: "asset-99017",
    project: "copenhagen",
    label: "BIN-99017",
    containerType: "four-wheel-660",
    barcode: "WH99017",
    rfid: "E2008890",
    serialNumber: "SSI-26-99017",
    ownership: "company",
    stands: null,
    mapped: null,
  },
  {
    key: "asset-77104",
    project: "harbor",
    label: "BIN-77104",
    // Cardboard is collected in a 660 L bin (`PLACED_AS`), not in the fixture's 1,100 L one.
    containerType: "four-wheel-660",
    barcode: "WH77104",
    rfid: "E20077104",
    serialNumber: "SULO-26-77104",
    ownership: "company",
    stands: { property: DOCK_4.key, fraction: "cardboard", frequency: "freq-weekly", from: "2026-09-01" },
    mapped: { area: "area-harbor-1", address: "Harbor Offices, Dock 4", seed: "Harbor Offices" },
  },
  {
    // Nørrebrogade 144 is not a fixture property, so the container stands
    // unplaced; the map still places it, on a street it knows.
    key: "asset-66420",
    project: "copenhagen",
    label: "BIN-66420",
    containerType: "four-wheel-660",
    barcode: "WH66420",
    rfid: null,
    serialNumber: "SSI-23-66420",
    ownership: "unrecorded",
    stands: null,
    mapped: { area: "area-indreby", address: "Nørrebrogade 144, 2200 Copenhagen N", seed: "Nørrebrogade 144" },
  },
  {
    key: "asset-50318",
    project: "copenhagen",
    label: "BIN-50318",
    containerType: "two-wheel-240",
    barcode: "WH50318",
    rfid: "E20050318",
    serialNumber: "OTTO-18-50318",
    ownership: "customer",
    stands: null,
    mapped: null,
  },
  {
    key: "asset-11862",
    project: "copenhagen",
    label: "BIN-11862",
    containerType: "wastewater-3000",
    barcode: "WH11862",
    rfid: "E20011862",
    serialNumber: "WTT-25-11862",
    ownership: "company",
    stands: null,
    mapped: null,
  },
]

// The seeded containers, read from @waste/fixtures' generator: the property
// it stands at, its fraction and type found by the names the catalogue above
// spells, its ownership, its frequency promise, whether the prototype's status
// cycle puts it in storage (unplaced, off the map) or in the future, and, in
// service, the planning area it files under
// and the address the map places it at, its property's.
const SEEDED_OWNERSHIPS = {
  "Company owned": "company",
  "Customer owned": "customer",
} as const satisfies Record<SeededOwnership, ContainerOwnership>

function wasteFractionKeyNamed(name: string): WasteFractionKey {
  const found = WASTE_FRACTIONS.find(([, fractionName]) => fractionName === name)
  if (!found) throw new Error(`registry seed: no waste fraction is named ${name}`)
  return found[0]
}

function containerTypeKeyNamed(name: string): ContainerTypeKey {
  const key = CONTAINER_TYPE_KEYS[name]
  if (!key) throw new Error(`registry seed: no container type is named ${name}`)
  return key
}

/** The type a seeded container is seeded as: the one its fraction is placed in, where it stands placed, and otherwise the type the fixture's rotation gives it. */
const seededContainerTypeOf = (seeded: SeededContainer): ContainerTypeKey =>
  (seeded.inService ? PLACED_AS[wasteFractionKeyNamed(seeded.fraction)]?.containerType : undefined) ?? containerTypeKeyNamed(seeded.containerType)

function seededContainerSpec(index: number): ContainerSpec {
  const seeded = seededContainer(index)
  const standsAt = seededProperty(seeded.propertyIndex)
  return {
    key: seeded.recordId,
    project: seeded.project,
    label: seeded.label,
    containerType: seededContainerTypeOf(seeded),
    barcode: seeded.barcode,
    rfid: seeded.rfid,
    serialNumber: seeded.serialNumber,
    ownership: SEEDED_OWNERSHIPS[seeded.ownership],
    stands: seeded.inService
      ? {
          property: standsAt.recordId,
          fraction: wasteFractionKeyNamed(seeded.fraction),
          frequency: seeded.serviceFrequencyId,
          from: seeded.status === "Future" || standsAt.status === "Prospect" ? FUTURE_PLACEMENT_FROM : PLACED_FROM,
        }
      : null,
    mapped: seeded.planningArea ? { area: seeded.planningArea.id, address: standsAt.address, seed: standsAt.name } : null,
  }
}

const CONTAINERS: readonly ContainerSpec[] = [...EXPLICIT_CONTAINERS, ...Array.from({ length: SEEDED_CONTAINER_COUNT }, (_, index) => seededContainerSpec(index))]

/** The spec keyed `key`, or this file's own sentence: never a TypeError from a Map. */
function requiredSpec<T>(specs: ReadonlyMap<string, T>, key: string, what: string): T {
  const spec = specs.get(key)
  if (spec === undefined) throw new Error(`registry seed: no ${what} is keyed ${key}`)
  return spec
}

/** Every Registry id, keyed by the prototype's record id (or the name it goes by). */
export type RegistryIds = {
  wasteFractions: Readonly<Record<string, string>>
  containerTypes: Readonly<Record<string, string>>
  serviceFrequencies: Readonly<Record<RegistryProject, Readonly<Record<string, string>>>>
  properties: Readonly<Record<string, string>>
  containers: Readonly<Record<string, string>>
  /** By the container placed. */
  containerServicePlacements: Readonly<Record<string, string>>
}

type RegistryRows = {
  wasteFractions: (typeof wasteFraction.$inferInsert)[]
  containerTypes: (typeof containerType.$inferInsert)[]
  serviceFrequencies: (typeof serviceFrequency.$inferInsert)[]
  properties: (typeof property.$inferInsert)[]
  containers: (typeof container.$inferInsert)[]
  containerServicePlacements: (typeof containerServicePlacement.$inferInsert)[]
}

export type RegistryCounts = { [K in keyof RegistryRows]: number }

function build(): { ids: RegistryIds; rows: RegistryRows } {
  const wasteFractionIds = keyed(WASTE_FRACTIONS, ([key]) => key, "wasteFraction")
  const containerTypeIds = keyed(CONTAINER_TYPES, ([key]) => key, "containerType")
  const perProject = (kind: DemoKind, keys: readonly string[]): Record<RegistryProject, Record<string, string>> => {
    const next = counted(kind)
    return Object.fromEntries(REGISTRY_PROJECTS.map((project) => [project, Object.fromEntries(keys.map((key) => [key, next()]))])) as Record<
      RegistryProject,
      Record<string, string>
    >
  }
  const serviceFrequencyIds = perProject(
    "serviceFrequency",
    SERVICE_FREQUENCIES.map((definition) => definition.id),
  )
  const propertyIds = keyed(PROPERTIES, (spec) => spec.key, "property")
  const propertyByKey = new Map(PROPERTIES.map((spec) => [spec.key, spec]))
  const containerIds = keyed(CONTAINERS, (spec) => spec.key, "container")

  const wasteFractionId = (key: string) => required(wasteFractionIds, key, "waste fraction")
  const containerTypeId = (key: string) => required(containerTypeIds, key, "container type")
  const serviceFrequencyId = (project: RegistryProject, key: string) => required(serviceFrequencyIds[project], key, `${project} service frequency`)
  const propertyId = (key: string) => required(propertyIds, key, "property")
  const propertyOf = (key: string) => requiredSpec(propertyByKey, key, "property")

  const rows: RegistryRows = {
    wasteFractions: WASTE_FRACTIONS.map(([key, name, wasteCode, treatment, densityKgPerCubicMetre]) => ({ id: wasteFractionId(key), companyId: COMPANY_ID, key, name, wasteCode, treatment, densityKgPerCubicMetre })),
    containerTypes: CONTAINER_TYPES.map(([key, name, volumeLitres, serviceSeconds]) => ({ id: containerTypeId(key), companyId: COMPANY_ID, name, volumeLitres, serviceSeconds })),
    // The catalogue's definitions, one row per project the definition names (both). Each shape
    // satisfies `service_frequency_shape`: a rate with one interval or none, or no rate and no interval.
    serviceFrequencies: REGISTRY_PROJECTS.flatMap((project) =>
      SERVICE_FREQUENCIES.map(({ id, name, description, collectionsPerWeek, weeksBetween, daysBetween }) => ({
        id: serviceFrequencyId(project, id),
        companyId: COMPANY_ID,
        projectId: projectIdOf(project),
        name,
        description,
        collectionsPerWeek,
        weeksBetween,
        daysBetween,
      })),
    ),
    properties: PROPERTIES.map((spec) => ({
      id: propertyId(spec.key),
      companyId: COMPANY_ID,
      projectId: projectIdOf(spec.project),
      name: spec.name,
      address: spec.address,
      registryId: spec.registryId,
      kind: spec.kind,
      location: spec.placedAs ? placedAt(spec.placedAs.address, spec.placedAs.seed) : placedAt(spec.address, spec.name),
      notes: spec.notes,
      status: spec.status,
    })),
    containers: CONTAINERS.map((spec) => ({
      id: required(containerIds, spec.key, "container"),
      companyId: COMPANY_ID,
      projectId: projectIdOf(spec.project),
      label: spec.label,
      containerTypeId: containerTypeId(spec.containerType),
      barcode: spec.barcode,
      rfid: spec.rfid,
      serialNumber: spec.serialNumber,
      ownership: spec.ownership,
      notes: null,
    })),
    containerServicePlacements: [],
  }

  type Placement = { container: ContainerSpec; stands: StandsSpec; fraction: WasteFractionKey }
  const placements = CONTAINERS.flatMap((spec): Placement[] => {
    const placed = spec.stands ? PLACED_AS[spec.stands.fraction] : undefined
    return spec.stands && placed ? [{ container: spec, stands: spec.stands, fraction: placed.fraction }] : []
  })
  const placementIds = keyed(placements, ({ container: spec }) => spec.key, "containerServicePlacement")
  rows.containerServicePlacements = placements.map(({ container: spec, stands, fraction }) => {
    const at = propertyOf(stands.property)
    if (at.project !== spec.project) throw new Error(`registry seed: ${stands.property} is not in ${spec.key}'s project`)
    return {
      id: required(placementIds, spec.key, "placement"),
      companyId: COMPANY_ID,
      projectId: projectIdOf(spec.project),
      validFrom: stands.from,
      validTo: null,
      containerId: required(containerIds, spec.key, "container"),
      propertyId: propertyId(stands.property),
      wasteFractionId: wasteFractionId(fraction),
      serviceFrequencyId: stands.frequency === null ? null : serviceFrequencyId(spec.project, stands.frequency),
    }
  })

  return {
    ids: {
      wasteFractions: wasteFractionIds,
      containerTypes: containerTypeIds,
      serviceFrequencies: serviceFrequencyIds,
      properties: propertyIds,
      containers: containerIds,
      containerServicePlacements: placementIds,
    },
    rows,
  }
}

const built = build()

export const REGISTRY_IDS: RegistryIds = built.ids

/** The rows themselves, for a test that wants to read what the seed proposes. */
export const REGISTRY_ROWS: Readonly<RegistryRows> = built.rows

/** A container the prototype's map places: which, where — the point a property here is stored at — and under which planning area its record files it. */
export type MapPlaced = { container: string; area: string; spot: Point }

/** Every container the map places, in the Registry's order; what Planning's seed draws the boundaries around. */
export const REGISTRY_MAP_PLACES: readonly MapPlaced[] = CONTAINERS.flatMap((spec) => {
  if (!spec.mapped) return []
  const spot = placedAt(spec.mapped.address, spec.mapped.seed)
  if (!spot) throw new Error(`registry seed: the map places ${spec.key} at ${spec.mapped.address}, which is on no gazetteer street`)
  return [{ container: spec.key, area: spec.mapped.area, spot }]
})

export const REGISTRY_COUNTS: RegistryCounts = Object.fromEntries(Object.entries(built.rows).map(([table, rows]) => [table, rows.length])) as RegistryCounts

/**
 * Writes the Registry into an open transaction, table by table in the order
 * the keys demand, and answers how many rows it changed. Upserts only: a row
 * the fixtures no longer name is left as it is, since nothing here is deleted
 * (a container's placement ends).
 */
export async function applyRegistry(tx: Tx): Promise<number> {
  const rows = REGISTRY_ROWS
  let changed = 0
  // `key` is set once (catalogue.ts): the seed spells it on insert and never rewrites it.
  changed += await upsertOwned(tx, wasteFraction, rows.wasteFractions, [wasteFraction.name, wasteFraction.wasteCode, wasteFraction.treatment])
  changed += await upsertOwned(tx, containerType, rows.containerTypes, [containerType.name, containerType.volumeLitres])
  changed += await upsertOwned(tx, serviceFrequency, rows.serviceFrequencies, [
    serviceFrequency.name,
    serviceFrequency.description,
    serviceFrequency.collectionsPerWeek,
    serviceFrequency.weeksBetween,
    serviceFrequency.daysBetween,
  ])
  changed += await upsertOwned(tx, property, rows.properties, [
    property.name,
    property.address,
    property.registryId,
    property.kind,
    property.location,
    property.notes,
    property.status,
  ])
  changed += await upsertOwned(tx, container, rows.containers, [
    container.label,
    container.containerTypeId,
    container.barcode,
    container.rfid,
    container.serialNumber,
    container.ownership,
    container.notes,
  ])
  changed += await upsertOwned(tx, containerServicePlacement, rows.containerServicePlacements, [
    containerServicePlacement.validFrom,
    containerServicePlacement.validTo,
    containerServicePlacement.containerId,
    containerServicePlacement.propertyId,
    containerServicePlacement.wasteFractionId,
    containerServicePlacement.serviceFrequencyId,
  ])
  return changed
}
