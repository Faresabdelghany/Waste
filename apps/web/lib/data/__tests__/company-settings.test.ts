// Add company and Edit company (ADR-0015): what is typed becomes a body the
// contract takes, and what it would refuse is told at its field.
import assert from "node:assert/strict"
import { test } from "node:test"

import { PlatformCompanyCreate, PlatformCompanyPatch, type PlatformCompany } from "@waste/contracts/platform"

import { companyCreateOf, companyDraftRefusals, companyMatches, companyPatchOf, newCompanyDraft, type CompanyDraft } from "../company-settings"

const typed: CompanyDraft = {
  name: " North City Waste ",
  legalName: "North City Waste A/S",
  registrationNumber: "11223344",
  country: "DK",
  language: "da",
  administratorName: "Ida Holm",
  administratorEmail: "ida@northcity.example",
}

const company = {
  id: "01a0d2a4-a280-7001-8000-000000000001",
  createdAt: "2026-12-24T09:00:00.000Z",
  updatedAt: "2026-12-24T09:00:00.000Z",
  name: "North City Waste",
  legalName: "North City Waste A/S",
  registrationNumber: "11223344",
  country: "DK",
  language: "da",
  status: "onboarding",
  projectCount: 1,
  primaryAdministrator: { fullName: "Ida Holm", email: "ida@northcity.example", status: "invited" },
} satisfies PlatformCompany

test("a whole draft is a body the contract takes, trimmed", () => {
  assert.deepEqual(companyDraftRefusals(typed), {})
  const body = PlatformCompanyCreate.parse(companyCreateOf(typed))
  assert.equal(body.name, "North City Waste")
  assert.equal(body.project, undefined, "its projects are added inside it")
  assert.deepEqual(body.administrator, { fullName: "Ida Holm", email: "ida@northcity.example" })
})

test("an empty draft is refused at every field, and a wrong address at its own", () => {
  assert.deepEqual(Object.keys(companyDraftRefusals(newCompanyDraft())).sort(), ["administratorEmail", "administratorName", "country", "language", "legalName", "name", "registrationNumber"])
  assert.deepEqual(Object.keys(companyDraftRefusals({ ...typed, administratorEmail: "ida" })), ["administratorEmail"])
})

test("an edit sends what moved, and nothing when nothing did", () => {
  const { name, legalName, registrationNumber, language, status } = company
  const draft = { name, legalName, registrationNumber, language, status }
  assert.equal(companyPatchOf(company, draft), null)
  assert.deepEqual(companyPatchOf(company, { ...draft, name: "Nord" }), { name: "Nord" })
  assert.deepEqual(companyPatchOf(company, { ...draft, language: "en" }), { language: "en" })
  const moved = companyPatchOf(company, { ...draft, status: "active" })
  assert.deepEqual(moved, { status: "active" })
  assert.ok(PlatformCompanyPatch.safeParse(moved).success)
})

test("a company with no language yet is edited without one, and given one when it is picked", () => {
  const { name, legalName, registrationNumber, status } = company
  const unsaid = { ...company, language: null }
  assert.equal(companyPatchOf(unsaid, { name, legalName, registrationNumber, language: "", status }), null)
  assert.deepEqual(companyPatchOf(unsaid, { name, legalName, registrationNumber, language: "da", status }), { language: "da" })
})

test("a search reads the names, the registration and the administrator", () => {
  for (const query of ["north", "1122", "ida@", ""]) assert.ok(companyMatches(company, query), query)
  assert.equal(companyMatches(company, "fjordby"), false)
})
