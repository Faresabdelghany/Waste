// Weight review on the adapter (#186, slice 11 of #81, for #148): the unloads
// a route's driver recorded, as `route-studio.weights`, read with their review
// status — `captured` is "Needs review" — and moved by approve, reject (with
// the note that says why) and correct (the new weights, as a new unload).
// Each command answers the review it appended, so the unload is read back for
// the row; a correction adds a row, so the module is read again.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { UnloadCreate, type Unload } from "@waste/contracts/unloads"
import { WeightApprove, WeightCorrect, WeightReject, type WeightReview } from "@waste/contracts/weight-control"
import { BOTH_GROSS_AND_TARE, SAY_WHY_REFUSED } from "@waste/domain/execution/unloads"

import { type BusinessRecord } from "../../data/business-modules"
import { problemSentence } from "../problem"
import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "../records/adapter"
import { isServerBacked } from "../records/modules"
import { routesWindowFrom } from "../records/routes"
import { commandRecord, loaded, resolverOver, spellsStatus, writeRecord, type ServerRecordsState } from "../records/server-records"
import { differenceOf, TRANSFER_NOTE_WITHHELD, transferNoteWithheld, unloadAdapter, unloadTransferNote, weightReviewsOffered, weightsModule } from "../records/weights"
import { REVIEW_LABELS } from "@/lib/data/provider-money"
import { bodyOf, clientOver, json, problem, scripted } from "./scripted-fetch"

const NOW = new Date("2026-09-30T12:00:00Z")
const PROJECT = "01a0d2a4-a280-7002-8000-000000000001"
const ROUTE = "01a0d2a4-a280-7030-8000-000000000001"
const STATION = "01a0d2a4-a280-7020-8000-000000000002"
const RESIDUAL = "01a0d2a4-a280-7005-8000-000000000001"
const DRIVER = "01a0d2a4-a280-7003-8000-000000000003"

const raw: Unload = {
  id: "01a0d2a4-a280-7096-8000-000000000001",
  recordedAt: "2026-09-29T13:10:00.000Z",
  projectId: PROJECT,
  routeId: ROUTE,
  sessionId: "01a0d2a4-a280-7097-8000-000000000001",
  unloadingStationId: STATION,
  wasteFractionId: RESIDUAL,
  source: "driver-app",
  occurredAt: "2026-09-29T13:05:00.000Z",
  recordedBy: DRIVER,
  deviceId: "phone-1",
  location: null,
  grossKg: 18400,
  tareKg: 11200,
  netKg: 7200,
  weighbridgeTicket: "WB-2026-3901",
  objectKey: null,
  note: null,
  weightReview: { status: "captured", latestReviewId: null, correctionUnloadId: null },
  refusal: null,
  load: null,
  possibleDuplicates: [],
}
/** As the adapter lists it: a ledger row with a resource's stamps. */
const unload = { ...raw, createdAt: raw.recordedAt, updatedAt: raw.recordedAt }

const bare: MappingContext = { resolve: NOTHING_RESOLVED, now: NOW }
const plain = (id: string, name: string, extra: Partial<BusinessRecord> = {}): BusinessRecord =>
  ({ id, name, context: "", status: "Active", owner: "", value: "", updated: "", description: "", facts: {}, related: [], source: "", freshness: "", recordKind: "", submittedValues: {}, ...extra }) as BusinessRecord
const moduleOf = (records: BusinessRecord[], ids: string[]) => loaded({ records, serverIds: new Map(records.map((record, index) => [record.id, ids[index]])) }, 1)
const state: ServerRecordsState = new Map([
  ["configure.organization", moduleOf([plain(`project-${PROJECT}`, "Copenhagen Central", { submittedValues: { timezone: "Europe/Copenhagen" } })], [PROJECT])],
  ["route-studio.routes", moduleOf([plain(`route-${ROUTE}`, "RC-1042 · 2026-09-29")], [ROUTE])],
  ["resources.depots", moduleOf([plain(`station-${STATION}`, "ARC Amager")], [STATION])],
  ["configure.master", moduleOf([plain(`fraction-${RESIDUAL}`, "Residual")], [RESIDUAL])],
])
const context: MappingContext = { ...bare, resolve: resolverOver(state) }

describe("the weighbridge in the office (O9 of #290)", () => {
  test("a refused load says why, and every unload reads its load on board against the project's tolerance, the Tolerance filter's value", () => {
    const measured = recordFrom(unloadAdapter, { ...unload, refusal: { reason: "contamination", note: "Plastic bags" }, load: { onBoardKg: 6_700, deviationPercent: 7.5, withinTolerance: false } }, context)
    assert.equal(measured.facts.Refused, "Contamination: Plastic bags")
    assert.deepEqual([measured.facts["On board"], measured.facts.Difference, measured.facts.Tolerance], ["6,700 kg", "+7.5%", "Above tolerance"])
    assert.equal(measured.submittedValues?.tolerance, "Above tolerance")
    assert.equal(measured.description, "Residual refused at ARC Amager off RC-1042 · 2026-09-29: contamination.")
    const within = recordFrom(unloadAdapter, { ...unload, refusal: { reason: "overweight", note: null }, load: { onBoardKg: 7_300, deviationPercent: -1.4, withinTolerance: true } }, context)
    assert.deepEqual([within.facts.Refused, within.facts.Difference, within.facts.Tolerance], ["Overweight", "-1.4%", "Within tolerance"])
    const unmeasured = recordFrom(unloadAdapter, unload, context)
    assert.deepEqual([unmeasured.facts.Refused, unmeasured.facts["On board"], unmeasured.facts.Tolerance], [undefined, undefined, "Not measured"], "no stop of its fraction was weighed")
    assert.equal(differenceOf({ onBoardKg: 1, deviationPercent: 0, withinTolerance: true }), "0.0%")
  })

  test("Record unload posts the ticket under its route, the time on the route's project's clock, with the refusal where the station turned the load away", async () => {
    const at: ServerRecordsState = new Map([...state, ["route-studio.routes", moduleOf([plain(`route-${ROUTE}`, "RC-1042 · 2026-09-29", { submittedValues: { projectId: `project-${PROJECT}`, status: "completed" } })], [ROUTE])]])
    const made = (values: Record<string, string>) =>
      plain("weights-unload-1", "Unload", { recordKind: "Weight record", submittedValues: { routeId: `route-${ROUTE}`, unloadingStationId: `station-${STATION}`, wasteFractionId: `fraction-${RESIDUAL}`, occurredAt: "2026-09-29T15:05", netKg: "7200", ...values } })
    const mapping: MappingContext = { ...bare, resolve: resolverOver(at) }
    const full = unloadAdapter.toCreateBody!(made({ grossKg: "18400", tareKg: "11200", weighbridgeTicket: "WB-2026-3901", refusalReason: "other", refusalNote: "Gate closed early" }), mapping) as { routeId: string; body: unknown }
    assert.deepEqual(full, {
      routeId: ROUTE,
      body: { unloadingStationId: STATION, wasteFractionId: RESIDUAL, netKg: 7200, grossKg: 18400, tareKg: 11200, weighbridgeTicket: "WB-2026-3901", occurredAt: "2026-09-29T13:05:00.000Z", refusal: { reason: "other", note: "Gate closed early" } },
    })
    assert.ok(UnloadCreate.safeParse(full.body).success)
    assert.deepEqual(unloadAdapter.toCreateBody!(made({ refusalReason: "other" }), mapping), { path: "refusalNote", message: SAY_WHY_REFUSED })
    assert.equal((unloadAdapter.toCreateBody!(made({ refusalNote: "Words alone" }), mapping) as { path: string }).path, "refusalReason", "the station's words go with its reason")
    assert.deepEqual(unloadAdapter.toCreateBody!(made({ grossKg: "18400" }), mapping), { path: "tareKg", message: BOTH_GROSS_AND_TARE })
    assert.equal((unloadAdapter.toCreateBody!(made({ occurredAt: "" }), mapping) as { path: string }).path, "occurredAt")

    const { fetch, calls } = scripted([() => json({ ...raw, source: "dispatch", sessionId: null, deviceId: null }, 201, { location: `/unloads/${raw.id}` })])
    const outcome = await writeRecord(clientOver(fetch), weightsModule, moduleOf([], []), made({}), { state: at, now: NOW })
    assert.deepEqual([calls[0].init.method, calls[0].url], ["POST", `http://api.test/routes/${ROUTE}/unloads`])
    assert.deepEqual(bodyOf(calls[0]), { unloadingStationId: STATION, wasteFractionId: RESIDUAL, netKg: 7200, occurredAt: "2026-09-29T13:05:00.000Z" }, "the route is the path's, never the body's")
    assert.equal(outcome.kind, "created")
  })
})

describe("an unload's possible duplicate (O27 of #290)", () => {
  test("names the other unload of the same load by its row's name, and says nothing where there is none", () => {
    const other = "01a0d2a4-a280-7096-8000-000000000009"
    const named = new Map([...state, ["route-studio.weights", moduleOf([plain(`unload-${other}`, "WB-2026-3902 · Residual")], [other])]])
    const record = recordFrom(unloadAdapter, { ...unload, possibleDuplicates: [other] }, { ...bare, resolve: resolverOver(named) })
    assert.equal(record.facts["Possible duplicate of"], "WB-2026-3902 · Residual")
    assert.equal(recordFrom(unloadAdapter, unload, context).facts["Possible duplicate of"], undefined)
    assert.equal(recordFrom(unloadAdapter, { ...unload, source: "integration", sessionId: null }, context).facts.Source, "The weighbridge")
  })
})

describe("an unload's correction and refusals in the form's words", () => {
  test("names the unload that corrected it by its row's name, never its id", () => {
    const correction = "01a0d2a4-a280-7096-8000-000000000008"
    const named = new Map([...state, ["route-studio.weights", moduleOf([plain(`unload-${correction}`, "WB-2026-3903 · Residual")], [correction])]])
    const corrected = { ...unload, weightReview: { status: "corrected" as const, latestReviewId: null, correctionUnloadId: correction } }
    assert.equal(recordFrom(unloadAdapter, corrected, { ...bare, resolve: resolverOver(named) }).facts["Corrected by"], "WB-2026-3903 · Residual")
    assert.doesNotMatch(recordFrom(unloadAdapter, corrected, context).facts["Corrected by"] ?? "", /unload-/)
  })

  test("Record unload and Correct weight name a refused weight by its label, in plain words", () => {
    const refused = (labels: Readonly<Record<string, string>> | undefined) => problemSentence({ type: "about:blank", title: "Unprocessable", status: 422, errors: [{ path: "netKg", message: "The net is the gross less the tare" }], labels }).replace("Unprocessable — ", "")
    assert.equal(refused(unloadAdapter.labels), "Net (kg): The net is the gross less the tare")
    assert.equal(refused(unloadAdapter.commands?.correct?.labels), "Net (kg): The net is the gross less the tare")
    assert.doesNotMatch(BOTH_GROSS_AND_TARE, /Kg/)
  })
})

describe("an unload's transfer note (O18 of #290)", () => {
  test("is offered on an unload the station took and nobody corrected, and withheld with the reason otherwise, as the API refuses it", () => {
    assert.equal(transferNoteWithheld(recordFrom(unloadAdapter, unload, context)), null)
    assert.equal(transferNoteWithheld(recordFrom(unloadAdapter, { ...unload, weightReview: { status: "approved", latestReviewId: raw.id, correctionUnloadId: null } }, context)), null, "an approved or rejected weight still went")
    assert.equal(transferNoteWithheld(recordFrom(unloadAdapter, { ...unload, refusal: { reason: "contamination", note: null } }, context)), TRANSFER_NOTE_WITHHELD.refused)
    assert.equal(transferNoteWithheld(recordFrom(unloadAdapter, { ...unload, weightReview: { status: "corrected", latestReviewId: raw.id, correctionUnloadId: ROUTE } }, context)), TRANSFER_NOTE_WITHHELD.corrected)
  })

  test("is read as the API's PDF from the unload's own path", async () => {
    const { fetch, calls } = scripted([() => new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200, headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="transfer-note-${raw.id}.pdf"` } })])
    const file = await unloadTransferNote(clientOver(fetch), raw.id)
    assert.equal(calls[0].url, `http://api.test/unloads/${raw.id}/transfer-note`)
    assert.equal(file.contentType, "application/pdf")
    assert.equal(file.fileName, `transfer-note-${raw.id}.pdf`)
    assert.equal(new TextDecoder().decode(file.bytes), "%PDF")
  })
})

describe("the weights module", () => {
  test("is switched", () => {
    assert.ok(isServerBacked("route-studio", "weights"))
    assert.deepEqual(weightsModule.resources, [unloadAdapter])
  })

  test("shows an unload by its route and station, its weights in kilograms, captured as Needs review", () => {
    const record = recordFrom(unloadAdapter, unload, context)
    assert.equal(record.id, `unload-${unload.id}`)
    assert.equal(record.name, "WB-2026-3901 · Residual")
    assert.equal(record.context, "RC-1042 · 2026-09-29 · ARC Amager")
    assert.equal(record.status, "Needs review")
    assert.equal(record.value, "7,200 kg")
    assert.equal(record.facts.Gross, "18,400 kg")
    assert.equal(record.facts.Tare, "11,200 kg")
    assert.equal(record.facts.Occurred, "2026-09-29 15:05")
    assert.deepEqual(REVIEW_LABELS, { captured: "Needs review", approved: "Approved", rejected: "Rejected", corrected: "Corrected" })
    assert.equal(recordFrom(unloadAdapter, { ...unload, grossKg: null, tareKg: null, weighbridgeTicket: null }, context).name, "Residual at ARC Amager")
    assert.equal(record.description, "Residual unloaded at ARC Amager off RC-1042 · 2026-09-29.", "CONTEXT.md: an Unload, never a tip")
    assert.ok(!spellsStatus(weightsModule, record, "Approved"), "a review is a command, never a patch")
  })

  test("offers the reviews the machine moves an unload by, never the decision it holds, and none once it was corrected", () => {
    const offered = (status: Unload["weightReview"]["status"]) => weightReviewsOffered(recordFrom(unloadAdapter, { ...unload, weightReview: { ...unload.weightReview, status } }, context))
    assert.deepEqual(offered("captured"), ["approve", "reject", "correct"])
    assert.deepEqual(offered("approved"), ["reject", "correct"])
    assert.deepEqual(offered("rejected"), ["approve", "correct"])
    assert.deepEqual(offered("corrected"), [], "the correction is the row to review")
  })

  test("reads the desk's queue whole and the reviewed over the routes' window, each unload once", async () => {
    const reviewed = { ...raw, id: "01a0d2a4-a280-7096-8000-000000000002", weightReview: { status: "approved" as const, latestReviewId: null, correctionUnloadId: null } }
    const { fetch, calls } = scripted([() => json({ items: [raw], nextCursor: null }), () => json({ items: [raw, reviewed], nextCursor: null })])
    const listed = await unloadAdapter.list!(clientOver(fetch))
    assert.deepEqual(listed.map((item) => item.id), [raw.id, reviewed.id])
    const queries = calls.map((call) => Object.fromEntries(new URL(call.url).searchParams))
    assert.equal(queries[0].reviewStatus, "captured")
    assert.equal(queries[1].from, `${routesWindowFrom()}T00:00:00.000Z`, "35 days back, as the routes are read")
  })

  test("approves, rejects with its note and corrects with the new weights, reading the unload back after each review", async () => {
    const record = recordFrom(unloadAdapter, unload, context)
    const current = moduleOf([record], [unload.id])
    const review = (decision: WeightReview["decision"], correctionUnloadId: string | null = null): WeightReview => ({ id: "01a0d2a4-a280-7098-8000-000000000001", recordedAt: "2026-09-30T12:00:00.000Z", projectId: PROJECT, unloadId: unload.id, decision, note: null, correctionUnloadId, reviewedBy: DRIVER })
    const { fetch, calls } = scripted([
      () => json(review("approved"), 201),
      () => json({ ...unload, weightReview: { status: "approved", latestReviewId: "r", correctionUnloadId: null } }),
      () => problem(409, "This unload was corrected by unload 01a0d2a4; review that one"),
      () => json(review("corrected", "01a0d2a4-a280-7096-8000-000000000002"), 201),
      () => json({ ...unload, weightReview: { status: "corrected", latestReviewId: "r", correctionUnloadId: "01a0d2a4-a280-7096-8000-000000000002" } }),
    ])
    const options = { state }
    const approved = await commandRecord(clientOver(fetch), weightsModule, current, record, "approve", { note: "" }, options)
    assert.equal(approved.kind, "done")
    if (approved.kind === "done") assert.equal(approved.record.status, "Approved")
    assert.deepEqual([calls[0].init.method, calls[0].url], ["POST", `http://api.test/unloads/${unload.id}/approve`])
    assert.ok(WeightApprove.safeParse(bodyOf(calls[0])).success)
    assert.equal(calls[1].url, `http://api.test/unloads/${unload.id}`)
    const unsaid = await commandRecord(clientOver(fetch), weightsModule, current, record, "reject", { note: "" }, options)
    assert.equal(unsaid.kind, "refused", "a rejection says why")
    const rejected = await commandRecord(clientOver(fetch), weightsModule, current, record, "reject", { note: "Wrong vehicle" }, options)
    assert.equal(rejected.kind, "refused")
    if (rejected.kind === "refused") assert.match(problemSentence(rejected.problem), /review that one/)
    assert.ok(WeightReject.safeParse(bodyOf(calls[2])).success)
    const corrected = await commandRecord(clientOver(fetch), weightsModule, current, record, "correct", { netKg: "7100", grossKg: "18300", tareKg: "11200", weighbridgeTicket: "WB-2026-3901B", note: "Ticket misread" }, options)
    assert.equal(corrected.kind, "done")
    assert.deepEqual(bodyOf(calls[3]), { netKg: 7100, grossKg: 18300, tareKg: 11200, weighbridgeTicket: "WB-2026-3901B", note: "Ticket misread" })
    assert.ok(WeightCorrect.safeParse(bodyOf(calls[3])).success)
    if (corrected.kind === "done") assert.deepEqual(corrected.touches, ["route-studio.weights"], "the correction's new unload is read with the module")
    const halfWeighed = await commandRecord(clientOver(fetch), weightsModule, current, record, "correct", { netKg: "7100", grossKg: "18300", note: "x" }, options)
    assert.equal(halfWeighed.kind, "refused", "gross and tare come together")
  })
})
