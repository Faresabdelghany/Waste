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
import { companyLanguageOf, newProjectDraft, projectDraftOf, projectDraftRefusals, projectRecordOf, type ProjectDraft } from "@/lib/data/project-settings"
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
  ...newProjectDraft("ar-EG"),
  name: " Cairo East ",
  kind: "Contract",
  currency: "EGP",
  timezone: "Africa/Cairo",
  weekend: ["saturday", "friday"],
  holidayList: "Egyptian public holidays",
}

describe("Settings › Company & projects (#744)", () => {
  test("a new project's draft becomes a ProjectCreate with every field the pane asks and its company's language, under a project- id the workspace scopes by", () => {
    const record = projectRecordOf({ ...cairo, status: "active" }, null, 1)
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
    })
    // The terms, the scheme, the tolerance and the hold are the API's defaults.
    assert.deepEqual(ProjectCreate.parse(body), { ...(body as object), paymentTermsDays: 30, paymentReferenceScheme: "none", weightTolerancePercent: 5, holdForReview: false })
  })

  test("a new project is made in its company's language, and in its first project's where the company has none yet", () => {
    const first = recordFrom(projectAdapter, copenhagen, context)
    const second = recordFrom(projectAdapter, { ...copenhagen, id: "01a0d2a4-a280-7002-8000-000000000002", name: "Cairo Operations", language: "ar" }, context)
    assert.equal(companyLanguageOf("en-GB", [first, second]), "en-GB")
    assert.equal(companyLanguageOf(null, [first, second]), "da")
    assert.equal(companyLanguageOf("", [second, first]), "ar")
    assert.equal(companyLanguageOf("en-GB", []), "en-GB")
    assert.equal(companyLanguageOf(null, []), "")
    assert.equal(newProjectDraft(companyLanguageOf("en-GB", [])).language, "en-GB")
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
    const refusals = projectDraftRefusals({ ...newProjectDraft(), currency: "dkk", timezone: "Copenhagen", weekend: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] })
    assert.deepEqual(Object.keys(refusals).sort(), ["currency", "kind", "name", "timezone", "weekend"])
    assert.equal(refusals.name, "A project needs a name")
    assert.equal(refusals.currency, "A currency is a three-letter uppercase ISO 4217 currency code, such as DKK")
    assert.equal(refusals.timezone, "A timezone is an IANA timezone name, such as Europe/Copenhagen")
    assert.equal(projectDraftRefusals({ ...newProjectDraft(), timezone: "Mars/Olympus" }).timezone, "A timezone is an IANA timezone that exists, such as Europe/Copenhagen")
    assert.equal(projectDraftRefusals({ ...newProjectDraft(), timezone: "Europe/Oslo" }).timezone, undefined)
    assert.equal(refusals.weekend, A_WORKING_DAY)
  })
})
