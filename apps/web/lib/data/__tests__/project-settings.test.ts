// Settings › Company & projects (#744): a draft the pane holds becomes the
// record the store writes, and the organisation adapter makes of that record
// exactly the `ProjectCreate` or the `ProjectPatch` the contracts accept —
// held here against the contracts' own zod schemas, which the web meets in
// its tests alone.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { ProjectCreate, ProjectPatch, type Project } from "@waste/contracts/organisation"

import { NOTHING_RESOLVED, recordFrom, type MappingContext } from "@/lib/api/records/adapter"
import { projectAdapter } from "@/lib/api/records/organisation"
import { isProjectRecordId } from "@/lib/data/project-scope"
import { newProjectDraft, projectDraftOf, projectDraftRefusals, projectRecordOf, WEIGHT_TOLERANCE_REFUSAL, type ProjectDraft } from "@/lib/data/project-settings"
import { PAYMENT_TERMS_REFUSAL } from "@/lib/data/finance-settings"
import { A_WORKING_DAY } from "@waste/domain/access/projects"

const context: MappingContext = { resolve: NOTHING_RESOLVED, now: new Date("2026-12-12T12:00:00Z") }

const copenhagen: Project = {
  id: "01a0d2a4-a280-7002-8000-000000000001",
  createdAt: "2026-09-24T09:00:00.000Z",
  updatedAt: "2026-09-25T09:30:00.000Z",
  name: "Copenhagen Central",
  kind: "Municipality",
  language: "da",
  currency: "DKK",
  timezone: "Europe/Copenhagen",
  status: "active",
  weekend: ["saturday", "sunday"],
  holidayList: "Danish public holidays",
  publicSlug: "kobenhavn",
  paymentTermsDays: 30,
  paymentReferenceScheme: "none",
  weightTolerancePercent: 5,
  holdForReview: false,
  branding: { brandColor: null, logoUrl: null, accessibilityStatementUrl: null },
}

const cairo: ProjectDraft = {
  ...newProjectDraft(),
  name: " Cairo East ",
  kind: "Contract",
  language: "ar-EG",
  currency: "EGP",
  timezone: "Africa/Cairo",
  weekend: ["saturday", "friday"],
  holidayList: "Egyptian public holidays",
}

describe("Settings › Company & projects (#744)", () => {
  test("a new project's draft becomes a ProjectCreate with every field the pane asks, under a project- id the workspace scopes by", () => {
    const record = projectRecordOf({ ...cairo, paymentTermsDays: "14", weightTolerancePercent: "8", holdForReview: true, status: "active" }, null, 1)
    assert.equal(isProjectRecordId(record.id), true)
    assert.equal(projectAdapter.owns(record), true)
    const body = projectAdapter.toCreateBody?.(record, context)
    assert.deepEqual(body, {
      name: "Cairo East",
      kind: "Contract",
      language: "ar-EG",
      currency: "EGP",
      timezone: "Africa/Cairo",
      weekend: ["friday", "saturday"],
      holidayList: "Egyptian public holidays",
      status: "active",
      paymentTermsDays: 14,
      paymentReferenceScheme: "none",
      weightTolerancePercent: 8,
      holdForReview: true,
    })
    assert.equal(ProjectCreate.safeParse(body).success, true)
  })

  test("a project with no holiday list says null, and one that rests on no day says an empty weekend", () => {
    const body = projectAdapter.toCreateBody?.(projectRecordOf({ ...cairo, holidayList: null, weekend: [] }, null), context) as Record<string, unknown>
    assert.equal(body.holidayList, null)
    assert.deepEqual(body.weekend, [])
    assert.equal(ProjectCreate.safeParse(body).success, true)
  })

  test("a project read and edited is the patch of what moved, its slug and branding kept as read", () => {
    const read = { ...recordFrom(projectAdapter, copenhagen, context), id: "project-x" }
    const draft = projectDraftOf(read)
    assert.deepEqual(draft, {
      name: "Copenhagen Central",
      kind: "Municipality",
      language: "da",
      currency: "DKK",
      timezone: "Europe/Copenhagen",
      status: "active",
      weekend: ["saturday", "sunday"],
      holidayList: "Danish public holidays",
      paymentTermsDays: "30",
      paymentReferenceScheme: "none",
      weightTolerancePercent: "5",
      holdForReview: false,
    })
    assert.equal(projectAdapter.toPatchBody?.(read, projectRecordOf(draft, read), context), null)
    const edited = projectRecordOf({ ...draft, name: "Copenhagen City", timezone: "Europe/Berlin", weekend: ["sunday"], holidayList: null, kind: "Region" }, read)
    assert.equal(edited.id, "project-x")
    const patch = projectAdapter.toPatchBody?.(read, edited, context)
    assert.deepEqual(patch, { name: "Copenhagen City", kind: "Region", timezone: "Europe/Berlin", weekend: ["sunday"], holidayList: null })
    assert.equal(ProjectPatch.safeParse(patch).success, true)
  })

  test("what the API would refuse is said at the field before it is asked", () => {
    assert.deepEqual(projectDraftRefusals(cairo), {})
    const refusals = projectDraftRefusals({ ...newProjectDraft(), currency: "dkk", timezone: "Copenhagen", language: "Danish", weekend: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"], paymentTermsDays: "400", weightTolerancePercent: "0" })
    assert.deepEqual(Object.keys(refusals).sort(), ["currency", "kind", "language", "name", "paymentTermsDays", "timezone", "weekend", "weightTolerancePercent"])
    assert.equal(refusals.name, "A project needs a name")
    assert.equal(refusals.currency, "A currency is a three-letter uppercase ISO 4217 currency code, such as DKK")
    assert.equal(refusals.timezone, "A timezone is an IANA timezone name, such as Europe/Copenhagen")
    assert.equal(projectDraftRefusals({ ...newProjectDraft(), timezone: "Mars/Olympus" }).timezone, "A timezone is an IANA timezone that exists, such as Europe/Copenhagen")
    assert.equal(projectDraftRefusals({ ...newProjectDraft(), timezone: "Europe/Oslo" }).timezone, undefined)
    assert.equal(refusals.weekend, A_WORKING_DAY)
    assert.equal(refusals.paymentTermsDays, PAYMENT_TERMS_REFUSAL)
    assert.equal(refusals.weightTolerancePercent, WEIGHT_TOLERANCE_REFUSAL)
  })
})
