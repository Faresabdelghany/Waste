// The Bales a sorting facility presses, on the prototype's records (M25 of
// #293, #413): `resources.bales`, `bale-<uuid>` from the start, read from
// `GET /bales` (apps/api/src/routes/bales.ts). The wire shapes are the
// contracts' (`@waste/contracts/commodities`), imported as types so no zod
// reaches the bundle.
//
// A bale is pressed through the generic form — its project, the transfer
// station, the grade (a Master data row of the `commodity-grade` kind), the
// net, when it was pressed on the project's clock, where it stands — and
// re-weighed or moved by its edit while it stands. The station, the grade and
// when it was pressed are the bale's: the edit refuses to move them, and a
// wrong one is voided, saying why, through its details. The station's
// commodity stock, the bales standing there by grade, is read beside a
// transfer station's loose stock (`stationCommodityStock`).
import type { Bale, CommodityStock, CommodityStockRow } from "@waste/contracts/commodities"
import { baleLabel } from "@waste/domain/numbering"

import { BALE_PREFIX, BALE_RECORD_KIND, BALE_STATION_FIELD, BALE_STATUS_LABELS, BALES_MODULE, VOID_BALE, wholeKilograms } from "@/lib/data/commodities"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { MASTER_DATA_KIND_DETAILS } from "@/lib/data/master-data-kinds"
import { kilograms } from "@/lib/format/measures"
import { instantOn, shownOn, wallClockIn } from "@/lib/format/clock"
import { isLocalRefusal, ofKind, typed, type LocalRefusal } from "@/lib/records/fields"

import { command, create, get, listAll, patch, type ApiClient } from "../client"
import { patchOf, said, type MappingContext, type RecordFields, type ResourceAdapter, type ServerModule } from "./adapter"
import { projectTimezoneOf } from "./clock"
import { projectMoved, projectServerIdOf, referenced, refusal } from "./places"
import { nameVia, typedReference, webIdVia } from "./references"

const STATION_PREFIX = "station"
const GRADE_PREFIX = MASTER_DATA_KIND_DETAILS["commodity-grade"].prefix
const FRACTION_PREFIX = MASTER_DATA_KIND_DETAILS["waste-fraction"].prefix

export const GIVE_THE_NET = "Give the bale's net in whole kilograms"
export const PICK_A_STATION = "Pick the transfer station the bale was pressed at"
export const PICK_A_GRADE = "Pick the bale's grade"
export const GIVE_WHEN_PRESSED = "Give when the bale was pressed"
/** What an edit that moves what the bale is told: a wrong one is voided and pressed again. */
export const BALE_SET_ONCE = "The project, station, grade and when it was pressed are the bale's: void it and press another"

export function toBaleRecord(bale: Bale, context: MappingContext): RecordFields {
  const project = referenced(context, "project", bale.projectId)
  const projectRecord = context.resolve.byServerId(bale.projectId)
  const timezone = projectRecord === undefined ? undefined : typed(projectRecord, "timezone")
  const station = nameVia(context, STATION_PREFIX, bale.unloadingStationId)
  const grade = nameVia(context, GRADE_PREFIX, bale.gradeId)
  const label = baleLabel(bale.number)
  return {
    name: label,
    context: `${grade} · ${station}`,
    status: BALE_STATUS_LABELS[bale.status],
    value: kilograms(bale.netKg),
    description: bale.status === "voided" ? `Voided: ${bale.voidReason ?? ""}` : (bale.note ?? ""),
    facts: {
      Grade: grade,
      "Sorted from": nameVia(context, FRACTION_PREFIX, bale.wasteFractionId),
      Station: station,
      Net: kilograms(bale.netKg),
      Pressed: shownOn(bale.baledAt, timezone),
      ...(bale.location === null ? {} : { Location: bale.location }),
      ...(bale.voidedAt === null ? {} : { Voided: shownOn(bale.voidedAt, timezone) }),
      ...(project.name === undefined ? {} : { Project: project.name }),
    },
    related: [station, grade],
    allowedTransitions: [],
    projectIds: [project.webId],
    recordKind: BALE_RECORD_KIND,
    submittedValues: {
      projectId: project.webId,
      [BALE_STATION_FIELD]: webIdVia(context, STATION_PREFIX, bale.unloadingStationId),
      gradeId: webIdVia(context, GRADE_PREFIX, bale.gradeId),
      netKg: String(bale.netKg),
      baledAt: wallClockIn(bale.baledAt, timezone),
      location: bale.location ?? "",
      note: bale.note ?? "",
      status: bale.status,
    },
  }
}

const netOf = (record: Pick<BusinessRecord, "submittedValues">): number | LocalRefusal => wholeKilograms(typed(record, "netKg")) ?? refusal("netKg", GIVE_THE_NET)

export const baleAdapter: ResourceAdapter<Bale> = {
  prefix: BALE_PREFIX,
  auditTable: "bale",
  // The generic create mints `<module>-<kind>-<now>`: the row is ours by its kind until the server answers.
  owns: ofKind(BALE_PREFIX, [BALE_RECORD_KIND]),
  // The Press bale form's labels, by its field ids and the wire's paths, so a refusal names the field the person filled in.
  labels: { projectId: "Project", [BALE_STATION_FIELD]: "Transfer station", unloadingStationId: "Transfer station", gradeId: "Grade", netKg: "Net", baledAt: "Pressed", location: "Where it stands", note: "Note" },
  // A bale's status moves by its void alone.
  statuses: undefined,
  list: (client) => listAll<Bale>(client, "/bales"),
  read: (client, serverId) => get<Bale>(client, `/bales/${serverId}`),
  toRecord: toBaleRecord,
  toCreateBody: (record, context) => {
    const projectId = projectServerIdOf(record, context)
    if (isLocalRefusal(projectId)) return projectId
    const unloadingStationId = typedReference(record, BALE_STATION_FIELD, STATION_PREFIX, context, PICK_A_STATION) ?? refusal(BALE_STATION_FIELD, PICK_A_STATION)
    if (isLocalRefusal(unloadingStationId)) return unloadingStationId
    const gradeId = typedReference(record, "gradeId", GRADE_PREFIX, context, PICK_A_GRADE) ?? refusal("gradeId", PICK_A_GRADE)
    if (isLocalRefusal(gradeId)) return gradeId
    const netKg = netOf(record)
    if (isLocalRefusal(netKg)) return netKg
    const typedAt = typed(record, "baledAt")
    const baledAt = typedAt === undefined ? undefined : instantOn(typedAt, projectTimezoneOf(record, context))
    if (baledAt === undefined) return refusal("baledAt", GIVE_WHEN_PRESSED)
    const location = typed(record, "location")
    const note = typed(record, "note")
    return { projectId, unloadingStationId, gradeId, netKg, baledAt, ...(location === undefined ? {} : { location }), ...(note === undefined ? {} : { note }) }
  },
  toPatchBody: (before, after) => {
    if (projectMoved(before, after)) return refusal("projectId", BALE_SET_ONCE)
    for (const key of [BALE_STATION_FIELD, "gradeId", "baledAt"]) {
      if (typed(before, key) !== typed(after, key)) return refusal(key, BALE_SET_ONCE)
    }
    const netKg = netOf(after)
    if (isLocalRefusal(netKg)) return netKg
    return patchOf(before, after, (record) => ({ netKg: wholeKilograms(typed(record, "netKg")), location: typed(record, "location") ?? null, note: typed(record, "note") ?? null }))
  },
  create: (client, body) => create<Bale>(client, "/bales", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Bale>(client, `/bales/${serverId}`, body),
  commands: {
    [VOID_BALE]: {
      toBody: (input) => {
        const reason = said(input, "reason")
        return reason === undefined ? refusal("reason", "Say why the bale is voided") : { reason }
      },
      run: (client, serverId, body) => command<Bale>(client, `/bales/${serverId}/void`, body),
      refused: (record) => `${record.name} was not voided`,
    },
  },
}

/** Resources › Bales: read after the stations and the master data its bales name. */
export const balesModule = { ...BALES_MODULE, resources: [baleAdapter] } satisfies ServerModule

/** What a transfer station holds in bales, by project and grade. */
export function stationCommodityStock(client: ApiClient, serverId: string): Promise<CommodityStockRow[]> {
  return get<CommodityStock>(client, `/unloading-stations/${serverId}/commodity-stock`).then((answer) => answer.rows)
}

/** A commodity stock row as its line reads: "2 bales · 970 kg". */
export const commodityStockLine = (row: Pick<CommodityStockRow, "bales" | "netKg">): string => `${row.bales} bale${row.bales === 1 ? "" : "s"} · ${kilograms(row.netKg)}`
