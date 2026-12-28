import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { A_WORKING_DAY } from "@waste/domain/access/projects"
import { DEFAULT_WEEKEND, SERVICE_DAYS } from "@waste/domain/planning/vocabulary"

import { Company, CompanyPatch, ProjectBranding, ProjectBrandingReplace, Project, ProjectCreate, ProjectPatch, ServiceProvider, ServiceProviderCreate, ServiceProviderListQuery, ServiceProviderPatch } from "../organisation"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const STAMPS = { createdAt: "2026-09-24T13:41:00.000Z", updatedAt: "2026-09-24T13:41:00.000Z" }

const company = {
  id: ID,
  name: "Kystbyen Renovation",
  legalName: "Kystbyen Renovation A/S",
  registrationNumber: "12345678",
  country: "DK",
  language: "da",
  status: "active",
  vatNumber: null,
  bankIban: null,
  bankBic: null,
  fikCreditorNumber: null,
  postalAddress: null,
  ...STAMPS,
}

const project = {
  id: ID,
  name: "Copenhagen Central",
  kind: "Municipality",
  language: "da",
  currency: "DKK",
  timezone: "Europe/Copenhagen",
  status: "onboarding",
  weekend: ["saturday", "sunday"],
  holidayList: "Danish public holidays",
  publicSlug: null,
  paymentTermsDays: 30,
  paymentReferenceScheme: "none",
  weightTolerancePercent: 5,
  holdForReview: false,
  branding: { brandColor: null, logoUrl: null, accessibilityStatementUrl: null },
  ...STAMPS,
}

const provider = {
  id: ID,
  legalName: "NordRen ApS",
  registrationNumber: "38144210",
  country: "DK",
  contactName: "Lars Mikkelsen",
  contactEmail: "lars.mikkelsen@nordren.example",
  status: "active",
  ...STAMPS,
}

/** The one issue a failed parse produced, as the API's 400 would spell it. */
const refusal = (result: { success: boolean; error?: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } }) => {
  assert.equal(result.success, false)
  return (result.error?.issues ?? []).map((issue) => ({ path: issue.path.join("."), message: issue.message }))
}

describe("Company", () => {
  test("is the row on the wire: a version 7 id, the registry's identity, and instants as RFC 3339", () => {
    assert.deepEqual(Company.parse(company), company)
  })

  test("lowercases the id and refuses one of another version, a bad instant and an unknown status", () => {
    assert.equal(Company.parse({ ...company, id: ID.toUpperCase() }).id, ID)
    assert.equal(Company.safeParse({ ...company, id: "01a0d3a5-e5e0-4000-8000-000000000001" }).success, false)
    assert.equal(Company.safeParse({ ...company, createdAt: "2026-09-24" }).success, false)
    assert.equal(Company.safeParse({ ...company, createdAt: "2026-09-24T13:41:00" }).success, false)
    assert.equal(Company.safeParse({ ...company, status: "paused" }).success, false)
  })

  test("needs every member: nothing here is optional", () => {
    for (const key of Object.keys(company)) {
      const { [key]: _dropped, ...without } = company as Record<string, unknown>
      assert.equal(Company.safeParse(without).success, false, key)
    }
  })

  test("takes the country as ISO 3166-1 alpha-2, uppercase and nothing else", () => {
    assert.equal(Company.parse({ ...company, country: "EG" }).country, "EG")
    for (const country of ["dk", "Dk", "DNK", "D", "DK ", "", "12"]) {
      assert.equal(Company.safeParse({ ...company, country }).success, false, JSON.stringify(country))
    }
  })
})

describe("the company's invoice identity (#291 C4)", () => {
  const identity = { vatNumber: "DK12345678", bankIban: "DK5000400440116243", bankBic: "DABADKKK", fikCreditorNumber: "85123456" }

  test("is the VAT registration, the bank account and the FIK creditor number, each null until set and each by the domain's shape", () => {
    assert.deepEqual(Company.parse({ ...company, ...identity }), { ...company, ...identity })
    for (const [field, value] of [
      ["vatNumber", "12345678"],
      ["vatNumber", "dk12345678"],
      ["bankIban", "DK50 0040 0440 1162 43"],
      ["bankBic", "DABADK"],
      ["fikCreditorNumber", "8512345"],
    ] as const) {
      assert.deepEqual(refusal(Company.safeParse({ ...company, [field]: value })).map((issue) => issue.path), [field], `${field} ${value}`)
    }
  })

  test("is the administrator's to set and to clear in a patch", () => {
    assert.deepEqual(CompanyPatch.parse(identity), identity)
    assert.deepEqual(CompanyPatch.parse({ bankIban: null }), { bankIban: null }, "null clears it")
    assert.deepEqual(refusal(CompanyPatch.safeParse({ fikCreditorNumber: "123" })).map((issue) => issue.path), ["fikCreditorNumber"])
  })
})

describe("the company's postal address (#291 C5)", () => {
  test("is the seller's address an invoice prints, its lines by newlines, null until set, and set and cleared in a patch", () => {
    const postalAddress = "Havnegade 4\n2100 København Ø"
    assert.equal(Company.parse({ ...company, postalAddress }).postalAddress, postalAddress)
    assert.deepEqual(refusal(Company.safeParse({ ...company, postalAddress: "   " })).map((issue) => issue.path), ["postalAddress"], "whitespace says nothing")
    assert.deepEqual(CompanyPatch.parse({ postalAddress }), { postalAddress })
    assert.deepEqual(CompanyPatch.parse({ postalAddress: null }), { postalAddress: null }, "null clears it")
  })
})

describe("CompanyPatch", () => {
  test("changes what an administrator may change, one field or several", () => {
    assert.deepEqual(CompanyPatch.parse({ name: "Kystbyen DK" }), { name: "Kystbyen DK" })
    assert.deepEqual(CompanyPatch.parse({ legalName: "Kystbyen DK A/S", registrationNumber: "12345678", country: "SE" }), {
      legalName: "Kystbyen DK A/S",
      registrationNumber: "12345678",
      country: "SE",
    })
  })

  test("refuses an empty patch: a change with nothing to change is a mistake, not a no-op", () => {
    assert.deepEqual(refusal(CompanyPatch.safeParse({})), [{ path: "", message: "Give at least one field to change" }])
  })

  test("changes the status, onboarding or active alone", () => {
    assert.deepEqual(CompanyPatch.parse({ status: "active" }), { status: "active" })
    assert.deepEqual(refusal(CompanyPatch.safeParse({ status: "closed" })).map((issue) => issue.path), ["status"])
  })

  test("refuses a member it does not own", () => {
    assert.match(refusal(CompanyPatch.safeParse({ name: "x", id: ID }))[0].message, /id/)
    assert.match(refusal(CompanyPatch.safeParse({ name: "x", createdAt: STAMPS.createdAt }))[0].message, /createdAt/)
  })

  test("holds each field to the shape Company gives it", () => {
    assert.equal(CompanyPatch.safeParse({ name: "" }).success, false)
    assert.equal(CompanyPatch.safeParse({ country: "denmark" }).success, false)
    assert.equal(CompanyPatch.safeParse({ registrationNumber: "" }).success, false)
  })
})

describe("Project", () => {
  test("is the row on the wire, kind free text and the rest by shape", () => {
    assert.deepEqual(Project.parse(project), project)
  })

  test("takes a BCP 47 language by shape", () => {
    for (const language of ["da", "en", "ar", "en-GB", "zh-Hans-CN", "de-DE-1996"]) {
      assert.equal(Project.parse({ ...project, language }).language, language, language)
    }
    for (const language of ["", "d", "DA", "da_DK", "danish-", "en-", "en-GB-"]) {
      assert.equal(Project.safeParse({ ...project, language }).success, false, JSON.stringify(language))
    }
  })

  test("takes an ISO 4217 currency, three uppercase letters", () => {
    for (const currency of ["DKK", "EUR", "EGP"]) assert.equal(Project.parse({ ...project, currency }).currency, currency)
    for (const currency of ["dkk", "DK", "DKKK", "", "D1K"]) {
      assert.equal(Project.safeParse({ ...project, currency }).success, false, JSON.stringify(currency))
    }
  })

  test("carries its working week (#97): the weekend a set of distinct days, possibly none, and the holiday list a label or null", () => {
    const cairo = { ...project, weekend: ["friday", "saturday"], holidayList: "Egyptian public holidays" }
    assert.deepEqual(Project.parse(cairo), cairo)
    const restless = { ...project, weekend: [], holidayList: null }
    assert.deepEqual(Project.parse(restless), restless)
    assert.deepEqual(refusal(Project.safeParse({ ...project, weekend: ["saturday", "saturday"] })), [
      { path: "weekend", message: "Name each day once: a set of days holds each day at most once" },
    ])
    assert.equal(Project.safeParse({ ...project, weekend: ["Saturday"] }).success, false)
    assert.equal(Project.safeParse({ ...project, holidayList: "" }).success, false)
    const { weekend: _weekend, ...withoutWeekend } = project
    assert.equal(Project.safeParse(withoutWeekend).success, false, "the resource always says which days it rests on")
  })

  test("rests on at most six days: a project has a working day for a shifted collection to land on", () => {
    const sixDays = SERVICE_DAYS.slice(0, 6)
    assert.deepEqual(Project.parse({ ...project, weekend: sixDays }).weekend, sixDays)
    const everyDay = { path: "weekend", message: A_WORKING_DAY }
    assert.deepEqual(refusal(Project.safeParse({ ...project, weekend: [...SERVICE_DAYS] })), [everyDay])
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, publicSlug: _publicSlug, branding: _branding, ...body } = project
    assert.deepEqual(refusal(ProjectCreate.safeParse({ ...body, weekend: [...SERVICE_DAYS] })), [everyDay])
    assert.deepEqual(refusal(ProjectPatch.safeParse({ weekend: [...SERVICE_DAYS] })), [everyDay])
  })

  test("takes an IANA timezone by shape: Area/Location, or UTC", () => {
    for (const timezone of ["Europe/Copenhagen", "Africa/Cairo", "America/Argentina/Buenos_Aires", "America/Port-au-Prince", "Etc/GMT+2", "UTC"]) {
      assert.equal(Project.parse({ ...project, timezone }).timezone, timezone, timezone)
    }
    for (const timezone of ["", "Copenhagen", "Europe/", "/Copenhagen", "Europe/Copenhagen/", "Europe Copenhagen", "+02:00", "utc"]) {
      assert.equal(Project.safeParse({ ...project, timezone }).success, false, JSON.stringify(timezone))
    }
  })
})

describe("ProjectCreate", () => {
  test("takes what a project needs and mints nothing: the server owns the id and the timestamps", () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, publicSlug: _publicSlug, branding: _branding, ...body } = project
    assert.deepEqual(ProjectCreate.parse(body), body)
    assert.match(refusal(ProjectCreate.safeParse({ ...body, id: ID }))[0].message, /id/)
    assert.match(refusal(ProjectCreate.safeParse({ ...body, createdAt: STAMPS.createdAt }))[0].message, /createdAt/)
  })

  test("takes a timezone Intl knows and refuses one of the shape that names no zone; a read keeps what is stored", () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, publicSlug: _publicSlug, branding: _branding, ...body } = project
    for (const timezone of ["Europe/Copenhagen", "Africa/Cairo", "Europe/Oslo", "Pacific/Auckland", "America/New_York", "Asia/Kolkata", "Etc/GMT+2", "UTC"]) {
      assert.equal(ProjectCreate.parse({ ...body, timezone }).timezone, timezone, timezone)
    }
    assert.match(refusal(ProjectCreate.safeParse({ ...body, timezone: "Mars/Olympus" }))[0].message, /an IANA timezone that exists/)
    assert.match(refusal(ProjectPatch.safeParse({ timezone: "Mars/Olympus" }))[0].message, /an IANA timezone that exists/)
    assert.equal(Project.parse({ ...project, timezone: "Mars/Olympus" }).timezone, "Mars/Olympus")
    // One issue a field: a name off the shape is told the shape alone, one of the shape that names no zone the zone alone.
    assert.deepEqual(refusal(ProjectPatch.safeParse({ timezone: "Copenhagen" })).map((issue) => [issue.path, issue.message]), [["timezone", "an IANA timezone name, such as Europe/Copenhagen"]])
    assert.deepEqual(refusal(ProjectPatch.safeParse({ timezone: "Mars/Olympus" })).map((issue) => [issue.path, issue.message]), [["timezone", "an IANA timezone that exists, such as Europe/Copenhagen"]])
  })

  test("defaults the status to onboarding, and says so in the schema", () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, publicSlug: _publicSlug, branding: _branding, status: _status, ...body } = project
    assert.equal(ProjectCreate.parse(body).status, "onboarding")
    assert.equal(ProjectCreate.parse({ ...body, status: "active" }).status, "active")
    assert.match(ProjectCreate.shape.status.description ?? "", /onboarding/)
  })

  test("defaults the weekend to Saturday and Sunday and the holiday list to nothing, and says so in the schema (#97)", () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, publicSlug: _publicSlug, branding: _branding, weekend: _weekend, holidayList: _holidayList, ...body } = project
    const parsed = ProjectCreate.parse(body)
    assert.deepEqual(parsed.weekend, ["saturday", "sunday"])
    assert.deepEqual(parsed.weekend, [...DEFAULT_WEEKEND], "the domain's constant, the same one the column default is built from")
    assert.equal(parsed.holidayList, undefined, "absent stays absent: the column's null is the database's")
    assert.deepEqual(ProjectCreate.parse({ ...body, weekend: ["friday", "saturday"], holidayList: null }).weekend, ["friday", "saturday"])
    assert.match(ProjectCreate.shape.weekend.description ?? "", /Saturday and Sunday/)
    assert.match(ProjectCreate.shape.holidayList.description ?? "", /weekend only/)
    assert.deepEqual(refusal(ProjectCreate.safeParse({ ...body, weekend: ["monday", "monday"] })).map((issue) => issue.path), ["weekend"])
  })

  test("needs a name, a kind, a language, a currency and a timezone", () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, publicSlug: _publicSlug, branding: _branding, ...body } = project
    for (const key of ["name", "kind", "language", "currency", "timezone"]) {
      const { [key]: _dropped, ...without } = body as Record<string, unknown>
      assert.deepEqual(refusal(ProjectCreate.safeParse(without)).map((issue) => issue.path), [key])
    }
    assert.equal(ProjectCreate.safeParse({ ...body, name: "" }).success, false)
  })
})

describe("a project's public slug (ADR-0010)", () => {
  test("is null while unpublished, or a lowercase slug of three to 63 characters", () => {
    for (const publicSlug of [null, "kystbyen", "kystbyen-nord", "k2b", "a".repeat(63)]) {
      assert.equal(Project.parse({ ...project, publicSlug }).publicSlug, publicSlug, String(publicSlug))
    }
    for (const publicSlug of ["", "ab", "a".repeat(64), "Kystbyen", "kyst byen", "kyst--byen", "-kyst", "kyst-", "kystbyen/", "øster"]) {
      assert.equal(Project.safeParse({ ...project, publicSlug }).success, false, JSON.stringify(publicSlug))
    }
  })

  test("a patch publishes under a slug, or unpublishes with null; a create takes none", () => {
    assert.deepEqual(ProjectPatch.parse({ publicSlug: "kystbyen" }), { publicSlug: "kystbyen" })
    assert.deepEqual(ProjectPatch.parse({ publicSlug: null }), { publicSlug: null })
    // The weighbridge's tolerance (O9 of #290): whole percent, 1 to 100.
    assert.deepEqual(ProjectPatch.parse({ weightTolerancePercent: 8 }), { weightTolerancePercent: 8 })
    for (const out of [0, 101, 2.5]) assert.equal(ProjectPatch.safeParse({ weightTolerancePercent: out }).success, false, String(out))
    assert.equal(ProjectPatch.safeParse({ publicSlug: "Not A Slug" }).success, false)
    const { id: _id, createdAt: _created, updatedAt: _updated, publicSlug: _slug, branding: _branding, ...create } = project
    const unowned = refusal(ProjectCreate.safeParse({ ...create, publicSlug: "kystbyen" }))
    assert.deepEqual(unowned.map((issue) => issue.path), [""])
    assert.match(unowned[0].message, /publicSlug/)
  })
})

describe("a project's payment terms and reference scheme (#291 C4)", () => {
  test("are whole days from due on issue to a year, and none or a FI card; a new project's are thirty days and none, and the schema says so", () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, publicSlug: _publicSlug, branding: _branding, paymentTermsDays: _terms, paymentReferenceScheme: _scheme, ...body } = project
    const made = ProjectCreate.parse(body)
    assert.deepEqual([made.paymentTermsDays, made.paymentReferenceScheme], [30, "none"])
    assert.match(ProjectCreate.shape.paymentTermsDays.description ?? "", /30/)
    assert.deepEqual(ProjectPatch.parse({ paymentTermsDays: 14, paymentReferenceScheme: "fik-71" }), { paymentTermsDays: 14, paymentReferenceScheme: "fik-71" })
    assert.equal(ProjectPatch.parse({ paymentTermsDays: 0 }).paymentTermsDays, 0, "due on issue")
    for (const terms of [-1, 366, 14.5]) assert.deepEqual(refusal(ProjectPatch.safeParse({ paymentTermsDays: terms })).map((issue) => issue.path), ["paymentTermsDays"], String(terms))
    assert.deepEqual(refusal(ProjectPatch.safeParse({ paymentReferenceScheme: "kid" })).map((issue) => issue.path), ["paymentReferenceScheme"])
    assert.deepEqual(Project.parse({ ...project, paymentReferenceScheme: "fik-75" }).paymentReferenceScheme, "fik-75")
  })
})

describe("ProjectPatch", () => {
  test("changes any of the six, and refuses an empty patch or a member it does not own", () => {
    assert.deepEqual(ProjectPatch.parse({ status: "active" }), { status: "active" })
    assert.deepEqual(ProjectPatch.parse({ name: "Harbor", kind: "Contract", language: "en-GB", currency: "EUR", timezone: "UTC", status: "onboarding" }), {
      name: "Harbor",
      kind: "Contract",
      language: "en-GB",
      currency: "EUR",
      timezone: "UTC",
      status: "onboarding",
    })
    assert.deepEqual(refusal(ProjectPatch.safeParse({})), [{ path: "", message: "Give at least one field to change" }])
    assert.match(refusal(ProjectPatch.safeParse({ name: "x", id: ID }))[0].message, /id/)
    assert.equal(ProjectPatch.safeParse({ timezone: "Copenhagen" }).success, false)
  })

  test("moves the working week (#97): a new weekend, a new list, or null to drop the list", () => {
    assert.deepEqual(ProjectPatch.parse({ weekend: ["friday", "saturday"] }), { weekend: ["friday", "saturday"] })
    assert.deepEqual(ProjectPatch.parse({ holidayList: "Egyptian public holidays" }), { holidayList: "Egyptian public holidays" })
    assert.deepEqual(ProjectPatch.parse({ holidayList: null }), { holidayList: null })
    assert.deepEqual(refusal(ProjectPatch.safeParse({ weekend: ["sunday", "sunday"] })).map((issue) => issue.path), ["weekend"])
  })
})

describe("a project's branding (M22 of #293)", () => {
  const BRANDING = { brandColor: "#1F6F3F", logoUrl: "https://kk.dk/logo.svg", accessibilityStatementUrl: "https://was.digst.dk/kk-dk" }

  test("is replaced whole, the colour kept lowercased, a null each being none", () => {
    assert.deepEqual(ProjectBrandingReplace.parse(BRANDING), { ...BRANDING, brandColor: "#1f6f3f" })
    assert.deepEqual(ProjectBrandingReplace.parse({ brandColor: null, logoUrl: null, accessibilityStatementUrl: null }), { brandColor: null, logoUrl: null, accessibilityStatementUrl: null })
    assert.deepEqual(refusal(ProjectBrandingReplace.safeParse({ brandColor: "#1f6f3f" })).map((issue) => issue.path), ["logoUrl", "accessibilityStatementUrl"])
  })

  test("refuses a colour white text cannot be read on at WCAG 2.1 AA, saying the ratio; a colour of the wrong shape and an address that is not https", () => {
    const [light] = refusal(ProjectBrandingReplace.safeParse({ ...BRANDING, brandColor: "#ffd700" }))
    assert.equal(light.path, "brandColor")
    assert.match(light.message, /contrast of 1\.\d\d to 1; WCAG 2\.1 AA needs 4\.5 to 1/)
    assert.deepEqual(refusal(ProjectBrandingReplace.safeParse({ ...BRANDING, brandColor: "green" })).map((issue) => issue.path), ["brandColor"])
    assert.deepEqual(refusal(ProjectBrandingReplace.safeParse({ ...BRANDING, logoUrl: "http://kk.dk/logo.svg" })).map((issue) => issue.path), ["logoUrl"])
    assert.deepEqual(refusal(ProjectBrandingReplace.safeParse({ ...BRANDING, accessibilityStatementUrl: "javascript:alert(1)" })).map((issue) => issue.path), ["accessibilityStatementUrl"])
  })

  test("is read as none from a project payload before it", () => {
    const { branding: _, ...before } = project
    assert.deepEqual(Project.parse(before).branding, { brandColor: null, logoUrl: null, accessibilityStatementUrl: null })
    assert.deepEqual(ProjectBranding.parse({ brandColor: "#1f6f3f", logoUrl: null, accessibilityStatementUrl: null }).brandColor, "#1f6f3f")
  })
})

describe("ServiceProvider", () => {
  test("is the external organisation and the person to call at it", () => {
    assert.deepEqual(ServiceProvider.parse(provider), provider)
    assert.equal(ServiceProvider.safeParse({ ...provider, contactEmail: "lars" }).success, false)
    assert.equal(ServiceProvider.safeParse({ ...provider, country: "dk" }).success, false)
  })

  test("stands active or inactive, and nothing else (#739)", () => {
    assert.equal(ServiceProvider.parse({ ...provider, status: "inactive" }).status, "inactive")
    assert.equal(ServiceProvider.safeParse({ ...provider, status: "retired" }).success, false)
    assert.deepEqual(ServiceProviderListQuery.parse({ status: "inactive" }).status, "inactive")
    assert.equal(ServiceProviderListQuery.safeParse({ status: "retired" }).success, false)
  })

  test("needs every member: a provider without a contact is a provider nobody can call", () => {
    for (const key of Object.keys(provider)) {
      const { [key]: _dropped, ...without } = provider as Record<string, unknown>
      assert.equal(ServiceProvider.safeParse(without).success, false, key)
    }
  })
})

describe("ServiceProviderCreate", () => {
  test("requires the contact too: both columns are NOT NULL", () => {
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, status: _status, ...body } = provider
    assert.deepEqual(ServiceProviderCreate.parse(body), body)
    for (const key of ["legalName", "registrationNumber", "country", "contactName", "contactEmail"]) {
      const { [key]: _dropped, ...without } = body as Record<string, unknown>
      assert.deepEqual(refusal(ServiceProviderCreate.safeParse(without)).map((issue) => issue.path), [key])
    }
    assert.match(refusal(ServiceProviderCreate.safeParse({ ...body, id: ID }))[0].message, /id/)
    // The status is the server's, moved by its two commands (#739).
    assert.match(refusal(ServiceProviderCreate.safeParse({ ...body, status: "inactive" }))[0].message, /status/)
  })
})

describe("ServiceProviderPatch", () => {
  test("changes any of the five, and refuses an empty patch", () => {
    assert.deepEqual(ServiceProviderPatch.parse({ contactEmail: "mikkel@nordren.example" }), { contactEmail: "mikkel@nordren.example" })
    assert.deepEqual(refusal(ServiceProviderPatch.safeParse({})), [{ path: "", message: "Give at least one field to change" }])
    assert.equal(ServiceProviderPatch.safeParse({ contactEmail: "nobody" }).success, false)
    assert.match(refusal(ServiceProviderPatch.safeParse({ legalName: "x", id: ID }))[0].message, /id/)
    assert.match(refusal(ServiceProviderPatch.safeParse({ status: "inactive" }))[0].message, /status/)
  })
})
