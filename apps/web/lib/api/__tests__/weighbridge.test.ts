// Route Studio › Weighbridge on the API (O27 of #290): a ticket as a record —
// its status and the reason it waits in the office's words, the route and
// unload once matched — the commands its details offer, and Match's and
// Dismiss's bodies, web ids to server ids through the resolver.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { WeighbridgeTicketDismiss, WeighbridgeTicketMatch, type WeighbridgeTicket } from "@waste/contracts/weighbridge"

import { type BusinessRecord } from "../../data/business-modules"
import { UNMATCHED_LABELS, WEIGHBRIDGE_MODULE } from "../../data/weighbridge"
import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "../records/adapter"
import { isLocalRefusal } from "@/lib/records/fields"
import { isServerBacked } from "../records/modules"
import { keptRefusal, loaded, resolverOver, type ServerRecordsState } from "../records/server-records"
import { DISMISS_TICKET, MATCH_TICKET, ticketCommandsOffered, weighbridgeTicketAdapter } from "../records/weighbridge"
import { clientOver, json, scripted } from "./scripted-fetch"

const NOW = new Date("2026-10-05T13:00:00Z")
const STATION = "01a0d2a4-a280-7020-8000-000000000002"
const ROUTE = "01a0d2a4-a280-7030-8000-000000000001"
const RESIDUAL = "01a0d2a4-a280-7005-8000-000000000001"
const UNLOAD = "01a0d2a4-a280-7096-8000-000000000001"
const PROJECT = "01a0d2a4-a280-7002-8000-000000000001"

const ticket: WeighbridgeTicket = {
  id: "01a0d2a4-a280-7099-8000-000000000001",
  createdAt: "2026-10-05T10:41:00.000Z",
  updatedAt: "2026-10-05T10:41:00.000Z",
  projectId: null,
  unloadingStationId: STATION,
  ticketNumber: "WB-2026-3901",
  vehicleRegistration: "ZZ 99 999",
  vehicleId: null,
  weighedAt: "2026-10-05T10:40:00.000Z",
  grossKg: 18_540,
  tareKg: 10_000,
  netKg: 8540,
  fractionKey: "residual",
  wasteCode: null,
  status: "unmatched",
  unmatchedReason: "unknown-vehicle",
  routeId: null,
  unloadId: null,
  dismissedNote: null,
  receivedBy: "01a0d2a4-a280-7003-8000-000000000003",
}

const plain = (id: string, name: string, extra: Partial<BusinessRecord> = {}): BusinessRecord =>
  ({ id, name, context: "", status: "Active", owner: "", value: "", updated: "", description: "", facts: {}, related: [], source: "", freshness: "", recordKind: "", submittedValues: {}, ...extra }) as BusinessRecord
const moduleOf = (records: BusinessRecord[], ids: string[]) => loaded({ records, serverIds: new Map(records.map((record, index) => [record.id, ids[index]])) }, 1)
const state: ServerRecordsState = new Map([
  ["route-studio.routes", moduleOf([plain(`route-${ROUTE}`, "RC-1042 · 2026-10-05")], [ROUTE])],
  ["resources.depots", moduleOf([plain(`station-${STATION}`, "ARC Amager", { submittedValues: { servedProjectIds: "" } })], [STATION])],
  ["configure.master", moduleOf([plain(`fraction-${RESIDUAL}`, "Residual", { submittedValues: { kind: "waste-fraction", key: "residual", wasteCode: "200301" } })], [RESIDUAL])],
  ["route-studio.weights", moduleOf([plain(`unload-${UNLOAD}`, "WB-2026-3901 · Residual")], [UNLOAD])],
  ["configure.organization", moduleOf([plain(`project-${PROJECT}`, "Copenhagen Central", { recordKind: "Project", submittedValues: { timezone: "Europe/Copenhagen" } })], [PROJECT])],
])
const context: MappingContext = { resolve: resolverOver(state), now: NOW }

describe("Route Studio › Weighbridge", () => {
  test("is a module on the API", () => {
    assert.equal(isServerBacked(WEIGHBRIDGE_MODULE.workspaceId, WEIGHBRIDGE_MODULE.moduleId), true)
  })

  test("an unmatched ticket says what it waits for, offers Match and Dismiss, and has no project where its plate is nobody's", () => {
    const record = recordFrom(weighbridgeTicketAdapter, ticket, context)
    assert.equal(record.id, `weighbridge-ticket-${ticket.id}`)
    assert.equal(record.name, "WB-2026-3901 · ZZ 99 999")
    assert.equal(record.status, "Unmatched")
    assert.equal(record.facts["Waited for"], UNMATCHED_LABELS["unknown-vehicle"])
    assert.equal(record.facts.Station, "ARC Amager")
    assert.equal(record.facts.Net, "8,540 kg")
    assert.deepEqual(record.projectIds, [])
    assert.deepEqual(ticketCommandsOffered(record), [MATCH_TICKET, DISMISS_TICKET])
  })

  test("a ticket names its fraction as the master data does, by its key or else its one fraction under the waste code, and prints the code", () => {
    assert.equal(recordFrom(weighbridgeTicketAdapter, ticket, context).facts["Waste fraction"], "Residual")
    const coded = recordFrom(weighbridgeTicketAdapter, { ...ticket, fractionKey: null, wasteCode: "200301" }, context)
    assert.equal(coded.facts["Waste fraction"], "Residual")
    assert.equal(coded.facts["Waste code"], "20 03 01")
    assert.equal(coded.facts.Product, undefined)
    assert.equal(recordFrom(weighbridgeTicketAdapter, { ...ticket, fractionKey: "batteries" }, context).facts["Waste fraction"], "batteries", "a key no fraction has, as the weighbridge sent it")
  })

  test("a ticket of no project is weighed on its station's projects' clock, never the browser's", () => {
    assert.equal(recordFrom(weighbridgeTicketAdapter, ticket, context).facts.Weighed, "2026-10-05 12:40")
  })

  test("a matched ticket names its route and unload and offers nothing", () => {
    const record = recordFrom(weighbridgeTicketAdapter, { ...ticket, status: "matched", routeId: ROUTE, unloadId: UNLOAD, projectId: null }, context)
    assert.equal(record.status, "Matched")
    assert.equal(record.facts.Route, "RC-1042 · 2026-10-05")
    assert.equal(record.facts.Unload, "WB-2026-3901 · Residual", "the unload by its name, never its id")
    assert.deepEqual(ticketCommandsOffered(record), [])
  })

  test("Match sends the route and the fraction by their server ids, refusing either the API does not hold; Dismiss sends why", () => {
    const record = recordFrom(weighbridgeTicketAdapter, ticket, context)
    const match = weighbridgeTicketAdapter.commands?.[MATCH_TICKET]
    const body = match?.toBody?.({ routeId: `route-${ROUTE}`, wasteFractionId: `fraction-${RESIDUAL}` }, record, context)
    assert.deepEqual(body, { routeId: ROUTE, wasteFractionId: RESIDUAL })
    assert.ok(WeighbridgeTicketMatch.safeParse(body).success)
    const refused = match?.toBody?.({ routeId: "route-fixture", wasteFractionId: `fraction-${RESIDUAL}` }, record, { ...context, resolve: NOTHING_RESOLVED })
    assert.ok(isLocalRefusal(refused) && refused.path === "routeId")
    const dismiss = weighbridgeTicketAdapter.commands?.[DISMISS_TICKET]
    assert.deepEqual(dismiss?.toBody?.({ note: "A visitor's trailer" }, record, context), { note: "A visitor's trailer" })
    assert.ok(WeighbridgeTicketDismiss.safeParse({ note: "A visitor's trailer" }).success)
    const silent = dismiss?.toBody?.({}, record, context)
    assert.ok(isLocalRefusal(silent) && silent.path === "note")
  })

  test("is never patched, and Match posts to the ticket's own path", async () => {
    const record = recordFrom(weighbridgeTicketAdapter, ticket, context)
    assert.ok(isLocalRefusal(keptRefusal(weighbridgeTicketAdapter, record, { ...record, name: "x" })))
    const { fetch, calls } = scripted([() => json({ ...ticket, status: "matched", routeId: ROUTE, unloadId: UNLOAD, projectId: null })])
    const answered = await weighbridgeTicketAdapter.commands?.[MATCH_TICKET].run(clientOver(fetch), ticket.id, { routeId: ROUTE, wasteFractionId: RESIDUAL })
    assert.equal(calls[0].url, `http://api.test/weighbridge-tickets/${ticket.id}/match`)
    assert.equal(answered?.status, "matched")
  })
})
