// Copenhagen Central's Drop-off Points (Issue #293 M3, seeded for #701): the
// places residents bring waste to themselves, which the published project's
// public map draws (demo.ts publishes it). Two recycling centres with weekly
// hours, closed on the project's holidays, and two bring banks on streets the
// Registry's properties stand on, open at all hours. Demo content written
// for the public pages, not copied from a fixture: the prototype has none.
//
// A point's code is set once, so it is written on insert alone; everything
// else is restored on every run, its status among it, since a point the
// office closes is off the public map the demo shows. Its fractions and its
// hours are sets the API replaces whole (`PUT /drop-off-points/{id}/fractions`
// and `/hours`), so they go through `replaceSets`, keyed by their content; a
// time is spelled as Postgres answers it (`10:00:00`), which is what the
// stored set is compared in. No dated exception is seeded: the holidays close
// the centres through the project's holiday list.
import type { Point } from "@waste/contracts/geojson"
import type { ServiceDay } from "@waste/domain/planning/vocabulary"
import type { DropOffPointKind } from "@waste/domain/resources/vocabulary"

import type { Tx } from "../client"
import { dropOffPoint, dropOffPointFraction, dropOffPointHours } from "../schema/drop-off-points"
import { DEMO_COMPANY_ID, DEMO_PROJECT_IDS, keyed, required } from "./ids"
import { REGISTRY_IDS } from "./registry"
import { replaceSets, upsertOwned } from "./upsert"

const COMPANY_ID = DEMO_COMPANY_ID
const PROJECT_ID = DEMO_PROJECT_IDS.copenhagen

const at = (lng: number, lat: number): Point => ({ type: "Point", coordinates: [lng, lat] })

const WEEKDAYS: readonly ServiceDay[] = ["monday", "tuesday", "wednesday", "thursday", "friday"]
const WEEKEND: readonly ServiceDay[] = ["saturday", "sunday"]

type Window = { days: readonly ServiceDay[]; opensAt: string; closesAt: string }

type PointSpec = {
  key: string
  code: string
  name: string
  kind: DropOffPointKind
  address: string
  location: Point
  publicNote: string | null
  /** The fractions it takes, by the Registry's keys. */
  fractions: readonly string[]
  /** Empty for a point open at all hours. */
  hours: readonly Window[]
}

const POINTS: readonly PointSpec[] = [
  {
    key: "gs-vermlandsgade",
    code: "GS-VERMLANDSGADE",
    name: "Genbrugsstation Vermlandsgade",
    kind: "recycling-centre",
    address: "Vermlandsgade 61, 2300 København S",
    location: at(12.6031, 55.6662),
    publicNote: "Bring ID. Vans need a permit.",
    fractions: ["paper", "cardboard", "glass", "plastic", "metal", "mixed"],
    hours: [
      { days: WEEKDAYS, opensAt: "10:00:00", closesAt: "18:00:00" },
      { days: WEEKEND, opensAt: "09:00:00", closesAt: "17:00:00" },
    ],
  },
  {
    key: "gs-sydhavn",
    code: "GS-SYDHAVN",
    name: "Genbrugsstation Sydhavn",
    kind: "recycling-centre",
    address: "Vasbygade 10, 2450 København SV",
    location: at(12.5469, 55.6553),
    publicNote: "Bring ID.",
    fractions: ["paper", "cardboard", "glass", "plastic", "metal", "mixed", "organic"],
    hours: [
      { days: WEEKDAYS, opensAt: "07:00:00", closesAt: "19:00:00" },
      { days: WEEKEND, opensAt: "09:00:00", closesAt: "17:00:00" },
    ],
  },
  {
    key: "bb-strandboulevarden",
    code: "BB-STRANDBOULEVARDEN",
    name: "Bring bank Strandboulevarden",
    kind: "bring-bank",
    address: "Strandboulevarden 52, 2100 København Ø",
    location: at(12.5867, 55.7068),
    publicNote: "Glass bottles and jars, metal cans. Please keep the noise down after 22:00.",
    fractions: ["glass", "metal"],
    hours: [],
  },
  {
    key: "bb-jagtvej",
    code: "BB-JAGTVEJ",
    name: "Bring bank Jagtvej",
    kind: "bring-bank",
    address: "Jagtvej 101, 2200 København N",
    location: at(12.5454, 55.6952),
    publicNote: "Glass, paper and cardboard.",
    fractions: ["glass", "paper", "cardboard"],
    hours: [],
  },
]

/** The ids the points are written under: by key, a point's fractions by `<point>:<fraction>` and its hours by `<point>:<weekday>:<opens>`. */
export type DropOffPointsIds = {
  dropOffPoints: Readonly<Record<string, string>>
  dropOffPointFractions: Readonly<Record<string, string>>
  dropOffPointHours: Readonly<Record<string, string>>
}

type DropOffPointsRows = {
  dropOffPoints: (typeof dropOffPoint.$inferInsert)[]
  dropOffPointFractions: (typeof dropOffPointFraction.$inferInsert)[]
  dropOffPointHours: (typeof dropOffPointHours.$inferInsert)[]
}

export type DropOffPointsCounts = { [K in keyof DropOffPointsRows]: number }

function build(): { ids: DropOffPointsIds; rows: DropOffPointsRows } {
  const pointIds = keyed(POINTS, (spec) => spec.key, "dropOffPoint")
  const pointId = (key: string) => required(pointIds, key, "drop-off point")
  const fractions = POINTS.flatMap((spec) => spec.fractions.map((fraction) => ({ point: spec.key, fraction })))
  const fractionKey = (entry: (typeof fractions)[number]) => `${entry.point}:${entry.fraction}`
  const fractionIds = keyed(fractions, fractionKey, "dropOffPointFraction")
  const hours = POINTS.flatMap((spec) => spec.hours.flatMap((window) => window.days.map((weekday) => ({ point: spec.key, weekday, opensAt: window.opensAt, closesAt: window.closesAt }))))
  const hoursKey = (entry: (typeof hours)[number]) => `${entry.point}:${entry.weekday}:${entry.opensAt}`
  const hoursIds = keyed(hours, hoursKey, "dropOffPointHours")
  return {
    ids: { dropOffPoints: pointIds, dropOffPointFractions: fractionIds, dropOffPointHours: hoursIds },
    rows: {
      dropOffPoints: POINTS.map((spec) => ({
        id: pointId(spec.key),
        companyId: COMPANY_ID,
        projectId: PROJECT_ID,
        code: spec.code,
        name: spec.name,
        kind: spec.kind,
        address: spec.address,
        location: spec.location,
        openAlways: spec.hours.length === 0,
        closedOnHolidays: spec.kind === "recycling-centre",
        publicNote: spec.publicNote,
        status: "active",
        notes: null,
      })),
      dropOffPointFractions: fractions.map((entry) => ({
        id: required(fractionIds, fractionKey(entry), "drop-off point fraction"),
        companyId: COMPANY_ID,
        projectId: PROJECT_ID,
        dropOffPointId: pointId(entry.point),
        wasteFractionId: required(REGISTRY_IDS.wasteFractions, entry.fraction, "waste fraction"),
      })),
      dropOffPointHours: hours.map((entry) => ({
        id: required(hoursIds, hoursKey(entry), "drop-off point hours"),
        companyId: COMPANY_ID,
        projectId: PROJECT_ID,
        dropOffPointId: pointId(entry.point),
        weekday: entry.weekday,
        opensAt: entry.opensAt,
        closesAt: entry.closesAt,
      })),
    },
  }
}

const built = build()

export const DROP_OFF_POINTS_IDS: DropOffPointsIds = built.ids

const DROP_OFF_POINTS_ROWS: Readonly<DropOffPointsRows> = built.rows

export const DROP_OFF_POINTS_COUNTS: DropOffPointsCounts = {
  dropOffPoints: built.rows.dropOffPoints.length,
  dropOffPointFractions: built.rows.dropOffPointFractions.length,
  dropOffPointHours: built.rows.dropOffPointHours.length,
}

/** Writes Copenhagen Central's drop-off points into an open transaction, after the Registry whose fractions they name, and answers how many rows it changed. */
export async function applyDropOffPoints(tx: Tx): Promise<number> {
  const rows = DROP_OFF_POINTS_ROWS
  const parents = Object.values(DROP_OFF_POINTS_IDS.dropOffPoints)
  let changed = 0
  changed += await upsertOwned(tx, dropOffPoint, rows.dropOffPoints, [
    dropOffPoint.name,
    dropOffPoint.kind,
    dropOffPoint.address,
    dropOffPoint.location,
    dropOffPoint.openAlways,
    dropOffPoint.closedOnHolidays,
    dropOffPoint.publicNote,
    dropOffPoint.status,
    dropOffPoint.notes,
  ])
  changed += await replaceSets(tx, {
    table: dropOffPointFraction,
    of: dropOffPointFraction.dropOffPointId,
    parents,
    rows: rows.dropOffPointFractions,
    compared: [dropOffPointFraction.wasteFractionId],
  })
  changed += await replaceSets(tx, {
    table: dropOffPointHours,
    of: dropOffPointHours.dropOffPointId,
    parents,
    rows: rows.dropOffPointHours,
    compared: [dropOffPointHours.weekday, dropOffPointHours.opensAt, dropOffPointHours.closesAt],
  })
  return changed
}
